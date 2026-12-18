export type ProjectKind = "static" | "node" | "python" | "custom";
export type Status = "starting" | "running" | "no_http" | "stopped" | "error" | "external";
export type Language = "system" | "ru" | "en";
export type RadarMode = "paused" | "background" | "active";

export interface Project {
  id: string;
  name: string;
  path: string;
  kind: ProjectKind;
  command: string | null;
  port: number;
  env: Record<string, string>;
  portEnvVar: string;
  autoStart: boolean;
  pinned: boolean;
  lanAccess: boolean;
  createdAt: number;
}

export type ProjectDraft = Omit<Project, "id" | "createdAt" | "pinned" | "lanAccess"> & {
  pinned?: boolean;
  lanAccess?: boolean;
};

export interface Stack {
  id: string;
  name: string;
  projectIds: string[];
  sequential: boolean;
  checks?: Record<string,string>;
  failure?: string;
}

export type StackDraft = Omit<Stack, "id">;

export interface Settings {
  radarIntervalSecs: number;
  minimizeToTray: boolean;
  autoThumbnail: boolean;
  browserPath: string | null;
  theme: "system" | "dark" | "light";
  language: Language;
  startMinimized: boolean;
  launchAtStartup: boolean;
  autoCheckUpdates: boolean;
}

export interface AppInfo {
  version: string;
  gitHash: string;
  buildDate: string;
  os: string;
}

export interface RuntimeInfo {
  id: string;
  status: Status;
  pid: number | null;
  port: number;
  uptimeSecs: number;
  cpu: number;
  memBytes: number;
}

export interface LogLine {
  id: string;
  stream: "stdout" | "stderr" | "system";
  ts: number;
  text: string;
}

export interface RadarEntry {
  port: number;
  pid: number;
  started: number;
  address: string;
  processName: string;
  exePath: string | null;
  cwd: string | null;
  memBytes: number;
  isWeb: boolean;
  isWebProject: boolean;
  isDevRuntime: boolean;
  httpStatus: number | null;
  contentType: string | null;
  title: string | null;
  managedBy: string | null;
}

export interface ThumbInfo {
  id: string;
  path: string;
  ts: number;
}

export interface StackDetection {
  kind: ProjectKind;
  framework: string | null;
  name: string;
  suggestedCommand: string | null;
  scripts: string[];
  suggestedScript: string | null;
  suggestedPort: number;
  portEnvVar: string;
}

export type UpdatePhase =
  | "idle"
  | "checking"
  | "available"
  | "up-to-date"
  | "downloading"
  | "installing"
  | "error";

export interface EnvFileData {
  exists: boolean;
  path: string;
  content: string;
}

export type TunnelProvider = "cloudflare" | "ssh";

export interface TunnelInfo {
  projectId: string;
  port: number;
  url: string;
  pid: number;
  provider: TunnelProvider;
  reachable: boolean | null;
  reachabilityError: string | null;
}

export interface TunnelStatusEvent {
  projectId: string;
  tunnel: TunnelInfo | null;
}

export interface UpdateState {
  phase: UpdatePhase;
  version: string | null;
  date: string | null;
  body: string | null;
  downloaded: number;
  total: number | null;
  error: string | null;
}
