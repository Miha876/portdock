import { ProjectTools } from "./Workspace";
import {
  ArrowRightLeft, Code2, ExternalLink, FolderOpen, ImageOff, MoreHorizontal, Pencil, Pin, Play, QrCode, RotateCw, Square, SquareTerminal, Terminal,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { formatBytes, formatUptime, shortPath } from "../lib/format";
import { useT } from "../lib/i18n";
import { api, errorMessage, thumbUrl } from "../lib/ipc";
import type { Project, Status } from "../lib/types";
import { isActive, useStore } from "../store";
import { QrModal } from "./QrModal";
import { ConfirmButton, StatusDot } from "./ui";

function Thumb({
  p, status, onAction,
}: { p: Project; status: Status; onAction: () => void }) {
  const { t, statusLabel } = useT();
  const thumb = useStore((s) => s.thumbs[p.id]);
  const busy = useStore((s) => s.thumbBusy[p.id]);
  const [loadedSrc, setLoadedSrc] = useState("");
  const src = thumb ? thumbUrl(thumb) : "";

  const reachable = status === "running" || status === "external";
  const cta = reachable
    ? { label: t("btnOpen"), icon: <ExternalLink size={14} />, primary: false, aria: `${t("btnOpen")} ${p.name}` }
    : status === "stopped"
      ? { label: t("btnStart"), icon: <Play size={13} fill="currentColor" />, primary: true, aria: `${t("btnStart")} ${p.name}` }
      : status === "no_http"
        ? { label: t("btnOpenLog"), icon: <Terminal size={14} />, primary: true, aria: t("openConsoleAria", { name: p.name }) }
        : { label: t("tipConsole"), icon: <Terminal size={14} />, primary: false, aria: t("openConsoleAria", { name: p.name }) };

  return (
    <button className="thumb" onClick={onAction} aria-label={cta.aria}>
      {!thumb && (
        <div className="thumb-empty">
          <ImageOff size={20} strokeWidth={1.6} />
          <span>{reachable ? t("capturingPreview") : t("noPreviewYet")}</span>
        </div>
      )}
      {thumb && (
        <img
          src={src} alt="" draggable={false}
          className={loadedSrc === src ? "loaded" : ""} onLoad={() => setLoadedSrc(src)}
        />
      )}
      {(status === "starting" || busy) && <div className="thumb-scan" />}
      <div className="thumb-hover" aria-hidden="true">
        <span className={`thumb-cta ${cta.primary ? "primary" : ""}`}>
          {cta.icon} {cta.label}
        </span>
      </div>
      <div className="thumb-overlay">
        <span className="pill">
          <StatusDot status={status} />
          <span key={status} className="swap">{statusLabel(status)}</span>
        </span>
        <span className="pill mono">:{p.port}</span>
      </div>
    </button>
  );
}

export function ProjectCard({ p, index }: { p: Project; index: number }) {
  const { t, kindLabel, statusLabel, lang } = useT();
  const rt = useStore((s) => s.runtime[p.id]);
  const external = useStore((s) =>
    !isActive(s.runtime[p.id]?.status)
      ? s.radar.find((r) => r.port === p.port && r.managedBy === null)
      : undefined,
  );
  const busy = useStore((s) => s.thumbBusy[p.id]);
  const [branch,setBranch]=useState("");
  useEffect(()=>{let mounted=true; api.projectBranch(p.id).then(name=>{if(mounted)setBranch(name)}).catch(()=>{});return ()=>{mounted=false}},[p.id,p.path,rt?.status]);
  const [qrOpen, setQrOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { startProject, stopProject, takeoverProject, toggleProjectPin, stopExternalProcess, refreshThumb, openConsole, openPanel, toast } =
    useStore.getState();

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const runMenuAction = (fn: () => void) => {
    setMenuOpen(false);
    fn();
  };

  const rawStatus = rt?.status ?? "stopped";
  const status: Status = !isActive(rawStatus) && external ? "external" : rawStatus;
  const active = isActive(rawStatus);
  const reachable = status === "running" || status === "external";
  const url = `http://localhost:${p.port}`;

  const onThumbClick = () => {
    if (reachable) {
      api.openInBrowser(url).catch((e) => toast(errorMessage(e), "error"));
    } else if (status === "stopped") {
      startProject(p.id);
    } else {
      openConsole(p.id);
    }
  };

  return (
    <motion.article
      layout
      className={`card ${menuOpen ? "card-menu-open" : ""}`}
      data-status={status}
      initial={{ opacity: 0, y: 10, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.24, delay: Math.min(index, 6) * 0.03, ease: [0.16, 1, 0.3, 1] }}
    >
      <Thumb p={p} status={status} onAction={onThumbClick} />
      <div className="card-body">
        <div className="flex items-center gap-1.5">
          {p.pinned && (
            <span className="card-pin-badge" title={t("tipUnpin")} aria-label={t("pinnedAria")}>
              <Pin size={12} fill="currentColor" />
            </span>
          )}
          <h3 className="card-name m-0 min-w-0 flex-1" title={p.name}>{p.name}</h3>
          <span className="shrink-0 text-[11.5px] text-muted">{kindLabel(p.kind)}</span>
        </div>
        <div className="card-sub mono" title={p.path}>{branch&&<span className="pd-branch" title={branch}>⑂ {branch}</span>}{shortPath(p.path, 3)}</div>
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
                <span className="swap text-faint">{t("inProcess")}</span>
              )}
            </>
          ) : status === "external" && external ? (
            <span className="swap truncate" style={{ color: "var(--ext)" }} title={external.exePath ?? external.processName}>
              {t("externalMeta", { pid: external.pid, proc: external.processName, ram: formatBytes(external.memBytes) })}
            </span>
          ) : status === "starting" ? (
            <span className="swap text-muted">{t("waitingForPort", { port: p.port })}</span>
          ) : status === "no_http" ? (
            <span className="swap truncate" style={{ color: "var(--accent-fg)" }} title={t("noHttpHint")}>
              {t("noHttpHint")}
            </span>
          ) : status === "error" ? (
            <span className="swap" style={{ color: "var(--err)" }}>{t("crashedHint")}</span>
          ) : (
            <span className="truncate text-faint">{p.command ?? t("builtInStatic")}</span>
          )}
        </div>
      </div>
      <div className="dock-port">
        <code>:{p.port}</code>
        <span><i className={"dot dot-" + status} />{statusLabel(status)}</span>
      </div>
      <div className="card-foot">
        <div className="card-foot-primary">
          {status === "starting" ? (
            <button className="btn btn-sm" disabled key="starting">
              <RotateCw size={13} className="spin" /> {t("btnStarting")}
            </button>
          ) : status === "no_http" ? (
            <div className="flex items-center gap-1.5" key="no-http">
              <button className="btn btn-sm btn-primary swap" onClick={() => openConsole(p.id)}>
                <Terminal size={12} /> {t("btnOpenLog")}
              </button>
              <button className="btn btn-sm swap" onClick={() => stopProject(p.id)}>
                <Square size={12} fill="currentColor" /> {t("btnStop")}
              </button>
            </div>
          ) : active ? (
            <button className="btn btn-sm swap" key="stop" onClick={() => stopProject(p.id)}>
              <Square size={12} fill="currentColor" /> {t("btnStop")}
            </button>
          ) : status === "external" && external ? (
            <div className="flex items-center gap-1.5" key="external">
              <ConfirmButton small key={external.pid}
                icon={<ArrowRightLeft size={12} />}
                label={t("btnTakeover")}
                armedLabel={lang === "ru" ? "Завершить PID " + external.pid + "?" : "Stop PID " + external.pid + "?"}
                onConfirm={() => {
                  toast(t("toastTakeoverStarted", { name: p.name, port: p.port }));
                  takeoverProject(p.id,external.pid,external.started);
                }} />
              <ConfirmButton
                small
                label={t("btnStopExternal")}
                armedLabel={t("btnStopExternalConfirm")}
                onConfirm={async () => {
                  await stopExternalProcess(p.port, external.pid,external.started);
                  toast(t("toastStoppedExternal", { port: p.port }));
                }}
              />
            </div>
          ) : (
            <button className="btn btn-sm btn-primary swap" key="start" onClick={() => startProject(p.id)}>
              <Play size={12} fill="currentColor" /> {t("btnStart")}
            </button>
          )}
        </div>
        <div className="card-actions"><ProjectTools p={p}/>
          <button className="icon-btn" title={t("tipConsole")} aria-label={t("tipConsole")} onClick={() => openConsole(p.id)}>
            <Terminal size={15} />
          </button>
          <button
            className="icon-btn" title={t("tipOpenEditor")} aria-label={t("tipOpenEditor")}
            onClick={() =>
              api.openInEditor(p.path).catch((e) => {
                const msg = errorMessage(e);
                toast(msg.includes("not found in PATH") ? t("errVsCodeNotFound") : msg, "error");
              })
            }
          >
            <Code2 size={15} />
          </button>
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              className={`icon-btn ${menuOpen ? "is-open" : ""}`}
              title={t("tipMoreActions")}
              aria-label={t("tipMoreActions")}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <MoreHorizontal size={15} />
            </button>
            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  className="popover popover-up card-menu"
                  role="menu"
                  aria-label={t("tipMoreActions")}
                  initial={{ opacity: 0, y: 4, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.97 }}
                  transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="popover-item"
                    disabled={!reachable}
                    onClick={() => runMenuAction(() => {
                      api.openInBrowser(url).catch((e) => toast(errorMessage(e), "error"));
                    })}
                  >
                    <ExternalLink size={14} /> {t("tipOpenBrowser")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="popover-item"
                    disabled={!reachable}
                    onClick={() => runMenuAction(() => setQrOpen(true))}
                  >
                    <QrCode size={14} /> {t("menuOpenPhoneQr")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="popover-item"
                    onClick={() => runMenuAction(() => {
                      api.openInTerminal(p.path).catch((e) => toast(errorMessage(e), "error"));
                    })}
                  >
                    <SquareTerminal size={14} /> {t("tipOpenTerminal")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="popover-item"
                    onClick={() => runMenuAction(() => {
                      api.openFolder(p.path).catch((e) => toast(errorMessage(e), "error"));
                    })}
                  >
                    <FolderOpen size={14} /> {t("tipOpenFolder")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="popover-item"
                    disabled={!reachable || busy}
                    onClick={() => runMenuAction(() => refreshThumb(p.id))}
                  >
                    <RotateCw size={14} className={busy ? "spin" : ""} /> {t("tipRefreshPreview")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={`popover-item ${p.pinned ? "is-accent" : ""}`}
                    onClick={() => runMenuAction(() => toggleProjectPin(p.id))}
                  >
                    <Pin size={14} fill={p.pinned ? "currentColor" : "none"} /> {p.pinned ? t("tipUnpin") : t("tipPin")}
                  </button>
                  <div className="popover-sep" />
                  <button
                    type="button"
                    role="menuitem"
                    className="popover-item"
                    onClick={() => runMenuAction(() => openPanel({ mode: "edit", projectId: p.id }))}
                  >
                    <Pencil size={14} /> {t("menuEdit")}
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
      <AnimatePresence>{qrOpen && <QrModal p={p} onClose={() => setQrOpen(false)} />}</AnimatePresence>
    </motion.article>
  );
}
