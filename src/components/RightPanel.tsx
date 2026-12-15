import { storageKey } from "../storage";
import { useEffect, useState } from "react";
import { useAppStore } from "../state/store";
import { CalcPanel } from "./CalcPanel";
import { Inspector } from "./Inspector";

type PanelTab = "setup" | "calc";

export function RightPanel() {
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
      <div role="tabpanel" hidden={tab !== "setup"}><Inspector key={selection.type + selection.id} openMap={() => setAtlasOpen(true)} /></div>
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
