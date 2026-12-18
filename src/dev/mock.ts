// Dev-only: fake backend so the UI runs in a plain browser.
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import type { LogLine, Project, RadarEntry, RuntimeInfo, Stack, ThumbInfo } from "../lib/types";

const now = Date.now();
const P = (id: string, name: string, path: string, kind: Project["kind"], command: string | null, port: number): Project => ({
  id, name, path, kind, command, port, env: {}, portEnvVar: "PORT", autoStart: false, pinned: false, lanAccess: false, createdAt: now,
});

const projects: Project[] = [
  P("a", "northwind", "C:\\dev\\work\\northwind", "node", "npm run dev -- --port {PORT} --strictPort", 5173),
  P("b", "studio-form", "C:\\dev\\sites\\studio-form", "static", null, 8080),
  P("c", "orders-api", "C:\\dev\\work\\orders-api", "python", "python -m uvicorn main:app --port {PORT}", 8000),
];

const stacks: Stack[] = [
  { id: "stack-1", name: "Fullstack", projectIds: ["c", "a"], sequential: true },
];

// Sample pages only. Real project screenshots come from the native thumbnail cache.
function samplePage(content: string): string {
  const page = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" font-family="Segoe UI, sans-serif">' + content + '</svg>';
  return "data:image/svg+xml;utf8," + encodeURIComponent(page);
}
const analytics = samplePage(`
  <defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="#4f77ff" stop-opacity=".45"/><stop offset="1" stop-color="#4f77ff" stop-opacity="0"/></linearGradient></defs>
  <rect width="640" height="400" fill="#121d35"/>
  <g fill="#e1ecff"><text x="34" y="106" font-size="17">Total revenue</text><text x="32" y="155" font-size="46" font-weight="600">$48,260</text>
  <text x="465" y="148" font-size="18" fill="#66e2c6">↗ 18.4%</text>
  <text x="34" y="370" font-size="14" fill="#b0bed7" word-spacing="51">Mon Tue Wed Thu Fri Sat Sun</text></g>
  <path d="M35 192H600M35 240H600M35 288H600M35 336H600" stroke="#293651"/>
  <path id="curve" d="M35 306 Q64 275 85 290 T142 269 T196 258 T254 228 T318 255 T390 223 T462 231 T511 208 T601 175" fill="none" stroke="#78abff" stroke-width="5"/>
  <path d="M35 306 Q64 275 85 290 T142 269 T196 258 T254 228 T318 255 T390 223 T462 231 T511 208 T601 175 V340 H35Z" fill="url(#wash)"/>`);
const studio = samplePage(`
  <rect width="640" height="400" fill="#f3e7d6"/>
  <g fill="#27231f"><text x="34" y="110" font-size="15" letter-spacing="3">FORM STUDIO</text>
  <text x="30" y="204" font-family="Georgia" font-size="74">Less,</text><text x="30" y="272" font-family="Georgia" font-size="74">better.</text>
  <text x="34" y="351" font-size="16">Selected work  ↗</text></g>
  <g transform="translate(475,207) rotate(25)">${Array.from({length:26},(_,i)=>'<ellipse rx="87" ry="144" transform="rotate('+i*5+')" fill="none" stroke="#bb5329" stroke-width="3"/>').join("")}</g>`);
const docs = samplePage(`
  <rect width="640" height="400" fill="#eef5f1"/>
  <text x="32" y="116" font-size="40" font-weight="700" fill="#173c36">Orders API</text>
  <text x="33" y="149" font-size="16" fill="#496862">OpenAPI 3.1   /   v2.0</text>
  ${["GET   /orders","POST  /orders","GET   /orders/{id}"].map((item,i)=>'<g transform="translate(32,'+(183+i*61)+')"><rect width="575" height="50" rx="8" fill="white"/><rect width="80" height="50" rx="8" fill="'+(i===1?'#3577bd':'#158973')+'"/><text x="15" y="32" fill="white" font-size="18">'+item.split(" ")[0]+'</text><text x="100" y="32" font-family="monospace" font-size="18">'+item.slice(6)+'</text></g>').join("")}`);
