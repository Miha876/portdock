import { ImportProjects, StackLogs } from "./Workspace";
import { List, LayoutGrid, Check, Layers, Pencil, Play, Plus, Search, SlidersHorizontal, Square, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ProjectKind, Stack } from "../lib/types";
import { useT } from "../lib/i18n";
import { isActive, useStore } from "../store";
import { ProjectCard } from "./ProjectCard";
import { StackModal } from "./StackModal";

const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1];
const CARD_STAGGER_S = 0.035;
const CARD_STAGGER_CAP = 10;

function EmptyLibrary() {
  const { t } = useT();
  const openPanel = useStore((s) => s.openPanel);
  const setView = useStore((s) => s.setView);
  return (
    <div className="empty">
      <div className="empty-inner">
        <svg width="132" height="84" viewBox="0 0 132 84" fill="none" aria-hidden="true">
          <g stroke="var(--line-strong)" strokeWidth="1.5">
            <rect x="6" y="10" width="120" height="16" rx="5" />
            <rect x="6" y="34" width="120" height="16" rx="5" />
            <rect x="6" y="58" width="120" height="16" rx="5" />
          </g>
          <circle className="slip" cx="20" cy="18" r="3.5" fill="var(--ok)" />
          <circle className="slip slip-2" cx="20" cy="42" r="3.5" fill="var(--accent)" />
          <circle cx="20" cy="66" r="3.5" fill="var(--line-strong)" />
          <g fill="var(--line-strong)">
            <rect x="34" y="16" width="44" height="4" rx="2" />
            <rect x="34" y="40" width="62" height="4" rx="2" />
            <rect x="34" y="64" width="30" height="4" rx="2" />
          </g>
          <g fill="var(--faint)" fontFamily="JetBrains Mono" fontSize="9">
            <text x="100" y="21">:5173</text>
            <text x="100" y="45">:3000</text>
            <text x="100" y="69">:8000</text>
          </g>
        </svg>
        <h2>{t("emptyTitle")}</h2>
        <p>{t("emptyDesc")}</p>
        <div className="mt-3 flex gap-2">
          <button className="btn btn-primary btn-lg" onClick={() => openPanel({ mode: "add" })}>
            <Plus size={15} strokeWidth={2.2} /> {t("addProject")}
          </button>
          <button className="btn btn-lg" onClick={() => setView("radar")}>{t("openRadar")}</button>
        </div>
      </div>
    </div>
  );
}

const KINDS: ProjectKind[] = ["static", "node", "python", "custom"];

