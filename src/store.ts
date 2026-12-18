import { create } from "zustand";
import { maskUserPaths, openBugReport } from "./lib/bugReport";
import { fmt, resolveLang } from "./lib/i18n";
import { api, errorMessage, on } from "./lib/ipc";
import type {
  AppInfo, LogLine, Project, RadarEntry, RadarMode, RuntimeInfo, Settings, Stack, StackDraft, Status, ThumbInfo, UpdateState,
} from "./lib/types";
import { INITIAL_UPDATE_STATE, runUpdateCheck, runUpdateInstall } from "./lib/updater";

export type View = "library" | "radar" | "settings";
export type SettingsSection = "updates";
export interface ToastAction { label: string; onClick: () => void }
export interface Toast { id: number; kind: "info" | "error"; text: string; action?: ToastAction }
export interface ToastOptions { action?: ToastAction; durationMs?: number }
export interface PanelState { mode: "add" | "edit"; projectId?: string; initialPath?: string }
export interface RecentError { ts: number; view: View; message: string }

const LOG_CAP = 3000;
const MAX_RECENT_ERRORS = 10;
const STARTUP_UPDATE_DELAY_MS = 2500;
const STARTUP_UPDATE_RETRY_DELAY_MS = 30_000;
const UPDATE_RECHECK_MS = 60 * 60 * 1000;

const DEFAULT_SETTINGS: Settings = {
  radarIntervalSecs: 3, minimizeToTray: true, autoThumbnail: true,
  browserPath: null, theme: "system", language: "system", startMinimized: false,
  launchAtStartup: false, autoCheckUpdates: true,
};
const DEFAULT_APP_INFO: AppInfo = { version: "0.8.0", gitHash: "dev", buildDate: "", os: "Windows" };

interface Store {
  ready: boolean;
  appInfo: AppInfo;
  projects: Project[];
  stacks: Stack[];
  runtime: Record<string, RuntimeInfo>;
  radar: RadarEntry[];
  thumbs: Record<string, ThumbInfo>;
  thumbBusy: Record<string, boolean>;
  logs: Record<string, LogLine[]>;
  settings: Settings;
  view: View;
  previousView: View | null;
  recentErrors: RecentError[];
  settingsAnchor: SettingsSection | null;
  consoleId: string | null;
  consoleHeight: number;
  panel: PanelState | null;
  toasts: Toast[];
  update: UpdateState;

  init: () => Promise<void>;
  setView: (v: View) => void;
  openSettingsAt: (section: SettingsSection) => void;
  clearSettingsAnchor: () => void;
  openConsole: (id: string | null) => void;
  setConsoleHeight: (h: number) => void;
  openPanel: (p: PanelState | null) => void;
  toast: (text: string, kind?: Toast["kind"], options?: ToastOptions) => void;
  recordError: (message: string, view?: View) => void;
  dismissToast: (id: number) => void;

  startProject: (id: string) => Promise<void>;
  stopProject: (id: string) => Promise<void>;
  restartProject: (id: string) => Promise<void>;
  takeoverProject: (id: string,pid:number,started:number) => Promise<void>;
  stopExternalProcess: (port: number, pid: number, started:number) => Promise<void>;
  toggleProjectPin: (id: string) => Promise<void>;
  addStack: (draft: StackDraft) => Promise<Stack>;
  updateStack: (stack: Stack) => Promise<Stack>;
  deleteStack: (id: string) => Promise<void>;
  startStack: (id: string) => Promise<void>;
  stopStack: (id: string) => Promise<void>;
  refreshThumb: (id: string) => Promise<void>;
  saveSettings: (s: Settings) => Promise<void>;
  reloadProjects: () => Promise<void>;
  rescan: () => Promise<void>;
  clearLogs: (id: string) => Promise<void>;
  checkForUpdates: (silent?: boolean) => Promise<void>;
  installUpdate: () => Promise<void>;
}

let toastSeq = 1;
let lastSuccessfulUpdateCheckAt = 0;
let notifiedUpdateVersion: string | null = null;
let startupUpdateCheckDone = false;
let updateCheckInFlight = false;
let visibilityListenerAttached = false;

