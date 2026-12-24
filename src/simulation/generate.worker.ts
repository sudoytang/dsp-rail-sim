import catalog from "./catalog.wasm?url";
import { generate, validateSeed, type SeedRequest } from "./generate";

self.onmessage = async ({ data }: MessageEvent<SeedRequest>) => {
  try {
    validateSeed(data);
    const response = await fetch(catalog);
    if (!response.ok) throw new Error("Could not load the generator.");
    self.postMessage({ systems: await generate(data, await response.arrayBuffer()) });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