function FilterMenu({ value, onChange }: { value: ProjectKind | null; onChange: (k: ProjectKind | null) => void }) {
  const { t, kindLabel } = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); setOpen(false); }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const pick = (k: ProjectKind | null) => { onChange(k); setOpen(false); };
  const items: { k: ProjectKind | null; label: string }[] = [
    { k: null, label: t("filterAll") },
    ...KINDS.map((k) => ({ k, label: kindLabel(k) })),
  ];

  return (
    <div ref={ref} className="relative flex items-center gap-1">
      <button
        type="button"
        className="btn btn-lg relative"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={value ? { borderColor: "var(--accent-fg)", color: "var(--accent-fg)" } : undefined}
      >
        <SlidersHorizontal size={14} />
        {value ? kindLabel(value) : t("filterBtn")}
      </button>
      {value && (
        <button type="button" className="icon-btn" title={t("filterReset")} aria-label={t("filterReset")} onClick={() => onChange(null)}>
          <X size={14} />
        </button>
      )}
      {open && (
        <div className="popover" role="menu" aria-label={t("filterByType")}>
          <div className="popover-label">{t("filterByType")}</div>
          {items.map(({ k, label }) => (
            <button
              key={k ?? "all"} type="button" role="menuitemradio" className="popover-item"
              aria-checked={value === k} onClick={() => pick(k)}
            >
              <span className="flex-1">{label}</span>
              {value === k && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StackCard({ stack, onEdit }: { stack: Stack; onEdit: (s: Stack) => void }) {
  const { t } = useT();
  const projects = useStore((s) => s.projects);
  const runtime = useStore((s) => s.runtime);
  const startStack = useStore((s) => s.startStack);
  const stopStack = useStore((s) => s.stopStack);
  const deleteStack = useStore((s) => s.deleteStack);
  const toast = useStore((s) => s.toast);

  const [armedDelete, setArmedDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number>(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const memberProjects = useMemo(
    () => stack.projectIds.map((id) => projects.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => Boolean(p)),
    [stack.projectIds, projects],
  );
  const total = memberProjects.length;
  const activeCount = memberProjects.filter((p) => isActive(runtime[p.id]?.status)).length;
  const anyActive = activeCount > 0;
  const allActive = total > 0 && activeCount === total;
  const memberNames = memberProjects.map((p) => p.name).join(stack.sequential ? " → " : ", ");

  const handleToggle = async () => {
    if (busy || total === 0) return;
    setBusy(true);
    try {
      if (anyActive) {
        await stopStack(stack.id);

      } else {
        await startStack(stack.id);

      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteClick = () => {
    if (armedDelete) {
      clearTimeout(timer.current);
      setArmedDelete(false);
      void deleteStack(stack.id).then(() => toast(t("stackToastDeleted", { name: stack.name })));
      return;
    }
    setArmedDelete(true);
    timer.current = window.setTimeout(() => setArmedDelete(false), 3000);
  };

  return (
    <div
      className="stack-pill"
      data-state={allActive ? "running" : anyActive ? "partial" : "stopped"}
      title={memberNames || t("stackEmptyProjectsHint")}
    >
      <span className="glass-stack"><Layers size={21}/></span>
      <span
        className={`dot ${allActive ? "dot-running" : anyActive ? "dot-starting" : ""}`}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-semibold leading-tight">{stack.name}</span>
          <span className={`chip tnum ${allActive ? "chip-ok" : anyActive ? "chip-accent" : ""}`}>
            {activeCount}/{total}
          </span>
        </div>
        <div className="truncate text-[11px] text-faint">
          {memberNames || t("stackEmptyProjectsHint")}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <StackLogs stack={stack}/><button
          type="button"
          className={`btn btn-sm ${anyActive ? "" : "btn-primary"}`}
          disabled={busy || total === 0}
          onClick={() => void handleToggle()}
        >
          {anyActive ? (
            <>
              <Square size={10} fill="currentColor" /> {t("stackStopAll")}
            </>
          ) : (
            <>
              <Play size={10} fill="currentColor" /> {t("stackStartAll")}
            </>
          )}
        </button>
        <button
          type="button"
          className="icon-btn"
          style={{ width: 26, height: 26 }}
          title={t("stackEditAria")}
          aria-label={t("stackEditAria")}
          onClick={() => onEdit(stack)}
        >
          <Pencil size={13} />
        </button>
        <button
          type="button"
          className={`icon-btn ${armedDelete ? "stack-del-armed" : ""}`}
          style={{ width: 26, height: 26 }}
          title={armedDelete ? t("stackDeleteConfirmAria") : t("stackDeleteAria")}
          aria-label={armedDelete ? t("stackDeleteConfirmAria") : t("stackDeleteAria")}
          onClick={handleDeleteClick}
          onBlur={() => {
            clearTimeout(timer.current);
            setArmedDelete(false);
          }}
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
}

export function LibraryView({ introRevealed = true }: { introRevealed?: boolean }) {
  const { t, kindLabel } = useT();
  const projects = useStore((s) => s.projects);
  const stacks = useStore((s) => s.stacks);
  const runtime = useStore((s) => s.runtime);
  const radar = useStore((s) => s.radar);
  const openPanel = useStore((s) => s.openPanel);
  const consoleOpen = useStore((s) => s.consoleId !== null);
  const consoleHeight = useStore((s) => s.consoleHeight);
  const { lang } = useT();
  const ru = lang === "ru";
  const [rows, setRows] = useState(() => localStorage.getItem("pd.layout") === "rows");
  const [scope, setScope] = useState<"all" | "active" | "pinned">("all");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<ProjectKind | null>(null);
  const [stackModal, setStackModal] = useState<{ stack?: Stack | null } | null>(null);
  const [staggerOnStart] = useState(() => !introRevealed);
  const [initialCascadeDone, setInitialCascadeDone] = useState(() => introRevealed);

  useEffect(() => {
    if (!introRevealed || initialCascadeDone) return;
    const timer = window.setTimeout(() => setInitialCascadeDone(true), 680);
    return () => window.clearTimeout(timer);
  }, [introRevealed, initialCascadeDone]);

  const runningCount = projects.filter(
    (p) =>
      isActive(runtime[p.id]?.status) ||
      radar.some((r) => r.port === p.port && r.managedBy === null),
  ).length;

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = projects.filter(
      (p) =>
        (scope === "all" || (scope === "pinned" ? p.pinned :
          isActive(runtime[p.id]?.status) || radar.some(r => r.port === p.port && r.managedBy === null))) &&
        (!kind || p.kind === kind) &&
        (!needle ||
          p.name.toLowerCase().includes(needle) ||
          String(p.port).includes(needle) ||
          p.path.toLowerCase().includes(needle)),
    );
    // stable partition: pinned first, original order otherwise
    return [...filtered.filter((p) => p.pinned), ...filtered.filter((p) => !p.pinned)];
  }, [projects, q, kind, scope, runtime, radar]);

  return (
    <>
      <motion.header
        className="page-head dock-head"
        initial={staggerOnStart ? { opacity: 0, y: 8 } : false}
        animate={introRevealed ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
        transition={{ duration: 0.32, delay: staggerOnStart && introRevealed ? 0.02 : 0, ease: EASE_OUT }}
      >
        <div>
          <h1>{t("libraryTitle")}</h1>
          <div className="mt-0.5 text-[12px] text-muted tnum">
            {projects.length === 0
              ? t("libraryEmptySub")
              : t("librarySummary", {
                  total: projects.length,
                  projects: projects.length === 1 ? t("projectSingular") : t("projectPlural"),
                  running: runningCount,
                })}
          </div>
        </div>
        <span className="flex-1" />
        {projects.length > 0 && (
          <>
          <label className="relative">
            <Search size={14} className="pointer-events-none absolute left-2.5 top-2 text-faint" />
            <input
              className="input"
              style={{ width: 220, paddingLeft: 30 }}
              placeholder={t("filterProjectsPlaceholder")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label={t("filterProjectsAria")}
            />
          </label>
          <FilterMenu value={kind} onChange={setKind} />
          <button
            type="button"
            className="btn btn-lg"
            onClick={() => setStackModal({ stack: null })}
          >
            <Plus size={14} strokeWidth={2.2} /> {t("btnNewStack")}
          </button>
          </>
        )}
        <ImportProjects/><button className="btn btn-primary btn-lg" onClick={() => openPanel({ mode: "add" })}>
          <Plus size={15} strokeWidth={2.2} /> {t("addProject")} <kbd>Ctrl N</kbd>
        </button>
      </motion.header>
      <div className="page-scroll" style={{ paddingBottom: consoleOpen ? consoleHeight + 24 : 28 }}>
        {projects.length === 0 ? (
          <motion.div
            className="h-full"
            initial={staggerOnStart ? { opacity: 0, y: 8 } : false}
            animate={introRevealed ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
            transition={{ duration: 0.34, delay: staggerOnStart && introRevealed ? 0.07 : 0, ease: EASE_OUT }}
          >
            <EmptyLibrary />
          </motion.div>
        ) : (
          <>
            {stacks.length > 0 && (
              <motion.section
                className="stacks-section"
                aria-label={t("stacksSectionTitle")}
                initial={staggerOnStart ? { opacity: 0, y: 8 } : false}
                animate={introRevealed ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
                transition={{ duration: 0.3, delay: staggerOnStart && introRevealed ? 0.05 : 0, ease: EASE_OUT }}
              >
                <div className="stacks-head sr-only">
                  <Layers size={13} aria-hidden="true" />
                  <span>{t("stacksSectionTitle")}</span>
                </div>
                <div className="stacks-strip">
                  {stacks.map((stack) => (
                    <StackCard
                      key={stack.id}
                      stack={stack}
                      onEdit={(s) => setStackModal({ stack: s })}
                    />
                  ))}
                </div>
              </motion.section>
            )}
            <motion.div
              className="dock-bar"
              initial={staggerOnStart ? { opacity: 0, y: 8 } : false}
              animate={introRevealed ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
              transition={{ duration: 0.3, delay: staggerOnStart && introRevealed ? 0.065 : 0, ease: EASE_OUT }}
            >
              {(["all", "active", "pinned"] as const).map((id, i) =>
                <button key={id} aria-pressed={scope === id} onClick={() => setScope(id)}>
                  {(ru ? ["Все", "Активные", "Закреплены"] : ["All", "Active", "Pinned"])[i]}
                  <code>{[projects.length, runningCount, projects.filter(p => p.pinned).length][i]}</code>
                </button>)}
              <span className="flex-1" />
              {[List, LayoutGrid].map((Icon, i) =>
                <button key={i} aria-pressed={rows === (i === 0)}
                  aria-label={(ru ? ["Список", "Плитка"] : ["List", "Grid"])[i]}
                  onClick={() => { setRows(i === 0); localStorage.setItem("pd.layout", i === 0 ? "rows" : "tiles"); }}>
                  <Icon size={16} />
                </button>)}
            </motion.div>
            {list.length === 0 && !q && !kind ? (
              <p className="mt-10 text-center text-muted">{scope === "active"
                ? (ru ? "Нет запущенных проектов" : "No active projects")
                : (ru ? "Нет закреплённых проектов" : "No pinned projects")}</p>
            ) : list.length === 0 ? (
              <p className="mt-10 text-center text-muted">{t("noMatchFilter", { q: q.trim() || (kind ? kindLabel(kind) : "") })}</p>
            ) : (
              <div className={rows ? "card-grid dock-rows" : "card-grid"}>
                <AnimatePresence mode="popLayout">
                  {list.map((p, i) => (
                    <motion.div
                      key={p.id}
                      layout
                      className="card-slot"
                      initial={!initialCascadeDone ? { opacity: 0, y: 8 } : false}
                      animate={introRevealed ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
                      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.16, ease: EASE_OUT } }}
                      transition={{
                        duration: 0.32,
                        delay:
                          !initialCascadeDone && introRevealed
                            ? 0.08 + Math.min(i, CARD_STAGGER_CAP) * CARD_STAGGER_S
                            : 0,
                        ease: EASE_OUT,
                      }}
                    >
                      <ProjectCard p={p} index={i} />
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </>
        )}
      </div>
      <AnimatePresence>
        {stackModal && (
          <StackModal stack={stackModal.stack} onClose={() => setStackModal(null)} />
        )}
      </AnimatePresence>
    </>
  );
}
