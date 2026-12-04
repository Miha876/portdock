import { ExternalLink, FolderOpen, ImageOff, Pencil, Play, RotateCw, Square, Terminal } from "lucide-react";
import { useState } from "react";
import { api, errorMessage, thumbUrl } from "../lib/ipc";
import { formatBytes, formatUptime, kindLabel, shortPath } from "../lib/format";
import type { Project } from "../lib/types";
import { isActive, useStore } from "../store";
import { StatusDot, statusLabel } from "./ui";

function Thumb({ p, index }: { p: Project; index: number }) {
  void index;
  const rt = useStore((s) => s.runtime[p.id]);
  const thumb = useStore((s) => s.thumbs[p.id]);
  const busy = useStore((s) => s.thumbBusy[p.id]);
  const openConsole = useStore((s) => s.openConsole);
  const status = rt?.status ?? "stopped";
  const [loadedSrc, setLoadedSrc] = useState("");
  const src = thumb ? thumbUrl(thumb) : "";

  return (
    <button className="thumb" onClick={() => openConsole(p.id)} aria-label={`Open console for ${p.name}`}>
      {!thumb && (
        <div className="thumb-empty">
          <ImageOff size={20} strokeWidth={1.6} />
          <span>{status === "running" ? "Capturing preview..." : "No preview yet"}</span>
        </div>
      )}
      {thumb && (
        <img
          src={src} alt="" draggable={false}
          className={loadedSrc === src ? "loaded" : ""} onLoad={() => setLoadedSrc(src)}
        />
      )}
      {(status === "starting" || busy) && <div className="thumb-scan" />}
      <div className="thumb-overlay">
        <span className="pill">
          <StatusDot status={status} />
          <span key={status} className="swap">{statusLabel[status]}</span>
        </span>
        <span className="pill mono">:{p.port}</span>
      </div>
    </button>
  );
}

export function ProjectCard({ p, index }: { p: Project; index: number }) {
  const rt = useStore((s) => s.runtime[p.id]);
  const busy = useStore((s) => s.thumbBusy[p.id]);
  const { startProject, stopProject, refreshThumb, openConsole, openPanel } = useStore.getState();
  const status = rt?.status ?? "stopped";
  const active = isActive(status);
  const url = `http://localhost:${p.port}`;

  return (
    <article className="card card-enter" data-status={status} style={{ ["--i" as string]: Math.min(index, 8) }}>
      <Thumb p={p} index={index} />
      <div className="card-body">
        <div className="flex items-baseline gap-2">
          <h3 className="card-name m-0 min-w-0 flex-1" title={p.name}>{p.name}</h3>
          <span className="shrink-0 text-[11.5px] text-muted">{kindLabel[p.kind]}</span>
        </div>
        <div className="card-sub mono" title={p.path}>{shortPath(p.path, 3)}</div>
        <div className="stats mono">
          {status === "running" && rt ? (
            <>
              <span className="swap"><i>up</i>{formatUptime(rt.uptimeSecs)}</span>
              {rt.pid !== null ? (
                <>
                  <span className="swap"><i>cpu</i>{rt.cpu.toFixed(1)}%</span>
                  <span className="swap"><i>ram</i>{formatBytes(rt.memBytes)}</span>
                </>
              ) : (
                <span className="swap text-faint">in-process</span>
              )}
            </>
          ) : status === "starting" ? (
            <span className="swap text-muted">Waiting for :{p.port} to answer</span>
          ) : status === "error" ? (
            <span className="swap" style={{ color: "var(--err)" }}>Exited unexpectedly. See console.</span>
          ) : (
            <span className="truncate text-faint">{p.command ?? "Built-in static server"}</span>
          )}
        </div>
      </div>
      <div className="card-foot">
        {status === "starting" ? (
          <button className="btn btn-sm" disabled key="starting">
            <RotateCw size={13} className="spin" /> Starting
          </button>
        ) : active ? (
          <button className="btn btn-sm swap" key="stop" onClick={() => stopProject(p.id)}>
            <Square size={12} fill="currentColor" /> Stop
          </button>
        ) : (
          <button className="btn btn-sm btn-primary swap" key="start" onClick={() => startProject(p.id)}>
            <Play size={12} fill="currentColor" /> Start
          </button>
        )}
        <span className="flex-1" />
        <button className="icon-btn" title="Open in browser" aria-label="Open in browser" disabled={status !== "running"} onClick={() => api.openInBrowser(url).catch((e) => useStore.getState().toast(errorMessage(e), "error"))}>
          <ExternalLink size={15} />
        </button>
        <button className="icon-btn" title="Refresh preview" aria-label="Refresh preview" disabled={status !== "running" || busy} onClick={() => refreshThumb(p.id)}>
          <RotateCw size={15} className={busy ? "spin" : ""} />
        </button>
        <button className="icon-btn" title="Console" aria-label="Console" onClick={() => openConsole(p.id)}>
          <Terminal size={15} />
        </button>
        <button className="icon-btn" title="Open folder" aria-label="Open folder" onClick={() => api.openFolder(p.path).catch((e) => useStore.getState().toast(errorMessage(e), "error"))}>
          <FolderOpen size={15} />
        </button>
        <button className="icon-btn" title="Edit project" aria-label="Edit project" onClick={() => openPanel({ mode: "edit", projectId: p.id })}>
          <Pencil size={15} />
        </button>
      </div>
    </article>
  );
}
