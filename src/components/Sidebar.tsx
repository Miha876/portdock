import { Sun, Moon, ArrowUpCircle, Download, Terminal, LayoutGrid, LoaderCircle, Radar, Search, Settings } from "lucide-react";
import { motion } from "motion/react";
import { useT } from "../lib/i18n";
import { isActive, useStore, type View } from "../store";

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path fill="var(--accent-fg)" fillRule="evenodd" d="M1 2h15l7 7v4l-6 6h-6v-5h4l3-3-4-4H6v15H1zm7 7h6l2 2-2 2H8z"/>
    </svg>
  );
}

export function Sidebar({ onOpenPalette }: { onOpenPalette?: () => void }) {
  const { t, lang, statusLabel } = useT();
  const settings = useStore(s => s.settings);
  const save = useStore(s => s.saveSettings);
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const openSettingsAt = useStore((s) => s.openSettingsAt);
  const siteCount = useStore((s) => s.radar.filter((r) => r.isWebProject).length);
  const running = useStore((s) => {
    const active = Object.values(s.runtime).filter((r) => isActive(r.status)).length;
    const activePorts = new Set(
      Object.values(s.runtime).filter((r) => isActive(r.status)).map((r) => r.port),
    );
    const external = s.projects.filter(
      (p) => !activePorts.has(p.port) && s.radar.some((r) => r.port === p.port && r.managedBy === null),
    ).length;
    return active + external;
  });
  const projects = useStore(s => s.projects);
  const runtime = useStore(s => s.runtime);
  const openConsole = useStore(s => s.openConsole);
  const live = projects.filter(p => isActive(runtime[p.id]?.status));
  const interval = useStore((s) => s.settings.radarIntervalSecs);
  const appInfo = useStore((s) => s.appInfo);
  const update = useStore((s) => s.update);
  const showUpdateBadge =
    update.phase === "available" || update.phase === "downloading" || update.phase === "installing";
  const updatePct =
    update.total && update.total > 0
      ? Math.min(100, Math.round((update.downloaded / update.total) * 100))
      : null;

  const items: { view: View; label: string; icon: typeof Radar; keys: string }[] = [
    { view: "library", label: t("navLibrary"), icon: LayoutGrid, keys: "1" },
    { view: "radar", label: t("navRadar"), icon: Radar, keys: "2" },
    { view: "settings", label: t("navSettings"), icon: Settings, keys: "3" },
  ];

  return (
    <><nav className="sidebar" aria-label="Main">
      <div className="flex items-center gap-2 px-2 pb-3 pt-1">
        <Logo />
        <span className="text-[15px] font-bold tracking-tight">PortDock</span>
      </div>
      {onOpenPalette && (
        <button
          type="button"
          className="sidebar-cmdk mb-3"
          onClick={onOpenPalette}
          title={`${t("cmdkTrigger")} (Ctrl+K)`}
        >
          <Search size={14} strokeWidth={2} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t("cmdkTrigger")}</span>
          <kbd>Ctrl+K</kbd>
        </button>
      )}
      <div className="grid gap-1.5">
        {items.map(({ view: v, label, icon: Icon, keys }) => {
          const selected = view === v;
          return (
            <button
              key={v}
              className="nav-item"
              aria-current={selected ? "page" : undefined}
              onClick={() => setView(v)}
              title={`${label} (Ctrl+${keys})`}
            >
              {selected && (
                <motion.span
                  layoutId="nav-active-pill"
                  className="nav-pill"
                  transition={{ type: "spring", stiffness: 520, damping: 38 }}
                />
              )}
              <Icon size={16} strokeWidth={1.9} />
              <span className="flex-1">{label}</span>
              {v === "radar" && siteCount > 0 && <span className="chip tnum">{siteCount}</span>}
            </button>
          );
        })}
      </div>
      <button type="button" className="glass-theme icon-btn"
        title={lang === "ru" ? "Сменить тему" : "Switch theme"}
        aria-label={lang === "ru" ? "Сменить тему" : "Switch theme"}
        onClick={() => void save({ ...settings, theme: document.documentElement.dataset.theme === "dark" ? "light" : "dark" })}>
        <Sun size={17} className="glass-sun" />
        <Moon size={17} className="glass-moon" />
      </button>
      </nav><footer className="glass-footer">
      {live.length > 0 && <section className="dock-live">
        <h2><Terminal size={15}/>{lang === "ru" ? "Консоли" : "Consoles"} <span>{live.length}</span></h2>
        {live.map(p => <button key={p.id} onClick={() => openConsole(p.id)}
          title={p.name + " · " + statusLabel(runtime[p.id].status)}>
          <span className={"dot dot-" + runtime[p.id].status} />
          <span className="truncate">{p.name}</span><code>:{p.port}</code>
        </button>)}
      </section>}
      <div className="glass-meta">
        {showUpdateBadge && update.version && (
          <button
            type="button"
            className="update-pill mb-2"
            onClick={() => openSettingsAt("updates")}
          >
            {update.phase === "installing" ? (
              <LoaderCircle size={14} strokeWidth={2} className="spin shrink-0" />
            ) : update.phase === "downloading" ? (
              <Download size={14} strokeWidth={2} className="shrink-0" />
            ) : (
              <ArrowUpCircle size={14} strokeWidth={2} className="shrink-0" />
            )}
            <span className="tnum truncate">
              {update.phase === "installing"
                ? t("sidebarUpdateInstalling")
                : update.phase === "downloading"
                  ? updatePct !== null
                    ? t("sidebarUpdateDownloading", { pct: updatePct })
                    : t("sidebarUpdateDownloadingRaw")
                  : t("sidebarUpdateAvailable", { version: update.version })}
            </span>
            {update.phase === "downloading" && updatePct !== null && (
              <span className="update-pill-bar" style={{ width: `${updatePct}%` }} />
            )}
          </button>
        )}
        <div className="flex items-center gap-2">
          <span className={`dot ${running > 0 ? "dot-running" : ""}`} />
          <span className="tnum">{t("runningCount", { n: running })}</span>
        </div>
        <div className="text-faint">{t("radarIntervalHint", { n: interval })}</div>
        <div className="mono pt-1 text-[11px] text-faint">
          v{appInfo.version} · {appInfo.gitHash}
        </div>
      </div>
    </footer></>
  );
}