const thumbs: Record<string, ThumbInfo> = {
  a: { id: "a", path: analytics, ts: now },
  b: { id: "b", path: studio, ts: now },
  c: { id: "c", path: docs, ts: now },
};

const runtime: Record<string, RuntimeInfo> = {
  a: { id: "a", status: "running", pid: 18420, port: 5173, uptimeSecs: 2520, cpu: 1.4, memBytes: 196 * 1048576 },
  b: { id: "b", status: "running", pid: null, port: 8080, uptimeSecs: 640, cpu: 0, memBytes: 0 },
};

const t0 = now - 60_000;
const L = (id: string, i: number, stream: LogLine["stream"], text: string): LogLine => ({ id, stream, ts: t0 + i * 900, text });
const logs: Record<string, LogLine[]> = {
  a: [
    L("a", 0, "system", "[portdock] $ npm run dev -- --port 5173 --strictPort  (pid 18420, port 5173)"),
    L("a", 1, "stdout", "> northwind@1.4.0 dev"),
    L("a", 2, "stdout", "> vite --port 5173 --strictPort"),
    L("a", 3, "stdout", ""),
    L("a", 4, "stdout", "  VITE v6.1.0  ready in 318 ms"),
    L("a", 5, "stdout", "  Local:   http://localhost:5173/"),
    L("a", 6, "system", "[portdock] ready on http://localhost:5173"),
    L("a", 7, "stdout", "14:21:07 [vite] hmr update /src/components/RevenueChart.tsx"),
    L("a", 8, "stdout", "14:21:42 [vite] page reload src/App.tsx"),
  ],
  b: [
    L("b", 0, "system", "[portdock] serving C:\\dev\\sites\\studio-form on http://127.0.0.1:8080"),
  ],
};

const R = (
  port: number, pid: number, processName: string, title: string | null,
  isWeb: boolean, isWebProject: boolean, mem: number, managedBy: string | null = null,
  httpStatus: number | null = isWeb ? 200 : null,
  exe = `C:\\Program Files\\${processName}\\${processName}.exe`,
): RadarEntry => ({
  port, pid, started: 1, address:"127.0.0.1", processName, exePath: exe, cwd: null, memBytes: mem * 1048576,
  isWeb, isWebProject, isDevRuntime: /node|python|portdock|uvicorn/i.test(processName),
  httpStatus, contentType: isWebProject ? "text/html" : null, title, managedBy,
});

let radar: RadarEntry[] = [
  R(5173, 18420, "node.exe", "Northwind Dashboard", true, true, 196, "a", 200, "C:\\Program Files\\nodejs\\node.exe"),
  R(8080, 4012, "portdock.exe", "Ship local sites faster", true, true, 18, "b", 200, "C:\\Program Files\\PortDock\\portdock.exe"),
  R(8000, 15730, "python.exe", "Orders API v2 — Swagger UI", true, true, 74, null, 200, "C:\\Python312\\python.exe"),
  R(3000, 22108, "node.exe", "Next.js Docs", true, true, 164, null, 200, "C:\\Program Files\\nodejs\\node.exe"),
  R(27060, 7710, "steam.exe", null, true, false, 145, null, 404),
  R(5432, 3320, "postgres.exe", null, false, false, 34),
  R(6379, 3811, "redis-server.exe", null, false, false, 12),
];

