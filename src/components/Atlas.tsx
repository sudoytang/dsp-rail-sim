import { useEffect, useState } from "react";
import { stellarYear, type AtlasMessage, type AtlasRequest, type Site } from "../simulation/atlas";
import { storageKey } from "../storage";
import { physics, useAppStore } from "../state/store";
import { Modal } from "./Modal";
import "./atlas.css";

const palette = ["#15203f","#29376d","#2b5498","#227ab0","#129da9","#36c5a5","#92db8d","#d9e888","#ffe994"];
const percent = (value: number) => (value * 100).toFixed(1) + "%";
const degree = (value: number, axis: string) => Math.abs(value) + "°" + (value ? axis[value > 0 ? 0 : 1] : "");

function Surface({ sites, spacing, place }: { sites: Site[]; spacing: number; place: (point: Site) => void }) {
  const best = sites.reduce((a,b) => a.ratio >= b.ratio ? a : b);
  const [point, setPoint] = useState(best);
  const [absolute, setAbsolute] = useState(false);
  const worst = Math.min(...sites.map(site => site.ratio));
  const fixed = absolute || best.ratio - worst < 0.001;
  const low = fixed ? 0 : worst;
  const high = fixed ? 1 : best.ratio;
  const latitude = sites.filter(site => site.lat === point.lat);
  const latitudeMean = latitude.reduce((sum, site) => sum + site.ratio, 0) / latitude.length;
  const drift = Math.max(...sites.map(site => site.drift));
  const columns = 360 / spacing;
  return <>
    <div className="atlas-plot">
      <div className="atlas-y">{["90°N","60°N","30°N","0°","30°S","60°S","90°S"].map((s,i) => <span key={s} style={{top: ((i*30+spacing/2)/(180+spacing))*100+"%"}}>{s}</span>)}</div>
      <div className="atlas-grid" style={{ gridTemplateColumns: "repeat(" + columns + ",1fr)", gridAutoRows: "1fr" }}>
        {sites.map((site,i) => {
          const color = Math.max(0, Math.min(1, (site.ratio - low) / (high - low))) * (palette.length - 1);
          const label = degree(site.lat,"NS") + " " + degree(site.lon,"EW") + " · " + percent(site.ratio);
          return <button key={i} title={label} aria-label={label} aria-pressed={point === site}
            onFocus={() => setPoint(site)} onClick={() => setPoint(site)}
            style={{ gridColumn: Math.abs(site.lat) === 90 ? "1/-1" : undefined,
              background: "color-mix(in srgb," + palette[Math.floor(color)] + "," + palette[Math.ceil(color)] + " " + (color % 1 * 100) + "%)" }}>
            {site === best ? "★" : ""}
          </button>;
        })}
      </div>
      <div className="atlas-x">{[-180,-90,0,90].map(deg => <span key={deg} style={{left: ((deg+180+spacing/2)/360)*100+"%"}}>{degree(deg,"EW")}</span>)}</div>
    </div>
    <div className="atlas-key">
      <label><input type="checkbox" checked={absolute} onChange={e => setAbsolute(e.target.checked)} /> Fixed 0–100% scale</label>
      {percent(low)} <i style={{background: "linear-gradient(to right," + palette.join(",") + ")"}}/> {percent(high)}
    </div>
    <div className="atlas-stats">
      <div>Selected · {degree(point.lat,"NS")} {degree(point.lon,"EW")}<strong>{percent(point.ratio)}</strong></div>
      <div>★ Best sampled site<strong>{percent(best.ratio)}</strong></div>
      <div>Max half-to-half change<strong>{(drift * 100).toFixed(1)} pp</strong></div>
    </div>
    <p>Mean at {degree(point.lat,"NS")} across {latitude.length} {latitude.length === 1 ? "site" : "longitudes"} · <b>{percent(latitudeMean)}</b></p>
    <button className="button secondary atlas-place" onClick={() => place(point)}>Place ejector at selected site</button>
    <p>{sites.length} sites · Each models machine 1. Added machines may have different search timing. Extend the window if the two halves differ substantially.</p>
  </>;
}

