import { fmt, resolveLang } from "./i18n";
import { api, errorMessage } from "./ipc";
import { isActive, useStore, type View } from "../store";

const GITHUB_BUG_REPORT_URL = "https://github.com/Miha876/portdock/issues/new";
const RECENT_ERROR_WINDOW_MS = 15 * 60 * 1000;
const MAX_TITLE_ERROR_LEN = 70;
const MAX_URL_LENGTH = 1900;
const FULL_LOG_LINES = 40;
const COMPACT_LOG_LINES = 15;
const COMPACT_ERROR_LINES = 5;

const VIEW_LABELS: Record<View, string> = {
  library: "Library",
  radar: "Radar",
  settings: "Settings",
};

export function maskUserPaths(text: string): string {
  return text
    .replace(/([A-Za-z]:\\Users\\)[^\\/\s"']+/gi, "$1<user>")
    .replace(/(\/(?:Users|home)\/)[^\\/\s"']+/g, "$1<user>");
}

function formatPageContext(page: View, previousView: View | null): string {
  if (page === "settings" && previousView && previousView !== "settings") {
    return `${VIEW_LABELS[page]} (from ${VIEW_LABELS[previousView]})`;
  }
  return VIEW_LABELS[page];
}

function truncateInline(text: string, maxLen: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, Math.max(1, maxLen - 3)).trimEnd()}...`;
}

function formatRecentLogs(limit: number, maxLineLen?: number): string[] {
  const { projects, logs } = useStore.getState();
  const projectNames = new Map(projects.map((p) => [p.id, p.name]));
  return Object.values(logs)
    .flat()
    .sort((a, b) => a.ts - b.ts)
    .slice(-limit)
    .map((l) => {
      const time = new Date(l.ts).toISOString().slice(11, 19);
      const name = projectNames.get(l.id) ?? l.id;
      const masked = maskUserPaths(l.text);
      const body = maxLineLen ? truncateInline(masked, maxLineLen) : masked;
      return `[${time}] [${name}] [${l.stream}] ${body}`;
    });
}

function formatRecentErrors(limit: number, maxLineLen?: number): string[] {
  const { recentErrors } = useStore.getState();
  return recentErrors.slice(-limit).map((e) => {
    const time = new Date(e.ts).toISOString().slice(11, 19);
    const body = maxLineLen ? truncateInline(e.message, maxLineLen) : e.message;
    return `[${time}] [${VIEW_LABELS[e.view]}] ${body}`;
  });
}

export function buildDiagnosticsReport(): string {
  const { appInfo, projects, runtime, view, previousView } = useStore.getState();
  const activeCount = projects.filter((p) => isActive(runtime[p.id]?.status)).length;
  const crashedCount = projects.filter((p) => runtime[p.id]?.status === "error").length;

  const recentErrors = formatRecentErrors(10);
  const recentLogs = formatRecentLogs(FULL_LOG_LINES);

  const versionLine = appInfo.buildDate
    ? `v${appInfo.version} (${appInfo.gitHash}, ${appInfo.buildDate})`
    : `v${appInfo.version} (${appInfo.gitHash})`;

  const lines = [
    "PortDock Diagnostics",
    `Version: ${versionLine}`,
    `OS: ${appInfo.os || "unknown"}`,
    `Page: ${formatPageContext(view, previousView)}`,
    `Projects: ${projects.length} total, ${activeCount} active, ${crashedCount} crashed`,
  ];

  if (recentErrors.length > 0) {
    lines.push("", `Recent errors (${recentErrors.length}):`, ...recentErrors);
  }

  lines.push(
    "",
    `Recent logs (${recentLogs.length} lines):`,
    ...(recentLogs.length > 0 ? recentLogs : ["(no logs)"]),
  );
  return lines.join("\n");
}

function formatCompactDiagnostics(
  header: string[],
  errorLines: string[],
  logLines: string[],
): string {
  const lines = [...header];
  if (errorLines.length > 0) {
    lines.push("", "Recent errors:", ...errorLines);
  }
  if (logLines.length > 0) {
    lines.push("", `Recent logs (${logLines.length}):`, ...logLines);
  }
  return lines.join("\n");
}

function buildBugReportUrl(opts?: { errorMessage?: string; page?: View }): string {
  const { appInfo, projects, runtime, view, previousView, recentErrors } = useStore.getState();
  const page = opts?.page ?? view;
  const pageLabel = formatPageContext(page, previousView);

  const now = Date.now();
  const latestRecentError = recentErrors.length > 0 ? recentErrors[recentErrors.length - 1] : null;
  const recentErrorMsg =
    latestRecentError && now - latestRecentError.ts <= RECENT_ERROR_WINDOW_MS
      ? latestRecentError.message
      : null;

  const explicitError = opts?.errorMessage ? maskUserPaths(opts.errorMessage.trim()) : "";
  const effectiveError = explicitError || recentErrorMsg || null;

  const title = effectiveError
    ? `[Bug]: ${truncateInline(effectiveError, MAX_TITLE_ERROR_LEN)}`
    : "[Bug]: ";
  const version = `v${appInfo.version} (${appInfo.gitHash})`;
  const os = appInfo.os || "Windows";

  const actualLines = [`Page: ${pageLabel}`];
  if (effectiveError) {
    actualLines.push(`Error: ${effectiveError}`);
  }
  let actual = actualLines.join("\n");

  const activeCount = projects.filter((p) => isActive(runtime[p.id]?.status)).length;
  const crashedCount = projects.filter((p) => runtime[p.id]?.status === "error").length;
  const header = [
    `Version: ${version}`,
    `OS: ${os}`,
    `Page: ${pageLabel}`,
    `Projects: ${projects.length} total, ${activeCount} active, ${crashedCount} crashed`,
  ];

  const errorLines = formatRecentErrors(COMPACT_ERROR_LINES, 140);
  const logLines = formatRecentLogs(COMPACT_LOG_LINES, 160);

  const makeUrl = (actualVal: string, diagnosticsVal: string): string => {
    const params = new URLSearchParams({
      template: "bug_report.yml",
      title,
      version,
      os,
      actual: actualVal,
    });
    if (diagnosticsVal) {
      params.set("diagnostics", diagnosticsVal);
    }
    return `${GITHUB_BUG_REPORT_URL}?${params.toString()}`;
  };

  while (makeUrl(actual, formatCompactDiagnostics(header, errorLines, logLines)).length > MAX_URL_LENGTH) {
    if (logLines.length > 0) {
      logLines.shift();
    } else if (errorLines.length > 0) {
      errorLines.shift();
    } else {
      break;
    }
  }

  let diagnostics = formatCompactDiagnostics(header, errorLines, logLines);
  while (diagnostics.length > 0 && makeUrl(actual, diagnostics).length > MAX_URL_LENGTH) {
    const excess = makeUrl(actual, diagnostics).length - MAX_URL_LENGTH;
    const cut = Math.max(1, Math.ceil(excess / 3));
    diagnostics = diagnostics.length > cut + 3 ? `${diagnostics.slice(0, diagnostics.length - cut - 3)}...` : "";
  }

  while (actual.length > 20 && makeUrl(actual, diagnostics).length > MAX_URL_LENGTH) {
    const excess = makeUrl(actual, diagnostics).length - MAX_URL_LENGTH;
    const cut = Math.max(1, Math.ceil(excess / 3));
    actual = `${actual.slice(0, Math.max(16, actual.length - cut - 3))}...`;
  }

  return makeUrl(actual, diagnostics);
}

export async function openBugReport(opts?: { errorMessage?: string; page?: View }): Promise<void> {
  const { settings, toast } = useStore.getState();
  const lang = resolveLang(settings.language);

  let copied = false;
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(buildDiagnosticsReport());
      copied = true;
    } catch {
      copied = false;
    }
  }

  const url = buildBugReportUrl(opts);
  try {
    await api.openInBrowser(url);
    toast(fmt(lang, copied ? "toastBugReportOpened" : "toastBugReportOpenedNoCopy"), "info");
  } catch (e) {
    toast(errorMessage(e), "error");
  }
}
