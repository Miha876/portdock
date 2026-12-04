import { ArrowDown, Copy, Eraser, RotateCw, Square, Play, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatBytes, formatTime, formatUptime, stripAnsi } from "../lib/format";
import { isActive, useStore } from "../store";
import { StatusDot, statusLabel } from "./ui";

const EMPTY: never[] = [];

export function ConsoleDrawer() {
  const id = useStore((s) => s.consoleId);
  const height = useStore((s) => s.consoleHeight);
  const setHeight = useStore((s) => s.setConsoleHeight);
  const openConsole = useStore((s) => s.openConsole);
  // Keep showing the last project while the drawer slides out.
  const [shownId, setShownId] = useState<string | null>(id);
  useEffect(() => { if (id) setShownId(id); }, [id]);
  const project = useStore((s) => s.projects.find((p) => p.id === shownId));
  const rt = useStore((s) => (shownId ? s.runtime[shownId] : undefined));
  const lines = useStore((s) => (shownId ? s.logs[shownId] ?? EMPTY : EMPTY));
  const { startProject, stopProject, restartProject, clearLogs, toast } = useStore.getState();

  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [detached, setDetached] = useState(false);

  const onScroll = () => {
    const el = scroller.current!;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    stick.current = atBottom;
    setDetached(!atBottom);
  };
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines.length, shownId, id]);

  const toBottom = () => {
    const el = scroller.current!;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const startDrag = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const move = (ev: PointerEvent) => setHeight(Math.min(Math.max(160, startH + (startY - ev.clientY)), window.innerHeight - 160));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }, [height, setHeight]);

  const status = rt?.status ?? "stopped";
  const active = isActive(status);

  return (
    <section className={`drawer ${id ? "open" : ""}`} style={{ height }} aria-label="Console" aria-hidden={!id}>
      <div className="drawer-grip" onPointerDown={startDrag} />
      <div className="flex h-10 flex-none items-center gap-3 border-b border-line px-4">
        {project && (
          <>
            <StatusDot status={status} />
            <strong className="text-[13px]">{project.name}</strong>
            <span className="text-muted">{statusLabel[status]}</span>
            {status === "running" && rt && (
              <span className="mono ml-2 flex gap-3 text-[11.5px] text-muted">
                <span>pid {rt.pid ?? "-"}</span>
                <span>{formatUptime(rt.uptimeSecs)}</span>
                <span>{rt.cpu.toFixed(1)}% cpu</span>
                <span>{formatBytes(rt.memBytes)}</span>
              </span>
            )}
          </>
        )}
        <span className="flex-1" />
        {project && (
          <>
            {active ? (
              <>
                <button className="btn btn-sm" onClick={() => restartProject(project.id)}><RotateCw size={12} /> Restart</button>
                <button className="btn btn-sm" onClick={() => stopProject(project.id)}><Square size={11} fill="currentColor" /> Stop</button>
              </>
            ) : (
              <button className="btn btn-sm btn-primary" onClick={() => startProject(project.id)}><Play size={11} fill="currentColor" /> Start</button>
            )}
            <button className="icon-btn" title="Copy log" aria-label="Copy log" onClick={() => {
              navigator.clipboard.writeText(lines.map((l) => `${formatTime(l.ts)} ${stripAnsi(l.text)}`).join("\n")).then(() => toast("Log copied"));
            }}><Copy size={14} /></button>
            <button className="icon-btn" title="Clear log" aria-label="Clear log" onClick={() => clearLogs(project.id)}><Eraser size={14} /></button>
          </>
        )}
        <button className="icon-btn" title="Close console (Esc)" aria-label="Close console" onClick={() => openConsole(null)}><X size={15} /></button>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="log" ref={scroller} onScroll={onScroll} role="log" aria-live="off">
          {lines.length === 0 && (
            <div className="px-4 py-3 text-faint" style={{ fontFamily: "var(--font-sans)" }}>
              {active ? "Waiting for output..." : "No output yet. Start the project to see its logs here."}
            </div>
          )}
          {lines.map((l, i) => (
            <div key={i} className="log-line">
              <span className="log-ts">{formatTime(l.ts)}</span>
              <span className={l.stream === "stderr" ? "log-stderr" : l.stream === "system" ? "log-system" : ""}>{stripAnsi(l.text) || " "}</span>
            </div>
          ))}
        </div>
        {detached && (
          <button className="btn btn-sm swap absolute bottom-3 right-5 shadow-lg" onClick={toBottom}>
            <ArrowDown size={13} /> Latest
          </button>
        )}
      </div>
    </section>
  );
}
