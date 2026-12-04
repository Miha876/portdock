export type ProjectKind = "static" | "node" | "python" | "custom";
export type Status = "starting" | "running" | "stopped" | "error";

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
  createdAt: number;
}

export type ProjectDraft = Omit<Project, "id" | "createdAt">;

export interface Settings {
  radarIntervalSecs: number;
  minimizeToTray: boolean;
  autoThumbnail: boolean;
  browserPath: string | null;
  theme: "system" | "dark" | "light";
  startMinimized: boolean;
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
  processName: string;
  exePath: string | null;
  cwd: string | null;
  memBytes: number;
  isWeb: boolean;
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
