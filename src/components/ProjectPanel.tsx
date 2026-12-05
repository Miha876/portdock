import { AlertTriangle, Copy, Eye, EyeOff, FileCode2, FolderOpen, Plus, Search, Trash2, Unlink, Wand2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { useT } from "../lib/i18n";
import { api, errorMessage, pickFolder } from "../lib/ipc";
import type { Project, ProjectDraft, ProjectKind, StackDetection } from "../lib/types";
import { useStore, type PanelState } from "../store";
import { ConfirmButton, Field, Segmented, Switch } from "./ui";

interface Form {
  name: string; path: string; kind: ProjectKind; command: string; port: string;
  portEnvVar: string; autoStart: boolean; lanAccess: boolean; env: { k: string; v: string }[];
}
const blank: Form = { name: "", path: "", kind: "custom", command: "", port: "3000", portEnvVar: "PORT", autoStart: false, lanAccess: false, env: [] };

function fromProject(p: Project): Form {
  return {
    name: p.name, path: p.path, kind: p.kind, command: p.command ?? "", port: String(p.port),
    portEnvVar: p.portEnvVar, autoStart: p.autoStart, lanAccess: !!p.lanAccess,
    env: Object.entries(p.env).map(([k, v]) => ({ k, v })),
  };
}

type EnvLine =
  | { kind: "kv"; prefix: string; key: string; sep: string; value: string }
  | { kind: "raw"; text: string };

const ENV_KV_RE = /^(\s*(?:export\s+)?)([A-Za-z0-9_.-]*)(\s*=\s*)(.*)$/;

function parseEnvLines(content: string): EnvLine[] {
  if (!content) return [];
  return content.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return { kind: "raw", text: line };
    const m = ENV_KV_RE.exec(line);
    if (!m) return { kind: "raw", text: line };
    return { kind: "kv", prefix: m[1], key: m[2], sep: m[3], value: m[4] };
  });
}

function serializeEnvLines(lines: EnvLine[]): string {
  return lines.map((l) => (l.kind === "kv" ? `${l.prefix}${l.key}${l.sep}${l.value}` : l.text)).join("\n");
}

function maskEnvContent(content: string): string {
  return parseEnvLines(content)
    .map((l) => (l.kind === "kv" ? `${l.prefix}${l.key}${l.sep}${l.value ? "••••••••" : ""}` : l.text))
    .join("\n");
}

