import { Check, Layers, Trash2, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "../lib/i18n";
import { errorMessage } from "../lib/ipc";
import type { Stack } from "../lib/types";
import { useStore } from "../store";
import { ConfirmButton, Field, StatusDot } from "./ui";

export function StackModal({ stack, onClose }: { stack?: Stack | null; onClose: () => void }) {
  const { t, kindLabel } = useT();
  const projects = useStore((s) => s.projects);
  const runtime = useStore((s) => s.runtime);
  const addStack = useStore((s) => s.addStack);
  const updateStack = useStore((s) => s.updateStack);
  const deleteStack = useStore((s) => s.deleteStack);
  const toast = useStore((s) => s.toast);

  const [name, setName] = useState(stack?.name ?? "");
  const [selected, setSelected] = useState<string[]>(() =>
    (stack?.projectIds ?? []).filter((id) => projects.some((p) => p.id === id)),
  );
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const toggleProject = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const nameErr = !name.trim() ? t("stackErrName") : null;
  const projErr = selected.length === 0 ? t("stackErrProjects") : null;
  const valid = !nameErr && !projErr;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!valid || busy) return;
    setBusy(true);
    try {
      const trimmed = name.trim();
      if (stack) {
        await updateStack({ id: stack.id, name: trimmed, projectIds: selected });
        toast(t("stackToastSaved", { name: trimmed }));
      } else {
        await addStack({ name: trimmed, projectIds: selected });
        toast(t("stackToastCreated", { name: trimmed }));
      }
      onClose();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!stack || busy) return;
    setBusy(true);
    try {
      await deleteStack(stack.id);
      toast(t("stackToastDeleted", { name: stack.name }));
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <>
      <motion.div
        className="scrim"
        style={{ zIndex: 49 }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        onClick={onClose}
      />
      <motion.form
        className="modal stack-modal"
        role="dialog"
        aria-modal="true"
        aria-label={stack ? t("stackModalEditTitle") : t("stackModalAddTitle")}
        onSubmit={handleSubmit}
        initial={{ opacity: 0, scale: 0.96, x: "-50%", y: "-48%" }}
        animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
        exit={{ opacity: 0, scale: 0.97, x: "-50%", y: "-50%" }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="flex items-center gap-2">
          <Layers size={16} className="shrink-0" style={{ color: "var(--accent-fg)" }} aria-hidden="true" />
          <h2 className="m-0 flex-1 truncate text-[15px] font-bold tracking-tight">
            {stack ? t("stackModalEditTitle") : t("stackModalAddTitle")}
          </h2>
          <button type="button" className="icon-btn shrink-0" onClick={onClose} aria-label={t("stackModalCloseAria")}>
            <X size={16} />
          </button>
        </div>

        <Field
          label={t("stackFieldName")}
          htmlFor="stack-name-input"
          hint={tried && nameErr ? <span style={{ color: "var(--err)" }}>{nameErr}</span> : undefined}
        >
          <input
            ref={inputRef}
            id="stack-name-input"
            className={`input ${tried && nameErr ? "invalid" : ""}`}
            placeholder={t("stackNamePlaceholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={64}
          />
        </Field>

        <Field
          label={`${t("stackFieldProjects")} (${selected.length})`}
          hint={tried && projErr ? <span style={{ color: "var(--err)" }}>{projErr}</span> : undefined}
        >
          {projects.length === 0 ? (
            <div className="rounded-lg border border-line bg-bg px-3 py-4 text-center text-[12px] text-muted">
              {t("stackNoProjects")}
            </div>
          ) : (
            <div className="stack-pick-list" role="group" aria-label={t("stackFieldProjects")}>
              {projects.map((p) => {
                const checked = selected.includes(p.id);
                const status = runtime[p.id]?.status ?? "stopped";
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    className={`stack-pick-row ${checked ? "is-checked" : ""}`}
                    onClick={() => toggleProject(p.id)}
                  >
                    <span className="stack-checkbox" aria-hidden="true">
                      {checked && <Check size={12} strokeWidth={2.8} />}
                    </span>
                    <StatusDot status={status} />
                    <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                    <span className="mono text-[11.5px] text-muted">:{p.port}</span>
                    <span className="text-[11px] text-faint">{kindLabel(p.kind)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </Field>

        <div className="flex items-center justify-end gap-2 pt-1">
          {stack && (
            <div className="mr-auto">
              <ConfirmButton
                small
                label={t("btnDelete")}
                armedLabel={t("btnDeleteConfirm")}
                icon={<Trash2 size={13} />}
                onConfirm={() => void handleDelete()}
              />
            </div>
          )}
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            {t("btnCancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || projects.length === 0}>
            {stack ? t("btnSaveChanges") : t("stackBtnCreate")}
          </button>
        </div>
      </motion.form>
    </>,
    document.body,
  );
}
