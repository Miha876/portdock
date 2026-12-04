// Dev-only: fake backend so the UI runs in a plain browser.
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import type { LogLine, Project, RadarEntry, RuntimeInfo, ThumbInfo } from "../lib/types";

const now = Date.now();
const P = (id: string, name: string, path: string, kind: Project["kind"], command: string | null, port: number): Project => ({
  id, name, path, kind, command, port, env: {}, portEnvVar: "PORT", autoStart: false, createdAt: now,
});

const projects: Project[] = [
  P("a", "northwind-dashboard", "C:\\dev\\work\\northwind-dashboard", "node", "npm run dev -- --port {PORT} --strictPort", 5173),
  P("b", "marketing-site", "C:\\dev\\sites\\marketing-site", "static", null, 8080),
  P("c", "orders-api", "C:\\dev\\work\\orders-api", "python", "python -m uvicorn main:app --port {PORT}", 8000),
  P("d", "docs", "C:\\dev\\oss\\docs", "node", "npm run dev -- -p {PORT}", 3000),
  P("e", "legacy-admin", "C:\\dev\\old\\legacy-admin", "python", "python -m flask --app app run --port {PORT}", 5000),
];

function fakeSite(bg: string, accent: string, title: string, dark = false): ThumbInfo["path"] {
  const fg = dark ? "#e9edf2" : "#1b2430";
  const muted = dark ? "#8995a3" : "#7d8896";
  const card = dark ? "#1f2832" : "#ffffff";
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='1280' height='800' viewBox='0 0 1280 800'>
  <rect width='1280' height='800' fill='${bg}'/>
  <rect width='1280' height='64' fill='${card}'/><rect x='40' y='22' width='110' height='20' rx='5' fill='${accent}'/>
  <rect x='900' y='24' width='60' height='14' rx='7' fill='${muted}' opacity='.5'/><rect x='980' y='24' width='60' height='14' rx='7' fill='${muted}' opacity='.5'/><rect x='1060' y='16' width='120' height='32' rx='16' fill='${accent}'/>
  <text x='40' y='190' font-family='Segoe UI,Arial' font-weight='700' font-size='64' fill='${fg}'>${title}</text>
  <rect x='40' y='222' width='520' height='14' rx='7' fill='${muted}' opacity='.45'/><rect x='40' y='250' width='430' height='14' rx='7' fill='${muted}' opacity='.45'/>
  <rect x='40' y='300' width='150' height='46' rx='23' fill='${accent}'/>
  <rect x='40' y='420' width='360' height='300' rx='18' fill='${card}'/><rect x='460' y='420' width='360' height='300' rx='18' fill='${card}'/><rect x='880' y='420' width='360' height='300' rx='18' fill='${card}'/>
  <rect x='64' y='446' width='312' height='150' rx='12' fill='${accent}' opacity='.22'/><rect x='484' y='446' width='312' height='150' rx='12' fill='${accent}' opacity='.4'/><rect x='904' y='446' width='312' height='150' rx='12' fill='${accent}' opacity='.14'/>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const thumbs: Record<string, ThumbInfo> = {
  a: { id: "a", path: fakeSite("#0f1720", "#3b82f6", "Revenue overview", true), ts: now },
  b: { id: "b", path: fakeSite("#f3efe8", "#d9480f", "Ship faster"), ts: now },
  d: { id: "d", path: fakeSite("#ffffff", "#0ea5a4", "Documentation"), ts: now },
};

const runtime: Record<string, RuntimeInfo> = {
  a: { id: "a", status: "running", pid: 18420, port: 5173, uptimeSecs: 2520, cpu: 1.3, memBytes: 212 * 1048576 },
  b: { id: "b", status: "running", pid: null, port: 8080, uptimeSecs: 640, cpu: 0, memBytes: 0 },
  e: { id: "e", status: "error", pid: null, port: 5000, uptimeSecs: 0, cpu: 0, memBytes: 0 },
};

const t0 = now - 60_000;
const L = (id: string, i: number, stream: LogLine["stream"], text: string): LogLine => ({ id, stream, ts: t0 + i * 900, text });
const logs: Record<string, LogLine[]> = {
  a: [
    L("a", 0, "system", "[portdock] $ npm run dev -- --port 5173 --strictPort  (pid 18420, port 5173)"),
    L("a", 1, "stdout", "> northwind-dashboard@1.4.0 dev"),
    L("a", 2, "stdout", "> vite --port 5173 --strictPort"),
    L("a", 3, "stdout", ""),
    L("a", 4, "stdout", "  VITE v5.4.2  ready in 412 ms"),
    L("a", 5, "stdout", "  Local:   http://localhost:5173/"),
    L("a", 6, "system", "[portdock] ready on http://localhost:5173"),
    L("a", 7, "stdout", "12:41:07 [vite] hmr update /src/components/RevenueChart.tsx"),
    L("a", 8, "stderr", "12:41:19 [vite] warning: unused import 'formatCurrency' in src/lib/money.ts"),
    L("a", 9, "stdout", "12:42:02 [vite] hmr update /src/App.tsx"),
  ],
  e: [
    L("e", 0, "system", "[portdock] $ python -m flask --app app run --port 5000  (pid 9120, port 5000)"),
    L("e", 1, "stderr", "Traceback (most recent call last):"),
    L("e", 2, "stderr", "  File \"app.py\", line 3, in <module>"),
    L("e", 3, "stderr", "ModuleNotFoundError: No module named 'flask_sqlalchemy'"),
    L("e", 4, "system", "[portdock] process exited (code 1)"),
  ],
};

const R = (
  port: number, pid: number, processName: string, title: string | null,
  isWeb: boolean, isWebProject: boolean, mem: number, managedBy: string | null = null,
  httpStatus: number | null = isWeb ? 200 : null,
  exe = `C:\\Program Files\\${processName}\\${processName}.exe`,
): RadarEntry => ({
  port, pid, processName, exePath: exe, cwd: null, memBytes: mem * 1048576,
  isWeb, isWebProject, isDevRuntime: /node|python|portdock/i.test(processName),
  httpStatus, contentType: isWebProject ? "text/html" : null, title, managedBy,
});
let radar: RadarEntry[] = [
  R(5173, 18420, "node.exe", "Northwind Dashboard", true, true, 212, "a"),
  R(8080, 4012, "portdock.exe", "marketing-site", true, true, 41, "b"),
  R(3000, 22108, "node.exe", "Next.js Docs", true, true, 188, null, 200, "C:\\dev\\oss\\docs\\node_modules\\node.exe"),
  R(8888, 15730, "python.exe", "Jupyter Server", true, true, 96),
  R(27060, 7710, "steam.exe", null, true, false, 145, null, 404),
  R(9229, 22108, "node.exe", null, false, false, 188),
  R(5432, 3320, "postgres.exe", null, false, false, 34),
  R(6379, 3811, "redis-server.exe", null, false, false, 12),
];

export function installMock() {
  mockIPC(
    (cmd, args) => {
      const a = (args ?? {}) as Record<string, any>;
      switch (cmd) {
        case "list_projects": return projects;
        case "get_settings": return { radarIntervalSecs: 3, minimizeToTray: true, autoThumbnail: true, browserPath: null, theme: "system", language: "system", startMinimized: false };
        case "get_app_info": return { version: "0.1.0", gitHash: "dev", buildDate: "2026-12-04" };
        case "takeover_project": {
          const p = projects.find((x) => x.id === a.id)!;
          radar = radar.filter((r) => r.port !== p.port);
          emit("radar://update", radar);
          runtime[p.id] = { id: p.id, status: "running", pid: 6100, port: p.port, uptimeSecs: 0, cpu: 0.4, memBytes: 95e6 };
          emit("runtime://status", runtime[p.id]);
          return null;
        }
        case "set_settings": return a.settings;
        case "list_runtime": return Object.values(runtime);
        case "get_radar": case "scan_ports_now": return radar;
        case "list_thumbnails": return Object.values(thumbs);
        case "get_logs": return logs[a.id] ?? [];
        case "clear_logs": logs[a.id] = []; return null;
        case "suggest_free_port": return a.from;
        case "node_command_for_script": return `npm run ${a.script}`;
        case "detect_project":
          return { kind: "node", framework: "vite", name: "new-app", suggestedCommand: "npm run dev -- --port {PORT} --strictPort", scripts: ["dev", "build", "preview"], suggestedScript: "dev", suggestedPort: 5174, portEnvVar: "PORT" };
        case "plugin:dialog|open": return "C:\\dev\\new-app";
        case "add_project": { const p = { ...a.draft, id: crypto.randomUUID(), createdAt: Date.now() }; projects.push(p); return p; }
        case "update_project": { const i = projects.findIndex((p) => p.id === a.project.id); projects[i] = a.project; return a.project; }
        case "delete_project": { const i = projects.findIndex((p) => p.id === a.id); if (i >= 0) projects.splice(i, 1); return null; }
        case "start_project": case "restart_project": {
          const p = projects.find((x) => x.id === a.id)!;
          runtime[p.id] = { id: p.id, status: "starting", pid: 5000 + Math.floor(Math.random() * 999), port: p.port, uptimeSecs: 0, cpu: 0, memBytes: 0 };
          emit("runtime://status", runtime[p.id]);
          setTimeout(() => {
            runtime[p.id] = { ...runtime[p.id], status: "running" };
            emit("runtime://status", runtime[p.id]);
          }, 2200);
          return null;
        }
        case "stop_project": {
          const cur = runtime[a.id];
          if (cur) { runtime[a.id] = { ...cur, status: "stopped", pid: null, cpu: 0, memBytes: 0, uptimeSecs: 0 }; emit("runtime://status", runtime[a.id]); }
          return null;
        }
        case "refresh_thumbnail": return new Promise((res) => setTimeout(() => res({ ...(thumbs[a.id] ?? thumbs.a), id: a.id, ts: Date.now() }), 1500));
        case "import_radar_entry": { const e = radar.find((r) => r.port === a.port)!; const p = P(crypto.randomUUID(), e.title ?? "imported", "C:\\dev\\imported", "node", "npm start", e.port); projects.push(p); return p; }
        case "kill_port_process": radar = radar.filter((r) => r.pid !== a.pid); emit("radar://update", radar); return null;
        case "open_in_browser": case "open_folder": return null;
        default: return null;
      }
    },
    { shouldMockEvents: true },
  );

  // Live-ish stats so the cards feel alive in review.
  setInterval(() => {
    const active = Object.values(runtime).filter((r) => r.status === "running");
    for (const r of active) {
      r.uptimeSecs += 1;
      if (r.pid) { r.cpu = Math.max(0, +(r.cpu + (Math.random() - 0.5) * 0.8).toFixed(1)); r.memBytes = Math.max(40e6, r.memBytes + (Math.random() - 0.45) * 1e6); }
    }
    emit("runtime://stats", active);
  }, 1000);
}
