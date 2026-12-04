import { LayoutGrid, Radar, Settings } from "lucide-react";
import { motion } from "motion/react";
import { useT } from "../lib/i18n";
import { isActive, useStore, type View } from "../store";

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.5" y="2.5" width="19" height="19" rx="4.5" stroke="var(--accent)" strokeWidth="2.4" />
      <rect x="8.5" y="8.5" width="7" height="7" rx="1.6" fill="var(--accent)" />
    </svg>
  );
}

export function Sidebar() {
  const { t } = useT();
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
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
  const interval = useStore((s) => s.settings.radarIntervalSecs);
  const appInfo = useStore((s) => s.appInfo);

  const items: { view: View; label: string; icon: typeof Radar; keys: string }[] = [
    { view: "library", label: t("navLibrary"), icon: LayoutGrid, keys: "1" },
    { view: "radar", label: t("navRadar"), icon: Radar, keys: "2" },
    { view: "settings", label: t("navSettings"), icon: Settings, keys: "3" },
  ];

  return (
    <nav className="sidebar" aria-label="Main">
      <div className="flex items-center gap-2 px-2 pb-4 pt-1">
        <Logo />
        <span className="text-[15px] font-bold tracking-tight">PortDock</span>
      </div>
      <div className="grid gap-0.5">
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
      <div className="mt-auto grid gap-1 px-2 pt-3 text-[12px] text-muted">
        <div className="flex items-center gap-2">
          <span className={`dot ${running > 0 ? "dot-running" : ""}`} />
          <span className="tnum">{t("runningCount", { n: running })}</span>
        </div>
        <div className="text-faint">{t("radarIntervalHint", { n: interval })}</div>
        <div className="mono pt-1 text-[11px] text-faint">
          v{appInfo.version} · {appInfo.gitHash}
        </div>
      </div>
    </nav>
  );
}
