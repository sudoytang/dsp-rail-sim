using System.IO;
using System.Reflection;
using BepInEx;
using BepInEx.Logging;
using HarmonyLib;
using Newtonsoft.Json;
using UnityEngine;

namespace EjectorHarness
{
    [BepInPlugin("dev.dspverify.ejectorharness", "Ejector Harness", "0.3.0")]
    public class Plugin : BaseUnityPlugin
    {
        internal static ManualLogSource Log;
        internal static string ScenarioPath;
        internal static string OutRoot;

        private Harmony harmony;
        private readonly System.Collections.Generic.Dictionary<int, Experiment> experiments =
            new System.Collections.Generic.Dictionary<int, Experiment>();
        private bool quitAfterRun;
        private bool scenarioChecked;
        private GameData lastData;
        private float lastProgressLog;
        private static string unattendedRoot;
        private bool worldRequested;

        private static void RedirectDocuments()
        {
            GameConfig.overrideDocumentFolder = unattendedRoot.Replace('\\', '/') + "/";
        }

        private void Awake()
        {
            Log = Logger;
            string gameRoot = Path.GetDirectoryName(Application.dataPath);
            ScenarioPath = Path.Combine(gameRoot, "GameData", "harness-scenario.json");
            OutRoot = Path.Combine(gameRoot, "GameData", "harness-out");
            harmony = new Harmony("dev.dspverify.ejectorharness");
            var args = System.Environment.GetCommandLineArgs();
            int runArg = System.Array.IndexOf(args, "-dspExperiment");
            if (runArg >= 0)
            {
                string run = System.Guid.ParseExact(args[runArg + 1], "N").ToString("N");
                unattendedRoot = Path.Combine(gameRoot, "GameData", "automation", run);
                ScenarioPath = Path.Combine(unattendedRoot, "scenario.json");
                OutRoot = Path.Combine(unattendedRoot, "results");
                Application.runInBackground = true;
                harmony.Patch(AccessTools.Method(typeof(GameConfig), "InitOverrideDocumentFolder"),
                    postfix: new HarmonyMethod(typeof(Plugin), nameof(RedirectDocuments)));
                RedirectDocuments();
            }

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
            if (unattendedRoot != null && !worldRequested)
            {
                // The menu becomes active while model prefabs are still loading.
                if (!VFPreload.done) return;
                var menu = UIRoot.instance == null ? null : UIRoot.instance.uiMainMenu;
                if (menu == null || !menu.active || Traverse.Create(menu).Field("locked").GetValue<bool>()) return;
                worldRequested = true;
                string expected = Path.Combine(unattendedRoot, "Dyson Sphere Program", "Save");
                string actual = Path.GetFullPath(GameConfig.gameSaveFolder).TrimEnd('\\', '/');
                Log.LogInfo("[Harness] unattended save folder: " + actual);
                try
                {
                    if (!string.Equals(actual, expected, System.StringComparison.OrdinalIgnoreCase))
                        throw new System.Exception("Unexpected save folder");
                    var config = JsonConvert.DeserializeObject<Scenario>(File.ReadAllText(ScenarioPath));
                    if (!config.enabled || config.galaxySeed < 0 || config.galaxySeed >= 100000000
                        || config.starCount < 32 || config.starCount > 64)
                        throw new System.Exception("Invalid seed, star count or disabled scenario");
                    var desc = new GameDesc();
                    desc.SetForNewGame(UniverseGen.algoVersion, config.galaxySeed, config.starCount, 1, 1f);
                    desc.isSandboxMode = true;
                    Log.LogInfo($"[Harness] new sandbox seed={desc.galaxySeed} stars={desc.starCount}");
                    DSPGame.StartGame(desc);
                    DSPGame.WillEnableSandboxTools = true;
                    DSPGame.SkipPrologue = true;
                }
                catch (System.Exception e)
                {
                    Log.LogError(e);
                    Application.Quit();
                }
                return;
            }
            if (DSPGame.MenuDemoLoaded || !GameMain.isRunning || GameMain.data == null) return;
            PlanetData planet = GameMain.localPlanet;
            if (planet == null || !planet.factoryLoaded) return;

            if (!ReferenceEquals(GameMain.data, lastData))
            {
                foreach (var old in experiments.Values) old.Abort();
                experiments.Clear();
                Experiment.Active = null;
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
                    var targets = scenario.allSolidPlanets
                        ? System.Array.FindAll(planet.star.planets, p => p.type != EPlanetType.Gas)
                        : new[] { planet };
                    var swarm = GameMain.data.CreateDysonSphere(planet.star.index).swarm;
                    foreach (var cloud in scenario.clouds)
                        GameApi.SetSwarmOrbit(swarm, cloud.slot, cloud.radiusM, cloud.inclinationDeg, cloud.ascendingNodeDeg);
                    swarm.CalibrateOrbitCursor();
                    string root = Path.Combine(OutRoot, System.DateTime.Now.ToString("yyyyMMdd-HHmmss"));
                    foreach (var target in targets)
                    {
                        if (target.factory == null) GameMain.data.GetOrCreateFactory(target);
                        string dir = scenario.allSolidPlanets ? Path.Combine(root, "planet-" + target.id) : root;
                        var run = new Experiment(scenario, dir);
                        experiments.Add(target.id, run);
                        run.Setup(target, swarm);
                    }
                    Experiment.Active = experiments;
                    quitAfterRun = scenario.quitWhenDone;
                }
                catch (System.Exception e)
                {
                    Log.LogError("[Harness] setup failed: " + e);
                    foreach (var failed in experiments.Values) failed.Abort();
                    experiments.Clear();
                    if (unattendedRoot != null) Application.Quit();
                }
                return;
            }

            if (experiments.Count == 0) return;
            bool running = false;
            foreach (var run in experiments.Values)
            {
                run.Tick();
                if (!run.IsRunning) continue;
                if (!running) FPSController.SetFixUPS(60.0 * run.Speed);
                running = true;
            }
            if (!running)
            {
                Experiment.Active = null;
                experiments.Clear();
                FPSController.SetFixUPS(60.0);
                if (quitAfterRun) Application.Quit();
                return;
            }
            // Watchdog: log gameTick progress every ~10 real seconds so a frozen
            // logic loop is distinguishable from a dead patch.
            if (Time.unscaledTime - lastProgressLog > 10f)
            {
                lastProgressLog = Time.unscaledTime;
                Log.LogInfo($"[Harness] watchdog: gameTick={GameMain.gameTick}, planets={experiments.Count}");
            }
        }

        private void OnDestroy()
        {
            harmony?.UnpatchSelf();
        }
    }
}
