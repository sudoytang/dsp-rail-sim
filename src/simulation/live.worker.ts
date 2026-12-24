import { LiveFleet, type Replay } from "./live";

const fleet = new LiveFleet();
self.onmessage = ({ data: { config, revision, time } }: MessageEvent<Replay>) => {
  try {
    if (config) fleet.reconcile(config);
    self.postMessage({ revision, time, result: fleet.snapshot(time) });
  } catch (error) {
    self.postMessage({ revision, time, error: String(error) });
  }
};
