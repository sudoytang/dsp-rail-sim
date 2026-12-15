import { useState } from "react";
import { formatDuration } from "../format";
import { availabilityScope } from "../selection";
import { useAppStore } from "../state/store";
import { PauseIcon, PlayIcon, ResetIcon } from "./icons";

export function TimeControls() {
  const config = useAppStore((state) => state.config);
  const selection = useAppStore((state) => state.selection);
  const currentTime = useAppStore((state) => state.currentTimeSeconds);
  const playing = useAppStore((state) => state.playing);
  const speed = useAppStore((state) => state.playbackSpeed);
  const visibilities = useAppStore((state) => state.visibilities);
  const setCurrentTime = useAppStore((state) => state.setCurrentTime);
  const setPlaying = useAppStore((state) => state.setPlaying);
  const setSpeed = useAppStore((state) => state.setPlaybackSpeed);
  const [span, setSpan] = useState(3600);
  const [dragStart, setDragStart] = useState<number | null>(null);
  const start = dragStart ?? Math.max(0, Math.floor(currentTime / (span / 2) - .5) * span / 2);
  const scope = availabilityScope(config, selection, visibilities);
  const scopeVisibilities = scope.ids.map((id) => visibilities[id]);
  const pending = scope.ids.length > 0 && scopeVisibilities.some((visibility) => !visibility);
  const availableCount = scopeVisibilities.filter((visibility) => visibility?.available).length;
  const single = selection.type === "launcher" ? scopeVisibilities[0] : null;
  const blockers = single?.candidate?.blockedBy.map(id => config.bodies.find(b => b.id === id)?.name ?? id).join(", ");
  const empty = scope.ids.length === 0;
  const available = !empty && !pending && availableCount > 0;
  const statusClass = empty || pending ? "is-neutral" : available ? "is-available" : "is-unavailable";
  const percentage = scope.ids.length > 0 ? Math.round((availableCount / scope.ids.length) * 100) : 0;

  return (
    <div className="time-controls">
      <button className="play-button" onClick={() => setPlaying(!playing)} aria-label={playing ? "Pause simulation" : "Play simulation"}>{playing ? <PauseIcon /> : <PlayIcon />}</button>
      <button className="icon-button" onClick={() => { setPlaying(false); setCurrentTime(0); }} title="Reset time" aria-label="Reset simulation time"><ResetIcon /></button>
      <div className="time-readout"><span>SIMULATION TIME</span><strong>{formatDuration(currentTime)}</strong></div>
      <label className="speed-control">Range<select value={span} onChange={e => setSpan(+e.target.value)}>
        <option value={60}>1 min</option><option value={3600}>1 h</option><option value={86400}>24 h</option>
      </select></label>
      <div className="time-track">
        <input className="time-slider" type="range" min={start} max={start + span} step={0.1} value={currentTime}
          onPointerDown={e => { setPlaying(false); setDragStart(start); e.currentTarget.setPointerCapture(e.pointerId); }}
          onLostPointerCapture={() => setDragStart(null)}
          onChange={e => { setPlaying(false); setCurrentTime(+e.target.value); }} aria-label="Simulation time" />
        <small>{formatDuration(start)}<span>{formatDuration(start + span)}</span></small>
      </div>
      <label className="speed-control">Go to (s)<input type="number" min="0" max={Math.max(86400, Math.ceil(currentTime + 3600))} step="any" placeholder="Seconds" title="Press Enter to seek. Large jumps may take time to simulate."
        onKeyDown={e => {
          if (e.key === "Escape") e.currentTarget.value = "";
          if (e.key === "Enter" && e.currentTarget.value && e.currentTarget.reportValidity()) {
            setPlaying(false);
            setCurrentTime(e.currentTarget.valueAsNumber);
            e.currentTarget.value = "";
          }
        }} /></label>
      <label className="speed-control"><span>Speed</span><select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>{[1, 10, 30, 100, 300, 1000].map((value) => <option key={value} value={value}>{value}×</option>)}</select></label>
      <div className={`live-status ${statusClass}`}>
        <span className="status-dot" />
        <div>
          {empty ? <><strong>NO EJECTORS IN SCOPE</strong><small>{scope.label}</small></> : pending ? <><strong>CALCULATING AVAILABILITY</strong><small>Waiting for orbital data</small></> : single ? (
            <><strong>{single.available ? "READY TO LAUNCH" : "LAUNCH BLOCKED"}</strong><small>{single.available ? `Firing at orbit ${single.currentOrbitSlot}` : single.reason === "occluded" ? blockers ? "Blocked by " + blockers : "Insertion point occluded by another body" : single.reason === "elevation" ? "Insertion point outside 5°–60°" : single.reason === "searching" ? "Searching for the next available orbit" : single.reason === "no-intersection" ? "No valid tangential insertion point" : "No target orbit; enable Auto Orbit"}</small></>
          ) : (
            <><strong>{availableCount} / {scope.ids.length} EJECTORS AVAILABLE</strong><small>{percentage}% available at this instant · {scope.label}</small></>
          )}
        </div>
      </div>
    </div>
  );
}
