import { expect, test } from "@playwright/test";
import { createBlankConfig } from "../src/simulation/config";

test("blank, cancel, clock reset, return and recover independently", async ({ page }) => {
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(button("Create empty")).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
  await button("Create empty").click();
  await expect(button("Play simulation")).toBeVisible();
  await page.reload();
  await expect(page.locator(".tree-row")).toHaveCount(1);
  await button("Reset simulation time").click();
  await button("Reset").click();
  await button("Cancel").click();
  await expect(button("Alpha STAR")).toBeVisible();
  await button("Reset").click();
  await button("Continue").click();
  await expect(button("Explore demo")).toBeVisible();
  await page.reload();
  await button("Explore demo").click();
  await button("Demo · Reset").click();
  await button("Continue").click();
  await page.getByText(/Alpha · manual/).click();
  await expect(page.locator(".tree-row")).toHaveCount(1);
});

test("damaged legacy storage and failed JSON import leave source intact", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dsp-rail-sim-config", "bad"));
  await page.goto("/");
  await expect(page.getByRole("alert")).toBeVisible();
  await page.locator("input[type=file]").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.getByRole("alert")).toContainText("supported simulator");
  await expect(page.locator("canvas")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("dsp-rail-sim-config"))).toBe("bad");
});

test("migrates once and preserves the old data", async ({ page }) => {
  await page.addInitScript(config => localStorage.setItem("dsp-rail-sim-config", JSON.stringify(config)), createBlankConfig());
  await page.goto("/");
  await expect(page.locator(".tree-row")).toHaveCount(1);
  await page.reload();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page.getByText("Continue").click();
  await expect(page.locator(".saved-galaxy")).toHaveCount(1);
});

test("browse 64 stars with repeated local IDs and reopen the active plan", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto("/");
  await expect(page.getByText("Create empty")).toBeVisible();
  await page.locator("input[type=file]").setInputFiles(Array.from({ length: 64 }, (_, i) => {
    const config = createBlankConfig();
    config.star.name = "Sun " + i;
    return { name: i + ".json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(config)) };
  }));
  await page.getByText("\u2190 Galaxy").click();
  await expect(page.locator(".star-list button")).toHaveCount(64);
  await page.getByLabel("Find star").fill("system-63");
  await page.locator(".star-list button").click();
  await expect(page.locator(".tree-row")).toContainText("Sun 63");
  await page.reload();
  await expect(page.locator(".tree-row")).toContainText("Sun 63");
});

test("seed preview is cancellable and repeated seeds keep separate plans", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  for (const choice of ["Cancel", "Create galaxy", "Create galaxy"]) {
    await button("Generate from seed").click();
    await page.getByLabel("Galaxy seed").fill("12345678");
    await button("Preview").click();
    await expect(page.getByLabel("Starting system").locator("option")).toHaveCount(64);
    await button(choice).click();
    if (choice === "Cancel") {
      await expect(page.locator(".saved-galaxy")).toHaveCount(0);
      continue;
    }
    await expect(page.locator(".tree-row").first()).toContainText("AngelStern");
    await expect(page.locator(".cloud-tile:not([disabled])")).toHaveCount(0);
    await button("Reset").click();
    await button("Continue").click();
  }
  await expect(page.locator(".saved-galaxy")).toHaveCount(2);
});

for (const giant of [false, true]) {
  test("guide from a blank star to launch on " + (giant ? "a satellite" : "a planet"), async ({ page }) => {
    if (giant) await page.setViewportSize({ width: 390, height: 820 });
    await page.goto("/");
    await page.getByText("Create empty").click();
    const guide = page.locator(".launch-guide");
    const dialog = page.getByRole("dialog");
    const apply = () => dialog.getByText("Apply", { exact: true }).click();
    await guide.getByText("Add a planet").click();
    if (giant) await dialog.getByLabel("Object type").selectOption("giant");
    await apply();
    if (giant) {
      await guide.getByText("Add a rocky satellite").click();
      await apply();
    }
    await guide.getByText("Add a swarm orbit").click();
    await apply();
    await guide.getByText("Add Ejector").click();
    await dialog.getByLabel("Auto Orbit").check();
    await apply();
    await guide.getByText("Start simulation").click();
    await expect(page.getByLabel("Pause simulation")).toBeVisible();
    await page.reload();
    await expect(page.locator(".launcher-row")).toHaveCount(1);
  });
}

test("a quota error aborts migration and a retry restores the original", async ({ page }) => {
  await page.addInitScript(config => {
    if (sessionStorage.getItem("retry")) return;
    sessionStorage.setItem("retry", "1");
    localStorage.setItem("dsp-rail-sim-config", JSON.stringify(config));
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function(value, key) {
      if (key === "migrated") throw new DOMException("No space", "QuotaExceededError");
      return add.call(this, value, key);
    };
  }, createBlankConfig());
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("QuotaExceededError");
  await page.getByText("Retry", { exact: true }).click();
  await expect(page.locator(".tree-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page.getByText("Continue").click();
  await expect(page.locator(".saved-galaxy")).toHaveCount(1);
});
