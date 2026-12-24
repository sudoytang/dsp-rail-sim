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

export default function App({ session, reset, importJSON }: { session: Session; reset: () => void; importJSON: () => void }) {
  const config = useAppStore((state) => state.config);
  const error = useAppStore((state) => state.error);
  const setError = useAppStore((state) => state.setError);
  const [exportUnit, setExportUnit] = useState<"AU" | "ly">("AU");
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
        <Hierarchy onImport={importJSON} onExport={() => downloadConfig(config, exportUnit)} />
        <div className="sidebar-resizer" role="separator" aria-label="Resize object panel" aria-orientation="vertical" aria-valuemin={190} aria-valuemax={460} aria-valuenow={sidebarWidth} tabIndex={0} onPointerDown={startResize} onPointerMove={resizeSidebar} onPointerUp={finishResize} onPointerCancel={finishResize} onKeyDown={(event) => {
          if (event.key === "ArrowLeft") setSidebarWidth((width) => Math.max(190, width - 10));
          if (event.key === "ArrowRight") setSidebarWidth((width) => Math.min(460, width + 10));
        }} />
        <section className="center-panel"><SystemScene /><TimeControls /></section>
        <RightPanel />
      </main>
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
