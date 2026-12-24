import { OrbitSelector } from "./OrbitSelector";
import { useEffect, useMemo, useRef, useState } from "react";
import { gridSites, gridSteps, stellarYear, type AtlasMessage, type AtlasRequest, type Site } from "../simulation/atlas";
import { useContext } from "react";
import { MapStorage } from "../state/maps";
import { mapBasis } from "../simulation/dependencies";
import { useAppStore } from "../state/store";
import { ConfirmDialog } from "./ConfirmDialog";
import { Modal } from "./Modal";
import "./atlas.css";

const palette = ["#15203f","#29376d","#2b5498","#227ab0","#129da9","#36c5a5","#92db8d","#d9e888","#ffe994"];
const percent = (value: number) => (value * 100).toFixed(1) + "%";
const degree = (value: number, axis: string) => Math.abs(value) + "°" + (value ? axis[value > 0 ? 0 : 1] : "");

function useHeatmap(sites: Site[], spacing: number, low: number, high: number) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const cols = 360 / spacing;
  const rows = 180 / spacing + 1;
  useEffect(() => {
    const ctx = canvas.current!.getContext("2d")!;
    const colors = palette.map(hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2), 16)));
    const image = ctx.createImageData(cols, rows);
    for (let i = 0; i < cols * rows; i++) {
      const site = sites[Math.max(0, Math.min(sites.length - 1, i - cols + 1))];
      const t = Math.max(0, Math.min(1, (site.ratio - low) / (high - low))) * (colors.length - 1);
      const a = colors[Math.floor(t)], b = colors[Math.ceil(t)];
      for (let c = 0; c < 3; c++) image.data[4*i+c] = a[c] + (b[c]-a[c]) * (t % 1);
      image.data[4*i+3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }, [sites, cols, rows, low, high]);

  return { canvas, cols, rows };
}

function FineGrid({ sites, spacing, low, high, best, point, setPoint }: {
  sites: Site[]; spacing: number; low: number; high: number;
  best: Site; point: Site; setPoint: (point: Site) => void;
}) {
  const { canvas, cols, rows } = useHeatmap(sites, spacing, low, high);
  function select(col: number, row: number) {
    const index = 1 + (row-1)*cols + (col+cols)%cols;
    setPoint(row <= 0 ? sites[0] : row >= rows-1 ? sites[sites.length-1] : sites[index]);
  }
  function pointer(e: React.PointerEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const x = Math.floor((e.clientX-box.left)*cols/box.width);
    select(Math.max(0, Math.min(cols-1, x)), Math.floor((e.clientY-box.top)*rows/box.height));
  }
  const position = (s: Site) => ({
    left: ((s.lon+180+spacing/2)/360)*100+"%",
    top: ((90-s.lat+spacing/2)/(180+spacing))*100+"%",
  });
  return <div className="atlas-fine">
    <canvas ref={canvas} width={cols} height={rows} tabIndex={0}
      aria-label={"Use arrow keys to select a site. " + degree(point.lat,"NS")+" "+degree(point.lon,"EW")+" "+percent(point.ratio)}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); pointer(e); }}
      onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) pointer(e); }}
      onKeyDown={e => {
        const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
        const dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
        if (!dx && !dy) return;
        e.preventDefault();
        select((point.lon+180)/spacing+dx, (90-point.lat)/spacing+dy);
      }} />
    <span style={position(best)}>★</span>
    <i style={position(point)} />
  </div>;
}

function useMapStats(sites: Site[]) {
  return useMemo(() => ({
    best: sites.reduce((a,b) => a.ratio >= b.ratio ? a : b),
    worst: sites.reduce((min,s) => Math.min(min,s.ratio), 1),
    drift: sites.reduce((max,s) => Math.max(max,s.drift), 0),
  }), [sites]);
}

function MapPreview({ sites, spacing, onOpen, name, outdated }: {
  sites: Site[]; spacing: number; onOpen: () => void; name: string; outdated: boolean;
}) {
  const { best, worst } = useMapStats(sites);
  const fixed = best.ratio - worst < 0.001;
  const { canvas, cols, rows } = useHeatmap(sites, spacing, fixed ? 0 : worst, fixed ? 1 : best.ratio);
  return <button className="map-preview" onClick={onOpen} disabled={outdated}
    aria-label={"Open surface map for " + name} title={"Best sampled site · " + percent(best.ratio)}>
    <canvas aria-hidden="true" ref={canvas} width={cols} height={rows} />
  </button>;
}

