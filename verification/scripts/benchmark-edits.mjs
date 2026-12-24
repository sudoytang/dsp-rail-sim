// Run from the repository root. Arguments are Vite roots with a built dist/.
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { chromium } from "@playwright/test";
const browser = await chromium.launch({ channel: "chromium", args: ["--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader"] });
try {
  for (const root of process.argv.slice(2)) {
    const server = await preview({ root, preview: { host: "127.0.0.1", port: 4251, strictPort: true } });
    try {
      for (const machines of [1, 18]) {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
        try {
          await page.addInitScript(() => {
            const stats = window.metrics = { created: 0, deleted: 0, longest: 0, frame: 0, posts: 0 };
            for (const [method, key] of [["createBuffer", "created"], ["deleteBuffer", "deleted"]]) {
              const proto = WebGL2RenderingContext.prototype;
              const original = proto[method];
              proto[method] = function(...args) { stats[key]++; return original.apply(this, args); };
            }
            const send = Worker.prototype.postMessage;
            Worker.prototype.postMessage = function(...args) { stats.posts++; return send.apply(this, args); };
            new PerformanceObserver(list => {
              for (const e of list.getEntries()) stats.longest = Math.max(stats.longest, e.duration);
            }).observe({ entryTypes: ["longtask"] });
            let last;
            requestAnimationFrame(function tick(t) {
              if (last) stats.frame = Math.max(stats.frame, Math.round(t-last));
              last = t;
              requestAnimationFrame(tick);
            });
          });
          if (machines === 18) {
            const config = readFileSync(new URL("../fixtures/angelstern-orbit/world.json", import.meta.url), "utf8");
            await page.addInitScript(value => localStorage.setItem("dsp-rail-sim-config", value), config);
          }
          await page.goto(server.resolvedUrls.local[0]);
          await page.locator(".welcome, .app-shell").first().waitFor();
          if (await page.locator(".welcome").count()) await page.getByText("Explore demo").click();
          if (machines === 18) await page.locator(".ejector-group-toggle").first().click();
          const edit = () => page.locator(".planet-info").getByText("Edit", { exact: true }).click();
          for (const seconds of [0, 3600]) {
            const seek = page.getByPlaceholder("Seconds");
            await seek.fill(String(seconds));
            await seek.press("Enter");
            await page.waitForTimeout(1600);
            await page.getByText("CALCULATING AVAILABILITY").waitFor({ state: "hidden" });
            for (const action of ["color", "auto"]) {
              await page.locator(action === "color" ? ".cloud-tile:not(:disabled)" : ".launcher-row").first().click();
              await edit();
              await page.waitForTimeout(300);
              await page.evaluate(() => { for (const k of Object.keys(window.metrics)) window.metrics[k] = 0; });
              if (action === "color") await page.locator(".color-input").fill(seconds ? "#888888" : "#ffaa00");
              else await page.getByLabel("Auto Orbit", { exact: true }).click();
              await page.waitForTimeout(1300);
              console.log(root, machines, seconds, action, await page.evaluate(() => JSON.stringify(window.metrics)));
            }
          }
        } finally {
          await page.close();
        }
      }
    } finally {
      await server.close();
    }
  }
} finally { await browser.close(); }
