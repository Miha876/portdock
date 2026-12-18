import { ArrowDown, ArrowRightLeft, Copy, Eraser, Play, RotateCw, Square, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatBytes, formatTime, formatUptime, stripAnsi } from "../lib/format";
import { useT } from "../lib/i18n";
import type { Status } from "../lib/types";
import { isActive, useStore } from "../store";
import { StatusDot } from "./ui";

const EMPTY: never[] = [];

export function ConsoleDrawer() {
  const { t, statusLabel } = useT();
  const id = useStore((s) => s.consoleId);
  const height = useStore((s) => s.consoleHeight);
  const setHeight = useStore((s) => s.setConsoleHeight);
  const openConsole = useStore((s) => s.openConsole);
  const [shownId, setShownId] = useState<string | null>(id);
  useEffect(() => { if (id) setShownId(id); }, [id]);
  const project = useStore((s) => s.projects.find((p) => p.id === shownId));
  const rt = useStore((s) => (shownId ? s.runtime[shownId] : undefined));
  const external = useStore((s) =>
    project && !isActive(s.runtime[project.id]?.status)
      ? s.radar.find((r) => r.port === project.port && r.managedBy === null)
      : undefined,
  );
  const lines = useStore((s) => (shownId ? s.logs[shownId] ?? EMPTY : EMPTY));
  const { startProject, stopProject, restartProject, takeoverProject, clearLogs, toast } = useStore.getState();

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

  const rawStatus = rt?.status ?? "stopped";
  const status: Status = !isActive(rawStatus) && external ? "external" : rawStatus;
  const active = isActive(rawStatus);

  return (
    <AnimatePresence>
      {id && (
        <motion.section
          className="drawer"
          style={{ height }}
          aria-label={t("consoleAria")}
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: "spring", stiffness: 420, damping: 38 }}
        >
      <div className="drawer-grip" onPointerDown={startDrag} />
      <div className="flex h-10 flex-none items-center gap-3 border-b border-line px-4">
        {project && (
          <>
            <StatusDot status={status} />
            <strong className="text-[13px]">{project.name}</strong>
            <span className="text-muted">{statusLabel(status)}</span>
            {(status === "running" || status === "no_http") && rt && (
              <span className="mono ml-2 flex gap-3 text-[11.5px] text-muted">
                <span>pid {rt.pid ?? "-"}</span>
                <span>{formatUptime(rt.uptimeSecs)}</span>
                {rt.pid !== null && (
                  <>
                    <span>{rt.cpu.toFixed(1)}% cpu</span>
                    <span>{formatBytes(rt.memBytes)}</span>
                  </>
                )}
              </span>
            )}
            {status === "external" && external && (
              <span className="mono ml-2 flex gap-3 text-[11.5px]" style={{ color: "var(--ext)" }}>
                <span>pid {external.pid}</span>
                <span>{external.processName}</span>
                <span>{formatBytes(external.memBytes)}</span>
              </span>
            )}
          </>
        )}
        <span className="flex-1" />
        {project && (
          <>
            {active ? (
              <>
                <button className="btn btn-sm" onClick={() => restartProject(project.id)}>
                  <RotateCw size={12} /> {t("btnRestart")}
                </button>
                <button className="btn btn-sm" onClick={() => stopProject(project.id)}>
                  <Square size={11} fill="currentColor" /> {t("btnStop")}
                </button>
              </>
            ) : status === "external" ? (
              <button
                className="btn btn-sm btn-primary"
                title={t("btnTakeoverTitle")}
                onClick={() => {
                  if (!external || !window.confirm(t("btnTakeoverTitle")+" · "+external.processName+" PID "+external.pid)) return;
                  toast(t("toastTakeoverStarted", { name: project.name, port: project.port }));
                  takeoverProject(project.id,external.pid,external.started);
                }}
              >
                <ArrowRightLeft size={12} /> {t("btnTakeover")}
              </button>
            ) : (
              <button className="btn btn-sm btn-primary" onClick={() => startProject(project.id)}>
                <Play size={11} fill="currentColor" /> {t("btnStart")}
              </button>
            )}
            <button
              className="icon-btn"
              title={t("tipCopyLog")}
              aria-label={t("tipCopyLog")}
              onClick={() => {
                navigator.clipboard
                  .writeText(lines.map((l) => `${formatTime(l.ts)} ${stripAnsi(l.text)}`).join("\n"))
                  .then(() => toast(t("toastLogCopied")));
              }}
            >
              <Copy size={14} />
            </button>
            <button
              className="icon-btn"
              title={t("tipClearLog")}
              aria-label={t("tipClearLog")}
              onClick={() => clearLogs(project.id)}
            >
              <Eraser size={14} />
            </button>
          </>
        )}
        <button className="icon-btn" title={t("tipCloseConsole")} aria-label={t("tipCloseConsole")} onClick={() => openConsole(null)}>
          <X size={15} />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="log" ref={scroller} onScroll={onScroll} role="log" aria-live="off">
          {lines.length === 0 && (
            <div className="px-4 py-3 text-faint" style={{ fontFamily: "var(--font-sans)" }}>
              {active
                ? t("consoleEmptyActive")
                : status === "external" && external
                  ? t("consoleEmptyExternal", { pid: external.pid, proc: external.processName })
                  : t("consoleEmptyStopped")}
            </div>
          )}
          {lines.map((l, i) => (
            <div key={i} className="log-line">
              <span className="log-ts">{formatTime(l.ts)}</span>
              <span className={l.stream === "stderr" ? "log-stderr" : l.stream === "system" ? "log-system" : ""}>
                {stripAnsi(l.text) || " "}
              </span>
            </div>
          ))}
        </div>
        <AnimatePresence>
          {detached && (
            <motion.button
              className="btn btn-sm absolute bottom-3 right-5 shadow-lg"
              initial={{ opacity: 0, y: 8, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.94 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              onClick={toBottom}
            >
              <ArrowDown size={13} /> {t("btnLatest")}
            </motion.button>
          )}
        </AnimatePresence>
      </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
