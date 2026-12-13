import { useEffect, useRef, useState } from "react";
import { stellarYear, type AtlasMessage, type Site } from "../simulation/atlas";
import { useAppStore } from "../state/store";
import { Modal } from "./Modal";
import "./atlas.css";

const palette = ["#15203f","#29376d","#2b5498","#227ab0","#129da9","#36c5a5","#92db8d","#d9e888","#ffe994"];
const percent = (value: number) => (value * 100).toFixed(1) + "%";
const degree = (value: number, axis: string) => Math.abs(value) + "°" + (value ? axis[value > 0 ? 0 : 1] : "");

function Surface({ sites, spacing }: { sites: Site[]; spacing: number }) {
  const best = sites.reduce((a,b) => a.ratio >= b.ratio ? a : b);
  const [point, setPoint] = useState(best);
  const latitude = sites.filter(site => site.lat === point.lat);
  const latitudeMean = latitude.reduce((sum, site) => sum + site.ratio, 0) / latitude.length;
  const drift = Math.max(...sites.map(site => site.drift));
  const columns = 360 / spacing;
  return <>
    <div className="atlas-plot">
      <div className="atlas-y">{["90°N","60°N","30°N","0°","30°S","60°S","90°S"].map(s => <span key={s}>{s}</span>)}</div>
      <div className="atlas-grid" style={{ gridTemplateColumns: "repeat(" + columns + ",1fr)", gridAutoRows: "1fr" }}>
        {sites.map((site,i) => {
          const color = site.ratio * (palette.length - 1);
          const label = degree(site.lat,"NS") + " " + degree(site.lon,"EW") + " · " + percent(site.ratio);
          return <button key={i} title={label} aria-label={label} aria-pressed={point === site}
            onFocus={() => setPoint(site)} onClick={() => setPoint(site)}
            style={{ gridColumn: Math.abs(site.lat) === 90 ? "1/-1" : undefined,
              background: "color-mix(in srgb," + palette[Math.floor(color)] + "," + palette[Math.ceil(color)] + " " + (color % 1 * 100) + "%)" }}>
            {site === best ? "★" : ""}
          </button>;
        })}
      </div>
      <div className="atlas-x">{[-180,-90,0,90].map(deg => <span key={deg}>{degree(deg,"EW")}</span>)}</div>
    </div>
    <div className="atlas-key">0% <i style={{background: "linear-gradient(to right," + palette.join(",") + ")"}}/> 100%</div>
    <div className="atlas-stats">
      <div>Selected · {degree(point.lat,"NS")} {degree(point.lon,"EW")}<strong>{percent(point.ratio)}</strong></div>
      <div>★ Best sampled site<strong>{percent(best.ratio)}</strong></div>
      <div>Max half-to-half change<strong>{(drift * 100).toFixed(1)} pp</strong></div>
    </div>
    <p>Mean at {degree(point.lat,"NS")} across {latitude.length} {latitude.length === 1 ? "site" : "longitudes"} · <b>{percent(latitudeMean)}</b></p>
    <p>{sites.length} sites · Select a cell to inspect it. Change compares the two halves of this run in percentage points. Extend the window if it is large.</p>
  </>;
}

export function Atlas({ onClose }: { onClose: () => void }) {
  const config = useAppStore(s => s.config);
  const selection = useAppStore(s => s.selection);
  const bodies = config.bodies.filter(b => b.kind === "rocky");
  const initial = selection.type === "launcher" ? config.launchers.find(l => l.id === selection.id)?.bodyId : selection.id;
  const [bodyId, setBody] = useState(bodies.find(b => b.id === initial)?.id ?? bodies[0]?.id);
  const [precise, setPrecise] = useState(false);
  const [slot, setSlot] = useState(0);
  const [spacing, setSpacing] = useState(15);
  const [years, setYears] = useState(2);
  const [result, setResult] = useState<AtlasMessage | null>(null);
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);
  const running = result && "progress" in result;
  const stop = () => { worker.current?.terminate(); worker.current = null; };
  const start = () => {
    stop();
    const task = new Worker(new URL("../simulation/atlas.worker.ts", import.meta.url), { type: "module" });
    worker.current = task;
    setResult({ progress: 0 });
    task.onmessage = ({ data }: MessageEvent<AtlasMessage>) => {
      if (worker.current !== task) return;
      setResult(data);
      if (!("progress" in data)) stop();
    };
    task.onerror = e => { if (worker.current === task) { stop(); setResult({ error: e.message }); } };
    task.postMessage({ config, bodyId, spacing, years, slot, precise });
  };
  const body = bodies.find(b => b.id === bodyId)!;
  const duration = stellarYear(config, bodyId) * years;
  const rotations = duration / body.rotationPeriodSeconds;
  const offset = Math.abs(rotations - Math.round(rotations)) * 360;
  return <Modal title="Surface availability" eyebrow="PLANET ATLAS" wide onClose={onClose}>
    <div className="atlas">
      <fieldset disabled={!!running} onChange={() => setResult(null)}>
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
        {config.epochTick !== undefined && <label className="atlas-precise"><input type="checkbox" checked={precise}
          onChange={e => setPrecise(e.target.checked)}/> Match CALC · 60 Hz, slower</label>}
      </fieldset>
      <p>{precise ? "Detailed scan · 60 Hz" : "4 Hz preview · approximate search"} · From t = 0 · {(duration / 60).toFixed(1)} min · {config.epochTick === undefined ? "legacy coordinates" : "DSP globe coordinates"}</p>
      <p>{body.parentId ? "Year follows the parent’s orbit around the star." : "Year follows this planet’s orbit around the star."} {rotations.toFixed(2)} rotations, ending {offset.toFixed(1)}° from the initial spin phase. Other bodies may still be out of phase.</p>
      {result && "sites" in result && <Surface sites={result.sites} spacing={spacing}/>}
      {result && "error" in result && <p role="alert">{result.error}</p>}
      <div className="atlas-actions">
        {result && "progress" in result && <><progress aria-label="Map progress" max={1} value={result.progress} />{percent(result.progress)}</>}
        <button className="button primary" onClick={running ? () => {stop(); setResult(null);} : start}>{running ? "Cancel scan" : "Calculate map"}</button>
      </div>
    </div>
  </Modal>;
}
