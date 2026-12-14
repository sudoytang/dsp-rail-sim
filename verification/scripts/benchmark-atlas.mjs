import { readFileSync } from "node:fs";
import { runnerImport } from "vite";

const { module: { scanAtlas } } = await runnerImport("./src/simulation/atlas.ts");

for (const file of ["angelstern-short/world.json", "comae-short/world.json"]) {
  const config = JSON.parse(readFileSync(new URL("../fixtures/" + file, import.meta.url), "utf8"));
  for (const body of config.bodies.filter(b => b.kind === "rocky")) {
    const scans = [false, true].map(precise => {
      const before = performance.now();
      const scan = scanAtlas({config, bodyId: body.id, slot: 0, spacing: 30, years: 1, precise});
      let step = scan.next();
      while (!step.done) step = scan.next();
      return { ms: Math.round(performance.now() - before), sites: step.value };
    });
    const [quick, full] = scans;
    const errors = quick.sites.map((s, i) => Math.abs(s.ratio - full.sites[i].ratio) * 100);
    const mean = errors.reduce((a,b) => a+b, 0) / errors.length;
    console.log(body.name, "preview/full ms", quick.ms, full.ms, "mean/max pp", mean.toFixed(3), Math.max(...errors).toFixed(3));
  }
}