export function installMock() {
  let settings = {
    radarIntervalSecs: 3, minimizeToTray: true, autoThumbnail: true,
    browserPath: null as string | null, theme: "dark" as "system" | "dark" | "light",
    language: "system" as "system" | "ru" | "en", startMinimized: false, launchAtStartup: false,
    autoCheckUpdates: true,
  };

  mockIPC(
    (cmd, args) => {
      const a = (args ?? {}) as Record<string, any>;
      switch (cmd) {
        case "discover_projects": return {stack:"Storefront",truncated:false,services:[
          {draft:P("","catalog-api","C:/demo/catalog","python","python -m uvicorn main:app --port {PORT}",8001),check:"/health"},
          {draft:P("","storefront","C:/demo/shop","node","npm run dev -- --port {PORT}",5174),check:"http"}]};
        case "import_plan": {
          const ids=a.plan.services.map((s:any)=>{const p={...s.draft,id:crypto.randomUUID()}; projects.push(p);return p.id;});
          if(a.plan.stack)stacks.push({id:crypto.randomUUID(),name:a.plan.stack,sequential:true,projectIds:ids});return null;
        }
        case "project_branch":return a.id==="b"?"":"main";
        case "inspect_project": return {branch:"main",ahead:1,changes:2,last:"cf9321e Update product filters",remote:null,warnings:[],free:null};
        case "project_domain": return "http://"+projects.find(p=>p.id===a.id)?.name+".localhost";
        case "list_projects": return projects;
        case "list_stacks": return stacks;
        case "add_stack": {
          const s: Stack = {
            id: crypto.randomUUID(),
            name: String(a.draft?.name ?? "").trim(),
            projectIds: [...(a.draft?.projectIds ?? [])],
            sequential: Boolean(a.draft?.sequential),checks:a.draft?.checks,failure:a.draft?.failure,
          };
          stacks.push(s);
          return s;
        }
        case "update_stack": {
          const i = stacks.findIndex((x) => x.id === a.stack.id);
          if (i >= 0) stacks[i] = a.stack;
          return a.stack;
        }
        case "delete_stack": {
          const i = stacks.findIndex((x) => x.id === a.id);
          if (i >= 0) stacks.splice(i, 1);
          return null;
        }
        case "start_stack": {
          const s = stacks.find((x) => x.id === a.id);
          if (s) {
            for (const pid of s.projectIds) {
              const p = projects.find((x) => x.id === pid);
              if (p && runtime[p.id]?.status !== "running") {
                runtime[p.id] = { id: p.id, status: "running", pid: 5000 + Math.floor(Math.random() * 999), port: p.port, uptimeSecs: 0, cpu: 0.5, memBytes: 80e6 };
                emit("runtime://status", runtime[p.id]);
              }
            }
          }
          return null;
        }
        case "stop_stack": {
          const s = stacks.find((x) => x.id === a.id);
          if (s) {
            for (const pid of s.projectIds) {
              const cur = runtime[pid];
              if (cur) {
                runtime[pid] = { ...cur, status: "stopped", pid: null, cpu: 0, memBytes: 0, uptimeSecs: 0 };
                emit("runtime://status", runtime[pid]);
              }
            }
          }
          return null;
        }
        case "get_settings": return settings;
        case "set_settings": settings = a.settings; return settings;
        case "get_app_info": return { version: "1.0-preview", gitHash: "DEMO", buildDate: "2026-12-05", os: "Windows 11 (26100)" };
        case "get_lan_ip": return "192.168.1.42";
        case "list_runtime": return Object.values(runtime);
        case "get_radar": case "scan_ports_now": return radar;
        case "set_radar_mode": return null;
        case "list_thumbnails": return Object.values(thumbs);
        case "get_logs": return logs[a.id] ?? [];
        case "clear_logs": logs[a.id] = []; return null;
        case "suggest_free_port": return a.from;
        case "node_command_for_script": return `npm run ${a.script}`;
        case "detect_project":
          return { kind: "node", framework: "vite", name: "new-app", suggestedCommand: "npm run dev -- --port {PORT} --strictPort", scripts: ["dev", "build", "preview"], suggestedScript: "dev", suggestedPort: 5174, portEnvVar: "PORT" };
        case "plugin:dialog|open": return "C:\\dev\\new-app";
        case "add_project": { const p = { ...a.draft, pinned: Boolean(a.draft?.pinned), id: crypto.randomUUID(), createdAt: Date.now() }; projects.push(p); return p; }
        case "update_project": { const i = projects.findIndex((p) => p.id === a.project.id); projects[i] = a.project; return a.project; }
        case "toggle_project_pin": {
          const i = projects.findIndex((p) => p.id === a.id);
          if (i < 0) throw new Error(`project ${a.id} not found`);
          projects[i] = { ...projects[i], pinned: !projects[i].pinned };
          return projects[i];
        }
        case "delete_project":
        case "delete_project_from_disk": {
          const i = projects.findIndex((p) => p.id === a.id);
          if (i >= 0) projects.splice(i, 1);
          for (const s of stacks) s.projectIds = s.projectIds.filter((pid) => pid !== a.id);
          delete runtime[a.id];
          return null;
        }
        case "start_project": case "restart_project": {
          const p = projects.find((x) => x.id === a.id)!;
          runtime[p.id] = { id: p.id, status: "starting", pid: 5000 + Math.floor(Math.random() * 999), port: p.port, uptimeSecs: 0, cpu: 0, memBytes: 0 };
          emit("runtime://status", runtime[p.id]);
          setTimeout(() => {
            runtime[p.id] = { ...runtime[p.id], status: "running" };
            emit("runtime://status", runtime[p.id]);
          }, 1500);
          return null;
        }
        case "takeover_project": {
          const p = projects.find((x) => x.id === a.id)!;
          radar = radar.map((r) => r.port === p.port ? { ...r, managedBy: p.id } : r);
          emit("radar://update", radar);
          runtime[p.id] = { id: p.id, status: "running", pid: 6100, port: p.port, uptimeSecs: 0, cpu: 0.4, memBytes: 84e6 };
          emit("runtime://status", runtime[p.id]);
          return null;
        }
        case "stop_project": {
          const cur = runtime[a.id];
          if (cur) { runtime[a.id] = { ...cur, status: "stopped", pid: null, cpu: 0, memBytes: 0, uptimeSecs: 0 }; emit("runtime://status", runtime[a.id]); }
          return null;
        }
        case "stop_all_projects": {
          for (const id of Object.keys(runtime)) {
            runtime[id] = { ...runtime[id], status: "stopped", pid: null, cpu: 0, memBytes: 0, uptimeSecs: 0 };
            emit("runtime://status", runtime[id]);
          }
          return null;
        }
        case "refresh_thumbnail": return new Promise((res) => setTimeout(() => res({ ...(thumbs[a.id] ?? thumbs.a), id: a.id, ts: Date.now() }), 1200));
        case "import_radar_entry": { const e = radar.find((r) => r.port === a.port)!; const p = P(crypto.randomUUID(), e.title ?? "imported", "C:\\dev\\imported", "node", "npm start", e.port); projects.push(p); return p; }
        case "kill_port_process": radar = radar.filter((r) => r.pid !== a.pid); emit("radar://update", radar); return null;
        case "check_cloudflared": return true;
        case "check_ssh": return true;
        case "open_in_browser": case "open_folder": case "open_in_editor": case "open_in_terminal": return null;
        default: return null;
      }
    },
    { shouldMockEvents: true },
  );

  setInterval(() => {
    const active = Object.values(runtime).filter((r) => r.status === "running");
    for (const r of active) {
      r.uptimeSecs += 1;
      if (r.pid) {
        r.cpu = Math.max(0.2, +(r.cpu + (Math.random() - 0.5) * 0.4).toFixed(1));
        r.memBytes = Math.max(40e6, r.memBytes + (Math.random() - 0.45) * 4e5);
      }
    }
    emit("runtime://stats", active);
  }, 1000);
}
