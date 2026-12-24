using System;
using System.IO;
using Newtonsoft.Json;
using UnityEngine;

namespace EjectorHarness
{
    // params.json: raw game-space values needed to rebuild the scenario in the simulator
    // (frame mapping is resolved offline; everything raw is exported so it can be re-derived).
    // summary.json: per-ejector uptime samples + shot totals for the comparison report.
    public static class Exporter
    {
        [Serializable]
        public class Vec3Dto { public double x, y, z; }

        [Serializable]
        public class BodyDto
        {
            public int id;
            public int number;
            public string name;
            public int orbitAround;
            public double orbitRadiusAU;
            public double orbitInclinationDeg;
            public double orbitLongitudeDeg;
            public double orbitalPeriodSec;
            public double orbitPhaseDeg;
            public double obliquityDeg;
            public double rotationPeriodSec;
            public double rotationPhaseDeg;
            public double radius;
            public double realRadius;
            public Vec3Dto uPos;
            public double uRadius;
            // Current inertial orientation quaternions (game frame) at setup tick.
            public double orbitRotX, orbitRotY, orbitRotZ, orbitRotW;
            public double spinRotX, spinRotY, spinRotZ, spinRotW;
        }

        [Serializable]
        public class InsertionDto
        {
            public int slot;
            public double x, y, z;
            public double targetDist;
        }

        [Serializable]
        public class OrbitDto
        {
            public int slot;
            public double radius;
            public Vec3Dto upGame;
        }

        [Serializable]
        public class EjectorDto
        {
            public int entityId;
            public int ejectorId;
            public Vec3Dto localPos;
            public double localRotX, localRotY, localRotZ, localRotW;
            public double localAlt;
            public double pivotY, muzzleY;
            public int chargeSpend, coldSpend;
            public string groupId;
            public int groupIndex;
            public float latitudeDeg, longitudeDeg;
            public int targetOrbitSlot;
            public bool autoOrbit;
            // Game-formula insertion point per configured orbit at setup tick (validation ground truth).
            public InsertionDto[] insertions;
        }

        [Serializable]
        public class ParamsDto
        {
            public int galaxySeed, galaxyAlgo, starCount;
            public long setupTick;
            public int starIndex;
            public string starName;
            public double starRadius;
            public double starLuminosity;
            public Vec3Dto starUPos;
            public double planetURotX, planetURotY, planetURotZ, planetURotW;
            public BodyDto planet;
            public BodyDto[] systemBodies;
            public OrbitDto[] orbits;
            public EjectorDto[] ejectors;
        }

        [Serializable]
        public class EjectorSummaryDto
        {
            public int ejectorId;
            public long samples;
            public long okSamples;
            public double uptimeRatio;
            public int chargeSpend;
            public int coldSpend;
        }

        [Serializable]
        public class SummaryDto
        {
            public long durationTicks;
            public float speed;
            public int totalShots;
            public EjectorSummaryDto[] ejectors;
        }

        private static Vec3Dto V(VectorLF3 v) => new Vec3Dto { x = v.x, y = v.y, z = v.z };

        internal static BodyDto Body(PlanetData p, AstroData[] astros)
        {
            return new BodyDto
            {
                id = p.id,
                number = p.number,
                name = p.name,
                orbitAround = p.orbitAround,
                orbitRadiusAU = p.orbitRadius,
                orbitInclinationDeg = p.orbitInclination,
                orbitLongitudeDeg = p.orbitLongitude,
                orbitalPeriodSec = p.orbitalPeriod,
                orbitPhaseDeg = p.orbitPhase,
                obliquityDeg = p.obliquity,
                rotationPeriodSec = p.rotationPeriod,
                rotationPhaseDeg = p.rotationPhase,
                radius = p.radius,
                realRadius = p.realRadius,
                uPos = V(astros[p.id].uPos),
                uRadius = astros[p.id].uRadius,
                orbitRotX = p.runtimeOrbitRotation.x, orbitRotY = p.runtimeOrbitRotation.y,
                orbitRotZ = p.runtimeOrbitRotation.z, orbitRotW = p.runtimeOrbitRotation.w,
                spinRotX = p.runtimeRotation.x, spinRotY = p.runtimeRotation.y,
                spinRotZ = p.runtimeRotation.z, spinRotW = p.runtimeRotation.w,
            };
        }