function radarModeFor(view: View, forceVisible = false): RadarMode {
  if (!forceVisible && typeof document !== "undefined" && document.hidden) return "paused";
  if (view === "radar") return "active";
  if (view === "library") return "background";
  return "paused";
}

export const useStore = create<Store>((set, get) => {
  const guard = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      get().toast(errorMessage(e), "error");
    }
  };
  const syncRadarMode = (view: View, forceVisible = false) => {
    void api.setRadarMode(radarModeFor(view, forceVisible)).catch(() => {});
  };
  const runManagedUpdateCheck = async (silent: boolean) => {
    const phase = get().update.phase;
    if (updateCheckInFlight || phase === "checking" || phase === "downloading" || phase === "installing") {
      return "skipped" as const;
    }
    updateCheckInFlight = true;
    try {
      const outcome = await runUpdateCheck(silent, (patch) =>
        set((s) => ({ update: { ...s.update, ...patch } })),
      );
      if (outcome === "available" || outcome === "up-to-date") {
        lastSuccessfulUpdateCheckAt = Date.now();
      }
      if (outcome === "available") {
        const version = get().update.version;
        if (version && notifiedUpdateVersion !== version) {
          notifiedUpdateVersion = version;
          const lang = resolveLang(get().settings.language);
          get().toast(fmt(lang, "toastUpdateAvailable", { version }), "info", {
            durationMs: 8000,
            action: {
              label: fmt(lang, "toastUpdateAction"),
              onClick: () => get().openSettingsAt("updates"),
            },
          });
        }
      }
      return outcome;
    } finally {
      updateCheckInFlight = false;
    }
  };
  const maybeRecheckUpdates = () => {
    if (!startupUpdateCheckDone) return;
    const { settings, update } = get();
    if (!settings.autoCheckUpdates) return;
    if (update.phase === "available" || update.phase === "downloading" || update.phase === "installing") return;
    if (lastSuccessfulUpdateCheckAt > 0 && Date.now() - lastSuccessfulUpdateCheckAt < UPDATE_RECHECK_MS) return;
    void runManagedUpdateCheck(true);
  };
  const setStatus = (id: string, status: Status) =>
    set((s) => ({
      runtime: {
        ...s.runtime,
        [id]: { ...(s.runtime[id] ?? { id, pid: null, port: 0, uptimeSecs: 0, cpu: 0, memBytes: 0 }), status },
      },
    }));

  return {
    ready: false,
    appInfo: DEFAULT_APP_INFO,
    projects: [], stacks: [], runtime: {}, radar: [], thumbs: {}, thumbBusy: {}, logs: {},
    settings: DEFAULT_SETTINGS,
    view: "library", previousView: null, recentErrors: [], settingsAnchor: null, consoleId: null, consoleHeight: 300, panel: null, toasts: [],
    update: INITIAL_UPDATE_STATE,

    async init() {
      if (get().ready) return;
      const [projects, stacks, settings, runtime, radar, thumbs, appInfo] = await Promise.all([
        api.listProjects(), api.listStacks(), api.getSettings(), api.listRuntime(), api.getRadar(), api.listThumbnails(),
        api.getAppInfo().catch(() => DEFAULT_APP_INFO),
      ]);
      const logs: Record<string, LogLine[]> = {};
      await Promise.all(projects.map(async (p) => { logs[p.id] = await api.getLogs(p.id); }));
      const mergedSettings = { ...DEFAULT_SETTINGS, ...settings };
      set({
        projects, stacks, settings: mergedSettings, radar, logs, appInfo, ready: true,
        runtime: Object.fromEntries(runtime.map((r) => [r.id, r])),
        thumbs: Object.fromEntries(thumbs.map((t) => [t.id, t])),
      });

      syncRadarMode(get().view);

      if (mergedSettings.autoCheckUpdates) {
        window.setTimeout(() => {
          void (async () => {
            const outcome = await runManagedUpdateCheck(true);
            startupUpdateCheckDone = true;
            if (outcome === "error") {
              window.setTimeout(() => {
                if (get().settings.autoCheckUpdates) {
                  void runManagedUpdateCheck(true);
                }
              }, STARTUP_UPDATE_RETRY_DELAY_MS);
            }
          })();
        }, STARTUP_UPDATE_DELAY_MS);
      } else {
        startupUpdateCheckDone = true;
      }

      if (!visibilityListenerAttached && typeof document !== "undefined") {
        visibilityListenerAttached = true;
        document.addEventListener("visibilitychange", () => {
          syncRadarMode(get().view);
          if (!document.hidden) {
            maybeRecheckUpdates();
          }
        });
      }

      await on<void>("window://shown", () => {
        syncRadarMode(get().view, true);
        maybeRecheckUpdates();
      });

      await on<RadarEntry[]>("radar://update", (radar) => set({ radar }));
      await on<RuntimeInfo>("runtime://status", (info) =>
        set((s) => {
          const prev = s.runtime[info.id];
          return {
            runtime: {
              ...s.runtime,
              [info.id]: {
                ...prev, ...info,
                cpu: prev?.cpu ?? 0,
                memBytes: prev?.memBytes ?? 0,
                uptimeSecs:
                  info.status === "starting" || info.status === "running" || info.status === "no_http"
                    ? prev?.uptimeSecs ?? 0
                    : 0,
              },
            },
          };
        }),
      );
      await on<RuntimeInfo[]>("runtime://stats", (list) =>
        set((s) => {
          const next = { ...s.runtime };
          for (const r of list) next[r.id] = r;
          return { runtime: next };
        }),
      );
      await on<RuntimeInfo[]>("runtime://changed", (list) =>
        set((s) => {
          const activeById = new Map(list.map((r) => [r.id, r]));
          const next: Record<string, RuntimeInfo> = {};
          for (const [id, prev] of Object.entries(s.runtime)) {
            const cur = activeById.get(id);
            if (cur) {
              next[id] = cur;
            } else if (isActive(prev.status)) {
              next[id] = { ...prev, status: "stopped", pid: null, cpu: 0, memBytes: 0, uptimeSecs: 0 };
            } else {
              next[id] = prev;
            }
          }
          for (const r of list) {
            next[r.id] = r;
          }
          return { runtime: next };
        }),
      );
      await on<LogLine[]>("log://batch", (batch) =>
        set((s) => {
          const logs = { ...s.logs };
          for (const l of batch) {
            const arr = (logs[l.id] ??= []).slice();
            arr.push(l);
            logs[l.id] = arr.length > LOG_CAP ? arr.slice(arr.length - LOG_CAP) : arr;
          }
          return { logs };
        }),
      );
      await on<ThumbInfo>("thumb://updated", (t) =>
        set((s) => ({ thumbs: { ...s.thumbs, [t.id]: t }, thumbBusy: { ...s.thumbBusy, [t.id]: false } })),
      );
      await on<{ id: string; error: string }>("thumb://failed", (e) =>
        set((s) => ({ thumbBusy: { ...s.thumbBusy, [e.id]: false } })),
      );
      await on<string>("app://error", (m) => get().toast(m, "error"));
    },

    setView: (view) => {
      set((s) => (s.view === view ? s : { previousView: s.view, view }));
      syncRadarMode(view);
    },
    openSettingsAt: (section) => {
      set((s) => ({
        previousView: s.view === "settings" ? s.previousView : s.view,
        view: "settings",
        settingsAnchor: section,
      }));
      syncRadarMode("settings");
    },
    clearSettingsAnchor: () => set({ settingsAnchor: null }),
    openConsole: (consoleId) => set({ consoleId }),
    setConsoleHeight: (consoleHeight) => set({ consoleHeight }),
    openPanel: (panel) => set({ panel }),
    recordError(message, view) {
      const cleaned = maskUserPaths(message.trim());
      if (!cleaned) return;
      set((s) => ({
        recentErrors: [
          ...s.recentErrors,
          { ts: Date.now(), view: view ?? s.view, message: cleaned },
        ].slice(-MAX_RECENT_ERRORS),
      }));
    },
    toast(text, kind = "info", options) {
      const id = toastSeq++;
      const currentView = get().view;
      let action = options?.action;
      if (kind === "error") {
        get().recordError(text, currentView);
        if (!action) {
          const lang = resolveLang(get().settings.language);
          action = {
            label: fmt(lang, "toastReportAction"),
            onClick: () => {
              void openBugReport({ errorMessage: text, page: currentView });
            },
          };
        }
      }
      const duration = options?.durationMs ?? (kind === "error" ? 7000 : action ? 8000 : 3500);
      set((s) => ({ toasts: [...s.toasts, { id, kind, text, action }].slice(-4) }));
      setTimeout(() => get().dismissToast(id), duration);
    },
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    async startProject(id) {
      setStatus(id, "starting");
      try {
        await api.startProject(id);
      } catch (e) {
        setStatus(id, "stopped");
        get().toast(errorMessage(e), "error");
      }
    },
    async stopProject(id) {
      await guard(() => api.stopProject(id));
    },
    async restartProject(id) {
      setStatus(id, "starting");
      try {
        await api.restartProject(id);
      } catch (e) {
        setStatus(id, "stopped");
        get().toast(errorMessage(e), "error");
      }
    },
    async takeoverProject(id,pid,started) {
      setStatus(id, "starting");
      try {
        await api.takeoverProject(id,pid,started);
        await get().rescan();
      } catch (e) {
        setStatus(id, "stopped");
        get().toast(errorMessage(e), "error");
      }
    },
    async stopExternalProcess(port, pid,started) {
      await guard(async () => {
        await api.killPortProcess(port, pid,started);
        await get().rescan();
      });
    },
    async toggleProjectPin(id) {
      await guard(async () => {
        const updated = await api.toggleProjectPin(id);
        set((s) => ({
          projects: s.projects.map((p) => (p.id === id ? updated : p)),
        }));
      });
    },
    async addStack(draft) {
      const created = await api.addStack(draft);
      set((s) => ({ stacks: [...s.stacks, created] }));
      return created;
    },
    async updateStack(stack) {
      const updated = await api.updateStack(stack);
      set((s) => ({ stacks: s.stacks.map((x) => (x.id === updated.id ? updated : x)) }));
      return updated;
    },
    async deleteStack(id) {
      await guard(async () => {
        await api.deleteStack(id);
        set((s) => ({ stacks: s.stacks.filter((x) => x.id !== id) }));
      });
    },
    async startStack(id) {
      const stack = get().stacks.find((x) => x.id === id);
      const rt = get().runtime;
      const toStart = stack ? stack.projectIds.filter((pid) => !isActive(rt[pid]?.status)) : [];
      if (stack?.sequential) {
        if (toStart[0]) setStatus(toStart[0], "starting");
      } else {
        for (const pid of toStart) setStatus(pid, "starting");
      }
      try {
        await api.startStack(id);
      } catch (e) {
        const latest = await api.listRuntime().catch(() => null);
        if (latest) {
          set({ runtime: Object.fromEntries(latest.map((r) => [r.id, r])) });
        } else {
          for (const pid of toStart) setStatus(pid, "stopped");
        }
        get().toast(errorMessage(e), "error");
      }
    },
    async stopStack(id) {
      await guard(() => api.stopStack(id));
    },
    async refreshThumb(id) {
      set((s) => ({ thumbBusy: { ...s.thumbBusy, [id]: true } }));
      try {
        const t = await api.refreshThumbnail(id);
        set((s) => ({ thumbs: { ...s.thumbs, [id]: t } }));
      } catch (e) {
        get().toast(errorMessage(e), "error");
      } finally {
        set((s) => ({ thumbBusy: { ...s.thumbBusy, [id]: false } }));
      }
    },
    async saveSettings(settings) {
      set({ settings });
      await guard(async () => set({ settings: await api.setSettings(settings) }));
    },
    async reloadProjects() {
      const [projects, stacks] = await Promise.all([api.listProjects(), api.listStacks()]);
      set({ projects, stacks });
    },
    async rescan() {
      await guard(async () => set({ radar: await api.scanPortsNow() }));
    },
    async clearLogs(id) {
      await api.clearLogs(id);
      set((s) => ({ logs: { ...s.logs, [id]: [] } }));
    },
    async checkForUpdates(silent = false) {
      await runManagedUpdateCheck(silent);
    },
    async installUpdate() {
      const { phase, version } = get().update;
      if (!version || phase === "downloading" || phase === "installing") return;
      await runUpdateInstall((patch) =>
        set((s) => ({ update: { ...s.update, ...patch } })),
      );
    },
  };
});

export const isActive = (s?: Status) => s === "starting" || s === "running" || s === "no_http";
