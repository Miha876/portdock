import { create } from "zustand";
import { api, errorMessage, on } from "./lib/ipc";
import type {
  AppInfo, LogLine, Project, RadarEntry, RuntimeInfo, Settings, Status, ThumbInfo, UpdateState,
} from "./lib/types";
import { INITIAL_UPDATE_STATE, runUpdateCheck, runUpdateInstall } from "./lib/updater";

export type View = "library" | "radar" | "settings";
export interface Toast { id: number; kind: "info" | "error"; text: string }
export interface PanelState { mode: "add" | "edit"; projectId?: string }

const LOG_CAP = 3000;
const DEFAULT_SETTINGS: Settings = {
  radarIntervalSecs: 3, minimizeToTray: true, autoThumbnail: true,
  browserPath: null, theme: "system", language: "system", startMinimized: false,
  autoCheckUpdates: true,
};
const DEFAULT_APP_INFO: AppInfo = { version: "0.3.0", gitHash: "dev", buildDate: "", os: "Windows" };

interface Store {
  ready: boolean;
  appInfo: AppInfo;
  projects: Project[];
  runtime: Record<string, RuntimeInfo>;
  radar: RadarEntry[];
  thumbs: Record<string, ThumbInfo>;
  thumbBusy: Record<string, boolean>;
  logs: Record<string, LogLine[]>;
  settings: Settings;
  view: View;
  consoleId: string | null;
  consoleHeight: number;
  panel: PanelState | null;
  toasts: Toast[];
  update: UpdateState;

  init: () => Promise<void>;
  setView: (v: View) => void;
  openConsole: (id: string | null) => void;
  setConsoleHeight: (h: number) => void;
  openPanel: (p: PanelState | null) => void;
  toast: (text: string, kind?: Toast["kind"]) => void;
  dismissToast: (id: number) => void;

  startProject: (id: string) => Promise<void>;
  stopProject: (id: string) => Promise<void>;
  restartProject: (id: string) => Promise<void>;
  takeoverProject: (id: string) => Promise<void>;
  stopExternalProcess: (port: number, pid: number) => Promise<void>;
  refreshThumb: (id: string) => Promise<void>;
  saveSettings: (s: Settings) => Promise<void>;
  reloadProjects: () => Promise<void>;
  rescan: () => Promise<void>;
  clearLogs: (id: string) => Promise<void>;
  checkForUpdates: (silent?: boolean) => Promise<void>;
  installUpdate: () => Promise<void>;
}

let toastSeq = 1;

export const useStore = create<Store>((set, get) => {
  const guard = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      get().toast(errorMessage(e), "error");
    }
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
    projects: [], runtime: {}, radar: [], thumbs: {}, thumbBusy: {}, logs: {},
    settings: DEFAULT_SETTINGS,
    view: "library", consoleId: null, consoleHeight: 300, panel: null, toasts: [],
    update: INITIAL_UPDATE_STATE,

    async init() {
      if (get().ready) return;
      const [projects, settings, runtime, radar, thumbs, appInfo] = await Promise.all([
        api.listProjects(), api.getSettings(), api.listRuntime(), api.getRadar(), api.listThumbnails(),
        api.getAppInfo().catch(() => DEFAULT_APP_INFO),
      ]);
      const logs: Record<string, LogLine[]> = {};
      await Promise.all(projects.map(async (p) => { logs[p.id] = await api.getLogs(p.id); }));
      const mergedSettings = { ...DEFAULT_SETTINGS, ...settings };
      set({
        projects, settings: mergedSettings, radar, logs, appInfo, ready: true,
        runtime: Object.fromEntries(runtime.map((r) => [r.id, r])),
        thumbs: Object.fromEntries(thumbs.map((t) => [t.id, t])),
      });

      if (mergedSettings.autoCheckUpdates) {
        window.setTimeout(() => {
          void get().checkForUpdates(true);
        }, 2500);
      }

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
                uptimeSecs: info.status === "starting" || info.status === "running" ? prev?.uptimeSecs ?? 0 : 0,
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

    setView: (view) => set({ view }),
    openConsole: (consoleId) => set({ consoleId }),
    setConsoleHeight: (consoleHeight) => set({ consoleHeight }),
    openPanel: (panel) => set({ panel }),
    toast(text, kind = "info") {
      const id = toastSeq++;
      set((s) => ({ toasts: [...s.toasts, { id, kind, text }].slice(-4) }));
      setTimeout(() => get().dismissToast(id), kind === "error" ? 7000 : 3500);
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
    async takeoverProject(id) {
      setStatus(id, "starting");
      try {
        await api.takeoverProject(id);
        await get().rescan();
      } catch (e) {
        setStatus(id, "stopped");
        get().toast(errorMessage(e), "error");
      }
    },
    async stopExternalProcess(port, pid) {
      await guard(async () => {
        await api.killPortProcess(port, pid);
        await get().rescan();
      });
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
      const projects = await api.listProjects();
      set({ projects });
    },
    async rescan() {
      await guard(async () => set({ radar: await api.scanPortsNow() }));
    },
    async clearLogs(id) {
      await api.clearLogs(id);
      set((s) => ({ logs: { ...s.logs, [id]: [] } }));
    },
    async checkForUpdates(silent = false) {
      const phase = get().update.phase;
      if (phase === "checking" || phase === "downloading" || phase === "installing") return;
      await runUpdateCheck(silent, (patch) =>
        set((s) => ({ update: { ...s.update, ...patch } })),
      );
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

export const isActive = (s?: Status) => s === "starting" || s === "running";
