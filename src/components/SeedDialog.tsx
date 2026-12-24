import { useEffect, useRef, useState } from "react";
import { validateSeed, type generate, type SeedRequest } from "../simulation/generate";
import { Modal } from "./Modal";

type Catalog = Awaited<ReturnType<typeof generate>>;

export function SeedDialog({ close, accept }: {
  close: () => void;
  accept: (request: SeedRequest, systems: Catalog, index: number) => void;
}) {
  const [seed, setSeed] = useState("");
  const [count, setCount] = useState("64");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [catalog, setCatalog] = useState<Catalog>();
  const [index, setIndex] = useState(0);
  const worker = useRef<Worker | null>(null);
  const request = { seed: Number(seed), starCount: Number(count), epochTick: 0, algorithm: 20200403 };
  useEffect(() => () => {
    worker.current?.terminate();
    worker.current = null;
  }, []);

  function preview() {
    setError("");
    try {
      if (!/^\d{1,8}$/.test(seed)) throw new Error("Enter one to eight digits.");
      validateSeed(request);
      const task = new Worker(new URL("../simulation/generate.worker.ts", import.meta.url), { type: "module" });
      worker.current = task;
      setBusy(true);
      const finish = (result: { systems?: Catalog; error?: string }) => {
        if (worker.current !== task) return;
        task.terminate();
        worker.current = null;
        setBusy(false);
        setCatalog(result.systems);
        setError(result.error ?? "");
      };
      task.onmessage = event => finish(event.data);
      task.onerror = () => finish({ error: "Could not start the local generator." });
      task.postMessage(request);
    } catch (e) { setError(String(e)); }
  }

  return <Modal title="Generate from seed" eyebrow="VANILLA · 20200403" onClose={close}>
    <p className="dialog-description">Standard settings, no buildings. Star names may differ by language. Accuracy outside the starting system is experimental.</p>
    <form onSubmit={e => { e.preventDefault(); if (!busy && !catalog) preview(); }}>
      <div className="field-pair">
        <label className="field"><span>Galaxy seed</span><input autoFocus inputMode="numeric" required value={seed}
          disabled={busy || !!catalog} onChange={e => setSeed(e.target.value)} /></label>
        <label className="field"><span>Star count</span><input type="number" min={32} max={64} required value={count}
          disabled={busy || !!catalog} onChange={e => setCount(e.target.value)} /></label>
      </div>
      {busy && <p role="status">Generating systems on this device…</p>}
      {error && <p role="alert">{error}</p>}
      {catalog && <>
        <label className="field"><span>Starting system</span><select value={index} onChange={e => setIndex(+e.target.value)}>
          {catalog.map(s => <option value={s.index} key={s.index}>{s.index} · {s.config.star.name} · {s.config.bodies.length} bodies</option>)}
        </select></label>
        <p className="dialog-description">{catalog.length} stars · {catalog.reduce((n, s) => n + s.config.bodies.length, 0)} planets and satellites. A separate copy will be saved in this browser.</p>
      </>}
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={close}>Cancel</button>
        {catalog ? <>
          <button type="button" className="button secondary" onClick={() => { setCatalog(undefined); setIndex(0); }}>Edit</button>
          <button type="button" className="button primary" onClick={() => accept(request, catalog, index)}>Create galaxy</button>
        </> : <button className="button primary" type="submit" disabled={busy}>Preview</button>}
      </div>
    </form>
  </Modal>;
}
