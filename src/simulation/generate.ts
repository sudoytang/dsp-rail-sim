import { METERS_PER_AU } from "./constants";
import { materialize } from "./galaxy";
import type { SimulationConfig } from "./types";

export interface SeedRequest {
  seed: number;
  starCount: number;
  algorithm: number;
  epochTick: number;
}

interface CatalogStar {
  index: number;
  name: string;
  radius: number;
  luminosity: number;
  position: [number, number, number];
  planets: {
    index: number; parent: number | null; giant: boolean; radius: number;
    distance: number; period: number; inclination: number; node: number;
    phase: number; spin: number; tilt: number; rotation: number;
  }[];
}

const roman = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

export function validateSeed({ seed, starCount, algorithm, epochTick }: SeedRequest) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 99999999) throw new Error("Seed must be 0–99999999.");
  if (!Number.isInteger(starCount) || starCount < 32 || starCount > 64) throw new Error("Choose 32–64 stars.");
  if (!Number.isSafeInteger(epochTick) || epochTick < 0) throw new Error("Invalid epoch tick.");
  if (algorithm !== 20200403) throw new Error("Unknown generator version.");
}

export async function generate(request: SeedRequest, bytes: ArrayBuffer) {
  validateSeed(request);
  const { seed, starCount, epochTick } = request;
  const { instance } = await WebAssembly.instantiate(bytes);
  const wasm = instance.exports as { memory: WebAssembly.Memory; generate(seed: number, count: number): bigint };
  const output = wasm.generate(seed, starCount);
  const data = new Uint8Array(wasm.memory.buffer, Number(output & 0xffffffffn), Number(output >> 32n));
  const stars: CatalogStar[] = JSON.parse(new TextDecoder().decode(data));
  if (stars.length !== starCount) throw new Error("Incomplete galaxy.");
  return stars.map(({ index, name, radius, luminosity, position, planets }) => {
    const id = index + 1;
    const bodyId = (i: number) => "body-" + (id * 100 + i + 1);
    const config: SimulationConfig = {
      version: 3, epochTick, star: { id: "star", kind: "star", name, radiusScale: radius },
      launchers: [], clouds: [],
      bodies: planets.map(p => ({
        id: bodyId(p.index), kind: p.giant ? "giant" : "rocky",
        name: name + " " + (roman[p.index] ?? p.index + 1),
        parentId: p.parent === null ? null : bodyId(p.parent),
        surfaceRadiusM: p.radius, axialTiltDeg: p.tilt,
        rotationPeriodSeconds: Math.abs(p.spin), retrogradeRotation: p.spin < 0, rotationPhaseDeg: p.rotation,
        orbit: { radiusM: p.distance * METERS_PER_AU, periodSeconds: p.period,
          inclinationDeg: p.inclination, ascendingNodeDeg: p.node, initialPhaseDeg: p.phase },
      })),
    };
    return { index, id, luminosity, positionLy: position, config: materialize(config, {}) };
  });
}
