import { useAppStore } from "../state/store";

export function OrbitSelector({ value, onChange, scan = false }: {
  value: number; onChange: (value: number) => void; scan?: boolean;
}) {
  const clouds = useAppStore(s => s.config.clouds);
  const current = clouds.find(c => c.slot === value);
  if (scan) return <label>Swarm orbit
    <select value={value} style={{ borderLeftColor: current?.color }} onChange={e => onChange(+e.target.value)}>
      <option value={0}>Auto · no preference</option>
      {clouds.map(c => <option key={c.id} value={c.slot}>Orbit {c.slot} · {c.name}</option>)}
    </select>
  </label>;
  return <>
    <div className="target-heading"><span>Target orbit</span><small>{current ? "Orbit " + value + " · " + current.name : "None"}</small></div>
    <div className="orbit-matrix">{Array.from({ length: 20 }, (_, i) => {
      const slot = i + 1;
      const cloud = clouds.find(c => c.slot === slot);
      const label = "Orbit " + slot + " · " + (cloud?.name ?? "not configured");
      return <button key={slot} type="button" className={"orbit-slot" + (slot === value ? " selected" : "")}
        title={label} aria-label={label} aria-pressed={slot === value} disabled={!cloud}
        style={{ borderBottomColor: cloud?.color }} onClick={() => onChange(slot)}>{slot}</button>;
    })}</div>
    <button type="button" className={"orbit-none" + (!value ? " selected" : "")} aria-pressed={!value} onClick={() => onChange(0)}>None (0)</button>
    {!clouds.length && <p className="field-note">Create a Dyson Swarm orbit before launching.</p>}
  </>;
}
