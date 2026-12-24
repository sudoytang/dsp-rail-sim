using System.Collections.Generic;
using System.IO;
using System.Linq;
using Newtonsoft.Json;

namespace EjectorHarness
{
    internal static class GalaxyReference
    {
        internal static void Write(GameData data, long savedTick, string root)
        {
            var captureTick = GameMain.gameTick;
            var desc = data.gameDesc;
            var stars = new List<object>();
            var astros = data.galaxy.astrosData;
            foreach (var star in data.galaxy.stars)
            {
                var orbits = new List<object>();
                var swarm = data.dysonSpheres[star.index]?.swarm;
                if (swarm != null)
                {
                    for (int slot = 1; slot <= 20; ++slot)
                    {
                        if (!swarm.OrbitExist(slot)) continue;
                        var o = swarm.orbits[slot];
                        var color = swarm.orbitColorsHSVA;
                        orbits.Add(new {
                            slot, o.radius, enabled = swarm.OrbitEnabled(slot),
                            upGame = new { o.up.x, o.up.y, o.up.z },
                            hsva = color == null || slot >= color.Length ? null :
                                new [] { color[slot].x, color[slot].y, color[slot].z, color[slot].w }
                        });
                    }
                }
                var ejectors = new List<object>();
                foreach (var p in star.planets)
                {
                    var factory = p.factory;
                    var system = factory?.factorySystem;
                    if (system == null) continue;
                    for (int i = 1; i < system.ejectorCursor; ++i)
                    {
                        var e = system.ejectorPool[i];
                        if (e.id != i || e.entityId <= 0 || e.entityId >= factory.entityCursor) continue;
                        var entity = factory.entityPool[e.entityId];
                        if (entity.id != e.entityId || entity.ejectorId != i) continue;
                        var pos = entity.pos;
                        ejectors.Add(new {
                            planetId = p.id, ejectorId = i, localPos = new { pos.x, pos.y, pos.z },
                            targetOrbitSlot = e.orbitId, runtimeOrbitSlot = e.runtimeOrbitId, e.autoOrbit
                        });
                    }
                }
                var u = astros[star.astroId].uPos;
                stars.Add(new {
                    star.id, star.index, star.radius, star.luminosity,
                    uPos = new { u.x, u.y, u.z }, hasSwarm = swarm != null, orbits, ejectors,
                    bodies = star.planets.Select(p => {
                        var body = Exporter.Body(p, astros);
                        body.name = null;
                        return body;
                    }).ToArray()
                });
            }
            var snapshot = new {
                version = 1, savedTick, captureTick, desc.galaxyAlgo, desc.galaxySeed, desc.starCount,
                desc.starNameLCID, desc.resourceMultiplier, stars
            };
            Directory.CreateDirectory(root);
            string path = Path.Combine(root, "reference-" + System.Guid.NewGuid().ToString("N") + ".json");
            File.WriteAllText(path, JsonConvert.SerializeObject(snapshot));
        }
    }
}