type Settings = Omit<AtlasRequest, "config">;
type MapRun = Settings & { id: string; name: string; basis: string; result: AtlasMessage };
const mapsKey = storageKey("dsp-rail-sim-maps-v1");

function loadMaps(): MapRun[] {
  try {
    const saved = JSON.parse(localStorage.getItem(mapsKey) ?? "[]");
    return saved.filter((run: MapRun) => "sites" in run.result && Array.isArray(run.result.sites) && run.result.sites.length)
      .map(({ precise, ...run }: MapRun & { precise?: boolean }) => ({
        ...run, frequency: run.frequency ?? (precise ? 60 : 4),
      }));
  } catch { return []; }
}

export function AtlasRuns({ open, setOpen, showCalc }: {
  open: boolean;
  setOpen: (open: boolean) => void;
  showCalc: () => void;
}) {
  const config = useAppStore(s => s.config);
  // A scan substitutes its own sampling grid for all installed ejectors.
  const basis = physics({ ...config, launchers: [] });
  const [runs, setRuns] = useState<MapRun[]>(loadMaps);
  const [selected, select] = useState<string | null>(null);
  const current = runs.find(r => r.id === selected);
  const active = runs.find(r => "progress" in r.result && r.basis === basis);
  const remove = (id: string) => setRuns(prev => prev.filter(r => r.id !== id));

  useEffect(() => {
    setRuns(prev => prev.map(r => "progress" in r.result && r.basis !== basis
      ? { ...r, result: { error: "System changed. Start a new scan." } } : r));
  }, [basis]);

  useEffect(() => {
    if (!active) return;
    const task = new Worker(new URL("../simulation/atlas.worker.ts", import.meta.url), { type: "module" });
    let disposed = false;
    const update = (result: AtlasMessage) => {
      if (!disposed) setRuns(prev => prev.map(r => r.id === active.id ? { ...r, result } : r));
    };
    task.onmessage = ({ data }: MessageEvent<AtlasMessage>) => update(data);
    task.onerror = e => update({ error: e.message });
    const { bodyId, slot, years, spacing, frequency } = active;
    task.postMessage({ config, bodyId, slot, years, spacing, frequency });
    return () => { disposed = true; task.terminate(); };
  }, [active?.id, basis]);

  useEffect(() => {
    if (active) return;
    try { localStorage.setItem(mapsKey, JSON.stringify(runs.filter(r => "sites" in r.result))); }
    catch { useAppStore.getState().setError("Could not save surface maps. Delete older maps to free space."); }
  }, [runs, active]);

  const start = (settings: Settings) => {
    const id = crypto.randomUUID();
    const name = config.bodies.find(b => b.id === settings.bodyId)!.name;
    setRuns(prev => [{ ...settings, id, name, basis, result: { progress: 0 } }, ...prev]);
    select(id);
    showCalc();
  };
  return <>
    {runs.map(run => {
      const outdated = run.basis !== basis;
      const status = outdated ? "Outdated" : "progress" in run.result ? percent(run.result.progress)
        : "error" in run.result ? "Failed" : "Completed";
      return <article className="calc-run map-run" key={run.id}>
        <button className="calc-run-toggle" disabled={outdated} onClick={() => { select(run.id); setOpen(true); }}>
          <span className="run-heading">
            <strong>{run.name} · Surface availability</strong>
            <small>{status} · {run.spacing}° · {run.years} × year · {run.slot ? "Orbit " + run.slot : "Auto"} · {run.frequency} Hz</small>
          </span>
          {!outdated && <span className="run-chevron">▸</span>}
        </button>
        <button className="button danger-outline" onClick={() => remove(run.id)}>{active === run ? "Cancel" : "Delete"}</button>
      </article>;
    })}
    {open && <Atlas run={current} busy={!!active} start={start}
      detach={() => select(null)} cancel={() => { if (current) remove(current.id); select(null); }}
      onClose={() => { setOpen(false); select(null); }} />}
  </>;
}

