import { expect, it } from "vitest";
import { scanAtlas, stellarYear } from "./atlas";
import { createDefaultConfig } from "./config";
import { scanCalcJob } from "./windows";

function finish<T>(scan: Generator<number,T>) {
  let step = scan.next();
  while (!step.done) step = scan.next();
  return step.value;
}

it("uses the parent year for a moon and rejects non-solid targets", () => {
  const config = createDefaultConfig();
  expect(stellarYear(config,"moon-1")).toBe(7200);
  expect(() => stellarYear(config,"giant-1")).toThrow();
});

it.each([0,1])("matches CALC for orbit policy %i over fractional years", slot => {
  const config = createDefaultConfig();
  config.bodies[0].orbit.periodSeconds = 3.43;
  config.epochTick = 61;
  const bodyId = "planet-1";
  const sites = finish(scanAtlas({config,bodyId,slot,years:2,spacing:30,frequency:60}));
  expect(sites).toHaveLength(62);
  for (const site of sites) {
    const launcher = { ...config.launchers[0], latitudeDeg:site.lat, longitudeDeg:site.lon,
      autoOrbit:slot===0, targetOrbitSlot:slot };
    const ratio = (startSeconds:number,endSeconds:number) => finish(scanCalcJob({...config,launchers:[launcher]},
      {id:"job",name:"job",startSeconds,endSeconds,entries:[{launcherId:launcher.id}]})).aggregateRatio;
    expect(site.ratio).toBeCloseTo(ratio(0,6.86),9);
    expect(site.drift).toBeCloseTo(Math.abs(ratio(0,3.43)-ratio(3.43,6.86)),9);
  }
});

it.each([1, 4] as const)("runs a preview at %i Hz", frequency => {
  const config = createDefaultConfig();
  config.epochTick = 60;
  config.bodies[0].orbit.periodSeconds = 20;
  const sites = finish(scanAtlas({ config, bodyId: "planet-1", slot: 1, years: 1, spacing: 30, frequency }));
  expect(sites.some(site => site.ratio > 0)).toBe(true);
  for (const site of sites) {
    const ticks = site.ratio * 20 * frequency;
    expect(ticks).toBeCloseTo(Math.round(ticks), 9);
  }
});

it.each([[5, 2522], [2, 16022], [1, 64442]])("scans the entire %i° grid with unique poles", (spacing, count) => {
  const config = createDefaultConfig();
  config.epochTick = 60;
  config.bodies[0].orbit.periodSeconds = 3;
  const sites = finish(scanAtlas({ config, bodyId: "planet-1", slot: 0, years: 1, spacing, frequency: 1 }));
  expect(sites).toHaveLength(count);
  expect(sites.filter(s => Math.abs(s.lat) === 90)).toHaveLength(2);
  expect(sites[Math.floor(count / 2)]).toMatchObject({ lat: 0, lon: 0 });
  expect(sites.slice(-512).every(s => Number.isFinite(s.ratio))).toBe(true);
});
