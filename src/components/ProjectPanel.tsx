import { FolderOpen, Plus, Search, Trash2, X, Wand2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage, pickFolder } from "../lib/ipc";
import { kindLabel } from "../lib/format";
import type { Project, ProjectDraft, ProjectKind, StackDetection } from "../lib/types";
import { useStore, type PanelState } from "../store";
import { ConfirmButton, Field, Segmented, Switch, useDelayedUnmount } from "./ui";

interface Form {
  name: string; path: string; kind: ProjectKind; command: string; port: string;
  portEnvVar: string; autoStart: boolean; env: { k: string; v: string }[];
}
const blank: Form = { name: "", path: "", kind: "custom", command: "", port: "3000", portEnvVar: "PORT", autoStart: false, env: [] };

function fromProject(p: Project): Form {
  return {
    name: p.name, path: p.path, kind: p.kind, command: p.command ?? "", port: String(p.port),
    portEnvVar: p.portEnvVar, autoStart: p.autoStart,
    env: Object.entries(p.env).map(([k, v]) => ({ k, v })),
  };
}

function PanelContent({ panel, onClose }: { panel: PanelState; onClose: () => void }) {
  const projects = useStore((s) => s.projects);
  const editing = panel.mode === "edit" ? projects.find((p) => p.id === panel.projectId) : undefined;
  const { toast, reloadProjects } = useStore.getState();

  const [f, setF] = useState<Form>(() => (editing ? fromProject(editing) : blank));
  const [det, setDet] = useState<StackDetection | null>(null);
  const [script, setScript] = useState("");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  const portNum = Number(f.port);
  const errors = useMemo(() => ({
    path: f.path ? "" : "Choose a project folder",
    name: f.name.trim() ? "" : "Give the project a name",
    port: Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? "" : "Port must be 1 to 65535",
    command: f.kind !== "static" && !f.command.trim() ? "Enter a start command" : "",
  }), [f, portNum]);
  const valid = !Object.values(errors).some(Boolean);

  const applyDetection = async (path: string) => {
    try {
      const d = await api.detectProject(path);
      const port = await api.suggestFreePort(d.suggestedPort).catch(() => d.suggestedPort);
      setDet(d);
      setScript(d.suggestedScript ?? "");
      setF((x) => ({
        ...x, path, name: x.name.trim() ? x.name : d.name, kind: d.kind,
        command: d.suggestedCommand ?? "", port: String(port), portEnvVar: d.portEnvVar,
      }));
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const browse = async () => {
    const dir = await pickFolder();
    if (dir) await applyDetection(dir);
  };

  const pickScript = async (s: string) => {
    setScript(s);
    set("command", await api.nodeCommandForScript(f.path, s));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = async () => {
    setTried(true);
    if (!valid) return;
    setBusy(true);
    const draft: ProjectDraft = {
      name: f.name.trim(), path: f.path, kind: f.kind,
      command: f.kind === "static" ? null : f.command.trim(),
      port: portNum, portEnvVar: f.portEnvVar.trim() || "PORT", autoStart: f.autoStart,
      env: Object.fromEntries(f.env.filter((r) => r.k.trim()).map((r) => [r.k.trim(), r.v])),
    };
    try {
      if (editing) {
        await api.updateProject({ ...editing, ...draft });
        toast(`Saved ${draft.name}`);
      } else {
        await api.addProject(draft);
        toast(`Added ${draft.name}`);
      }
      await reloadProjects();
      onClose();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!editing) return;
    try {
      await api.deleteProject(editing.id);
      await reloadProjects();
      if (useStore.getState().consoleId === editing.id) useStore.getState().openConsole(null);
      toast(`Deleted ${editing.name}`);
      onClose();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const err = (k: keyof typeof errors) => (tried && errors[k] ? <span style={{ color: "var(--err)" }}>{errors[k]}</span> : undefined);

  return (
    <>
      <header className="flex items-center gap-2 border-b border-line px-[22px] py-3.5">
        <h2 className="m-0 flex-1 text-[15px] font-bold tracking-tight">{editing ? "Edit project" : "Add project"}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close panel"><X size={16} /></button>
      </header>
      <div className="panel-body">
        <Field label="Folder" hint={err("path")}>
          <div className="flex gap-2">
            <input className={`input mono ${tried && errors.path ? "invalid" : ""}`} readOnly value={f.path} placeholder="No folder selected" aria-label="Folder" title={f.path} />
            <button className="btn flex-none" onClick={browse}><FolderOpen size={14} /> Browse</button>
          </div>
        </Field>
        {det && (
          <div className="detect">
            <Wand2 size={14} style={{ color: "var(--accent-fg)" }} />
            <span>Detected <strong>{det.framework && det.framework !== det.kind ? `${det.framework}` : kindLabel[det.kind]}</strong>. Command and port are filled in, change anything you like.</span>
          </div>
        )}
        <Field label="Name" hint={err("name")}>
          <input className={`input ${tried && errors.name ? "invalid" : ""}`} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="My site" />
        </Field>
        <Field label="Type">
          <Segmented label="Project type" value={f.kind} onChange={(k) => set("kind", k)}
            options={[{ value: "static", label: "Static HTML" }, { value: "node", label: "Node" }, { value: "python", label: "Python" }, { value: "custom", label: "Custom" }]} />
        </Field>
        {f.kind === "node" && det && det.scripts.length > 0 && (
          <Field label="Script">
            <select className="input mono" value={script} onChange={(e) => pickScript(e.target.value)}>
              {det.scripts.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
        )}
        {f.kind === "static" ? (
          <p className="m-0 rounded-lg border border-line bg-raised px-3 py-2.5 text-[12px] text-muted">
            Served by PortDock's built-in static server on 127.0.0.1. Nothing else to install.
          </p>
        ) : (
          <Field label="Start command" hint={err("command") ?? <>Use <code className="mono">{"{PORT}"}</code> where the port belongs. It is also passed as <code className="mono">{f.portEnvVar || "PORT"}</code>.</>}>
            <input className={`input mono ${tried && errors.command ? "invalid" : ""}`} value={f.command} onChange={(e) => set("command", e.target.value)} placeholder="npm run dev -- --port {PORT}" spellCheck={false} />
          </Field>
        )}
        <Field label="Port" hint={err("port")}>
          <div className="flex gap-2">
            <input className={`input mono ${tried && errors.port ? "invalid" : ""}`} style={{ width: 120 }} inputMode="numeric" value={f.port} onChange={(e) => set("port", e.target.value.replace(/\D/g, "").slice(0, 5))} />
            <button className="btn" onClick={async () => set("port", String(await api.suggestFreePort(Number(f.port) || 3000).catch(() => Number(f.port))))}>
              <Search size={13} /> Find free port
            </button>
          </div>
        </Field>
        <Field label="Environment variables">
          <div className="grid gap-2">
            {f.env.map((r, i) => (
              <div key={i} className="flex gap-2">
                <input className="input mono" placeholder="NAME" value={r.k} spellCheck={false} onChange={(e) => set("env", f.env.map((x, j) => j === i ? { ...x, k: e.target.value } : x))} />
                <input className="input mono" placeholder="value" value={r.v} spellCheck={false} onChange={(e) => set("env", f.env.map((x, j) => j === i ? { ...x, v: e.target.value } : x))} />
                <button className="icon-btn flex-none" aria-label="Remove variable" onClick={() => set("env", f.env.filter((_, j) => j !== i))}><X size={14} /></button>
              </div>
            ))}
            <div><button className="btn btn-sm btn-ghost" onClick={() => set("env", [...f.env, { k: "", v: "" }])}><Plus size={13} /> Add variable</button></div>
          </div>
        </Field>
        <div className="flex items-center gap-3">
          <Switch label="Start with PortDock" checked={f.autoStart} onChange={(v) => set("autoStart", v)} />
          <div>
            <div className="font-semibold">Start with PortDock</div>
            <div className="text-[12px] text-faint">Launch this project whenever the app opens.</div>
          </div>
        </div>
      </div>
      <footer className="panel-foot">
        {editing && (
          <ConfirmButton label="Delete" armedLabel="Click again to delete" icon={<Trash2 size={13} />} onConfirm={remove} />
        )}
        <span className="flex-1" />
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy} onClick={save}>{editing ? "Save changes" : "Add project"}</button>
      </footer>
    </>
  );
}

export function ProjectPanel() {
  const panel = useStore((s) => s.panel);
  const openPanel = useStore((s) => s.openPanel);
  const { mounted, shown } = useDelayedUnmount(panel !== null, 340);
  // Keep the last panel around so the form stays visible while sliding out.
  const [last, setLast] = useState<PanelState | null>(panel);
  const [key, setKey] = useState(0);
  useEffect(() => {
    if (panel) { setLast(panel); setKey((k) => k + 1); }
  }, [panel]);
  if (!mounted || !last) return null;
  const close = () => openPanel(null);
  return (
    <>
      <div className={`scrim ${shown ? "in" : ""}`} onClick={close} />
      <aside className={`panel ${shown ? "in" : ""}`} role="dialog" aria-label="Project settings">
        <PanelContent key={key} panel={last} onClose={close} />
      </aside>
    </>
  );
}

