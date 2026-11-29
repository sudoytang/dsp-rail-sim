using System;
using System.IO;
using UnityEngine;

namespace EjectorHarness
{
    // One experiment run: setup world, log per-tick ejector states + shots, write outputs.
    public sealed class Experiment
    {
        public static Experiment Current { get; private set; }

        public bool IsRunning { get; private set; }
        public int PlanetId { get; private set; }
        public float Speed => scenario.speed;

        private readonly Scenario scenario;
        private readonly string outDir;
        private PlanetData planet;
        private PlanetFactory factory;
        private long startTick;
        private long durationTicks;
        private CsvLog timeline;
        private CsvLog shots;
        private int[] ejectorIds = new int[0];
        private long[] okSamples = new long[0];
        private long[] totalSamples = new long[0];
        private int[] chargeSpend = new int[0];
        private int[] coldSpend = new int[0];
        private int totalShots;
        private bool finalized;

        public Experiment(Scenario scenario, string outRoot)
        {
            this.scenario = scenario;
            outDir = Path.Combine(outRoot, DateTime.Now.ToString("yyyyMMdd-HHmmss"));
            Directory.CreateDirectory(outDir);
        }

        public void Setup()
        {
            planet = GameMain.localPlanet;
            factory = planet.factory;
            PlanetId = planet.id;

            DysonSphere dysonSphere = GameMain.data.CreateDysonSphere(planet.star.index);
            DysonSwarm swarm = dysonSphere.swarm;
            foreach (CloudSpec cloud in scenario.clouds)
                GameApi.SetSwarmOrbit(swarm, cloud.slot, cloud.radiusM, cloud.inclinationDeg, cloud.ascendingNodeDeg);
            swarm.CalibrateOrbitCursor();

            int n = scenario.ejectors.Length;
            ejectorIds = new int[n];
            okSamples = new long[n];
            totalSamples = new long[n];
            chargeSpend = new int[n];
            coldSpend = new int[n];
            for (int i = 0; i < n; i++)
            {
                EjectorSpec spec = scenario.ejectors[i];
                Vector3 dir = new Vector3(spec.dirX, spec.dirY, spec.dirZ).normalized;
                int entityId = GameApi.PlaceEjector(planet, dir);
                int ejectorId = factory.entityPool[entityId].ejectorId;
                ejectorIds[i] = ejectorId;
                ref EjectorComponent ec = ref factory.factorySystem.ejectorPool[ejectorId];
                ec.SetOrbit(spec.targetOrbitSlot);
                ec.autoOrbit = spec.autoOrbit;
                chargeSpend[i] = ec.chargeSpend;
                coldSpend[i] = ec.coldSpend;
            }

            timeline = new CsvLog(Path.Combine(outDir, "timeline.csv"),
                "tick,ejector,orbitId,runtimeOrbitId,findingOrbitId,targetState,direction,chargeTime,bullets,aimY,aimSin,px,py,pz,gx,gy,gz,urx,ury,urz,urw");
            shots = new CsvLog(Path.Combine(outDir, "shots.csv"),
                "tick,orbitId,ejectorId,ubx,uby,ubz");

            Exporter.WriteParams(outDir, scenario, planet, swarm, ejectorIds);

            startTick = GameMain.gameTick;
            durationTicks = (long)(scenario.durationSeconds * 60.0);
            GameSave.dontSaveToLastExit = true;  // keep the base save pristine across runs
            GameMain.Resume();  // no-op unless paused; harness must never run paused
            FPSController.SetFixUPS(60.0 * scenario.speed);

            Current = this;
            IsRunning = scenario.ejectors.Length > 0;
            if (!IsRunning) Finish();  // probe mode: params.json only
            Plugin.Log.LogInfo($"[Harness] setup done: {n} ejectors, {scenario.clouds.Length} orbits, startTick={startTick}");
        }

        public void OnEjectorTick(ref EjectorComponent ec, long tick, float aimSin)
        {
            if (!IsRunning || ec.planetId != PlanetId) return;
            int idx = Array.IndexOf(ejectorIds, ec.id);
            if (idx < 0) return;

            // Controlled condition: infinite plain solar sails.
            if (ec.bulletCount < 20) { ec.bulletCount = 20; ec.bulletInc = 0; }

            System.Threading.Interlocked.Increment(ref totalSamples[idx]);
            if (ec.runtimeOrbitId != 0 && ec.targetState == EjectorComponent.ETargetState.OK)
                System.Threading.Interlocked.Increment(ref okSamples[idx]);

            if (tick % 3600 == 0)
                Plugin.Log.LogInfo($"[Harness] progress tick={tick} ejector={ec.id} runtime={ec.runtimeOrbitId} state={ec.targetState}");

            if (tick % scenario.logEveryTicks == 0)
            {
                AstroData astro = GameMain.data.galaxy.astrosData[PlanetId];
                VectorLF3 p = astro.uPos;
                int parentId = planet.orbitAroundPlanet != null ? planet.orbitAroundPlanet.id : 0;
                VectorLF3 g = parentId > 0 ? GameMain.data.galaxy.astrosData[parentId].uPos : default(VectorLF3);
                timeline.Row(tick, ec.id, ec.orbitId, ec.runtimeOrbitId, ec.findingOrbitId,
                    ec.targetState, ec.direction, ec.time, ec.bulletCount, ec.localDir.y, aimSin,
                    p.x, p.y, p.z, g.x, g.y, g.z,
                    astro.uRot.x, astro.uRot.y, astro.uRot.z, astro.uRot.w);
            }
        }

        public void OnShot(SailBullet bullet, int orbitId, int ejectorId)
        {
            if (!IsRunning) return;
            totalShots++;
            VectorLF3 b = bullet.uBegin;
            shots.Row(GameMain.gameTick, orbitId, ejectorId, b.x, b.y, b.z);
        }

        public void Tick()
        {
            if (!IsRunning || finalized) return;
            if (GameMain.gameTick - startTick >= durationTicks)
                Finish();
        }

        public void Abort()
        {
            if (finalized) return;
            finalized = true;
            IsRunning = false;
            timeline?.Dispose();
            shots?.Dispose();
            Plugin.Log.LogWarning($"[Harness] experiment aborted (world changed) after {GameMain.gameTick - startTick} ticks");
            FPSController.SetFixUPS(60.0);
            Current = null;
        }

        private void Finish()
        {
            if (finalized) return;
            finalized = true;
            IsRunning = false;
            timeline?.Dispose();
            shots?.Dispose();
            Exporter.WriteSummary(outDir, scenario, ejectorIds, okSamples, totalSamples, chargeSpend, coldSpend, totalShots,
                GameMain.gameTick - startTick);
            FPSController.SetFixUPS(60.0);
            Plugin.Log.LogInfo($"[Harness] done: {totalShots} shots, output at {outDir}");
            Current = null;
            if (scenario.quitWhenDone) Application.Quit();
        }
    }

}
