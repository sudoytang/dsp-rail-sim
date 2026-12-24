import { useEffect, useRef, useState } from "react";
import { bodyRadiusM, rockyBodies, starRadiusM } from "../simulation/config";
import { useAppStore } from "../state/store";
import { DistanceField, NumberField } from "./fields";
import { bindScenario } from "../simulation/bindings";
import { OrbitSelector } from "./OrbitSelector";
import { AddLauncherDialog, AddObjectDialog, ConfirmDeleteDialog } from "./ObjectDialogs";
import { PencilIcon } from "./icons";

import { METERS_PER_AU } from "../simulation/constants";
import { formatDuration } from "../format";

export function Inspector({ openMap, initialEdit = false }: { initialEdit?: boolean; openMap: () => void }) {
  const [editing, setEditing] = useState(initialEdit);
  const config = useAppStore((state) => state.config);
  const selection = useAppStore((state) => state.selection);
  const updateConfig = useAppStore((state) => state.updateConfig);
  const deleteSelected = useAppStore((state) => state.deleteSelected);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [undo, setUndo] = useState<{ after: typeof config; before: typeof config } | null>(null);
  const [bindingNote, setBindingNote] = useState("");
  const applyGroups = async (file?: File) => {
    if (!file) return;
    try {
      const { config: next, warnings } = bindScenario(config, JSON.parse(await file.text()));
      if (!next.launchers.length) return setBindingNote(["No targets", ...warnings].join(" · "));
      if (useAppStore.getState().config !== config) throw new Error("World changed. Retry import.");
      if (!window.confirm(["Replace current orbits and launchers with " + next.launchers.length + " placements?", ...warnings].join("\n"))) return;
      useAppStore.getState().replaceConfig(next);
      setBindingNote(warnings.join(" · "));
    } catch (error) { setBindingNote(String(error)); }
  };
  const body = selection.type === "body" ? config.bodies.find((item) => item.id === selection.id) : null;
  const cloud = selection.type === "cloud" ? config.clouds.find((item) => item.id === selection.id) : null;
  const launcher = selection.type === "launcher" ? config.launchers.find((item) => item.id === selection.id) : null;

  const peers = config.launchers.filter(l => l.bodyId === launcher?.bodyId && l.id !== launcher?.id);
  const add = <button className="button secondary context-add" onClick={() => setAdding(true)}>
    {body?.kind === "rocky" ? "+ Add Ejector" : body ? "+ Add satellite" : "+ Add system object"}
  </button>;
  const dialog = adding && (body?.kind === "rocky"
    ? <AddLauncherDialog body={body} onClose={() => setAdding(false)} />
    : <AddObjectDialog parent={body ?? null} onClose={() => setAdding(false)} />);
  const bodyType = !body ? "" : body.parentId ? "SATELLITE" : body.kind === "rocky" ? "TERRESTRIAL PLANET" : "GIANT PLANET";
  const editButton = <button className="button secondary small-button" onClick={() => setEditing(true)}>Edit</button>;
  if (!editing && !body) {
    const target = config.clouds.find(c => c.slot === launcher?.targetOrbitSlot);
    return <section className="inspector-section planet-info">
      <div className="section-title window-title">
        <div><span className="eyebrow">{launcher ? "EM-RAIL EJECTOR" : cloud ? "DYSON SWARM ORBIT · " + cloud.slot : "STAR"}</span>
          <h2>{(launcher ?? cloud ?? config.star).name}</h2></div>
        {editButton}
      </div>
      {launcher ? <>
        <div className="planet-periods">
          <div>Latitude<strong>{launcher.latitudeDeg}°</strong></div>
          <div>Longitude<strong>{launcher.longitudeDeg}°</strong></div>
        </div>
        <dl>
          <dt>Terrestrial body</dt><dd>{config.bodies.find(b => b.id === launcher.bodyId)?.name}</dd>
          <dt>Target orbit</dt><dd>{target ? "Orbit " + target.slot + " · " + target.name : "None"}</dd>
          <dt>Auto Orbit</dt><dd>{launcher.autoOrbit ? "On" : "Off"}</dd>
        </dl>
        {!target && !launcher.autoOrbit && <p className="field-note">Choose a target or enable Auto Orbit in Edit.</p>}
        {!!config.clouds.length && <button className="button atlas-open" onClick={openMap}>Surface availability map</button>}
      </> : cloud ? <>
        <div className="planet-periods">
          <div>Orbit radius<strong>{+(cloud.radiusM / METERS_PER_AU).toFixed(6)} AU</strong></div>
          <div>Inclination<strong>{cloud.inclinationDeg}°</strong></div>
        </div>
        <dl><dt>Longitude of AN</dt><dd>{cloud.ascendingNodeDeg}°</dd>
          <dt>Assigned Ejectors</dt><dd>{config.launchers.filter(l => l.targetOrbitSlot === cloud.slot).length}</dd>
          <dt>Display color</dt><dd style={{ color: cloud.color }}>{cloud.color}</dd></dl>
      </> : <>
        <dl><dt>Actual radius</dt><dd>{starRadiusM(config)} m</dd>
          <dt>Planets</dt><dd>{config.bodies.filter(b => !b.parentId).length}</dd>
          <dt>Swarm orbits</dt><dd>{config.clouds.length} / 20</dd>
          <dt>Ejectors</dt><dd>{config.launchers.length}</dd></dl>
        {add}{dialog}
      </>}
    </section>;
  }
  if (body && !editing) {
    const parent = body.parentId ? config.bodies.find(b => b.id === body.parentId)?.name : config.star.name;
    const { orbit } = body;
    return <section className="inspector-section planet-info">
      <div className="section-title window-title">
        <div><span className="eyebrow">{bodyType}</span><h2>{body.name}</h2></div>
        {editButton}
      </div>
      <div className="planet-periods">
        <div>Orbital period<strong>{formatDuration(orbit.periodSeconds)}</strong></div>
        <div>Rotation period<strong>{formatDuration(body.rotationPeriodSeconds)}</strong></div>
      </div>
      <dl>
        <dt>Parent body</dt><dd>{parent ?? "—"}</dd>
        <dt>Radius</dt><dd>{bodyRadiusM(body)} m</dd>
        <dt>Orbit radius</dt><dd>{+(orbit.radiusM / METERS_PER_AU).toFixed(6)} AU</dd>
        <dt>Inclination</dt><dd>{orbit.inclinationDeg}°</dd>
        <dt>Axial tilt</dt><dd>{body.axialTiltDeg}°</dd>
        <dt>Rotation</dt><dd>{body.retrogradeRotation ? "Retrograde" : "Prograde"}</dd>
        {body.kind === "rocky" ? <>
          <dt>Ejectors</dt><dd>{config.launchers.filter(l => l.bodyId === body.id).length}</dd>
        </> : <>
          <dt>Satellites</dt><dd>{config.bodies.filter(b => b.parentId === body.id).length}</dd>
        </>}
      </dl>
      {add}{dialog}
      {body.kind === "rocky" && <>
        <button className="button atlas-open" disabled={!config.clouds.length} onClick={openMap}>Surface availability map</button>
        {!config.clouds.length && <p className="field-note">Add a Dyson Swarm orbit to calculate a map.</p>}
      </>}
    </section>;
  }

  return (
    <section className="inspector-section">
      <div className="save-note">Auto-save · Enter or leave a number to apply · Esc to revert</div>
      <button className="button secondary small-button planet-done" onClick={() => setEditing(false)}>Done</button>
      {deleting && <ConfirmDeleteDialog name={(body ?? cloud ?? launcher)!.name} selection={selection}
        onCancel={() => setDeleting(false)} onConfirm={deleteSelected} />}
      {selection.type === "star" && (
        <>
          <SectionTitle eyebrow="STAR" title={config.star.name} onRename={(name) => updateConfig((draft) => { draft.star.name = name; })} />
          {add}{dialog}
          <NumberField label="Radius coefficient" value={config.star.radiusScale} min={0.01} step={0.1} onChange={(value) => updateConfig((draft) => { draft.star.radiusScale = value; })} />
          {config.epochTick !== undefined && <NumberField label="DSP epoch tick" value={config.epochTick} min={0} step={1}
            onChange={v => updateConfig(d => { d.epochTick = Math.max(0, Math.round(v)); })} />}
          {config.epochTick !== undefined && config.bodies.some(b => /^body-\d+$/.test(b.id)) &&
            <label className="field">Apply Harness groups<input type="file" accept=".json" onChange={event => {
              void applyGroups(event.target.files?.[0]); event.target.value = "";
            }} /></label>}
          {bindingNote && <p role="status" className="field-note">{bindingNote}</p>}
          <NumberField label="Actual radius" value={starRadiusM(config)} suffix="m" disabled onChange={() => undefined} />
        </>
      )}

      {body && (
        <>
          <SectionTitle eyebrow={bodyType} title={body.name} onRename={(name) => updateConfig((draft) => { const item = draft.bodies.find((candidate) => candidate.id === body.id); if (item) item.name = name; })} />
          <div className="field-pair">
            <NumberField label="Fixed radius" value={bodyRadiusM(body)} suffix="m" disabled onChange={() => undefined} />
            <label className="field"><span>Parent body</span><input value={body.parentId ? config.bodies.find((item) => item.id === body.parentId)?.name ?? "—" : config.star.name} disabled /></label>
          </div>
          <DistanceField label="Orbit radius" valueM={body.orbit.radiusM} onChange={(value) => updateConfig((draft) => { const item = draft.bodies.find((candidate) => candidate.id === body.id); if (item) item.orbit.radiusM = value; })} />
          <div className="field-pair">
            <NumberField label="Inclination" value={body.orbit.inclinationDeg} suffix="°" step={0.1} onChange={(value) => updateConfig((draft) => { const item = draft.bodies.find((candidate) => candidate.id === body.id); if (item) item.orbit.inclinationDeg = value; })} />
            <NumberField label="Longitude of AN" value={body.orbit.ascendingNodeDeg} suffix="°" step={0.1} onChange={(value) => updateConfig((draft) => { const item = draft.bodies.find((candidate) => candidate.id === body.id); if (item) item.orbit.ascendingNodeDeg = value; })} />
          </div>
          <div className="field-pair">
            <NumberField label="Orbital period" value={body.orbit.periodSeconds} suffix="s" min={0.001} step={10} onChange={(value) => updateConfig((draft) => { const item = draft.bodies.find((candidate) => candidate.id === body.id); if (item) item.orbit.periodSeconds = value; })} />
            <NumberField label="Initial orbit phase" value={body.orbit.initialPhaseDeg} suffix="°" step={0.1} onChange={(value) => updateConfig((draft) => { const item = draft.bodies.find((candidate) => candidate.id === body.id); if (item) item.orbit.initialPhaseDeg = value; })} />
          </div>
          <div className="field-pair">
            <NumberField label="Axial tilt" value={body.axialTiltDeg} suffix="°" step={0.1} onChange={(value) => updateConfig((draft) => { const item = draft.bodies.find((candidate) => candidate.id === body.id); if (item) item.axialTiltDeg = value; })} />
            <NumberField label="Rotation period" value={body.rotationPeriodSeconds} suffix="s" min={0.001} step={10} onChange={(value) => updateConfig((draft) => { const item = draft.bodies.find((candidate) => candidate.id === body.id); if (item) item.rotationPeriodSeconds = value; })} />
          </div>
          {config.epochTick !== undefined ?
            <NumberField label="Initial rotation phase" value={body.rotationPhaseDeg ?? 0} suffix="°" step={0.1}
              onChange={value => updateConfig(d => { d.bodies.find(b => b.id === body.id)!.rotationPhaseDeg = value; })} /> :
          <NumberField label="Tilt azimuth" value={body.tiltAzimuthDeg ?? 0} suffix="°" step={0.1} onChange={(value) => updateConfig((draft) => { const item = draft.bodies.find((candidate) => candidate.id === body.id); if (item) item.tiltAzimuthDeg = value; })} />}
          <label className="toggle-row"><input type="checkbox" checked={body.retrogradeRotation ?? false} onChange={(event) => updateConfig((draft) => { const item = draft.bodies.find((candidate) => candidate.id === body.id); if (item) item.retrogradeRotation = event.target.checked; })} /><span>Reverse rotation</span></label>
          <p className="field-note">{config.epochTick !== undefined ? "DSP globe coordinates · east and north positive. Moon orbits use their parent’s orbital frame." : "Legacy calibrated frame · initial spin phase 0°."}</p>
          <button className="button danger" onClick={() => setDeleting(true)}>Delete {body.parentId ? "satellite" : "body"}</button>
        </>
      )}

      {cloud && (
        <>
          <SectionTitle eyebrow={`DYSON SWARM ORBIT · ${cloud.slot}`} title={cloud.name} onRename={(name) => updateConfig((draft) => { const item = draft.clouds.find((candidate) => candidate.id === cloud.id); if (item) item.name = name; })} />
          <DistanceField label="Orbit radius" valueM={cloud.radiusM} onChange={(value) => updateConfig((draft) => { const item = draft.clouds.find((candidate) => candidate.id === cloud.id); if (item) item.radiusM = value; })} />
          <div className="field-pair">
            <NumberField label="Inclination" value={cloud.inclinationDeg} suffix="°" step={0.1} onChange={(value) => updateConfig((draft) => { const item = draft.clouds.find((candidate) => candidate.id === cloud.id); if (item) item.inclinationDeg = value; })} />
            <NumberField label="Longitude of AN" value={cloud.ascendingNodeDeg} suffix="°" step={0.1} onChange={(value) => updateConfig((draft) => { const item = draft.clouds.find((candidate) => candidate.id === cloud.id); if (item) item.ascendingNodeDeg = value; })} />
          </div>
          <label className="field"><span>Display color</span><input className="color-input" type="color" value={cloud.color} onChange={(event) => updateConfig((draft) => { const item = draft.clouds.find((candidate) => candidate.id === cloud.id); if (item) item.color = event.target.value; })} /></label>
          <p className="field-note">Dyson Swarm orbits are circular and centered on the star.</p>
          <button className="button danger" onClick={() => setDeleting(true)}>Delete Dyson Swarm orbit</button>
        </>
      )}

      {launcher && (
        <>
          <SectionTitle eyebrow="EM-RAIL EJECTOR" title={launcher.name} onRename={(name) => updateConfig((draft) => { const item = draft.launchers.find((candidate) => candidate.id === launcher.id); if (item) item.name = name; })} />
          <label className="field"><span>Terrestrial body</span><select value={launcher.bodyId} onChange={(event) => updateConfig((draft) => { const item = draft.launchers.find((candidate) => candidate.id === launcher.id); if (item) item.bodyId = event.target.value; })}>{rockyBodies(config).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <div className="field-pair">
            <NumberField label="Latitude" value={launcher.latitudeDeg} min={-90} max={90} step={0.1} suffix="°" onChange={(value) => updateConfig((draft) => { const item = draft.launchers.find((candidate) => candidate.id === launcher.id); if (item) item.latitudeDeg = value; })} />
            <NumberField label="Longitude" value={launcher.longitudeDeg} step={0.1} suffix="°" onChange={(value) => updateConfig((draft) => { const item = draft.launchers.find((candidate) => candidate.id === launcher.id); if (item) item.longitudeDeg = value; })} />
          </div>
          <label className="toggle-row"><input type="checkbox" checked={launcher.autoOrbit} onChange={(event) => updateConfig((draft) => { const item = draft.launchers.find((candidate) => candidate.id === launcher.id); if (item) item.autoOrbit = event.target.checked; })} /><span>Auto Orbit</span></label>
          <OrbitSelector value={launcher.targetOrbitSlot} onChange={slot => updateConfig(draft => {
            draft.launchers.find(l => l.id === launcher.id)!.targetOrbitSlot = slot;
          })} />
          {peers.length > 0 && <button className="button secondary apply-body-button" onClick={() => {
            updateConfig(draft => {
              for (const item of draft.launchers) if (item.bodyId === launcher.bodyId) {
                item.targetOrbitSlot = launcher.targetOrbitSlot;
                item.autoOrbit = launcher.autoOrbit;
              }
            });
            setUndo({ before: config, after: useAppStore.getState().config });
          }}>Apply target &amp; Auto Orbit to {peers.length} other Ejector{peers.length === 1 ? "" : "s"} on {config.bodies.find(b => b.id === launcher.bodyId)?.name}</button>}
          {undo?.after === config && <div className="feedback" role="status">Updated {peers.length} · <button onClick={() => {
            updateConfig(d => { d.launchers = undo.before.launchers; });
            setUndo(null);
          }}>Undo</button></div>}
          <div className="rule-card"><span>Launch envelope</span><strong>5°–60°</strong><small>Target and Auto Orbit are independent. Auto search uses the game's 0.5 s tick and orbit slot order.</small></div>
          <button className="button danger" onClick={() => setDeleting(true)}>Delete Ejector</button>
        </>
      )}
    </section>
  );
}

function SectionTitle({ eyebrow, title, onRename }: { eyebrow: string; title: string; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const cancelRef = useRef(false);

  useEffect(() => {
    setEditing(false);
    setDraft(title);
    cancelRef.current = false;
  }, [title]);

  const commit = () => {
    if (cancelRef.current) {
      cancelRef.current = false;
      return;
    }
    const next = draft.trim();
    if (next && next !== title) onRename(next);
    else setDraft(title);
    setEditing(false);
  };

  return (
    <div className="section-title">
      <span className="eyebrow">{eyebrow}</span>
      <div className="title-row">
        {editing ? <input className="title-edit" aria-label="Object name" autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} onFocus={(event) => event.currentTarget.select()} onBlur={commit} onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            cancelRef.current = true;
            setDraft(title);
            setEditing(false);
          }
        }} /> : <><h2>{title}</h2><button className="rename-button" aria-label={`Rename ${title}`} title="Rename" onClick={() => { setDraft(title); setEditing(true); }}><PencilIcon /></button></>}
      </div>
    </div>
  );
}
