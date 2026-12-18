import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { CommandPalette } from "./components/CommandPalette";
import { ConsoleDrawer } from "./components/ConsoleDrawer";
import { IntroSplash, prefersReducedMotion } from "./components/IntroSplash";
import { LibraryView } from "./components/LibraryView";
import { ProjectPanel } from "./components/ProjectPanel";
import { RadarView } from "./components/RadarView";
import { SettingsView } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
import { Toasts } from "./components/Toasts";
import { useT } from "./lib/i18n";
import { errorMessage } from "./lib/ipc";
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
  const [dragging, setDragging] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [hadIntro] = useState<boolean>(() => !prefersReducedMotion());
  const [introRevealed, setIntroRevealed] = useState<boolean>(() => !hadIntro);
  const [introDone, setIntroDone] = useState<boolean>(() => !hadIntro);
  const handleIntroReveal = useCallback(() => setIntroRevealed(true), []);
  const handleIntroDone = useCallback(() => setIntroDone(true), []);

  useEffect(() => {
    const internals = (window as unknown as { __TAURI_INTERNALS__?: { metadata?: unknown } }).__TAURI_INTERNALS__;
    if (!internals?.metadata) return; // browser / mock mode
    let unlisten: (() => void) | undefined;
    let disposed = false;
    import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => getCurrentWindow().onDragDropEvent((event) => {
        const p = event.payload;
        if (p.type === "enter" || p.type === "over") setDragging(true);
        else if (p.type === "leave") setDragging(false);
        else if (p.type === "drop") {
          setDragging(false);
          const path = p.paths[0];
          if (path) useStore.getState().openPanel({ mode: "add", initialPath: path });
        }
      }))
      .then((fn) => { if (disposed) fn(); else unlisten = fn; })
      .catch(() => {});
    return () => { disposed = true; unlisten?.(); };
  }, []);

  useEffect(() => {
    useStore.getState().init().catch((e) => useStore.getState().toast(String(e), "error"));
  }, []);

  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      const msg = e.message || (e.error ? errorMessage(e.error) : "Unhandled error");
      useStore.getState().recordError(msg);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      useStore.getState().recordError(errorMessage(e.reason));
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!introRevealed) return;
      if (document.querySelector("dialog[open]")) return;
      const s = useStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key.toLowerCase() === "k" || e.code === "KeyK")) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (paletteOpen) {
        if (e.key === "Escape") {
          e.preventDefault();
          setPaletteOpen(false);
        }
        return;
      }
      const typing = e.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName);
      if (e.ctrlKey && e.key.toLowerCase() === "n") { e.preventDefault(); s.openPanel({ mode: "add" }); }
      else if (e.ctrlKey && ["1", "2", "3"].includes(e.key)) { e.preventDefault(); s.setView((["library", "radar", "settings"] as const)[Number(e.key) - 1]); }
      else if (e.key === "Escape" && !typing && !s.panel && s.consoleId) s.openConsole(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paletteOpen, introRevealed]);

  const introAttr = hadIntro ? (introRevealed ? "reveal" : "hold") : undefined;

  return (
    <MotionConfig reducedMotion="user">
      {ready ? (
        <div className="shell" data-intro={introAttr}>
          <Sidebar onOpenPalette={() => setPaletteOpen(true)} />
          <main className="main">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={view}
                className="flex min-h-0 flex-1 flex-col"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {view === "library" && <LibraryView introRevealed={introRevealed} />}
                {view === "radar" && <RadarView />}
                {view === "settings" && <SettingsView />}
              </motion.div>
            </AnimatePresence>
            <ConsoleDrawer />
          </main>
          <ProjectPanel />
          <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
          <Toasts />
          {dragging && (
            <div className="drop-overlay" role="status"><div>{t("dropOverlay")}</div></div>
          )}
        </div>
      ) : (
        <div className="grid h-full place-items-center text-muted">{t("loading")}</div>
      )}
      {!introDone && (
        <IntroSplash
          ready={ready}
          onReveal={handleIntroReveal}
          onDone={handleIntroDone}
        />
      )}
    </MotionConfig>
  );
}
