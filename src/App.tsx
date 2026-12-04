import { useEffect } from "react";
import { ConsoleDrawer } from "./components/ConsoleDrawer";
import { LibraryView } from "./components/LibraryView";
import { ProjectPanel } from "./components/ProjectPanel";
import { RadarView } from "./components/RadarView";
import { SettingsView } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
import { Toasts } from "./components/Toasts";
import { useT } from "./lib/i18n";
import { useStore } from "./store";

function useTheme(theme: "system" | "dark" | "light") {
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => {
      const t = theme === "system" ? (mq.matches ? "light" : "dark") : theme;
      document.documentElement.dataset.theme = t;
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
}

export default function App() {
  const { t } = useT();
  const ready = useStore((s) => s.ready);
  const view = useStore((s) => s.view);
  const theme = useStore((s) => s.settings.theme);
  useTheme(theme);

  useEffect(() => {
    useStore.getState().init().catch((e) => useStore.getState().toast(String(e), "error"));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      const typing = e.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName);
      if (e.ctrlKey && e.key.toLowerCase() === "n") { e.preventDefault(); s.openPanel({ mode: "add" }); }
      else if (e.ctrlKey && ["1", "2", "3"].includes(e.key)) { e.preventDefault(); s.setView((["library", "radar", "settings"] as const)[Number(e.key) - 1]); }
      else if (e.key === "Escape" && !typing && !s.panel && s.consoleId) s.openConsole(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!ready) return <div className="grid h-full place-items-center text-muted">{t("loading")}</div>;

  return (
    <div className="shell">
      <Sidebar />
      <main className="main">
        <div key={view} className="view-enter flex min-h-0 flex-1 flex-col">
          {view === "library" && <LibraryView />}
          {view === "radar" && <RadarView />}
          {view === "settings" && <SettingsView />}
        </div>
        <ConsoleDrawer />
      </main>
      <ProjectPanel />
      <Toasts />
    </div>
  );
}
