import type { CalcReport } from "./types";

export function retainRun(next: CalcReport, previous: CalcReport | undefined, now: number): CalcReport {
  const history = previous
    ? [previous, ...(previous.history ?? [])].slice(0, 3).map(run => ({ ...run, history: undefined }))
    : [];
  return { ...next, completedAt: now, history };
}

export function runMetrics(report: CalcReport) {
  let cursor = report.startSeconds;
  let idle = 0;
  for (const window of report.coverageWindows) {
    idle = Math.max(idle, window.startSeconds - cursor);
    cursor = window.endSeconds;
  }
  idle = Math.max(idle, report.endSeconds - cursor);
  const shots = report.launchers.every(l => l.shots !== undefined)
    ? report.launchers.reduce((sum, launcher) => sum + launcher.shots!, 0)
    : null;
  const duration = report.endSeconds - report.startSeconds;
  return { idle, shots, duration, rate: shots === null ? null : shots * 60 / duration };
}
