import { Plus, Search } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useMemo, useState } from "react";
import { useT } from "../lib/i18n";
import { isActive, useStore } from "../store";
import { ProjectCard } from "./ProjectCard";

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

export function LibraryView() {
  const { t } = useT();
  const projects = useStore((s) => s.projects);
  const runtime = useStore((s) => s.runtime);
  const radar = useStore((s) => s.radar);
  const openPanel = useStore((s) => s.openPanel);
  const consoleOpen = useStore((s) => s.consoleId !== null);
  const consoleHeight = useStore((s) => s.consoleHeight);
  const [q, setQ] = useState("");

  const runningCount = projects.filter(
    (p) =>
      isActive(runtime[p.id]?.status) ||
      radar.some((r) => r.port === p.port && r.managedBy === null),
  ).length;

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return projects.filter(
      (p) =>
        !needle ||
        p.name.toLowerCase().includes(needle) ||
        String(p.port).includes(needle) ||
        p.path.toLowerCase().includes(needle),
    );
  }, [projects, q]);

  return (
    <>
      <header className="page-head">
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
        )}
        <button className="btn btn-primary btn-lg" onClick={() => openPanel({ mode: "add" })}>
          <Plus size={15} strokeWidth={2.2} /> {t("addProject")} <kbd>Ctrl N</kbd>
        </button>
      </header>
      <div className="page-scroll" style={{ paddingBottom: consoleOpen ? consoleHeight + 24 : 28 }}>
        {projects.length === 0 ? (
          <EmptyLibrary />
        ) : list.length === 0 ? (
          <p className="mt-10 text-center text-muted">{t("noMatchFilter", { q })}</p>
        ) : (
          <div className="card-grid">
            <AnimatePresence mode="popLayout">
              {list.map((p, i) => <ProjectCard key={p.id} p={p} index={i} />)}
            </AnimatePresence>
          </div>
        )}
      </div>
    </>
  );
}