function Surface({ sites, spacing, place }: { sites: Site[]; spacing: number; place: (point: Site) => void }) {
  const { best, worst, drift } = useMapStats(sites);
  const [point, setPoint] = useState(best);
  const [absolute, setAbsolute] = useState(false);
  const fixed = absolute || best.ratio - worst < 0.001;
  const low = fixed ? 0 : worst;
  const high = fixed ? 1 : best.ratio;
  const latitude = sites.filter(site => site.lat === point.lat);
  const latitudeMean = latitude.reduce((sum, site) => sum + site.ratio, 0) / latitude.length;
  const columns = 360 / spacing;
  return <>
    <div className="atlas-plot">
      <div className="atlas-y">{["90°N","60°N","30°N","0°","30°S","60°S","90°S"].map((s,i) => <span key={s} style={{top: ((i*30+spacing/2)/(180+spacing))*100+"%"}}>{s}</span>)}</div>
      {spacing <= 5 ? <FineGrid {...{ sites, spacing, low, high, best, point, setPoint }} /> :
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
      </div>}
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


// Fine grids can exceed localStorage as JSON. Coordinates follow grid order,
// so only the two measurement arrays need to be persisted.
function saveMap(run: MapRun) {
  if (run.spacing > 5 || !("sites" in run.result)) return run;
  const values = new Float64Array(run.result.sites.length * 2);
  run.result.sites.forEach(({ ratio, drift }, i) => {
    values[2*i] = ratio;
    values[2*i+1] = drift;
  });
  const bytes = new Uint8Array(values.buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i+8192));
  return { ...run, result: { packed: btoa(binary) } };
}

function loadMaps(saved: ReturnType<typeof saveMap>[]): MapRun[] {
  try {

    const runs: MapRun[] = [];
    for (const entry of saved) {
      const { precise, ...run } = entry as MapRun & { precise?: boolean; result: { packed?: string } };
      if (run.result?.packed) {
        const sites = gridSites(run.spacing);
        const binary = atob(run.result.packed);
        if (binary.length !== sites.length * 16) continue;
        const values = new Float64Array(Uint8Array.from(binary, c => c.charCodeAt(0)).buffer);
        sites.forEach((s, i) => { s.ratio = values[2*i]; s.drift = values[2*i+1]; });
        run.result = { sites };
      }
      // Older maps included the star radius and version in their comparison key.
      if (run.basis) run.basis = mapBasis(JSON.parse(run.basis), run.slot);
      if ("sites" in run.result && Array.isArray(run.result.sites) && run.result.sites.length)
        runs.push({ ...run, frequency: run.frequency ?? (precise ? 60 : 4) });
    }
    return runs;
  } catch { return []; }
}

