import { storageKey } from "../storage";
import { createGalaxy, materialize, planFor, scope, summarize, type Galaxy } from "../simulation/galaxy";
import { parseConfig } from "../simulation/io";
import type { CalcJob, CalcReport, SimulationConfig } from "../simulation/types";

export interface Session {
  galaxy: Galaxy;
  baseline: SimulationConfig;
  config: SimulationConfig;
  jobs: CalcJob[];
  reports: Record<string, CalcReport>;
  maps: { id: string }[];
}

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function range(prefix: string[]) {
  return IDBKeyRange.bound(prefix, [...prefix, []]);
}

export async function openLibrary() {
  const open = indexedDB.open(storageKey("dsp-rail-sim-library"), 1);
  open.onupgradeneeded = () => open.result.createObjectStore("records");
  const db = await request(open);
  db.onversionchange = () => db.close();
  return new Library(db);
}

export class Library {
  constructor(private db: IDBDatabase) {}

  private read() {
    return this.db.transaction("records").objectStore("records");
  }

  private write(fn: (records: IDBObjectStore) => void) {
    const tx = this.db.transaction("records", "readwrite");
    return new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Storage transaction cancelled."));
      try { fn(tx.objectStore("records")); }
      catch (error) { tx.abort(); reject(error); }
    });
  }

  list(): Promise<Galaxy[]> {
    return request(this.read().getAll(range(["galaxy"])));
  }

  select(galaxy: Galaxy | null) {
    return this.write(r => {
      if (galaxy) r.put(galaxy, ["galaxy", galaxy.id]);
      r.put(galaxy?.id ?? null, "last");
    });
  }

  remove(id: string) {
    return this.write(r => {
      r.delete(["galaxy", id]);
      r.delete(range(["system", id]));
      const last = r.get("last");
      last.onsuccess = () => { if (last.result === id) r.put(null, "last"); };
    });
  }

  async load(galaxy: Galaxy): Promise<Session> {
    if (galaxy.version !== 1 || !galaxy.stars.some(s => s.id === galaxy.active))
      throw new Error("Unknown workspace version or star.");
    const key = ["system", ...scope(galaxy)];
    const r = this.read();
    const [baseline, plan, jobs, reports, maps] = await Promise.all([
      request(r.get([...key, "baseline"])), request(r.get([...key, "plan"])),
      request(r.get([...key, "jobs"])), request(r.get([...key, "reports"])),
      request(r.getAll(range([...key, "map"]))),
    ]);
    if (!baseline || !Array.isArray(jobs) || !reports) throw new Error("Incomplete workspace.");
    return { galaxy, baseline, config: materialize(baseline, plan ?? {}), jobs, reports, maps };
  }

  create(galaxy: Galaxy, configs: SimulationConfig[], jobs: CalcJob[] = [],
    reports: Session["reports"] = {}, maps: Session["maps"] = [], migrate = false) {
    return this.write(r => {
      r.add(galaxy, ["galaxy", galaxy.id]);
      galaxy.stars.forEach(({ id }, i) => {
        const key = ["system", galaxy.id, id];
        if (!configs[i]) throw new Error("Missing system.");
        r.add(configs[i], [...key, "baseline"]);
        r.add(i ? [] : jobs, [...key, "jobs"]);
        r.add(i ? {} : reports, [...key, "reports"]);
        if (!i) for (const map of maps) r.add(map, [...key, "map", map.id]);
      });
      // Read our writes before committing the migration marker. Concurrent
      // migrations contend for the same unique marker and roll back as a unit.
      if (migrate) {
        const key = ["system", ...scope(galaxy)];
        const check = (req: IDBRequest, expected: unknown) => {
          req.onsuccess = () => {
            if (JSON.stringify(req.result) !== JSON.stringify(expected)) r.transaction.abort();
          };
        };
        check(r.get([...key, "baseline"]), configs[0]);
        check(r.get([...key, "jobs"]), jobs);
        check(r.get([...key, "reports"]), reports);
        for (const map of maps) check(r.get([...key, "map", map.id]), map);
        r.add(true, "migrated");
      }
      r.put(galaxy.id, "last");
    });
  }

  save(session: Session, config: SimulationConfig, jobs: CalcJob[], reports: Session["reports"]) {
    const { galaxy, baseline } = session;
    const key = ["system", ...scope(galaxy)];
    return this.write(r => {
      if (config !== session.config) {
        r.put(planFor(baseline, config), [...key, "plan"]);
        galaxy.stars = galaxy.stars.map(s => s.id === galaxy.active ? summarize(s.index, config) : s);
        r.put(galaxy, ["galaxy", galaxy.id]);
      }
      if (jobs !== session.jobs) r.put(jobs, [...key, "jobs"]);
      if (reports !== session.reports) r.put(reports, [...key, "reports"]);
    });
  }

  map(galaxy: Galaxy, id: string, value?: unknown) {
    const key = ["system", ...scope(galaxy), "map", id];
    return this.write(r => { if (value) r.put(value, key); else r.delete(key); });
  }

  async restore() {
    const last = await request(this.read().get("last"));
    if (last === null) return null;
    if (last !== undefined) return this.load(await request(this.read().get(["galaxy", last])));
    const legacy = (key: string) => localStorage.getItem(storageKey("dsp-rail-sim-" + key));
    const raw = legacy("config");
    if (raw === null) return null;
    const config = parseConfig(raw);
    const jobs = JSON.parse(legacy("calc-jobs") ?? "[]");
    const reports = JSON.parse(legacy("calc-reports") ?? "{}");
    const maps = JSON.parse(legacy("maps-v1") ?? "[]");
    if (!Array.isArray(jobs) || jobs.some(j => typeof j.id !== "string" || !Array.isArray(j.entries)) ||
      !reports || typeof reports !== "object" || Array.isArray(reports) ||
      Object.values(reports).some(r => !Array.isArray((r as CalcReport).launchers)) ||
      !Array.isArray(maps) || maps.some(m => !m.id || !m.result))
      throw new Error("Damaged calculation or map history.");
    const galaxy = createGalaxy("json", [{ index: 0, config }]);
    await this.create(galaxy, [config], jobs, reports, maps, true);
    return this.load(galaxy);
  }
}
