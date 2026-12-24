using System.IO;
using System.Reflection;
using BepInEx;
using BepInEx.Logging;
using HarmonyLib;
using Newtonsoft.Json;
using UnityEngine;

namespace EjectorHarness
{
    [BepInPlugin("dev.dspverify.ejectorharness", "Ejector Harness", "0.4.0")]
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
        private bool referenceOnly;
        private static GameData loaded;
        private static long savedTick;

        private static void RecordLoad(GameData __instance)
        {
            loaded = __instance;
            savedTick = GameMain.gameTick;
        }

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
            int captureArg = System.Array.IndexOf(args, "-dspReferenceRun");
            referenceOnly = captureArg >= 0 || System.Array.IndexOf(args, "-dspReference") >= 0;
            int runArg = referenceOnly ? captureArg : System.Array.IndexOf(args, "-dspExperiment");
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

            if (referenceOnly)
            {
                harmony.Patch(AccessTools.Method(typeof(GameData), "Import"),
                    postfix: new HarmonyMethod(typeof(Plugin), nameof(RecordLoad)));
                return;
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
                    if (referenceOnly)
                    {
                        if (!File.Exists(Path.Combine(expected, "reference.dsv")))
                            throw new System.Exception("Missing isolated test fixture");
                        DSPGame.StartGame("reference");
                        return;
                    }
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
            if (referenceOnly)
            {
                if (DSPGame.MenuDemoLoaded || !GameMain.isRunning || loaded == null ||
                    !ReferenceEquals(loaded, GameMain.data) || ReferenceEquals(loaded, lastData)) return;
                lastData = loaded;
                try { GalaxyReference.Write(loaded, savedTick, OutRoot); }
                catch (System.Exception error) { Log.LogError(error.GetType().Name); }
                if (unattendedRoot != null)
                {
                    GameSave.dontSaveToLastExit = true;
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
                Log.LogInfo($"[Harness] scenario: {scenario.clouds.Length} orbits, {scenario.bindings?.Count ?? 0} planet bindings");
                try
                {
                    var targets = scenario.allSolidPlanets
                        ? System.Array.FindAll(planet.star.planets, p => p.type != EPlanetType.Gas)
                        : new[] { planet };
                    if (scenario.bindings != null)
                    {
                        var selected = new System.Collections.Generic.List<PlanetData>();
                        foreach (var id in scenario.bindings.Keys)
                        {
                            var target = System.Array.Find(planet.star.planets, p => p.id == id);
                            if (target == null || target.type == EPlanetType.Gas)
                            {
                                string reason = target == null ? "not in this system" : "gas giant";
                                Log.LogWarning($"[Harness] skipping planet {id}: {reason}");
                            }
                            else selected.Add(target);
                        }
                        targets = selected.ToArray();
                    }
                    string root = Path.Combine(OutRoot, System.DateTime.Now.ToString("yyyyMMdd-HHmmss"));
                    if (targets.Length == 0)
                    {
                        Directory.CreateDirectory(root);
                        File.WriteAllText(Path.Combine(root, "status.json"), JsonConvert.SerializeObject(new { status = "NoTargets" }));
                        if (scenario.quitWhenDone) Application.Quit();
                        return;
                    }
                    var swarm = GameMain.data.CreateDysonSphere(planet.star.index).swarm;
                    foreach (var cloud in scenario.clouds)
                        GameApi.SetSwarmOrbit(swarm, cloud.slot, cloud.radiusM, cloud.inclinationDeg, cloud.ascendingNodeDeg);
                    swarm.CalibrateOrbitCursor();
                    foreach (var target in targets)
                    {
                        if (target.factory == null) GameMain.data.GetOrCreateFactory(target);
                        string dir = scenario.allSolidPlanets || scenario.bindings != null ? Path.Combine(root, "planet-" + target.id) : root;
                        var run = new Experiment(scenario.ForPlanet(target.id), dir);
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
