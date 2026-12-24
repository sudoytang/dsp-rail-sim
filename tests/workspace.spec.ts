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