function EnvFileTab({ project, onClose }: { project: Project; onClose: () => void }) {
  const { t } = useT();
  const toast = useStore((s) => s.toast);
  const [loading, setLoading] = useState(true);
  const [exists, setExists] = useState(false);
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const [viewMode, setViewMode] = useState<"table" | "raw">("table");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadErr(null);
    api.readProjectEnv(project.id)
      .then((res) => {
        if (!alive) return;
        setExists(res.exists);
        setContent(res.content);
        setSavedContent(res.content);
      })
      .catch((e) => {
        if (!alive) return;
        setLoadErr(errorMessage(e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [project.id]);

  const lines = useMemo(() => parseEnvLines(content), [content]);
  const kvRows = useMemo(
    () => lines.map((line, index) => ({ line, index })).filter((x): x is { line: Extract<EnvLine, { kind: "kv" }>; index: number } => x.line.kind === "kv"),
    [lines],
  );
  const dirty = content !== savedContent;

  const updateLine = (index: number, patch: Partial<Extract<EnvLine, { kind: "kv" }>>) => {
    const next = lines.map((l, i) => (i === index && l.kind === "kv" ? { ...l, ...patch } : l));
    setContent(serializeEnvLines(next));
  };

  const removeLine = (index: number) => {
    const next = lines.filter((_, i) => i !== index);
    setContent(serializeEnvLines(next));
    setRevealed({});
  };

  const addRow = () => {
    const next: EnvLine[] = [...lines, { kind: "kv", prefix: "", key: "", sep: "=", value: "" }];
    setContent(serializeEnvLines(next));
  };

  const copyValue = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      toast(t("envToastValueCopied"));
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const saveEnv = async () => {
    setSaving(true);
    try {
      const res = await api.writeProjectEnv(project.id, content);
      setExists(res.exists);
      setContent(res.content);
      setSavedContent(res.content);
      toast(t("envToastSaved"));
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="panel-body">
        {loading ? (
          <div className="grid place-items-center py-12 text-muted">{t("envLoading")}</div>
        ) : loadErr ? (
          <div className="rounded-lg border border-line bg-raised p-3 text-[12.5px]" style={{ color: "var(--err)" }}>
            {loadErr}
          </div>
        ) : !exists && content === "" ? (
          <div className="grid justify-items-center gap-3 rounded-lg border border-line bg-raised px-4 py-8 text-center">
            <FileCode2 size={22} className="text-faint" />
            <p className="m-0 text-[12.5px] text-muted">{t("envNotFound")}</p>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setExists(true);
                setContent("KEY=");
              }}
            >
              <Plus size={13} /> {t("envCreateBtn")}
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const next = !showAll;
                  setShowAll(next);
                  if (!next) setRevealed({});
                }}
              >
                {showAll ? <EyeOff size={13} /> : <Eye size={13} />}
                {showAll ? t("envHideValues") : t("envShowValues")}
              </button>
              <Segmented
                label={t("panelTabEnv")}
                value={viewMode}
                onChange={setViewMode}
                options={[
                  { value: "table", label: t("envModeTable") },
                  { value: "raw", label: t("envModeRaw") },
                ]}
              />
            </div>

            {viewMode === "table" ? (
              <div className="grid gap-2">
                {kvRows.map(({ line, index }) => {
                  const visible = showAll || !!revealed[index];
                  return (
                    <div key={index} className="flex items-center gap-1.5">
                      <input
                        className="input mono"
                        style={{ width: "38%", flex: "none" }}
                        placeholder="KEY"
                        value={line.key}
                        spellCheck={false}
                        onChange={(e) => updateLine(index, { key: e.target.value })}
                      />
                      <input
                        className="input mono min-w-0 flex-1"
                        type={visible ? "text" : "password"}
                        placeholder="value"
                        value={line.value}
                        spellCheck={false}
                        autoComplete="off"
                        onChange={(e) => updateLine(index, { value: e.target.value })}
                      />
                      <button
                        type="button"
                        className="icon-btn flex-none"
                        title={visible ? t("envHideRowAria") : t("envShowRowAria")}
                        aria-label={visible ? t("envHideRowAria") : t("envShowRowAria")}
                        onClick={() => setRevealed((r) => ({ ...r, [index]: !visible }))}
                      >
                        {visible ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                      <button
                        type="button"
                        className="icon-btn flex-none"
                        title={t("envCopyValueAria")}
                        aria-label={t("envCopyValueAria")}
                        onClick={() => void copyValue(line.value)}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn flex-none"
                        aria-label={t("removeVarAria")}
                        onClick={() => removeLine(index)}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  );
                })}
                <div>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={addRow}>
                    <Plus size={13} /> {t("btnAddVar")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid gap-2">
                {!showAll && (
                  <p className="m-0 rounded-lg border border-line bg-raised px-3 py-2 text-[12px] text-muted">
                    {t("envRawMaskedHint")}
                  </p>
                )}
                <textarea
                  className="input mono"
                  style={{ height: 280, padding: "8px 10px", resize: "vertical", lineHeight: 1.5 }}
                  value={showAll ? content : maskEnvContent(content)}
                  readOnly={!showAll}
                  spellCheck={false}
                  onChange={(e) => setContent(e.target.value)}
                />
              </div>
            )}

            <p className="m-0 text-[11.5px] text-faint">{t("envRestartHint")}</p>
          </>
        )}
      </div>
      <footer className="panel-foot">
        <button type="button" className="btn" onClick={onClose}>{t("btnCancel")}</button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={loading || !!loadErr || saving || (!dirty && exists)}
          onClick={() => void saveEnv()}
        >
          {saving ? t("envSavingBtn") : t("envSaveBtn")}
        </button>
      </footer>
    </>
  );
}

function PanelContent({ panel, onClose }: { panel: PanelState; onClose: () => void }) {
  const { t, kindLabel } = useT();
  const projects = useStore((s) => s.projects);
  const editing = panel.mode === "edit" ? projects.find((p) => p.id === panel.projectId) : undefined;
  const { toast, reloadProjects } = useStore.getState();

  const [tab, setTab] = useState<"settings" | "env">("settings");

  const [f, setF] = useState<Form>(() => (editing ? fromProject(editing) : blank));
  const [det, setDet] = useState<StackDetection | null>(null);
  const [script, setScript] = useState("");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [confirmDiskDelete, setConfirmDiskDelete] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [deletingDisk, setDeletingDisk] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  const portNum = Number(f.port);
  const errors = useMemo(() => ({
    path: f.path ? "" : t("errChooseFolder"),
    name: f.name.trim() ? "" : t("errGiveName"),
    port: Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? "" : t("errPortRange"),
    command: f.kind !== "static" && !f.command.trim() ? t("errCommandRequired") : "",
  }), [f, portNum, t]);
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
    if (!editing && panel.initialPath) void applyDetection(panel.initialPath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || deletingDisk) return;
      if (confirmDiskDelete) {
        setConfirmDiskDelete(false);
      } else {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, confirmDiskDelete, deletingDisk]);

  const save = async () => {
    setTried(true);
    if (!valid) return;
    setBusy(true);
    const draft: ProjectDraft = {
      name: f.name.trim(), path: f.path, kind: f.kind,
      command: f.kind === "static" ? null : f.command.trim(),
      port: portNum, portEnvVar: f.portEnvVar.trim() || "PORT", autoStart: f.autoStart, lanAccess: f.lanAccess,
      env: Object.fromEntries(f.env.filter((r) => r.k.trim()).map((r) => [r.k.trim(), r.v])),
    };
    try {
      if (editing) {
        await api.updateProject({ ...editing, ...draft, pinned: editing.pinned });
        toast(t("toastSaved", { name: draft.name }));
      } else {
        await api.addProject(draft);
        toast(t("toastAdded", { name: draft.name }));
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
      toast(t("toastRemovedFromPortDock", { name: editing.name }));
      onClose();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const removeFromDisk = async () => {
    if (!editing || confirmName !== editing.name || deletingDisk) return;
    setDeletingDisk(true);
    try {
      await api.deleteProjectFromDisk(editing.id);
      await reloadProjects();
      if (useStore.getState().consoleId === editing.id) useStore.getState().openConsole(null);
      toast(t("toastDeletedFromDisk", { name: editing.name }));
      onClose();
    } catch (e) {
      await reloadProjects().catch(() => {});
      toast(errorMessage(e), "error");
    } finally {
      setDeletingDisk(false);
    }
  };

  const err = (k: keyof typeof errors) =>
    tried && errors[k] ? <span style={{ color: "var(--err)" }}>{errors[k]}</span> : undefined;

  return (
    <>
      <header className="flex items-center gap-2 border-b border-line px-[22px] py-3.5">
        <h2 className="m-0 flex-1 text-[15px] font-bold tracking-tight">
          {editing ? t("panelEditTitle") : t("panelAddTitle")}
        </h2>
        <button className="icon-btn" onClick={onClose} aria-label={t("panelCloseAria")}><X size={16} /></button>
      </header>
      {editing && (
        <div className="flex items-center border-b border-line px-[22px] py-2">
          <Segmented
            label={t("panelTabsAria")}
            value={tab}
            onChange={setTab}
            options={[
              { value: "settings", label: t("panelTabSettings") },
              { value: "env", label: t("panelTabEnv") },
            ]}
          />
        </div>
      )}
      {editing && tab === "env" ? (
        <EnvFileTab project={editing} onClose={onClose} />
      ) : (
        <>
      <div className="panel-body">
        <Field label={t("fieldFolder")} hint={err("path")}>
          <div className="flex gap-2">
            <input className={`input mono ${tried && errors.path ? "invalid" : ""}`} readOnly value={f.path} placeholder={t("folderPlaceholder")} aria-label={t("fieldFolder")} title={f.path} />
            <button className="btn flex-none" onClick={browse}><FolderOpen size={14} /> {t("btnBrowse")}</button>
          </div>
        </Field>
        {det && (
          <div className="detect">
            <Wand2 size={14} style={{ color: "var(--accent-fg)", flex: "none" }} />
            <span>{t("detectedBanner", { stack: det.framework && det.framework !== det.kind ? det.framework : kindLabel(det.kind) })}</span>
          </div>
        )}
        <Field label={t("fieldName")} hint={err("name")}>
          <input className={`input ${tried && errors.name ? "invalid" : ""}`} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder={t("namePlaceholder")} />
        </Field>
        <Field label={t("fieldType")}>
          <Segmented
            label={t("fieldType")}
            value={f.kind}
            onChange={(k) => set("kind", k)}
            options={[
              { value: "static", label: kindLabel("static") },
              { value: "node", label: kindLabel("node") },
              { value: "python", label: kindLabel("python") },
              { value: "custom", label: kindLabel("custom") },
            ]}
          />
        </Field>
        {f.kind === "node" && det && det.scripts.length > 0 && (
          <Field label={t("fieldScript")}>
            <select className="input mono" value={script} onChange={(e) => pickScript(e.target.value)}>
              {det.scripts.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
        )}
        {f.kind === "static" ? (
          <div className="grid gap-3">
            <p className="m-0 rounded-lg border border-line bg-raised px-3 py-2.5 text-[12px] text-muted">
              {t("staticHint")}
            </p>
            <div className="flex items-center gap-3">
              <Switch label={t("lanAccessTitle")} checked={f.lanAccess} onChange={(v) => set("lanAccess", v)} />
              <div>
                <div className="font-semibold">{t("lanAccessTitle")}</div>
                <div className="text-[12px] text-faint">{t("lanAccessHint")}</div>
              </div>
            </div>
          </div>
        ) : (
          <Field
            label={t("fieldCommand")}
            hint={
              err("command") ?? (
                <>
                  {t("commandHintBefore")} <code className="mono">{"{PORT}"}</code> {t("commandHintMiddle")}{" "}
                  <code className="mono">{f.portEnvVar || "PORT"}</code>.
                </>
              )
            }
          >
            <input
              className={`input mono ${tried && errors.command ? "invalid" : ""}`}
              value={f.command}
              onChange={(e) => set("command", e.target.value)}
              placeholder="npm run dev -- --port {PORT}"
              spellCheck={false}
            />
          </Field>
        )}
        <Field label={t("fieldPort")} hint={err("port")}>
          <div className="flex gap-2">
            <input
              className={`input mono ${tried && errors.port ? "invalid" : ""}`}
              style={{ width: 120 }}
              inputMode="numeric"
              value={f.port}
              onChange={(e) => set("port", e.target.value.replace(/\D/g, "").slice(0, 5))}
            />
            <button className="btn" onClick={async () => set("port", String(await api.suggestFreePort(Number(f.port) || 3000).catch(() => Number(f.port))))}>
              <Search size={13} /> {t("btnFindFreePort")}
            </button>
          </div>
        </Field>
        <Field label={t("fieldEnv")}>
          <div className="grid gap-2">
            {f.env.map((r, i) => (
              <div key={i} className="flex gap-2">
                <input className="input mono" placeholder="NAME" value={r.k} spellCheck={false} onChange={(e) => set("env", f.env.map((x, j) => j === i ? { ...x, k: e.target.value } : x))} />
                <input className="input mono" placeholder="value" value={r.v} spellCheck={false} onChange={(e) => set("env", f.env.map((x, j) => j === i ? { ...x, v: e.target.value } : x))} />
                <button className="icon-btn flex-none" aria-label={t("removeVarAria")} onClick={() => set("env", f.env.filter((_, j) => j !== i))}><X size={14} /></button>
              </div>
            ))}
            <div><button className="btn btn-sm btn-ghost" onClick={() => set("env", [...f.env, { k: "", v: "" }])}><Plus size={13} /> {t("btnAddVar")}</button></div>
          </div>
        </Field>
        <div className="flex items-center gap-3">
          <Switch label={t("autoStartTitle")} checked={f.autoStart} onChange={(v) => set("autoStart", v)} />
          <div>
            <div className="font-semibold">{t("autoStartTitle")}</div>
            <div className="text-[12px] text-faint">{t("autoStartHint")}</div>
          </div>
        </div>
      </div>
      {editing && confirmDiskDelete ? (
        <footer className="panel-foot-danger">
          <div className="flex items-start gap-2">
            <AlertTriangle size={15} className="mt-0.5 flex-none" style={{ color: "var(--err)" }} />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold" style={{ color: "var(--err)" }}>{t("deleteDiskTitle")}</div>
              <p className="m-0 mt-0.5 text-[12px] text-muted">{t("deleteDiskDesc")}</p>
            </div>
          </div>
          <div className="danger-path mono selectable" title={editing.path}>{editing.path}</div>
          <div>
            <label className="field-label" htmlFor="confirm-disk-delete-name">
              {t("deleteDiskTypePrompt", { name: editing.name })}
            </label>
            <input
              id="confirm-disk-delete-name"
              className="input mono"
              autoFocus
              value={confirmName}
              placeholder={editing.name}
              spellCheck={false}
              disabled={deletingDisk}
              onChange={(e) => setConfirmName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && confirmName === editing.name && !deletingDisk) {
                  void removeFromDisk();
                }
              }}
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button type="button" className="btn btn-sm" disabled={deletingDisk} onClick={() => setConfirmDiskDelete(false)}>
              {t("btnCancel")}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger armed"
              disabled={deletingDisk || confirmName !== editing.name}
              onClick={removeFromDisk}
            >
              <Trash2 size={12} /> {deletingDisk ? t("btnMovingToTrash") : t("btnMoveToTrash")}
            </button>
          </div>
        </footer>
      ) : (
        <footer className={editing ? "panel-foot panel-foot-stack" : "panel-foot"}>
          {editing && (
            <div className="flex flex-wrap items-center gap-2">
              <ConfirmButton
                small
                label={t("btnRemoveFromPortDock")}
                armedLabel={t("btnRemoveFromPortDockConfirm")}
                icon={<Unlink size={12} />}
                onConfirm={remove}
              />
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => { setConfirmDiskDelete(true); setConfirmName(""); }}
              >
                <Trash2 size={12} /> {t("btnDeleteFromPc")}
              </button>
            </div>
          )}
          <div className="flex items-center justify-end gap-2">
            <button className="btn" onClick={onClose}>{t("btnCancel")}</button>
            <button className="btn btn-primary" disabled={busy} onClick={save}>{editing ? t("btnSaveChanges") : t("addProject")}</button>
          </div>
        </footer>
      )}
        </>
      )}
    </>
  );
}

export function ProjectPanel() {
  const { t } = useT();
  const panel = useStore((s) => s.panel);
  const openPanel = useStore((s) => s.openPanel);
  const [key, setKey] = useState(0);
  useEffect(() => {
    if (panel) setKey((k) => k + 1);
  }, [panel]);
  const close = () => openPanel(null);
  return (
    <AnimatePresence>
      {panel && (
        <>
          <motion.div
            key="scrim"
            className="scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={close}
          />
          <motion.aside
            key="panel"
            className="panel"
            role="dialog"
            aria-label={t("panelAria")}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 420, damping: 38 }}
          >
            <PanelContent key={key} panel={panel} onClose={close} />
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
