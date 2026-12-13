import { expect, it } from "vitest";
import { retainRun, runMetrics } from "./reports";
import type { CalcReport } from "./types";

const report: CalcReport = {
  jobId: "run", startSeconds: 10, endSeconds: 70, aggregateRatio: .5, systemCoverageRatio: .5,
  tickSeconds: 1 / 60, availableMachineSeconds: 30,
  coverageWindows: [{ startSeconds: 12, endSeconds: 25 }, { startSeconds: 50, endSeconds: 67 }],
  launchers: [{ launcherId: "one", availableSeconds: 30, availableRatio: .5, shots: 8, windows: [], orbitUsageSeconds: {} }],
};

it("keeps a bounded flat history without modifying prior results", () => {
  let current = report;
  for (let i = 0; i < 10; i++) current = retainRun(report, current, i);
  expect(current.history?.map(h => h.completedAt)).toEqual([8,7,6]);
  expect(current.history?.every(h => h.history === undefined)).toBe(true);
  expect(report.history).toBeUndefined();
});

it("counts coverage gaps including end points and distinguishes absent shot telemetry", () => {
  expect(runMetrics(report)).toEqual({ shots: 8, rate: 8, duration: 60, idle: 25 });
  expect(runMetrics({ ...report, coverageWindows: [] }).idle).toBe(60);
  expect(runMetrics({ ...report, launchers: [{ ...report.launchers[0], shots: undefined }] }).rate).toBeNull();
});
