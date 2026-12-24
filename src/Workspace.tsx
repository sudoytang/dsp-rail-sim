import { useEffect, useLayoutEffect, useRef, useState } from "react";
import App from "./App";
import { SeedDialog } from "./components/SeedDialog";
import { createBlankConfig, createDspConfig } from "./simulation/config";
import { createGalaxy, type Galaxy } from "./simulation/galaxy";
import { parseConfig } from "./simulation/io";
import { openLibrary, type Library, type Session } from "./state/library";
import { MapStorage } from "./state/maps";
import { hydrate, useAppStore } from "./state/store";
import { storageKey } from "./storage";

const backup = "Storage unavailable. Export your active system before leaving this page.";

export function Workspace() {
  const [library, setLibrary] = useState<Library>();
  const [session, setSession] = useState<Session | null>(null);
  const [recent, setRecent] = useState<Galaxy[]>([]);
  const [busy, setBusy] = useState(true);
  const [seedOpen, setSeedOpen] = useState(false);
  const [problem, setProblem] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const lock = useRef(false);

  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setProblem("");
    try { await action(); }
    catch (error) { setProblem(String(error) + " Your existing data was kept. Retry or import a backup."); }
    finally { lock.current = false; setBusy(false); }
  }

  useEffect(() => {
    void run(async () => {
      const db = await openLibrary();
      setLibrary(db);
      setRecent(await db.list());
      const restored = await db.restore();
      if (restored) setSession(restored);
    });
  }, []);

  async function create(source: Galaxy["source"], config: Session["config"], others: Session["config"][] = []) {
    if (!library && others.length) throw new Error("Opening multiple systems requires browser storage.");
    const systems = [config, ...others];
    const galaxy = createGalaxy(source, systems.map((config, index) => ({ index, config })));
    if (library) await library.create(galaxy, systems);
    try { localStorage.setItem(storageKey("dsp-rail-sim-tab"), "setup"); } catch { /* private browsing */ }
    setSession({ galaxy, baseline: config, config, jobs: [], reports: {}, maps: [] });
  }

  const pick = () => file.current?.click();
  return <>
    <input type="file" multiple hidden ref={file} accept=".json,application/json" onChange={event => {
      const selected = Array.from(event.target.files ?? []);
      event.target.value = "";
      if (selected.length) void run(async () => {
        const [first, ...others] = await Promise.all(selected.map(async f => parseConfig(await f.text())));
        await create("json", first, others);
      });
    }} />
    {problem && <div className="library-error" role="alert">{problem}
      <button className="button secondary" onClick={() => location.reload()}>Retry</button>
      <button className="button secondary" onClick={() => setProblem("")}>Dismiss</button>
    </div>}
    {session ? <Editor key={JSON.stringify([session.galaxy.id, session.galaxy.active])}
      session={session} library={library} pick={pick} switchStar={active => void run(async () => {
        if (!library) return;
        const galaxy = { ...session.galaxy, active };
        const next = await library.load(galaxy);
        await library.select(galaxy);
        setSession(next);
      })} reset={() => void run(async () => {
        if (library) {
          await library.select(null);
          setRecent(await library.list());
        }
        setSession(null);
      })} /> :
      <main className="welcome">
        <section>
          <div className="brand-mark"><span /></div>
          <p className="eyebrow">EM-RAIL EJECTOR SIMULATOR</p>
          <h1>{busy ? "Opening library…" : "Choose a galaxy"}</h1>
          {!busy && <>
            <p>{library ? "Plans stay in this browser. Export a copy before clearing site data." : backup}</p>
            <div className="choices">
              {library && <button className="button primary" onClick={() => setSeedOpen(true)}>Generate from seed</button>}
              <button className="button secondary" onClick={() => void run(() => create("manual", createBlankConfig()))}>Create empty</button>
              <button className="button secondary" onClick={() => void run(() => create("demo", createDspConfig()))}>Explore demo</button>
              <button className="button secondary" onClick={pick}>Import JSON</button>
            </div>
            {seedOpen && library && <SeedDialog close={() => setSeedOpen(false)} accept={({ seed, starCount, algorithm }, systems, index) => {
              setSeedOpen(false);
              void run(async () => {
                const galaxy = createGalaxy("seed", systems, { generation: { seed, starCount, algorithm } });
                galaxy.active = galaxy.stars[index].id;
                const configs = systems.map(s => s.config);
                await library.create(galaxy, configs);
                const config = configs[index];
                setSession({ galaxy, baseline: config, config, jobs: [], reports: {}, maps: [] });
              });
            }} />}
            <p>Select multiple simulator JSON files with the same epoch to group stars in one galaxy.</p>
            {!!recent.length && <h2>Saved galaxies</h2>}
            {recent.map(g => <div className="saved-galaxy" key={g.id}>
              <button className="button secondary" onClick={() => void run(async () => {
                const next = await library!.load(g);
                await library!.select(g);
                setSession(next);
              })}>{g.stars.find(s => s.id === g.active)?.name} · {g.generation?.seed ?? g.source} · {g.id.slice(0, 6)}</button>
              <button className="button text-button" onClick={() => {
                if (confirm("Delete this galaxy, its plans, maps and reports permanently?")) void run(async () => {
                  await library!.remove(g.id);
                  setRecent(await library!.list());
                });
              }}>Delete</button>
            </div>)}
          </>}
        </section>
      </main>}
  </>;
}

function Editor({ session, library, reset, pick, switchStar }: {
  switchStar: (id: string) => void; session: Session; library?: Library; reset: () => void; pick: () => void;
}) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(!library);
  useLayoutEffect(() => {
    hydrate(session);
    setReady(true);
    if (!library) return;
    // Enqueue writes before switching systems, never look up the active ID asynchronously.
    return useAppStore.subscribe(({ config, calcJobs, reports }, previous) => {
      if (previous.config === config && previous.calcJobs === calcJobs && previous.reports === reports) return;
      void library.save(session, config, calcJobs, reports).catch(() => setFailed(true));
      Object.assign(session, { config, jobs: calcJobs, reports });
    });
  }, [library, session]);
  if (!ready) return null;
  return <MapStorage.Provider value={{ maps: session.maps, save: (id, value) => {
    void library?.map(session.galaxy, id, value).catch(() => setFailed(true));
  } }}>
    {failed && <div className="library-error" role="alert">{backup}</div>}
    <App switchStar={library ? switchStar : undefined} session={session} reset={reset} importJSON={pick} />
  </MapStorage.Provider>;
}
