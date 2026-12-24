import { storageKey } from "./storage";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { Modal } from "./components/Modal";
import type { Session } from "./state/library";
import { Hierarchy } from "./components/Hierarchy";
import { SystemScene } from "./components/SystemScene";
import { TimeControls } from "./components/TimeControls";
import { RightPanel } from "./components/RightPanel";

import { downloadConfig } from "./simulation/io";
import { useAppStore } from "./state/store";

export default function App({ session, reset, importJSON, switchStar }: { switchStar?: (id: string) => void; session: Session; reset: () => void; importJSON: () => void }) {
  const config = useAppStore((state) => state.config);
  const error = useAppStore((state) => state.error);
  const setError = useAppStore((state) => state.setError);
  const [exportUnit, setExportUnit] = useState<"AU" | "ly">("AU");
  const [overview, setOverview] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(loadSidebarWidth);
  const resizeStart = useRef<{ x: number; width: number } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey("dsp-rail-sim-sidebar-width"), String(sidebarWidth));
    } catch {
      return;
    }
  }, [sidebarWidth]);

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeStart.current = { x: event.clientX, width: sidebarWidth };
  };

  const resizeSidebar = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!resizeStart.current) return;
    const maximum = Math.max(220, Math.min(460, window.innerWidth - 680));
    setSidebarWidth(Math.max(190, Math.min(maximum, resizeStart.current.width + event.clientX - resizeStart.current.x)));
  };

  const finishResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!resizeStart.current) return;
    resizeStart.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand"><div className="brand-mark"><span /><i /></div><div><strong>DYSON SPHERE PROGRAM</strong><h1>EM-Rail Ejector Simulator</h1></div></div>
        <div className="header-center"><span>1 AU = 40,000 m</span><i /><span>1 ly = 60 AU</span></div>
        <div className="header-actions">
          <select className="export-unit" value={exportUnit} onChange={(event) => setExportUnit(event.target.value as "AU" | "ly")} aria-label="Export distance unit"><option value="AU">AU</option><option value="ly">ly</option></select>
          <button className="button text-button" onClick={() => setResetOpen(true)}>{session.galaxy.source === "demo" ? "Demo · Reset" : "Reset"}</button>
        </div>
      </header>
      {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => setError(null)} aria-label="Dismiss error">×</button></div>}
      <main className="workspace" style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}>
        <Hierarchy overview={() => setOverview(true)} onImport={importJSON} onExport={() => downloadConfig(config, exportUnit)} />
        <div className="sidebar-resizer" role="separator" aria-label="Resize object panel" aria-orientation="vertical" aria-valuemin={190} aria-valuemax={460} aria-valuenow={sidebarWidth} tabIndex={0} onPointerDown={startResize} onPointerMove={resizeSidebar} onPointerUp={finishResize} onPointerCancel={finishResize} onKeyDown={(event) => {
          if (event.key === "ArrowLeft") setSidebarWidth((width) => Math.max(190, width - 10));
          if (event.key === "ArrowRight") setSidebarWidth((width) => Math.min(460, width + 10));
        }} />
        <section className="center-panel"><SystemScene /><TimeControls /></section>
        <RightPanel />
      </main>
      {overview && <Overview session={session} switchStar={switchStar} close={() => setOverview(false)} />}
      {resetOpen && <Modal title="Return to galaxy selection?" onClose={() => setResetOpen(false)}>
        <p className="dialog-description">Stop playback and running calculations. Your plan, completed reports and maps stay in this browser. Export the active system for a backup.</p>
        <div className="dialog-actions">
          <button className="button secondary" onClick={() => downloadConfig(config, exportUnit)}>Export</button>
          <button className="button secondary" onClick={() => setResetOpen(false)}>Cancel</button>
          <button className="button primary" onClick={reset}>Continue</button>
        </div>
      </Modal>}
    </div>
  );
}

function loadSidebarWidth(): number {
  try {
    const saved = Number(localStorage.getItem(storageKey("dsp-rail-sim-sidebar-width")));
    if (Number.isFinite(saved) && saved >= 190 && saved <= 460) return saved;
  } catch { /* Temporary session. */ }
  return 240;
}

function Overview({ session, switchStar, close }: { session: Session; switchStar?: (id: string) => void; close: () => void }) {
  const { galaxy, baseline } = session;
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const stars = galaxy.stars.filter(s => (s.name + " " + s.id).toLowerCase().includes(search.trim().toLowerCase())
    && (!filter || (filter === "machines" ? s.machines : s.orbits) > 0));
  return <Modal title={"Galaxy · " + galaxy.id.slice(0, 6)} eyebrow={galaxy.generation ? "SEED " + galaxy.generation.seed : galaxy.source.toUpperCase()} onClose={close}>
    <p className="dialog-description">Editing {session.config.star.name} · {galaxy.active}. Switching stops running jobs and resets the clock.</p>
    <button className="button secondary" onClick={() => downloadConfig(baseline, "AU")}>Export original system</button>
    <div className="star-search">
      <input type="search" placeholder="Find star by name or ID" aria-label="Find star" value={search} onChange={e => setSearch(e.target.value)} />
      <select aria-label="Filter stars" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">All stars</option><option value="machines">With Ejectors</option><option value="orbits">With orbits</option>
      </select>
    </div>
    <div className="star-list">
      {!stars.length && <p>No matching stars.</p>}
      {stars.map(s => <button key={s.id} className="button secondary" aria-current={galaxy.active === s.id}
        onClick={() => galaxy.active === s.id ? close() : switchStar?.(s.id)}>
        {s.name} · {s.id} {galaxy.active === s.id && " · Active"}
        <small>{s.planets} planets · {s.satellites} satellites · {s.orbits} orbits · {s.machines} Ejectors</small>
      </button>)}
    </div>
  </Modal>;
}
