import type { Session } from "./library";
import { create } from "zustand";
import { retainRun } from "../simulation/reports";
import { createBlankConfig } from "../simulation/config";

import type {
  BodyParameters,
  CalcJob,
  CalcReport,
  DysonCloudOrbit,
  LauncherParameters,
  SimulationConfig,
  VisibilityState,
} from "../simulation/types";

export type Selection =
  | { type: "star"; id: "star" }
  | { type: "body" | "cloud" | "launcher"; id: string };

export type CalcRunStatus = "queued" | "running" | "completed" | "failed" | "cancelled" | "outdated";

export interface CalcRunState {
  status: CalcRunStatus;
  progress: number;
  error?: string;
}

interface AppState {
  config: SimulationConfig;
  selection: Selection;
  currentTimeSeconds: number;
  playing: boolean;
  playbackSpeed: number;
  visibilities: Record<string, VisibilityState>;
  calcJobs: CalcJob[];
  calcRuns: Record<string, CalcRunState>;
  reports: Record<string, CalcReport>;
  error: string | null;
  setSelection: (selection: Selection) => void;
  setCurrentTime: (time: number) => void;
  setPlaying: (playing: boolean) => void;
  setPlaybackSpeed: (speed: number) => void;
  setVisibilities: (visibilities: Record<string, VisibilityState>) => void;
  setReport: (jobId: string, report: CalcReport) => void;
  setCalcRun: (jobId: string, state: CalcRunState) => void;
  queueCalcJob: (jobId: string) => void;
  setError: (error: string | null) => void;
  replaceConfig: (config: SimulationConfig) => void;
  updateConfig: (recipe: (config: SimulationConfig) => void) => void;
  addBody: (body: BodyParameters) => void;
  addCloud: (cloud: DysonCloudOrbit) => void;
  addLauncher: (launcher: LauncherParameters) => void;
  addCalcJob: (job: CalcJob) => void;
  deleteCalcJob: (id: string) => void;
  deleteSelected: () => void;
}

import { physics } from "../simulation/dependencies";
export { physics };

function matches(report: CalcReport | undefined, config: SimulationConfig, job: CalcJob) {
  const ids = job.entries.map(e => e.launcherId);
  return ids.length && report?.world && report.engineVersion === "dsp-1" &&
    report.launchers.length === ids.length && ids.every(id => report.launchers.some(l => l.launcherId === id)) &&
    physics(report.world, ids) === physics(config, ids);
}

export function hydrate({ config, jobs, reports, galaxy }: Session) {
  const first = config.launchers[0];
  useAppStore.setState({
    config, calcJobs: jobs, reports, visibilities: {}, currentTimeSeconds: 0, playbackSpeed: 30,
    playing: galaxy.source === "demo", error: null,
    selection: first ? { type: "launcher", id: first.id } : { type: "star", id: "star" },
    calcRuns: Object.fromEntries(jobs.map(job => [job.id, matches(reports[job.id], config, job)
      ? { status: "completed", progress: 1 } : { status: "outdated", progress: 0 }])),
  });
}

