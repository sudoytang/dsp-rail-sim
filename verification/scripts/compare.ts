import { readFileSync } from "fs";
import { parseConfig } from "../../src/simulation/io";
import { LaunchSimulation } from "../../src/simulation/launchSimulation";
import { cloudBySlot, orbitCandidate } from "../../src/simulation/visibility";
import { launcherState, systemState } from "../../src/simulation/astronomy";
// usage: node compare.cjs <sim-config.json> <timeline.csv> <setupTick>
const raw = readFileSync(process.argv[2], "utf8");
const config: any = process.env.SKIP_VALIDATE ? JSON.parse(raw) : parseConfig(raw);
const setupTick = Number(process.argv[4]);
function searchOptions() {
  const mode = process.env.SEARCH_MODE;
  if (!mode) return undefined;
  const m = mode.match(/^([\d.]+)x(\d+)$/);
  return m ? { tickSeconds: Number(m[1]), searchesPerTick: Number(m[2]) } : undefined;
}
const opts = searchOptions();
if (opts) console.log(`search mode: tick=${opts.tickSeconds}s searches/tick=${opts.searchesPerTick}`);
const sim = new LaunchSimulation(config, 0, undefined, opts);

const rows = readFileSync(process.argv[3], "utf8").trim().split("\n").slice(1);
interface Acc {
  name: string;
  total: number;
  match: number;
  simOk: number;
  gameOk: number;
  elevDevSum: number;
  elevDevCount: number;
  reasonWhenGameOk: Record<string, number>;
  reasonWhenSimOk: Record<string, number>;
}
const accs = new Map<string, Acc>();
for (const l of config.launchers) {
  accs.set(l.id, { name: l.name, total: 0, match: 0, simOk: 0, gameOk: 0, elevDevSum: 0, elevDevCount: 0, reasonWhenGameOk: {}, reasonWhenSimOk: {} });
}

let lastPct = -1;
for (const line of rows) {
  const [tick, ejector, , runtime, , state, , , , , aimSin] = line.split(",");
  const t = (Number(tick) - setupTick) / 60;
  const launcherId = `launcher-${ejector}`;
  const acc = accs.get(launcherId);
  if (!acc || t < 0) continue;
  const vis = sim.visibilityFor(launcherId, t);
  const gameOk = runtime !== "0" && state === "OK";
  acc.total++;
  if (vis.available === gameOk) acc.match++;
  else {
    const key = gameOk ? `gameOK/sim:${vis.reason}` : `simOK/game:${state}`;
    acc.reasonWhenGameOk[key] = (acc.reasonWhenGameOk[key] ?? 0) + 1;
  }
  if (vis.available) acc.simOk++;
  if (gameOk) acc.gameOk++;
  if (vis.candidate?.elevationDeg != null && aimSin !== undefined && aimSin !== "" && Math.abs(Number(aimSin)) <= 1) {
    const g = (Math.asin(Math.max(-1, Math.min(1, Number(aimSin)))) * 180) / Math.PI;
    acc.elevDevSum += Math.abs(vis.candidate.elevationDeg - g);
    acc.elevDevCount++;
  }
}
void lastPct;

console.log("launcher        | samples | match% | simOK% | gameOK% | meanΔelev | main mismatches");
for (const [id, a] of accs) {
  const mism = Object.entries({ ...a.reasonWhenGameOk })
    .sort((x, y) => y[1] - x[1]).slice(0, 4)
    .map(([k, v]) => `${k}:${v}`).join(" ");
  const dev = a.elevDevCount > 0 ? (a.elevDevSum / a.elevDevCount).toFixed(3) : "  n/a";
  console.log(
    `${a.name.padEnd(15)} | ${String(a.total).padStart(7)} | ${(100 * a.match / a.total).toFixed(2).padStart(6)} | ` +
    `${(100 * a.simOk / a.total).toFixed(2).padStart(6)} | ${(100 * a.gameOk / a.total).toFixed(6).padStart(7)} | ${dev.padStart(9)} | ${mism}`,
  );
}
if (process.env.DUMP_BUCKETS) {
  for (const [id, a] of accs) {
    console.log(`BUCKETS ${id} ${JSON.stringify({ ...a.reasonWhenGameOk, ...a.reasonWhenSimOk })}`);
  }
}
const all = [...accs.values()];
const tot = all.reduce((s, a) => s + a.total, 0);
const match = all.reduce((s, a) => s + a.match, 0);
console.log(`\nTOTAL match: ${(100 * match / tot).toFixed(3)}%  (${match}/${tot})`);

