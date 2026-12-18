import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { on } from "../lib/ipc";
import { Logo } from "./Sidebar";

const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1];
const HOLD_MS = 640;
const SAFETY_TIMEOUT_MS = 2200;

type SplashPhase = "checking" | "waiting" | "playing" | "exiting";

function isTauriRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: { metadata?: unknown } }).__TAURI_INTERNALS__;
  return Boolean(internals?.metadata);
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function getInitialPhase(): SplashPhase {
  if (typeof document === "undefined") return "playing";
  if (document.hidden) return "waiting";
  return isTauriRuntime() ? "checking" : "playing";
}

interface IntroSplashProps {
  ready: boolean;
  onReveal: () => void;
  onDone: () => void;
}

export function IntroSplash({ ready, onReveal, onDone }: IntroSplashProps) {
  const [phase, setPhase] = useState<SplashPhase>(getInitialPhase);
  const [holdElapsed, setHoldElapsed] = useState(false);
  const [safetyElapsed, setSafetyElapsed] = useState(false);
  const [skipped, setSkipped] = useState(false);

  const revealedRef = useRef(false);
  const doneRef = useRef(false);

  const triggerReveal = useCallback(() => {
    if (revealedRef.current) return;
    revealedRef.current = true;
    onReveal();
  }, [onReveal]);

  const triggerDone = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  }, [onDone]);

  const dismiss = useCallback(
    (isSkip: boolean) => {
      if (isSkip) setSkipped(true);
      triggerReveal();
      setPhase((prev) => (prev === "exiting" ? prev : "exiting"));
    },
    [triggerReveal],
  );

  // Resolve real Tauri window visibility on mount so `--minimized` starts do not burn the intro in the tray.
  useEffect(() => {
    if (phase !== "checking") return;
    let cancelled = false;

    import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => getCurrentWindow().isVisible())
      .then((visible) => {
        if (cancelled) return;
        setPhase(visible && !document.hidden ? "playing" : "waiting");
      })
      .catch(() => {
        if (cancelled) return;
        setPhase(document.hidden ? "waiting" : "playing");
      });

    return () => {
      cancelled = true;
    };
  }, [phase]);

  // While hidden (e.g. launched to tray with --minimized or background tab), wait for the first real show.
  useEffect(() => {
    if (phase !== "waiting") return;
    let cancelled = false;
    let unlistenShown: (() => void) | undefined;

    const tryStart = () => {
      if (cancelled || document.hidden) return;
      if (!isTauriRuntime()) {
        setPhase("playing");
        return;
      }
      import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) => getCurrentWindow().isVisible())
        .then((visible) => {
          if (!cancelled && visible && !document.hidden) {
            setPhase("playing");
          }
        })
        .catch(() => {
          if (!cancelled && !document.hidden) setPhase("playing");
        });
    };

    const onVisibilityChange = () => {
      if (!document.hidden) tryStart();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);

    if (isTauriRuntime()) {
      on<void>("window://shown", () => {
        if (!cancelled) setPhase("playing");
      })
        .then((fn) => {
          if (cancelled) fn();
          else unlistenShown = fn;
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      unlistenShown?.();
    };
  }, [phase]);

  // Run the intro hold timer once visible; data init() runs in parallel and never blocks the animation.
  useEffect(() => {
    if (phase !== "playing") return;
    const holdTimer = window.setTimeout(() => setHoldElapsed(true), HOLD_MS);
    const safetyTimer = window.setTimeout(() => setSafetyElapsed(true), SAFETY_TIMEOUT_MS);
    return () => {
      window.clearTimeout(holdTimer);
      window.clearTimeout(safetyTimer);
    };
  }, [phase]);

  // Begin exit dissolve once the short brand beat finishes and store data is ready (or safety cap expires).
  useEffect(() => {
    if (phase !== "playing") return;
    if ((holdElapsed && ready) || safetyElapsed) {
      dismiss(false);
    }
  }, [phase, holdElapsed, ready, safetyElapsed, dismiss]);

  // Esc skips immediately without leaking the key event into the workspace below.
  useEffect(() => {
    if (phase !== "playing" && phase !== "checking") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        dismiss(true);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [phase, dismiss]);

  const active = phase !== "exiting";
  const playing = phase === "playing";

  return (
    <AnimatePresence onExitComplete={triggerDone}>
      {active && (
        <motion.div
          key="intro-splash"
          className={`intro-splash ${playing ? "is-playing" : "is-standby"}`}
          role="presentation"
          onClick={playing || phase === "checking" ? () => dismiss(true) : undefined}
          initial={{ opacity: 1, scale: 1 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{
            opacity: 0,
            scale: 1.03,
            pointerEvents: "none",
            transition: { duration: skipped ? 0.15 : 0.26, ease: EASE_OUT },
          }}
        >
          {playing && (
            <div className="intro-center">
              <div className="intro-emblem-stage" aria-hidden="true">
                <svg
                  className="intro-reticle"
                  width="220"
                  height="220"
                  viewBox="0 0 220 220"
                  fill="none"
                >
                  <circle className="intro-orbit intro-orbit-outer" cx="110" cy="110" r="88" />
                  <circle className="intro-orbit intro-orbit-inner" cx="110" cy="110" r="58" />
                  <g className="intro-ticks">
                    <line x1="110" y1="16" x2="110" y2="24" />
                    <line x1="110" y1="196" x2="110" y2="204" />
                    <line x1="16" y1="110" x2="24" y2="110" />
                    <line x1="196" y1="110" x2="204" y2="110" />
                  </g>
                </svg>

                <span className="intro-ring intro-ring-1" />
                <span className="intro-ring intro-ring-2" />

                <motion.div
                  className="intro-mark"
                  initial={{ opacity: 0, scale: 0.88, y: 5 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{ duration: 0.36, ease: EASE_OUT }}
                >
                  <span className="intro-mark-sheen" />
                  <Logo size={31} />
                </motion.div>
              </div>

              <motion.div
                className="intro-copy"
                initial={{ opacity: 0, y: 7 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.34, delay: 0.1, ease: EASE_OUT }}
              >
                <span className="intro-title">PortDock</span>
                <span className="intro-sub mono">
                  <span className="intro-pip" aria-hidden="true" />
                  Mission Control for localhost
                </span>
              </motion.div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
