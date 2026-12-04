import { ArrowRightLeft, ExternalLink, FolderOpen, ImageOff, Pencil, Play, RotateCw, Square, Terminal } from "lucide-react";
import { useState } from "react";
import { formatBytes, formatUptime, shortPath } from "../lib/format";
import { useT } from "../lib/i18n";
import { api, errorMessage, thumbUrl } from "../lib/ipc";
import type { Project, Status } from "../lib/types";
import { isActive, useStore } from "../store";
import { ConfirmButton, StatusDot } from "./ui";

function Thumb({ p, status }: { p: Project; status: Status }) {
  const { t, statusLabel } = useT();
  const thumb = useStore((s) => s.thumbs[p.id]);
  const busy = useStore((s) => s.thumbBusy[p.id]);
  const openConsole = useStore((s) => s.openConsole);
  const [loadedSrc, setLoadedSrc] = useState("");
  const src = thumb ? thumbUrl(thumb) : "";

  return (
    <button className="thumb" onClick={() => openConsole(p.id)} aria-label={t("openConsoleAria", { name: p.name })}>
      {!thumb && (
        <div className="thumb-empty">
          <ImageOff size={20} strokeWidth={1.6} />
          <span>{status === "running" || status === "external" ? t("capturingPreview") : t("noPreviewYet")}</span>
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
          <span key={status} className="swap">{statusLabel(status)}</span>
        </span>
        <span className="pill mono">:{p.port}</span>
      </div>
    </button>
  );
}

export function ProjectCard({ p, index }: { p: Project; index: number }) {
  const { t, kindLabel } = useT();
  const rt = useStore((s) => s.runtime[p.id]);
  const external = useStore((s) =>
    !isActive(s.runtime[p.id]?.status)
      ? s.radar.find((r) => r.port === p.port && r.managedBy === null)
      : undefined,
  );
  const busy = useStore((s) => s.thumbBusy[p.id]);
  const { startProject, stopProject, takeoverProject, stopExternalProcess, refreshThumb, openConsole, openPanel, toast } =
    useStore.getState();

  const rawStatus = rt?.status ?? "stopped";
  const status: Status = !isActive(rawStatus) && external ? "external" : rawStatus;
  const active = isActive(rawStatus);
  const reachable = status === "running" || status === "external";
  const url = `http://localhost:${p.port}`;

  return (
    <article className="card card-enter" data-status={status} style={{ ["--i" as string]: Math.min(index, 8) }}>
      <Thumb p={p} status={status} />
      <div className="card-body">
        <div className="flex items-baseline gap-2">
          <h3 className="card-name m-0 min-w-0 flex-1" title={p.name}>{p.name}</h3>
          <span className="shrink-0 text-[11.5px] text-muted">{kindLabel(p.kind)}</span>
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
                <span className="swap text-faint">{t("inProcess")}</span>
              )}
            </>
          ) : status === "external" && external ? (
            <span className="swap truncate" style={{ color: "var(--ext)" }} title={external.exePath ?? external.processName}>
              {t("externalMeta", { pid: external.pid, proc: external.processName, ram: formatBytes(external.memBytes) })}
            </span>
          ) : status === "starting" ? (
            <span className="swap text-muted">{t("waitingForPort", { port: p.port })}</span>
          ) : status === "error" ? (
            <span className="swap" style={{ color: "var(--err)" }}>{t("crashedHint")}</span>
          ) : (
            <span className="truncate text-faint">{p.command ?? t("builtInStatic")}</span>
          )}
        </div>
      </div>
      <div className="card-foot">
        {status === "starting" ? (
          <button className="btn btn-sm" disabled key="starting">
            <RotateCw size={13} className="spin" /> {t("btnStarting")}
          </button>
        ) : active ? (
          <button className="btn btn-sm swap" key="stop" onClick={() => stopProject(p.id)}>
            <Square size={12} fill="currentColor" /> {t("btnStop")}
          </button>
        ) : status === "external" && external ? (
          <div className="flex items-center gap-1.5" key="external">
            <button
              className="btn btn-sm btn-primary swap"
              title={t("btnTakeoverTitle")}
              onClick={() => {
                toast(t("toastTakeoverStarted", { name: p.name, port: p.port }));
                takeoverProject(p.id);
              }}
            >
              <ArrowRightLeft size={12} /> {t("btnTakeover")}
            </button>
            <ConfirmButton
              small
              label={t("btnStopExternal")}
              armedLabel={t("btnStopExternalConfirm")}
              onConfirm={async () => {
                await stopExternalProcess(p.port, external.pid);
                toast(t("toastStoppedExternal", { port: p.port }));
              }}
            />
          </div>
        ) : (
          <button className="btn btn-sm btn-primary swap" key="start" onClick={() => startProject(p.id)}>
            <Play size={12} fill="currentColor" /> {t("btnStart")}
          </button>
        )}
        <span className="flex-1" />
        <button
          className="icon-btn" title={t("tipOpenBrowser")} aria-label={t("tipOpenBrowser")}
          disabled={!reachable}
          onClick={() => api.openInBrowser(url).catch((e) => toast(errorMessage(e), "error"))}
        >
          <ExternalLink size={15} />
        </button>
        <button
          className="icon-btn" title={t("tipRefreshPreview")} aria-label={t("tipRefreshPreview")}
          disabled={!reachable || busy}
          onClick={() => refreshThumb(p.id)}
        >
          <RotateCw size={15} className={busy ? "spin" : ""} />
        </button>
        <button className="icon-btn" title={t("tipConsole")} aria-label={t("tipConsole")} onClick={() => openConsole(p.id)}>
          <Terminal size={15} />
        </button>
        <button
          className="icon-btn" title={t("tipOpenFolder")} aria-label={t("tipOpenFolder")}
          onClick={() => api.openFolder(p.path).catch((e) => toast(errorMessage(e), "error"))}
        >
          <FolderOpen size={15} />
        </button>
        <button className="icon-btn" title={t("tipEditProject")} aria-label={t("tipEditProject")} onClick={() => openPanel({ mode: "edit", projectId: p.id })}>
          <Pencil size={15} />
        </button>
      </div>
    </article>
  );
}