// Debug: dump sim geometry detail for one launcher every N samples.
const debugId = process.env.DEBUG_LAUNCHER;
if (debugId) {
  const launcher = config.launchers.find((l) => l.id === debugId || l.name.includes(debugId));
  if (launcher) {
    console.log(`\nDEBUG ${launcher.id} (every 15th sample):`);
    console.log("t_s   candElev  candAvail blockedBy          gameElev gameState  gameOK");
    let i = 0;
    const fresh = new LaunchSimulation(config, 0, undefined, opts);
    const target = cloudBySlot(config, launcher.targetOrbitSlot);
    for (const line of rows) {
      const [tick, ejector, , runtime, , state, , , , , aimSin] = line.split(",");
      if (`launcher-${ejector}` !== launcher.id) continue;
      const t = (Number(tick) - setupTick) / 60;
      if (t < 0) continue;
      if (i++ % 15 !== 0) continue;
      fresh.visibilityFor(launcher.id, t); // advance state machine
      const cand = target ? orbitCandidate(config, systemState(config, t), launcher, target) : null;
      const gameOk = runtime !== "0" && state === "OK";
      const elev = cand?.elevationDeg?.toFixed(2).padStart(6) ?? "  null";
      const gElev = aimSin ? (Math.asin(Math.max(-1, Math.min(1, Number(aimSin)))) * 180 / Math.PI).toFixed(2).padStart(6) : "   n/a";
      const blocked = (cand?.blockedBy ?? []).join("+").padEnd(18);
      console.log(`${t.toFixed(1).padStart(5)} ${elev}  ${String(cand?.available).padStart(5)}    ${blocked} ${gElev} ${state.padEnd(10)} ${gameOk}`);
    }
  }
}

if (process.env.DEBUG_UP) {
  const launcher = config.launchers.find((l) => l.id === process.env.DEBUG_UP);
  if (launcher) {
    console.log(`\nUP ${launcher.id} (${launcher.latitudeDeg}, ${launcher.longitudeDeg}):`);
    for (const t of [0, 25, 50, 75, 100, 150, 200, 250]) {
      const ls = launcherState(launcher, systemState(config, t));
      console.log(`t=${String(t).padStart(4)}  up=(${ls.up.x.toFixed(4)}, ${ls.up.y.toFixed(4)}, ${ls.up.z.toFixed(4)})`);
    }
  }
}

if (process.env.DUMP_SERIES) {
  const byLauncher = new Map<string, string[]>();
  const fresh = new LaunchSimulation(config, 0, undefined, opts);
  for (const line of rows) {
    const [tick, ejector, , runtime, , state, , , , , aimSin] = line.split(",");
    const t = (Number(tick) - setupTick) / 60;
    if (t < 0) continue;
    const launcherId = `launcher-${ejector}`;
    const vis = fresh.visibilityFor(launcherId, t);
    const gameOk = runtime !== "0" && state === "OK";
    const simElev = vis.candidate?.elevationDeg;
    const gElev = aimSin && Math.abs(Number(aimSin)) <= 1 ? Math.asin(Number(aimSin)) * 180 / Math.PI : NaN;
    const arr = byLauncher.get(launcherId) ?? [];
    arr.push(`${t.toFixed(2)},${vis.available ? 1 : 0},${gameOk ? 1 : 0},${simElev ?? ""},${Number.isFinite(gElev) ? gElev.toFixed(3) : ""},${vis.reason}`);
    byLauncher.set(launcherId, arr);
  }
  for (const [id, arr] of byLauncher) {
    require("fs").writeFileSync(`data/series-${id}.csv`, "t,simOk,gameOk,simElev,gameElev,reason\n" + arr.join("\n"));
  }
}