function MapCard({ run, outdated, onOpen, onRemove, onRepeat, onCancel }: {
  onRepeat?: () => void; onCancel: () => void;
  run: MapRun; outdated: boolean; onOpen: () => void; onRemove: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const result = run.result;
  const status = outdated ? "outdated" : "progress" in result ? "running"
    : "error" in result ? result.error === "Scan cancelled." ? "cancelled" : "failed" : "completed";
  const progress = "progress" in result ? result.progress : 0;
  const settings = [run.spacing + "°", run.years + " yr", run.slot ? "Orbit " + run.slot : "Auto", run.frequency + " Hz"].join(" · ");
  return <article className={"calc-run map-run status-" + status}>
    <div className="calc-run-header">
      <button className="calc-run-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span className="run-status-icon" />
        <span className="run-heading">
          <strong title={run.name + " · Surface availability"}>{run.name} · Surface availability</strong>
          <small>{status.toUpperCase()} · {settings}</small>
        </span>
        {status === "running" && <span className="run-progress-value">{Math.round(progress * 100)}%</span>}
        <span className="run-chevron">{expanded ? "▾" : "▸"}</span>
      </button>
      {"sites" in result && <MapPreview name={run.name} sites={result.sites} spacing={run.spacing} outdated={outdated} onOpen={onOpen} />}
    </div>
    {status === "running" && <div className="run-progress"><span style={{width: progress * 100 + "%"}} /></div>}
    {expanded && <div className="calc-run-detail">
      {outdated ? <p className="run-message">The system changed. Calculate a new map for current results.</p>
        : "error" in result ? <p className="run-message">{result.error}</p>
        : "sites" in result && <MapSummary sites={result.sites} />}
      <div className="run-detail-actions">
        {!outdated && <button className="button secondary" onClick={onOpen}>
          {status === "running" ? "View scan" : status === "failed" || status === "cancelled" ? "Review settings" : "Open map"}
        </button>}
        {onRepeat && <button className="button secondary" onClick={onRepeat}>Run again</button>}
        {status === "running" ? <button className="button danger-outline" onClick={onCancel}>Cancel scan</button>
          : <button className="button danger-outline" onClick={() => setConfirm(true)}>Delete</button>}
      </div>
    </div>}
    {confirm && <ConfirmDialog title="Delete surface map" message={"Delete the surface map for " + run.name + "?"}
      detail={settings} confirmLabel="Delete" danger onCancel={() => setConfirm(false)} onConfirm={onRemove} />}
  </article>;
}

function MapSummary({ sites }: { sites: Site[] }) {
  const { best } = useMapStats(sites);
  return <div className="map-summary">
    <span>Best site · {degree(best.lat,"NS")} {degree(best.lon,"EW")}</span>
    <strong className="run-summary">{percent(best.ratio)}</strong>
  </div>;
}

export function AtlasRuns({ open, setOpen, showCalc }: {
  open: boolean;
  setOpen: (open: boolean) => void;
  showCalc: () => void;
}) {
  const config = useAppStore(s => s.config);
  // A scan substitutes its own sampling grid for all installed ejectors.
  const basis = useMemo(() => new Map([0, ...config.clouds.map(c => c.slot)].map(slot => [slot, mapBasis(config, slot)])), [config]);
  const storage = useContext(MapStorage);
  const [runs, setRuns] = useState<MapRun[]>(() => loadMaps(storage.maps as ReturnType<typeof saveMap>[]));
  const persisted = useRef(new Set(runs.map(r => r.id)));
  const [selected, select] = useState<string | null>(null);
  const current = runs.find(r => r.id === selected);
  const active = runs.find(r => "progress" in r.result && r.basis === basis.get(r.slot));
  const cancelScan = (id: string) => setRuns(prev => prev.map(r => r.id === id ? { ...r, result: { error: "Scan cancelled." } } : r));
  const remove = (id: string) => setRuns(prev => prev.filter(r => r.id !== id));

  useEffect(() => {
    setRuns(prev => prev.map(r => "progress" in r.result && r.basis !== basis.get(r.slot)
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
  }, [active?.id]);

  useEffect(() => {
    for (const run of runs) {
      if (!("sites" in run.result) || persisted.current.has(run.id)) continue;
      persisted.current.add(run.id);
      storage.save(run.id, saveMap(run));
    }
    for (const id of persisted.current) {
      if (runs.some(r => r.id === id)) continue;
      persisted.current.delete(id);
      storage.save(id);
    }
  }, [runs, storage]);

  const start = (settings: Settings) => {
    const id = crypto.randomUUID();
    const name = config.bodies.find(b => b.id === settings.bodyId)!.name;
    setRuns(prev => [{ ...settings, id, name, basis: basis.get(settings.slot)!, result: { progress: 0 } }, ...prev]);
    select(id);
    showCalc();
  };
  return <>
    {runs.map(run => <MapCard key={run.id} run={run} outdated={run.basis !== basis.get(run.slot)}
      onCancel={() => cancelScan(run.id)}
      onRepeat={!active && config.bodies.some(b => b.id === run.bodyId && b.kind === "rocky") &&
        config.clouds.some(c => !run.slot || c.slot === run.slot) && (run.frequency !== 60 || config.epochTick !== undefined)
        ? () => { start(run); select(null); } : undefined}
      onOpen={() => { select(run.id); setOpen(true); }} onRemove={() => remove(run.id)} />)}
    {open && <Atlas run={current} busy={!!active} start={start}
      detach={() => select(null)} cancel={() => { if (current) cancelScan(current.id); select(null); }}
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
        <OrbitSelector scan value={slot} onChange={setSlot} />
        <label>Grid<select value={spacing} onChange={e => setSpacing(+e.target.value)}>
          {gridSteps.map(n => <option key={n} value={n}>{n}°</option>)}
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
      {spacing <= 5 && <p>{(2 + (180 / spacing - 1) * (360 / spacing)).toLocaleString()} sites · Fine grids can take several minutes. Try 1 Hz for a quick preview.</p>}
      <p>{frequency === 60 ? "60 Hz · Matches CALC" : frequency + " Hz · Approximate search"} · From t = 0 · {(duration / 60).toFixed(1)} min · {config.epochTick === undefined ? "legacy coordinates" : "DSP globe coordinates"}</p>
      <p>{body.parentId ? "Parent’s stellar year" : "Planet’s stellar year"} · {rotations.toFixed(2)} rotations · {offset.toFixed(1)}° spin offset. Other bodies may still be out of phase.</p>
      {result && "sites" in result && <Surface sites={result.sites} spacing={spacing} place={place}/>}
      {result && "error" in result && <p role="alert">{result.error}</p>}
      {busy && !running && <p>Wait for the active scan or cancel it in CALC.</p>}
      <div className="atlas-actions">
        {running && <button className="button secondary" onClick={onClose}>View in CALC</button>}
        {result && "progress" in result && <><progress aria-label="Map progress" max={1} value={result.progress} />{percent(result.progress)}</>}
        <button className="button primary" disabled={busy && !running} onClick={running ? cancel : () => start({ bodyId, frequency, slot, spacing, years })}>{running ? "Cancel scan" : "Calculate map"}</button>
      </div>
    </div>
  </Modal>;
}
