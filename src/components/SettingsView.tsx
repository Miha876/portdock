import { Bug, Copy, Download, ExternalLink, LoaderCircle, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatBytes } from "../lib/format";
import { useT } from "../lib/i18n";
import { api, errorMessage } from "../lib/ipc";
import type { Settings } from "../lib/types";
import { isActive, useStore } from "../store";
import { Field, Segmented, Switch } from "./ui";

const GITHUB_REPO_URL = "https://github.com/Miha876/portdock";
const GITHUB_BUG_REPORT_URL = `${GITHUB_REPO_URL}/issues/new`;
const TELEGRAM_CHANNEL_URL = "https://t.me/PortDock";

function maskUserPaths(text: string): string {
  return text
    .replace(/([A-Za-z]:\\Users\\)[^\\/\s"']+/gi, "$1<user>")
    .replace(/(\/(?:Users|home)\/)[^\\/\s"']+/g, "$1<user>");
}

function buildDiagnosticsReport(): string {
  const { appInfo, projects, runtime, logs } = useStore.getState();
  const activeCount = projects.filter((p) => isActive(runtime[p.id]?.status)).length;
  const crashedCount = projects.filter((p) => runtime[p.id]?.status === "error").length;
  const projectNames = new Map(projects.map((p) => [p.id, p.name]));

  const recentLogs = Object.values(logs)
    .flat()
    .sort((a, b) => a.ts - b.ts)
    .slice(-40)
    .map((l) => {
      const time = new Date(l.ts).toISOString().slice(11, 19);
      const name = projectNames.get(l.id) ?? l.id;
      return `[${time}] [${name}] [${l.stream}] ${maskUserPaths(l.text)}`;
    });

  const versionLine = appInfo.buildDate
    ? `v${appInfo.version} (${appInfo.gitHash}, ${appInfo.buildDate})`
    : `v${appInfo.version} (${appInfo.gitHash})`;

  const lines = [
    "PortDock Diagnostics",
    `Version: ${versionLine}`,
    `OS: ${appInfo.os || "unknown"}`,
    `Projects: ${projects.length} total, ${activeCount} active, ${crashedCount} crashed`,
    "",
    `Recent logs (${recentLogs.length} lines):`,
    ...(recentLogs.length > 0 ? recentLogs : ["(no logs)"]),
  ];
  return lines.join("\n");
}

function Row({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-6 border-b border-line py-3.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{title}</div>
        <div className="text-[12px] text-muted">{hint}</div>
      </div>
      {children}
    </div>
  );
}

function Group({
  title,
  id,
  sectionRef,
  highlighted,
  children,
}: {
  title: string;
  id?: string;
  sectionRef?: React.Ref<HTMLElement>;
  highlighted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section id={id} ref={sectionRef} className="mb-7">
      <h2 className="m-0 mb-1 text-[13px] font-bold">{title}</h2>
      <div className={`settings-card rounded-[10px] border border-line bg-raised px-4 ${highlighted ? "is-highlighted" : ""}`}>
        {children}
      </div>
    </section>
  );
}

export function SettingsView() {
  const { t } = useT();
  const settings = useStore((s) => s.settings);
  const appInfo = useStore((s) => s.appInfo);
  const update = useStore((s) => s.update);
  const checkForUpdates = useStore((s) => s.checkForUpdates);
  const installUpdate = useStore((s) => s.installUpdate);
  const settingsAnchor = useStore((s) => s.settingsAnchor);
  const clearSettingsAnchor = useStore((s) => s.clearSettingsAnchor);
  const save = useStore((s) => s.saveSettings);
  const toast = useStore((s) => s.toast);
  const patch = (p: Partial<Settings>) => save({ ...settings, ...p });

  const updatesRef = useRef<HTMLElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const [highlightUpdates, setHighlightUpdates] = useState(false);

  useEffect(() => {
    if (settingsAnchor !== "updates") return;
    const raf = window.requestAnimationFrame(() => {
      updatesRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      clearSettingsAnchor();
    });
    setHighlightUpdates(true);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightUpdates(false);
      highlightTimerRef.current = null;
    }, 1500);
    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, [settingsAnchor, clearSettingsAnchor]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const updateBusy =
    update.phase === "checking" || update.phase === "downloading" || update.phase === "installing";
  const updatePct =
    update.total && update.total > 0
      ? Math.min(100, Math.round((update.downloaded / update.total) * 100))
      : null;
  const canInstall =
    Boolean(update.version) && (update.phase === "available" || update.phase === "error");

  const updateStatusText = (() => {
    switch (update.phase) {
      case "checking":
        return t("updateChecking");
      case "up-to-date":
        return t("updateUpToDate");
      case "available":
        return t("updateAvailable", { version: update.version ?? "" });
      case "downloading":
        return t("updateDownloading", { version: update.version ?? "" });
      case "installing":
        return t("updateInstalling");
      case "error":
        return update.error ?? t("settingUpdatesIdleHint");
      default:
        return t("settingUpdatesIdleHint");
    }
  })();

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{t("settingsTitle")}</h1>
          <div className="mt-0.5 text-[12px] text-muted">{t("settingsSub")}</div>
        </div>
      </header>
      <div className="page-scroll">
        <div style={{ maxWidth: 640 }}>
          <Group title={t("groupAppearance")}>
            <Row title={t("settingThemeTitle")} hint={t("settingThemeHint")}>
              <Segmented
                label={t("settingThemeTitle")}
                value={settings.theme}
                onChange={(theme) => patch({ theme })}
                options={[
                  { value: "system", label: t("themeSystem") },
                  { value: "dark", label: t("themeDark") },
                  { value: "light", label: t("themeLight") },
                ]}
              />
            </Row>
            <Row title={t("settingLangTitle")} hint={t("settingLangHint")}>
              <Segmented
                label={t("settingLangTitle")}
                value={settings.language}
                onChange={(language) => patch({ language })}
                options={[
                  { value: "system", label: t("langSystem") },
                  { value: "ru", label: "Русский" },
                  { value: "en", label: "English" },
                ]}
              />
            </Row>
          </Group>
          <Group title={t("groupBehavior")}>
            <Row title={t("settingTrayTitle")} hint={t("settingTrayHint")}>
              <Switch label={t("settingTrayTitle")} checked={settings.minimizeToTray} onChange={(minimizeToTray) => patch({ minimizeToTray })} />
            </Row>
            <Row title={t("settingStartHiddenTitle")} hint={t("settingStartHiddenHint")}>
              <Switch label={t("settingStartHiddenTitle")} checked={settings.startMinimized} onChange={(startMinimized) => patch({ startMinimized })} />
            </Row>
            <Row title={t("settingLaunchAtStartupTitle")} hint={t("settingLaunchAtStartupHint")}>
              <Switch label={t("settingLaunchAtStartupTitle")} checked={settings.launchAtStartup} onChange={(launchAtStartup) => patch({ launchAtStartup })} />
            </Row>
          </Group>
          <Group title={t("groupPreviews")}>
            <Row title={t("settingAutoThumbTitle")} hint={t("settingAutoThumbHint")}>
              <Switch label={t("settingAutoThumbTitle")} checked={settings.autoThumbnail} onChange={(autoThumbnail) => patch({ autoThumbnail })} />
            </Row>
            <div className="py-3.5">
              <Field label={t("settingBrowserLabel")} hint={t("settingBrowserHint")}>
                <input
                  className="input mono"
                  placeholder="C:\Program Files\Microsoft\Edge\Application\msedge.exe"
                  spellCheck={false}
                  defaultValue={settings.browserPath ?? ""}
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v !== (settings.browserPath ?? "")) {
                      patch({ browserPath: v || null });
                      toast(t("toastBrowserSaved"));
                    }
                  }}
                />
              </Field>
            </div>
          </Group>
          <Group title={t("groupRadar")}>
            <Row title={t("settingIntervalTitle")} hint={t("settingIntervalHint")}>
              <select
                className="input"
                style={{ width: 110 }}
                value={settings.radarIntervalSecs}
                onChange={(e) => patch({ radarIntervalSecs: Number(e.target.value) })}
                aria-label={t("settingIntervalTitle")}
              >
                {[1, 2, 3, 5, 10, 30].map((n) => <option key={n} value={n}>{n} s</option>)}
              </select>
            </Row>
          </Group>
          <Group
            id="settings-updates"
            sectionRef={updatesRef}
            highlighted={highlightUpdates}
            title={t("groupUpdates")}
          >
            <Row title={t("settingAutoUpdateTitle")} hint={t("settingAutoUpdateHint")}>
              <Switch
                label={t("settingAutoUpdateTitle")}
                checked={settings.autoCheckUpdates}
                onChange={(autoCheckUpdates) => patch({ autoCheckUpdates })}
              />
            </Row>
            <div className="py-3.5">
              <div className="flex flex-wrap items-center gap-4">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{t("settingUpdatesStatusTitle")}</div>
                  <div
                    className={`text-[12px] ${
                      update.phase === "error"
                        ? "text-err"
                        : update.phase === "available"
                          ? "text-text"
                          : "text-muted"
                    }`}
                  >
                    {updateStatusText}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="btn"
                    disabled={updateBusy}
                    onClick={() => void checkForUpdates(false)}
                  >
                    <RefreshCw
                      size={14}
                      strokeWidth={2}
                      className={update.phase === "checking" ? "spin" : ""}
                    />
                    {t("btnCheckUpdates")}
                  </button>
                  {canInstall && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void installUpdate()}
                    >
                      <Download size={14} strokeWidth={2} />
                      {t("btnDownloadInstall")}
                    </button>
                  )}
                </div>
              </div>
              {(update.phase === "downloading" || update.phase === "installing") && (
                <div className="mt-3">
                  <div className="update-bar" role="progressbar" aria-valuenow={updatePct ?? undefined} aria-valuemin={0} aria-valuemax={100}>
                    <div
                      className={`update-bar-fill ${updatePct === null || update.phase === "installing" ? "indeterminate" : ""}`}
                      style={
                        update.phase === "installing"
                          ? { width: "100%" }
                          : updatePct !== null
                            ? { width: `${updatePct}%` }
                            : undefined
                      }
                    />
                  </div>
                  <div className="mono mt-1.5 flex items-center justify-between text-[11.5px] text-muted">
                    <span className="flex items-center gap-1.5">
                      {update.phase === "installing" && <LoaderCircle size={12} className="spin" />}
                      {update.phase === "downloading"
                        ? update.total
                          ? `${formatBytes(update.downloaded)} / ${formatBytes(update.total)}`
                          : formatBytes(update.downloaded)
                        : t("updateInstalling")}
                    </span>
                    {update.phase === "downloading" && updatePct !== null && (
                      <span className="tnum">{updatePct}%</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </Group>
          <Group title={t("groupAbout")}>
            <Row title={t("settingVersionTitle")} hint={t("settingVersionHint")}>
              <span className="mono text-[12px] text-muted">
                v{appInfo.version} · {t("buildLabel", { hash: appInfo.gitHash })}
                {appInfo.buildDate ? ` · ${appInfo.buildDate}` : ""}
              </span>
            </Row>
            <Row title={t("settingGitHubTitle")} hint={t("settingGitHubHint")}>
              <button
                type="button"
                className="btn btn-ghost mono text-[12px]"
                onClick={() => api.openInBrowser(GITHUB_REPO_URL).catch((e) => toast(errorMessage(e), "error"))}
              >
                Miha876/portdock
                <ExternalLink size={13} strokeWidth={2} />
              </button>
            </Row>
            <Row title={t("settingTelegramTitle")} hint={t("settingTelegramHint")}>
              <button
                type="button"
                className="btn btn-ghost mono text-[12px]"
                onClick={() => api.openInBrowser(TELEGRAM_CHANNEL_URL).catch((e) => toast(errorMessage(e), "error"))}
              >
                @PortDock
                <ExternalLink size={13} strokeWidth={2} />
              </button>
            </Row>
            <div className="flex flex-wrap items-center gap-4 py-3.5">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{t("settingSupportTitle")}</div>
                <div className="text-[12px] text-muted">{t("settingSupportHint")}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    navigator.clipboard
                      .writeText(buildDiagnosticsReport())
                      .then(() => toast(t("toastDiagnosticsCopied")))
                      .catch(() => toast(t("errCopyDiagnostics"), "error"));
                  }}
                >
                  <Copy size={14} strokeWidth={2} />
                  {t("btnCopyDiagnostics")}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const params = new URLSearchParams({
                      template: "bug_report.yml",
                      version: `v${appInfo.version} (${appInfo.gitHash})`,
                      os: appInfo.os || "Windows",
                    });
                    api
                      .openInBrowser(`${GITHUB_BUG_REPORT_URL}?${params.toString()}`)
                      .catch((e) => toast(errorMessage(e), "error"));
                  }}
                >
                  <Bug size={14} strokeWidth={2} />
                  {t("btnReportBug")}
                </button>
              </div>
            </div>
          </Group>
        </div>
      </div>
    </>
  );
}
