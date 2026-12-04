import { ArrowDownToLine, ExternalLink, OctagonX, RefreshCw, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../lib/ipc";
import { formatBytes } from "../lib/format";
import type { RadarEntry } from "../lib/types";
import { useStore } from "../store";
import { ConfirmButton, Segmented } from "./ui";

const key = (e: RadarEntry) => `${e.port}:${e.pid}`;

export function RadarView() {
  const radar = useStore((s) => s.radar);
  const projects = useStore((s) => s.projects);
  const interval = useStore((s) => s.settings.radarIntervalSecs);
  const { rescan, toast, reloadProjects, openPanel } = useStore.getState();
  const [scope, setScope] = useState<"web" | "all">("web");
  const [q, setQ] = useState("");
  const [spinning, setSpinning] = useState(false);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return radar.filter((e) => (scope === "all" || e.isWeb) &&
      (!needle || String(e.port).includes(needle) || e.processName.toLowerCase().includes(needle) || (e.title ?? "").toLowerCase().includes(needle)));
  }, [radar, scope, q]);

  // Rows that appear after the first paint get a one-shot highlight.
  const known = useRef<Set<string> | null>(null);
  const fresh = new Set<string>();
  if (known.current) for (const e of rows) if (!known.current.has(key(e))) fresh.add(key(e));
  useEffect(() => { known.current = new Set(rows.map(key)); });

  const webCount = radar.filter((e) => e.isWeb).length;

  const doImport = async (e: RadarEntry) => {
    try {
      const p = await api.importRadarEntry(e.port, e.pid);
      await reloadProjects();
      toast(`Imported ${p.name}. Review it before first start.`);
      openPanel({ mode: "edit", projectId: p.id });
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };
  const doKill = async (e: RadarEntry) => {
    try {
      await api.killPortProcess(e.port, e.pid);
      toast(`Stopped ${e.processName} on :${e.port}`);
      await rescan();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Radar</h1>
          <div className="mt-0.5 flex items-center gap-2 text-[12px] text-muted tnum">
            <span className="dot dot-running" />
            Live, every {interval} s. {radar.length} listening, {webCount} answer over HTTP.
          </div>
        </div>
        <span className="flex-1" />
        <label className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-2 text-faint" />
          <input className="input" style={{ width: 200, paddingLeft: 30 }} placeholder="Port, process or title" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter ports" />
        </label>
        <Segmented label="Scope" value={scope} onChange={setScope} options={[{ value: "web", label: "Web servers" }, { value: "all", label: "All ports" }]} />
        <button className="btn" onClick={async () => { setSpinning(true); await rescan(); setSpinning(false); }}>
          <RefreshCw size={13} className={spinning ? "spin" : ""} /> Scan now
        </button>
      </header>
      <div className="page-scroll">
        <div className="table" role="table" aria-label="Listening ports">
          <div className="tr th" role="row">
            <span>Port</span><span>Type</span><span>Process</span><span>Title</span><span className="text-right">PID</span><span className="text-right">Memory</span><span />
          </div>
          {rows.length === 0 && (
            <div className="px-4 py-10 text-center text-muted">
              {radar.length === 0 ? "Scanning for listening ports..." : scope === "web" ? "No local web servers are running. Start one and it shows up here within a few seconds." : "Nothing matches that filter."}
            </div>
          )}
          {rows.map((e) => {
            const inLibrary = projects.some((p) => p.port === e.port);
            const managed = e.managedBy !== null;
            return (
              <div key={key(e)} className={`tr body ${fresh.has(key(e)) ? "row-new" : ""}`} role="row">
                <span className="mono font-semibold">:{e.port}</span>
                <span>
                  {managed ? <span className="chip chip-ok">PortDock</span> : e.isWeb ? <span className="chip chip-accent">Web</span> : <span className="chip">TCP</span>}
                </span>
                <span className="cell-trunc" title={e.exePath ?? e.processName}>
                  {e.processName}
                  {e.exePath && <span className="mono ml-2 text-[11px] text-faint">{e.exePath.split(/[\\/]/).slice(-2, -1)[0]}</span>}
                </span>
                <span className="cell-trunc text-muted" title={e.title ?? ""}>{e.title ?? (e.isWeb ? "No title" : "")}</span>
                <span className="mono text-right text-muted">{e.pid}</span>
                <span className="mono text-right text-muted">{formatBytes(e.memBytes)}</span>
                <span className="row-actions">
                  {e.isWeb && (
                    <button className="icon-btn" title="Open in browser" aria-label={`Open port ${e.port} in browser`} onClick={() => api.openInBrowser(`http://localhost:${e.port}`).catch((err) => toast(errorMessage(err), "error"))}>
                      <ExternalLink size={14} />
                    </button>
                  )}
                  {e.isWeb && !managed && !inLibrary && (
                    <button className="btn btn-sm btn-ghost" onClick={() => doImport(e)}><ArrowDownToLine size={13} /> Import</button>
                  )}
                  {!managed && (
                    <ConfirmButton small label="Kill" armedLabel="Confirm kill" icon={<OctagonX size={13} />} onConfirm={() => doKill(e)} />
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

