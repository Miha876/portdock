import { ArrowDownToLine, ExternalLink, OctagonX, RefreshCw, Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatBytes } from "../lib/format";
import { useT } from "../lib/i18n";
import { api, errorMessage } from "../lib/ipc";
import type { RadarEntry } from "../lib/types";
import { useStore } from "../store";
import { ConfirmButton, Segmented } from "./ui";

const key = (e: RadarEntry) => `${e.port}:${e.pid}`;

export function RadarView() {
  const { t } = useT();
  const radar = useStore((s) => s.radar);
  const projects = useStore((s) => s.projects);
  const interval = useStore((s) => s.settings.radarIntervalSecs);
  const { rescan, toast, reloadProjects, openPanel } = useStore.getState();
  const [scope, setScope] = useState<"sites" | "http" | "all">("sites");
  const [q, setQ] = useState("");
  const [spinning, setSpinning] = useState(false);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return radar.filter((e) => {
      if (scope === "sites" && !e.isWebProject) return false;
      if (scope === "http" && !e.isWeb) return false;
      return (
        !needle ||
        String(e.port).includes(needle) ||
        e.processName.toLowerCase().includes(needle) ||
        (e.title ?? "").toLowerCase().includes(needle)
      );
    });
  }, [radar, scope, q]);

  // Rows that appear after the first paint get a one-shot highlight.
  const known = useRef<Set<string> | null>(null);
  const fresh = new Set<string>();
  if (known.current) for (const e of rows) if (!known.current.has(key(e))) fresh.add(key(e));
  useEffect(() => { known.current = new Set(rows.map(key)); });

  const sitesCount = radar.filter((e) => e.isWebProject).length;
  const httpCount = radar.filter((e) => e.isWeb).length;

  const doImport = async (e: RadarEntry) => {
    try {
      const p = await api.importRadarEntry(e.port, e.pid);
      await reloadProjects();
      toast(t("toastImported", { name: p.name }));
      openPanel({ mode: "edit", projectId: p.id });
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };
  const doKill = async (e: RadarEntry) => {
    try {
      await api.killPortProcess(e.port, e.pid,e.started);
      toast(t("toastStoppedProc", { proc: e.processName, port: e.port }));
      await rescan();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{t("radarTitle")}</h1>
          <div className="mt-0.5 flex items-center gap-2 text-[12px] text-muted tnum">
            <span className="dot dot-running" />
            {t("radarLiveSummary", { secs: interval, sites: sitesCount, http: httpCount, total: radar.length })}
          </div>
        </div>
        <span className="flex-1" />
        <label className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-2 text-faint" />
          <input
            className="input"
            style={{ width: 200, paddingLeft: 30 }}
            placeholder={t("radarFilterPlaceholder")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label={t("radarFilterAria")}
          />
        </label>
        <Segmented
          label={t("radarScopeAria")}
          value={scope}
          onChange={setScope}
          options={[
            { value: "sites", label: t("radarScopeSites") },
            { value: "http", label: t("radarScopeHttp") },
            { value: "all", label: t("radarScopeAll") },
          ]}
        />
        <button className="btn" onClick={async () => { setSpinning(true); await rescan(); setSpinning(false); }}>
          <RefreshCw size={13} className={spinning ? "spin" : ""} /> {t("btnScanNow")}
        </button>
      </header>
      <div className="page-scroll">
        <div className="table" role="table" aria-label={t("radarTableAria")}>
          <div className="tr th" role="row">
            <span>{t("colPort")}</span>
            <span>{t("colType")}</span>
            <span>{t("colProcess")}</span>
            <span>{t("colTitle")}</span>
            <span className="text-right">{t("colPid")}</span>
            <span className="text-right">{t("colMemory")}</span>
            <span />
          </div>
          {rows.length === 0 && (
            <div className="px-4 py-10 text-center text-muted">
              {radar.length === 0
                ? t("radarEmptyScanning")
                : q.trim()
                  ? t("radarEmptyFilter")
                  : scope === "sites"
                    ? t("radarEmptySites")
                    : t("radarEmptyHttp")}
            </div>
          )}
          <AnimatePresence initial={false}>
            {rows.map((e) => {
              const inLibrary = projects.some((p) => p.port === e.port);
              const managed = e.managedBy !== null;
              return (
                <motion.div
                  key={key(e)}
                  layout="position"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className={`tr body ${fresh.has(key(e)) ? "row-new" : ""}`}
                  role="row"
                >
                <span className="mono font-semibold">:{e.port}</span>
                <span>
                  {managed ? (
                    <span className="chip chip-ok">{t("chipPortDock")}</span>
                  ) : e.isWebProject ? (
                    <span className="chip chip-accent">{t("chipSite")}</span>
                  ) : e.isWeb ? (
                    <span className="chip">
                      {t("chipHttp")}{e.httpStatus ? ` ${e.httpStatus}` : ""}
                    </span>
                  ) : (
                    <span className="chip">{t("chipTcp")}</span>
                  )}
                </span>
                <span className="cell-trunc" title={e.exePath ?? e.processName}>
                  {e.processName}
                  {e.exePath && <span className="mono ml-2 text-[11px] text-faint">{e.exePath.split(/[\\/]/).slice(-2, -1)[0]}</span>}
                </span>
                <span className="cell-trunc text-muted" title={e.title ?? ""}>
                  {e.title ?? (e.isWeb ? t("noTitle") : "")}
                </span>
                <span className="mono text-right text-muted">{e.pid}</span>
                <span className="mono text-right text-muted">{formatBytes(e.memBytes)}</span>
                <span className="row-actions">
                  {e.isWeb && (
                    <button
                      className="icon-btn"
                      title={t("tipOpenBrowser")}
                      aria-label={t("tipOpenBrowser")}
                      onClick={() => api.openInBrowser(`http://localhost:${e.port}`).catch((err) => toast(errorMessage(err), "error"))}
                    >
                      <ExternalLink size={14} />
                    </button>
                  )}
                  {e.isWeb && !managed && !inLibrary && (
                    <button className="btn btn-sm btn-ghost" onClick={() => doImport(e)}>
                      <ArrowDownToLine size={13} /> {t("btnImport")}
                    </button>
                  )}
                  {!managed && (
                    <ConfirmButton
                      small
                      label={t("btnKill")}
                      armedLabel={t("btnKillConfirm")}
                      icon={<OctagonX size={13} />}
                      onConfirm={() => doKill(e)}
                    />
                  )}
                </span>
              </motion.div>
            );
          })}
          </AnimatePresence>
        </div>
      </div>
    </>
  );
}