        public static void WriteParams(string outDir, Scenario scenario, PlanetData planet, DysonSwarm swarm, int[] ejectorIds)
        {
            AstroData[] astros = GameMain.data.galaxy.astrosData;
            PlanetFactory factory = planet.factory;

            var dto = new ParamsDto
            {
                galaxySeed = GameMain.data.gameDesc.galaxySeed,
                galaxyAlgo = GameMain.data.gameDesc.galaxyAlgo,
                starCount = GameMain.data.gameDesc.starCount,
                setupTick = GameMain.gameTick,
                starIndex = planet.star.index,
                starName = planet.star.name,
                starRadius = planet.star.radius,
                starLuminosity = planet.star.luminosity,
                starUPos = V(astros[planet.star.astroId].uPos),
                planetURotX = astros[planet.id].uRot.x, planetURotY = astros[planet.id].uRot.y,
                planetURotZ = astros[planet.id].uRot.z, planetURotW = astros[planet.id].uRot.w,
                planet = Body(planet, astros),
            };

            var bodies = planet.star.planets;
            dto.systemBodies = new BodyDto[bodies.Length];
            for (int i = 0; i < bodies.Length; i++)
                dto.systemBodies[i] = Body(bodies[i], astros);

            int orbitCount = 0;
            for (int s = 1; s <= 20; s++)
                if (swarm.OrbitExist(s)) orbitCount++;
            dto.orbits = new OrbitDto[orbitCount];
            int oi = 0;
            for (int s = 1; s <= 20; s++)
            {
                if (!swarm.OrbitExist(s)) continue;
                dto.orbits[oi++] = new OrbitDto
                {
                    slot = s,
                    radius = swarm.orbits[s].radius,
                    upGame = new Vec3Dto { x = swarm.orbits[s].up.x, y = swarm.orbits[s].up.y, z = swarm.orbits[s].up.z },
                };
            }

            dto.ejectors = new EjectorDto[ejectorIds.Length];
            int planetId = planet.id;
            int starAstroId = planetId / 100 * 100;
            VectorLF3 starUPos = astros[starAstroId].uPos;
            for (int i = 0; i < ejectorIds.Length; i++)
            {
                ref EjectorComponent ec = ref factory.factorySystem.ejectorPool[ejectorIds[i]];
                ref EntityData ent = ref factory.entityPool[ec.entityId];
                var dtoE = new EjectorDto
                {
                    entityId = ec.entityId,
                    ejectorId = ec.id,
                    localPos = new Vec3Dto { x = ent.pos.x, y = ent.pos.y, z = ent.pos.z },
                    localRotX = ent.rot.x, localRotY = ent.rot.y, localRotZ = ent.rot.z, localRotW = ent.rot.w,
                    localAlt = ec.localAlt,
                    pivotY = ec.pivotY,
                    muzzleY = ec.muzzleY,
                    chargeSpend = ec.chargeSpend,
                    coldSpend = ec.coldSpend,
                    groupId = scenario.ejectors[i].groupId,
                    groupIndex = scenario.ejectors[i].groupIndex,
                    latitudeDeg = scenario.ejectors[i].latitudeDeg,
                    longitudeDeg = scenario.ejectors[i].longitudeDeg,
                    targetOrbitSlot = scenario.ejectors[i].targetOrbitSlot,
                    autoOrbit = scenario.ejectors[i].autoOrbit,
                    insertions = new InsertionDto[orbitCount],
                };
                // Game-formula muzzle + insertion points, exactly as InternalUpdate computes them.
                float muzzleH = ec.localAlt + ec.pivotY + (ec.muzzleY - ec.pivotY) / Mathf.Max(0.1f, Mathf.Sqrt(1f - ec.localDir.y * ec.localDir.y));
                VectorLF3 muzzle = astros[planetId].uPos + Maths.QRotateLF(astros[planetId].uRot, ec.localPosN * muzzleH);
                for (int k = 0; k < orbitCount; k++)
                {
                    int s = dto.orbits[k].slot;
                    VectorLF3 toMuzzle = starUPos - muzzle;
                    VectorLF3 tangentDir = VectorLF3.Cross(swarm.orbits[s].up, toMuzzle).normalized;
                    VectorLF3 ins = starUPos + tangentDir * swarm.orbits[s].radius;
                    dtoE.insertions[k] = new InsertionDto
                    {
                        slot = s,
                        x = ins.x, y = ins.y, z = ins.z,
                        targetDist = (ins - muzzle).magnitude,
                    };
                }
                dto.ejectors[i] = dtoE;
            }

            File.WriteAllText(Path.Combine(outDir, "params.json"), JsonConvert.SerializeObject(dto, Formatting.Indented));
        }

        public static void WriteSummary(string outDir, Scenario scenario, int[] ejectorIds,
            long[] okSamples, long[] totalSamples, int[] chargeSpend, int[] coldSpend, int totalShots, long durationTicks)
        {
            var dto = new SummaryDto
            {
                durationTicks = durationTicks,
                speed = scenario.speed,
                totalShots = totalShots,
                ejectors = new EjectorSummaryDto[ejectorIds.Length],
            };
            for (int i = 0; i < ejectorIds.Length; i++)
            {
                dto.ejectors[i] = new EjectorSummaryDto
                {
                    ejectorId = ejectorIds[i],
                    samples = totalSamples[i],
                    okSamples = okSamples[i],
                    uptimeRatio = totalSamples[i] > 0 ? (double)okSamples[i] / totalSamples[i] : 0,
                    chargeSpend = chargeSpend[i],
                    coldSpend = coldSpend[i],
                };
            }
            File.WriteAllText(Path.Combine(outDir, "summary.json"), JsonConvert.SerializeObject(dto, Formatting.Indented));
        }
    }
}
