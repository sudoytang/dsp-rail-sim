import { expect, it } from "vitest";
import { storageKey } from "./storage";

it("keeps production data and PR workspaces separate", () => {
  const key = "dsp-rail-sim-config";
  expect(storageKey(key, "/dsp-rail-sim/")).toBe(key);
  expect(storageKey(key, "/dsp-rail-sim/pr/25/")).toBe("pr-25:" + key);
  expect(storageKey(key, "/dsp-rail-sim/pr/26/")).not.toBe(storageKey(key, "/dsp-rail-sim/pr/25/"));
});
