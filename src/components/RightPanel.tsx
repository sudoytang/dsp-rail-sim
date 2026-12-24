import { storageKey } from "../storage";
import { useEffect, useState } from "react";
import { useAppStore } from "../state/store";
import { CalcPanel } from "./CalcPanel";
import { Inspector } from "./Inspector";

type PanelTab = "setup" | "calc";

import { AddLauncherDialog, AddObjectDialog } from "./ObjectDialogs";

export function RightPanel() {
  const config = useAppStore(s => s.config);
  const playing = useAppStore(s => s.playing);
  const [guide, showGuide] = useState(!config.bodies.length);
  const [step, setStep] = useState<"planet" | "moon" | "orbit" | "machine" | null>(null);
  const [editStar, setEditStar] = useState(0);
  const host = config.bodies.find(b => b.kind === "rocky");
  const giant = config.bodies.find(b => b.kind === "giant");
  const aimed = config.launchers.some(l => l.autoOrbit || l.targetOrbitSlot);
  const close = () => setStep(null);
  const mark = (done: boolean) => done ? "✓ " : "○ ";
  const selection = useAppStore((state) => state.selection);
  const [tab, setTab] = useState<PanelTab>(loadTab);
  const [atlasOpen, setAtlasOpen] = useState(false);
  const name = useAppStore(({ config }) => selection.type === "star" ? config.star.name :
    (selection.type === "body" ? config.bodies : selection.type === "cloud" ? config.clouds : config.launchers)
      .find(item => item.id === selection.id)?.name);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey("dsp-rail-sim-tab"), tab);
    } catch {
      return;
    }
  }, [tab]);
  return (
    <aside className="panel right-panel">
      <div className="panel-tabs" role="tablist"><button role="tab" aria-selected={tab === "setup"} className={tab === "setup" ? "active" : ""} onClick={() => setTab("setup")}>SETUP</button><button role="tab" aria-selected={tab === "calc"} className={tab === "calc" ? "active" : ""} onClick={() => setTab("calc")}>CALC</button></div>
      <div role="tabpanel" hidden={tab !== "setup"}>
        <div className="launch-guide">
          <button className="button text-button" aria-expanded={guide} onClick={() => showGuide(!guide)}>{guide ? "Hide guide" : "First launch guide"}</button>
          {guide && <>
            <button onClick={() => { useAppStore.getState().setSelection({ type: "star", id: "star" }); setEditStar(n => n+1); showGuide(false); }}>{mark(!!config.star.name && config.star.radiusScale > 0)}Star name, radius and epoch</button>
            <button onClick={() => setStep(giant && !host ? "moon" : "planet")}>{mark(!!host)}{giant && !host ? "Add a rocky satellite" : "Add a planet"}</button>
            <button disabled={config.clouds.length === 20} onClick={() => setStep("orbit")}>{mark(!!config.clouds.length)}{config.clouds.length === 20 ? "All orbit slots filled" : "Add a swarm orbit"}</button>
            <button disabled={!host} onClick={() => setStep("machine")}>{mark(aimed)}{host ? "Add Ejector · choose target or Auto Orbit" : "Ejector needs a rocky planet or satellite"}</button>
            <button disabled={!aimed || !config.clouds.length} onClick={() => useAppStore.getState().setPlaying(true)}>{mark(playing)}Start simulation</button>
            <p>{!aimed || !config.clouds.length ? "Choose an orbit and aim at least one Ejector to start." : "Elevation and occlusion can delay a launch. Check windows in CALC."}</p>
            <button onClick={() => setTab("calc")}>CALC</button>
            {host && !!config.clouds.length && <button onClick={() => { useAppStore.getState().setSelection({ type: "body", id: host.id }); setAtlasOpen(true); }}>Surface map</button>}
          </>}
        </div>
        {step === "machine" && host && <AddLauncherDialog body={host} onClose={close} />}
        {step && step !== "machine" && <AddObjectDialog parent={step === "moon" ? giant ?? null : null} initialKind={step === "orbit" ? "cloud" : "rocky"} onClose={close} />}
        <Inspector initialEdit={!!editStar && selection.type === "star"} key={selection.type + selection.id + editStar} openMap={() => setAtlasOpen(true)} /></div>
      <div role="tabpanel" hidden={tab !== "calc"}><button className="selection-link" onClick={() => setTab("setup")}>Inspect {name} →</button><CalcPanel atlasOpen={atlasOpen} setAtlasOpen={setAtlasOpen} showCalc={() => setTab("calc")} /></div>
    </aside>
  );
}

function loadTab(): PanelTab {
  try {
    return localStorage.getItem(storageKey("dsp-rail-sim-tab")) === "calc" ? "calc" : "setup";
  } catch {
    return "setup";
  }
}
