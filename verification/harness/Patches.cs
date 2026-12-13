using HarmonyLib;
using UnityEngine;

namespace EjectorHarness
{
    public static class Patches
    {
        public static bool Hooked;
        private static bool loggedFirstTick;

        // The ejector currently being simulated on this thread; used to attribute fired sails.
        [System.ThreadStatic] internal static int CurrentEjectorId;
        [System.ThreadStatic] private static Experiment currentRun;

        // Controlled condition: ejectors on the test planet always see full power.
        public static void ForcePowerPrefix(ref EjectorComponent __instance, ref float power)
        {
            CurrentEjectorId = __instance.id;
            Experiment exp = currentRun = Experiment.ForPlanet(__instance.planetId);
            if (exp != null && exp.IsRunning && __instance.planetId == exp.PlanetId)
                power = 1f;
        }

        public static void TickPostfix(ref EjectorComponent __instance, long tick, DysonSwarm swarm, AstroData[] astroPoses)
        {
            if (!loggedFirstTick)
            {
                loggedFirstTick = true;
                Plugin.Log.LogInfo("[Harness] first InternalUpdate hook fired");
            }
            // Recompute the game's own elevation test value (vector3.y) exactly:
            // direction from muzzle to insertion point, expressed in the ejector's local frame.
            float aimSin = -2f;
            if (__instance.runtimeOrbitId != 0)
            {
                int planetId = __instance.planetId;
                int orbitId = __instance.runtimeOrbitId;
                float num5 = __instance.localAlt + __instance.pivotY
                    + (__instance.muzzleY - __instance.pivotY) / Mathf.Max(0.1f, Mathf.Sqrt(1f - __instance.localDir.y * __instance.localDir.y));
                VectorLF3 muzzle = astroPoses[planetId].uPos + Maths.QRotateLF(astroPoses[planetId].uRot, __instance.localPosN * num5);
                VectorLF3 starPos = astroPoses[planetId / 100 * 100].uPos;
                VectorLF3 inset = starPos + VectorLF3.Cross(swarm.orbits[orbitId].up, starPos - muzzle).normalized * swarm.orbits[orbitId].radius;
                VectorLF3 dir = (inset - muzzle).normalized;
                Quaternion q = astroPoses[planetId].uRot * __instance.localRot;
                aimSin = Maths.QInvRotate(q, dir).y;
            }
            currentRun?.OnEjectorTick(ref __instance, tick, aimSin);
            currentRun = null;
        }

        // Every fired sail passes through here, tagged with its target orbit.
        public static void ShotPostfix(SailBullet bullet, int orbitId)
        {
            currentRun?.OnShot(bullet, orbitId, CurrentEjectorId);
        }

        // New games otherwise play the landing prologue; the game's own skip path
        // (GameLoader -> SkipStandardModeGuide) is gated only on this flag.
        public static void ForceSkipProloguePostfix()
        {
            if (System.IO.File.Exists(Plugin.ScenarioPath))
                DSPGame.SkipPrologue = true;
        }
    }
}