export const useAppStore = create<AppState>((set, get) => ({
  config: createBlankConfig(),
  selection: { type: "star", id: "star" },
  currentTimeSeconds: 0,
  playing: false,
  playbackSpeed: 30,
  visibilities: {},
  calcJobs: [],
  calcRuns: {},
  reports: {},
  error: null,
  setSelection: (selection) => set({ selection }),
  setCurrentTime: (currentTimeSeconds) => set({ currentTimeSeconds }),
  setPlaying: (playing) => set({ playing }),
  setPlaybackSpeed: (playbackSpeed) => set({ playbackSpeed }),
  setVisibilities: (visibilities) => set({ visibilities }),
  setReport: (jobId, report) => set((state) => ({
    reports: { ...state.reports, [jobId]: retainRun(report, state.reports[jobId], Date.now()) },
  })),
  setCalcRun: (jobId, run) => set((state) => ({ calcRuns: { ...state.calcRuns, [jobId]: run } })),
  queueCalcJob: (jobId) => {
    set((state) => ({
      calcRuns: { ...state.calcRuns, [jobId]: { status: "queued", progress: 0 } },
    }));
  },
  setError: (error) => set({ error }),
  replaceConfig: (config) => {
    const calcJobs = sanitizeCalcJobs(get().calcJobs, config);
    set({
      config,
      selection: config.launchers[0] ? { type: "launcher", id: config.launchers[0].id } : { type: "star", id: "star" },
      calcJobs,
      calcRuns: markRunsOutdated(filterRuns(get().calcRuns, calcJobs)),
      visibilities: {},
      error: null,
      currentTimeSeconds: 0,
    });
  },
  updateConfig: (recipe) => {
    const config = structuredClone(get().config);
    recipe(config);
    const previous = get();
    if (JSON.stringify(config) === JSON.stringify(previous.config)) return;
    if (physics(config) === physics(previous.config)) return set({ config });
    const calcRuns = { ...previous.calcRuns };
    for (const job of previous.calcJobs) {
      const ids = job.entries.map(e => e.launcherId);
      if (physics(config, ids) !== physics(previous.config, ids)) {
        calcRuns[job.id] = matches(previous.reports[job.id], config, job)
          ? { status: "completed", progress: 1 } : { status: "outdated", progress: 0 };
      }
    }
    const visibilities = Object.fromEntries(Object.entries(previous.visibilities)
      .filter(([id]) => physics(config, [id]) === physics(previous.config, [id])));
    set({ config, calcRuns, visibilities, error: null });
  },
  addBody: (body) => {
    get().updateConfig((config) => { config.bodies.push(body); });
    set({ selection: { type: "body", id: body.id } });
  },
  addCloud: (cloud) => {
    get().updateConfig((config) => { config.clouds.push(cloud); });
    set({ selection: { type: "cloud", id: cloud.id } });
  },
  addLauncher: (launcher) => {
    get().updateConfig((config) => { config.launchers.push(launcher); });
    set({ selection: { type: "launcher", id: launcher.id } });
  },
  addCalcJob: (job) => set((state) => ({
    calcJobs: [...state.calcJobs, job],
    calcRuns: { ...state.calcRuns, [job.id]: { status: "queued", progress: 0 } },
  })),
  deleteCalcJob: (id) => {
    const reports = { ...get().reports };
    const calcRuns = { ...get().calcRuns };
    delete reports[id];
    delete calcRuns[id];
    set((state) => ({ calcJobs: state.calcJobs.filter((job) => job.id !== id), reports, calcRuns }));
  },
  deleteSelected: () => {
    const { selection } = get();
    if (selection.type === "star") return;
    get().updateConfig((draft) => {
      if (selection.type === "body") {
        const removed = new Set([selection.id]);
        for (const body of draft.bodies) if (body.parentId === selection.id) removed.add(body.id);
        draft.bodies = draft.bodies.filter((body) => !removed.has(body.id));
        draft.launchers = draft.launchers.filter((launcher) => !removed.has(launcher.bodyId));
      } else if (selection.type === "cloud") {
        const removedSlot = draft.clouds.find((cloud) => cloud.id === selection.id)?.slot;
        draft.clouds = draft.clouds.filter((cloud) => cloud.id !== selection.id);
        if (removedSlot !== undefined) {
          for (const launcher of draft.launchers) {
            if (launcher.targetOrbitSlot === removedSlot) launcher.targetOrbitSlot = 0;
          }
        }
      } else {
        draft.launchers = draft.launchers.filter((launcher) => launcher.id !== selection.id);
      }
    });
    const calcJobs = sanitizeCalcJobs(get().calcJobs, get().config);
    set({ selection: { type: "star", id: "star" }, calcJobs, calcRuns: filterRuns(get().calcRuns, calcJobs) });
  },
}));

function filterRuns(runs: Record<string, CalcRunState>, jobs: CalcJob[]): Record<string, CalcRunState> {
  const ids = new Set(jobs.map((job) => job.id));
  return Object.fromEntries(Object.entries(runs).filter(([id]) => ids.has(id)));
}

function markRunsOutdated(runs: Record<string, CalcRunState>): Record<string, CalcRunState> {
  return Object.fromEntries(Object.keys(runs).map((id) => [id, { status: "outdated" as const, progress: 0 }]));
}

function sanitizeCalcJobs(jobs: CalcJob[], config: SimulationConfig): CalcJob[] {
  const launcherIds = new Set(config.launchers.map((launcher) => launcher.id));
  return jobs.map((job) => ({
    ...job,
    entries: job.entries.filter((entry) => launcherIds.has(entry.launcherId)),
  }));
}
