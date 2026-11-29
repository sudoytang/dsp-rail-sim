using System.IO;
using System.Reflection;
using BepInEx;
using BepInEx.Logging;
using HarmonyLib;
using Newtonsoft.Json;
using UnityEngine;

namespace EjectorHarness
{
    [BepInPlugin("dev.dspverify.ejectorharness", "Ejector Harness", "0.1.9")]
    public class Plugin : BaseUnityPlugin
    {
        internal static ManualLogSource Log;
        internal static string ScenarioPath;
        internal static string OutRoot;

        private Harmony harmony;
        private Experiment experiment;
        private bool scenarioChecked;
        private GameData lastData;
        private float lastProgressLog;

        private void Awake()
        {
            Log = Logger;
            string gameRoot = Path.GetDirectoryName(Application.dataPath);
            ScenarioPath = Path.Combine(gameRoot, "GameData", "harness-scenario.json");
            OutRoot = Path.Combine(gameRoot, "GameData", "harness-out");
            harmony = new Harmony("dev.dspverify.ejectorharness");

            MethodBase ejectorUpdate = typeof(EjectorComponent).GetMethod("InternalUpdate");
            MethodBase addBullet = typeof(DysonSwarm).GetMethod("AddBullet");
            MethodBase startGame = typeof(DSPGame).GetMethod("StartGame", new[] { typeof(GameDesc) });
            Log.LogInfo($"[Harness] patch targets: InternalUpdate={(ejectorUpdate != null)}, AddBullet={(addBullet != null)}, StartGame={(startGame != null)}");
            if (startGame != null)
                harmony.Patch(startGame, postfix: new HarmonyMethod(typeof(Patches), nameof(Patches.ForceSkipProloguePostfix)));
            if (ejectorUpdate != null)
                harmony.Patch(ejectorUpdate,
                    prefix: new HarmonyMethod(typeof(Patches), nameof(Patches.ForcePowerPrefix)),
                    postfix: new HarmonyMethod(typeof(Patches), nameof(Patches.TickPostfix)));
            if (addBullet != null)
                harmony.Patch(addBullet, postfix: new HarmonyMethod(typeof(Patches), nameof(Patches.ShotPostfix)));
            Patches.Hooked = true;
            Log.LogInfo("[Harness] loaded, scenario path: " + ScenarioPath);
        }

        private void Update()
        {
            if (!GameMain.isRunning || GameMain.data == null) return;
            PlanetData planet = GameMain.localPlanet;
            if (planet == null || !planet.factoryLoaded) return;

            if (!ReferenceEquals(GameMain.data, lastData))
            {
                experiment?.Abort();
                experiment = null;
                scenarioChecked = false;
                lastData = GameMain.data;
            }

            if (!scenarioChecked)
            {
                if (GameMain.gameTick < 60) return;  // let the world settle after load
                scenarioChecked = true;
                if (!File.Exists(ScenarioPath))
                {
                    Log.LogInfo("[Harness] no scenario file, idle.");
                    return;
                }
                Scenario scenario;
                try
                {
                    scenario = JsonConvert.DeserializeObject<Scenario>(File.ReadAllText(ScenarioPath));
                }
                catch (System.Exception e)
                {
                    Log.LogError("[Harness] scenario parse failed: " + e.Message);
                    return;
                }
                if (scenario == null || !scenario.enabled)
                {
                    Log.LogInfo("[Harness] scenario disabled, idle.");
                    return;
                }
                Log.LogInfo($"[Harness] scenario: {(scenario.clouds?.Length ?? -1)} orbits, {(scenario.ejectors?.Length ?? -1)} ejectors");
                try
                {
                    experiment = new Experiment(scenario, OutRoot);
                    experiment.Setup();
                }
                catch (System.Exception e)
                {
                    Log.LogError("[Harness] setup failed: " + e);
                    experiment = null;
                }
                return;
            }

            // Re-assert target speed every frame: immune to other mods stomping the value.
            if (experiment != null && experiment.IsRunning)
                FPSController.SetFixUPS(60.0 * experiment.Speed);

            experiment?.Tick();

            // Watchdog: log gameTick progress every ~10 real seconds so a frozen
            // logic loop is distinguishable from a dead patch.
            if (Time.unscaledTime - lastProgressLog > 10f)
            {
                lastProgressLog = Time.unscaledTime;
                Log.LogInfo($"[Harness] watchdog: gameTick={GameMain.gameTick}, running={(experiment != null && experiment.IsRunning)}");
            }
        }

        private void OnDestroy()
        {
            harmony?.UnpatchSelf();
        }
    }
}
