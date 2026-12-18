import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AppInfo, EnvFileData, LogLine, Project, ProjectDraft, RadarEntry, RadarMode, RuntimeInfo, Settings, Stack, StackDetection, StackDraft, ThumbInfo, TunnelInfo, TunnelProvider,
} from "./types";

export const api = {
  projectBranch:(id:string)=>invoke<string>('project_branch',{id}),
  listProjects: () => invoke<Project[]>("list_projects"),
  detectProject: (path: string) => invoke<StackDetection>("detect_project", { path }),
  nodeCommandForScript: (path: string, script: string) =>
    invoke<string>("node_command_for_script", { path, script }),
  addProject: (draft: ProjectDraft) => invoke<Project>("add_project", { draft }),
  updateProject: (project: Project) => invoke<Project>("update_project", { project }),
  toggleProjectPin: (id: string) => invoke<Project>("toggle_project_pin", { id }),
  deleteProject: (id: string) => invoke<void>("delete_project", { id }),
  deleteProjectFromDisk: (id: string) => invoke<void>("delete_project_from_disk", { id }),
  suggestFreePort: (from: number) => invoke<number>("suggest_free_port", { from }),
  getSettings: () => invoke<Settings>("get_settings"),
  setSettings: (settings: Settings) => invoke<Settings>("set_settings", { settings }),
  listStacks: () => invoke<Stack[]>("list_stacks"),
  addStack: (draft: StackDraft) => invoke<Stack>("add_stack", { draft }),
  updateStack: (stack: Stack) => invoke<Stack>("update_stack", { stack }),
  deleteStack: (id: string) => invoke<void>("delete_stack", { id }),
  startStack: (id: string) => invoke<void>("start_stack", { id }),
  stopStack: (id: string) => invoke<void>("stop_stack", { id }),
  scanPortsNow: () => invoke<RadarEntry[]>("scan_ports_now"),
  getRadar: () => invoke<RadarEntry[]>("get_radar"),
  setRadarMode: (mode: RadarMode) => invoke<void>("set_radar_mode", { mode }),
  killPortProcess: (port: number, pid: number, started:number) => invoke<void>("kill_port_process", { port, pid, started }),
  importRadarEntry: (port: number, pid: number) => invoke<Project>("import_radar_entry", { port, pid }),
  startProject: (id: string) => invoke<void>("start_project", { id }),
  stopProject: (id: string) => invoke<void>("stop_project", { id }),
  stopAllProjects: () => invoke<void>("stop_all_projects"),
  restartProject: (id: string) => invoke<void>("restart_project", { id }),
  takeoverProject: (id: string,pid:number,started:number) => invoke<void>("takeover_project", { id,pid,started }),
  getAppInfo: () => invoke<AppInfo>("get_app_info"),
  getLanIp: () => invoke<string | null>("get_lan_ip"),
  listRuntime: () => invoke<RuntimeInfo[]>("list_runtime"),
  getLogs: (id: string) => invoke<LogLine[]>("get_logs", { id }),
  clearLogs: (id: string) => invoke<void>("clear_logs", { id }),
  openInBrowser: (url: string) => invoke<void>("open_in_browser", { url }),
  openFolder: (path: string) => invoke<void>("open_folder", { path }),
  openInEditor: (path: string) => invoke<void>("open_in_editor", { path }),
  openInTerminal: (path: string) => invoke<void>("open_in_terminal", { path }),
  listThumbnails: () => invoke<ThumbInfo[]>("list_thumbnails"),
  refreshThumbnail: (id: string) => invoke<ThumbInfo>("refresh_thumbnail", { id }),
  readProjectEnv: (id: string) => invoke<EnvFileData>("read_project_env", { id }),
  writeProjectEnv: (id: string, content: string) => invoke<EnvFileData>("write_project_env", { id, content }),
  checkCloudflared: () => invoke<boolean>("check_cloudflared"),
  checkSsh: () => invoke<boolean>("check_ssh"),
  getTunnel: (projectId: string) => invoke<TunnelInfo | null>("get_tunnel", { projectId }),
  startTunnel: (projectId: string, provider?: TunnelProvider) =>
    invoke<TunnelInfo>("start_tunnel", { projectId, provider }),
  recheckTunnel: (projectId: string) => invoke<TunnelInfo | null>("recheck_tunnel", { projectId }),
  stopTunnel: (projectId: string) => invoke<void>("stop_tunnel", { projectId }),
};

export async function pickFolder(): Promise<string | null> {
  const r = await open({ directory: true, multiple: false, title: "Choose a project folder" });
  return typeof r === "string" ? r : null;
}

export function thumbUrl(t: ThumbInfo): string {
  if (t.path.startsWith("data:")) return t.path;
  return `${convertFileSrc(t.path)}?t=${t.ts}`;
}

export function on<T>(event: string, cb: (payload: T) => void): Promise<UnlistenFn> {
  return listen<T>(event, (e) => cb(e.payload));
}

export function errorMessage(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}
