import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { api, errorMessage } from "./ipc";
import type { UpdateState } from "./types";

let pendingUpdate: Update | null = null;

export const INITIAL_UPDATE_STATE: UpdateState = {
  phase: "idle",
  version: null,
  date: null,
  body: null,
  downloaded: 0,
  total: null,
  error: null,
};

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function releasePending() {
  if (pendingUpdate) {
    const prev = pendingUpdate;
    pendingUpdate = null;
    await prev.close().catch(() => {});
  }
}

export async function runUpdateCheck(
  silent: boolean,
  setUpdate: (patch: Partial<UpdateState>) => void,
): Promise<void> {
  // Never show errors or hit network in dev mode or browser mock during silent startup checks.
  if (!isTauriRuntime()) {
    if (!silent) {
      setUpdate({ phase: "up-to-date", error: null });
    }
    return;
  }
  if (silent && import.meta.env.DEV) {
    return;
  }

  if (!silent) {
    setUpdate({ phase: "checking", error: null });
  }

  try {
    const update = await check({ timeout: silent ? 10_000 : 15_000 });
    await releasePending();

    if (update) {
      pendingUpdate = update;
      setUpdate({
        phase: "available",
        version: update.version,
        date: update.date ?? null,
        body: update.body ?? null,
        downloaded: 0,
        total: null,
        error: null,
      });
    } else if (!silent) {
      setUpdate({
        phase: "up-to-date",
        version: null,
        date: null,
        body: null,
        downloaded: 0,
        total: null,
        error: null,
      });
    }
  } catch (e) {
    if (silent) return;
    setUpdate({
      phase: "error",
      error: errorMessage(e),
    });
  }
}

export async function runUpdateInstall(
  setUpdate: (patch: Partial<UpdateState>) => void,
): Promise<void> {
  const update = pendingUpdate;
  if (!update) return;

  setUpdate({ phase: "downloading", downloaded: 0, total: null, error: null });

  let downloaded = 0;
  let total: number | null = null;

  try {
    await update.download((event) => {
      if (event.event === "Started") {
        total = event.data.contentLength ?? null;
        downloaded = 0;
        setUpdate({ phase: "downloading", downloaded, total });
      } else if (event.event === "Progress") {
        downloaded += event.data.chunkLength;
        setUpdate({ phase: "downloading", downloaded, total });
      } else if (event.event === "Finished") {
        setUpdate({ phase: "installing", downloaded: total ?? downloaded, total });
      }
    });

    setUpdate({ phase: "installing" });
    await api.stopAllProjects().catch(() => {});
    await update.install();
    await relaunch();
  } catch (e) {
    setUpdate({
      phase: "error",
      error: errorMessage(e),
    });
  }
}
