import { LayoutGrid, Radar, Settings } from "lucide-react";
import { useStore, isActive, type View } from "../store";

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.5" y="2.5" width="19" height="19" rx="4.5" stroke="var(--accent)" strokeWidth="2.4" />
      <rect x="8.5" y="8.5" width="7" height="7" rx="1.6" fill="var(--accent)" />
    </svg>
  );
}

const items: { view: View; label: string; icon: typeof Radar; keys: string }[] = [
  { view: "library", label: "Library", icon: LayoutGrid, keys: "1" },
  { view: "radar", label: "Radar", icon: Radar, keys: "2" },
  { view: "settings", label: "Settings", icon: Settings, keys: "3" },
];

export function Sidebar() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const webCount = useStore((s) => s.radar.filter((r) => r.isWeb).length);
  const running = useStore((s) => Object.values(s.runtime).filter((r) => isActive(r.status)).length);
  const interval = useStore((s) => s.settings.radarIntervalSecs);

  return (
    <nav className="sidebar" aria-label="Main">
      <div className="flex items-center gap-2 px-2 pb-4 pt-1">
        <Logo />
        <span className="text-[15px] font-bold tracking-tight">PortDock</span>
      </div>
      <div className="grid gap-0.5">
        {items.map(({ view: v, label, icon: Icon, keys }) => (
          <button
            key={v} className="nav-item" aria-current={view === v ? "page" : undefined}
            onClick={() => setView(v)} title={`${label} (Ctrl+${keys})`}
          >
            <Icon size={16} strokeWidth={1.9} />
            <span className="flex-1">{label}</span>
            {v === "radar" && webCount > 0 && <span className="chip tnum">{webCount}</span>}
          </button>
        ))}
      </div>
      <div className="mt-auto grid gap-1.5 px-2 pt-3 text-[12px] text-muted">
        <div className="flex items-center gap-2">
          <span className={`dot ${running > 0 ? "dot-running" : ""}`} />
          <span className="tnum">{running} running</span>
        </div>
        <div className="text-faint">Radar scans every {interval} s</div>
      </div>
    </nav>
  );
}