function Atlas({ onClose, run, busy, start, detach, cancel }: {
  onClose: () => void;
  run?: MapRun;
  busy: boolean;
  start: (settings: Settings) => void;
  detach: () => void;
  cancel: () => void;
}) {
  const config = useAppStore(s => s.config);
  const addLauncher = useAppStore(s => s.addLauncher);
  const selection = useAppStore(s => s.selection);
  const bodies = config.bodies.filter(b => b.kind === "rocky");
  const initial = selection.type === "launcher" ? config.launchers.find(l => l.id === selection.id)?.bodyId : selection.id;
  const [bodyId, setBody] = useState(run?.bodyId ?? bodies.find(b => b.id === initial)?.id ?? bodies[0]?.id);
  const [frequency, setFrequency] = useState<Settings["frequency"]>(run?.frequency ?? 4);
  const [slot, setSlot] = useState(run?.slot ?? 0);
  const [spacing, setSpacing] = useState(run?.spacing ?? 15);
  const [years, setYears] = useState(run?.years ?? 2);
  const result = run?.result;
  const running = result && "progress" in result;
  const body = bodies.find(b => b.id === bodyId)!;
  const place = ({ lat, lon }: Site) => {
    addLauncher({
      id: "launcher-" + crypto.randomUUID(), name: body.name + " · " + degree(lat,"NS") + " " + degree(lon,"EW"),
      bodyId, latitudeDeg: lat, longitudeDeg: lon, targetOrbitSlot: slot, autoOrbit: slot === 0,
    });
    onClose();
  };
  const duration = stellarYear(config, bodyId) * years;
  const rotations = duration / body.rotationPeriodSeconds;
  const offset = Math.abs(rotations - Math.round(rotations)) * 360;
  return <Modal title="Surface availability" eyebrow="PLANET ATLAS" wide onClose={onClose}>
    <div className="atlas">
      <fieldset disabled={!!running} onChange={detach}>
        <label>Planet<select value={bodyId} onChange={e => setBody(e.target.value)}>
          {bodies.map(b => <option value={b.id} key={b.id}>{b.name}</option>)}
        </select></label>
        <label>Swarm orbit<select value={slot} onChange={e => setSlot(+e.target.value)}>
          <option value={0}>Auto · no preference</option>
          {config.clouds.map(c => <option key={c.id} value={c.slot}>{c.slot} · {c.name}</option>)}
        </select></label>
        <label>Grid<select value={spacing} onChange={e => setSpacing(+e.target.value)}>
          {[30,15,10].map(n => <option key={n} value={n}>{n}°</option>)}
        </select></label>
        <label>Window<select value={years} onChange={e => setYears(+e.target.value)}>
          {[1,2,4].map(n => <option key={n} value={n}>{n} × year</option>)}
        </select></label>
        <label>Simulation rate<select value={frequency} onChange={e => setFrequency(+e.target.value as Settings["frequency"])}>
          <option value={1}>1 Hz · Fast</option>
          <option value={4}>4 Hz · Preview</option>
          {config.epochTick !== undefined && <option value={60}>60 Hz · CALC</option>}
        </select></label>
      </fieldset>
      <p>{frequency === 60 ? "60 Hz · Matches CALC" : frequency + " Hz · Approximate search"} · From t = 0 · {(duration / 60).toFixed(1)} min · {config.epochTick === undefined ? "legacy coordinates" : "DSP globe coordinates"}</p>
      <p>{body.parentId ? "Parent’s stellar year" : "Planet’s stellar year"} · {rotations.toFixed(2)} rotations · {offset.toFixed(1)}° spin offset. Other bodies may still be out of phase.</p>
      {result && "sites" in result && <Surface sites={result.sites} spacing={spacing} place={place}/>}
      {result && "error" in result && <p role="alert">{result.error}</p>}
      <div className="atlas-actions">
        {running && <button className="button secondary" onClick={onClose}>View in CALC</button>}
        {result && "progress" in result && <><progress aria-label="Map progress" max={1} value={result.progress} />{percent(result.progress)}</>}
        <button className="button primary" disabled={busy && !running} onClick={running ? cancel : () => start({ bodyId, frequency, slot, spacing, years })}>{running ? "Cancel scan" : "Calculate map"}</button>
      </div>
    </div>
  </Modal>;
}
