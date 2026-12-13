using System;
using UnityEngine;

namespace EjectorHarness
{
    // Game-facing helpers: proto lookup, building placement, swarm orbit creation.
    public static class GameApi
    {
        // Find the EM-Rail Ejector item proto by its prefab signature (accepts solar sails),
        // avoiding hardcoded item ids.
        public static int FindEjectorProtoId()
        {
            foreach (ItemProto item in LDB.items.dataArray)
            {
                if (item == null) continue;
                ModelProto model = LDB.models.modelArray[item.ModelIndex];
                if (model?.prefabDesc != null && model.prefabDesc.ejectorBulletId > 0)
                    return item.ID;
            }
            throw new Exception("EM-Rail Ejector proto not found");
        }

        // Place an ejector using the same degrees as the DSP globe.
        // Returns the entity id; the ejector component id is entityPool[id].ejectorId.
        public static int PlaceEjector(PlanetData planet, float latitudeDeg, float longitudeDeg)
        {
            PlanetFactory factory = planet.factory;
            Vector3 pos = Maths.GetPosByLatitudeAndLongitude(latitudeDeg, longitudeDeg, planet.realRadius);
            // Eliminate float cosine residue so longitude cannot shift a pole.
            if (Mathf.Abs(latitudeDeg) == 90f)
                pos = Vector3.up * (latitudeDeg > 0 ? planet.realRadius : -planet.realRadius);
            Vector3 up = pos.normalized;
            Vector3 tangent = Vector3.Cross(up, Vector3.up);
            if (tangent.sqrMagnitude < 1e-6f) tangent = Vector3.Cross(up, Vector3.right);
            Quaternion rot = Quaternion.LookRotation(tangent.normalized, up);

            EntityData data = default(EntityData);
            data.SetNull();
            data.protoId = (short)FindEjectorProtoId();
            data.pos = pos;
            data.rot = rot;
            int entityId = factory.AddEntityDataWithComponents(data, 0);
            if (entityId <= 0 || factory.entityPool[entityId].ejectorId <= 0)
                throw new Exception("Failed to place ejector at " + pos);
            return entityId;
        }

        // Sim frame -> game frame hypothesis M0: swap y/z (sim z-north -> game y-north).
        // Validated offline against the geometry snapshot in params.json.
        public static Vector3 SimToGame(double x, double y, double z)
        {
            return new Vector3((float)x, (float)z, (float)y);
        }

        public static Vector3 SimNormalToGame(double inclinationDeg, double ascendingNodeDeg)
        {
            double inc = inclinationDeg * Math.PI / 180.0;
            double node = ascendingNodeDeg * Math.PI / 180.0;
            // sim orbital basis normal = P x Q
            double nx = Math.Sin(node) * Math.Sin(inc);
            double ny = -Math.Cos(node) * Math.Sin(inc);
            double nz = Math.Cos(inc);
            return SimToGame(nx, ny, nz).normalized;
        }

        // Create or replace a swarm orbit at the given slot. Radius in game units (= sim meters).
        public static void SetSwarmOrbit(DysonSwarm swarm, int slot, double radiusM, double inclinationDeg, double ascendingNodeDeg)
        {
            Vector3 up = SimNormalToGame(inclinationDeg, ascendingNodeDeg);
            Quaternion rot = Quaternion.FromToRotation(Vector3.up, up);
            swarm.OverrideOrbit(slot, (float)radiusM, rot, true, false);
        }
    }
}
