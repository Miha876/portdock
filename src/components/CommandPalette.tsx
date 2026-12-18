import {
  Code2,
  ExternalLink,
  Layers,
  LayoutGrid,
  Pin,
  Play,
  Plus,
  Radar,
  RefreshCw,
  RotateCw,
  Search,
  Settings,
  Square,
  SquareTerminal,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { shortPath } from "../lib/format";
import { useT } from "../lib/i18n";
import { api, errorMessage } from "../lib/ipc";
import type { Project, RadarEntry, Stack, Status } from "../lib/types";
import { isActive, useStore } from "../store";
import { StatusDot } from "./ui";

interface StackPaletteItem {
  kind: "stack";
  id: string;
  stack: Stack;
  memberNames: string;
  activeCount: number;
  total: number;
  searchText: string;
}

interface ProjectItem {
  kind: "project";
  id: string;
  project: Project;
  status: Status;
  active: boolean;
  reachable: boolean;
  external?: RadarEntry;
  searchText: string;
}

interface CommandItem {
  kind: "command";
  id: string;
  label: string;
  keywords: string;
  icon: ReactNode;
  shortcut?: string;
  badge?: string;
  run: () => void;
}

type PaletteItem = StackPaletteItem | ProjectItem | CommandItem;

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, kindLabel, statusLabel } = useT();
  const projects = useStore((s) => s.projects);
  const stacks = useStore((s) => s.stacks);
  const runtime = useStore((s) => s.runtime);
  const radar = useStore((s) => s.radar);

  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  const activeManagedCount = useMemo(
    () => Object.values(runtime).filter((r) => isActive(r.status)).length,
    [runtime],
  );

  // Reset search state whenever the palette opens
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedIndex(0);
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const stackItems = useMemo<StackPaletteItem[]>(() => {
    return stacks.map((stack) => {
      const members = stack.projectIds
        .map((id) => projects.find((p) => p.id === id))
        .filter((p): p is Project => Boolean(p));
      const activeCount = members.filter((p) => isActive(runtime[p.id]?.status)).length;
      const memberNames = members.map((p) => p.name).join(", ");
      const searchText = [stack.name, "stack", "связка", memberNames].join(" ").toLowerCase();
      return {
        kind: "stack",
        id: `stack:${stack.id}`,
        stack,
        memberNames,
        activeCount,
        total: members.length,
        searchText,
      };
    });
  }, [stacks, projects, runtime]);

  const projectItems = useMemo<ProjectItem[]>(() => {
    const items = projects.map((p): ProjectItem => {
      const rt = runtime[p.id];
      const rawStatus = rt?.status ?? "stopped";
      const active = isActive(rawStatus);
      const external = !active
        ? radar.find((r) => r.port === p.port && r.managedBy === null)
        : undefined;
      const status: Status = !active && external ? "external" : rawStatus;
      const reachable = status === "running" || status === "external";
      const searchText = [
        p.name,
        p.path,
        String(p.port),
        `:${p.port}`,
        p.kind,
        kindLabel(p.kind),
        p.command ?? "",
        statusLabel(status),
      ]
        .join(" ")
        .toLowerCase();
      return { kind: "project", id: `project:${p.id}`, project: p, status, active, reachable, external, searchText };
    });

    items.sort((a, b) => {
      if (a.project.pinned !== b.project.pinned) return a.project.pinned ? -1 : 1;
      if (a.reachable !== b.reachable) return a.reachable ? -1 : 1;
      return a.project.name.localeCompare(b.project.name);
    });
    return items;
  }, [projects, runtime, radar, kindLabel, statusLabel]);

  const commandItems = useMemo<CommandItem[]>(() => {
    const runAndClose = (fn: () => void) => () => {
      onClose();
      fn();
    };
    return [
      {
        kind: "command",
        id: "cmd:library",
        label: t("cmdkGoLibrary"),
        keywords: "library projects home библиотека проекты главная",
        icon: <LayoutGrid size={15} strokeWidth={1.9} />,
        shortcut: "Ctrl+1",
        run: runAndClose(() => useStore.getState().setView("library")),
      },
      {
        kind: "command",
        id: "cmd:radar",
        label: t("cmdkGoRadar"),
        keywords: "radar ports scan радар порты сканировать",
        icon: <Radar size={15} strokeWidth={1.9} />,
        shortcut: "Ctrl+2",
        run: runAndClose(() => useStore.getState().setView("radar")),
      },
      {
        kind: "command",
        id: "cmd:settings",
        label: t("cmdkGoSettings"),
        keywords: "settings preferences theme language настройки тема язык",
        icon: <Settings size={15} strokeWidth={1.9} />,
        shortcut: "Ctrl+3",
        run: runAndClose(() => useStore.getState().setView("settings")),
      },
      {
        kind: "command",
        id: "cmd:add",
        label: t("cmdkAddProject"),
        keywords: "add new create folder project добавить новый проект папка",
        icon: <Plus size={15} strokeWidth={2} />,
        shortcut: "Ctrl+N",
        run: runAndClose(() => useStore.getState().openPanel({ mode: "add" })),
      },
      {
        kind: "command",
        id: "cmd:updates",
        label: t("cmdkCheckUpdates"),
        keywords: "update updates version release обновления проверить версия",
        icon: <RefreshCw size={15} strokeWidth={1.9} />,
        run: runAndClose(() => {
          const s = useStore.getState();
          s.openSettingsAt("updates");
          void s.checkForUpdates(false);
        }),
      },
      {
        kind: "command",
        id: "cmd:stop-all",
        label: t("cmdkStopAll"),
        keywords: "stop all kill halt projects остановить все проекты",
        icon: <Square size={13} fill="currentColor" />,
        badge: activeManagedCount > 0 ? String(activeManagedCount) : undefined,
        run: runAndClose(() => {
          const s = useStore.getState();
          if (activeManagedCount === 0) {
            s.toast(t("cmdkNothingRunning"));
            return;
          }
          api
            .stopAllProjects()
            .then(() => s.toast(t("cmdkStoppedAll")))
            .catch((e) => s.toast(errorMessage(e), "error"));
        }),
      },
    ];
  }, [t, activeManagedCount, onClose]);

  const { filteredStacks, filteredProjects, filteredCommands, flatItems } = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matchAll = (haystack: string) => tokens.every((tok) => haystack.includes(tok));

    const fs = tokens.length === 0
      ? stackItems
      : stackItems.filter((item) => matchAll(item.searchText));
    const fp = tokens.length === 0
      ? projectItems
      : projectItems.filter((item) => matchAll(item.searchText));
    const fc = tokens.length === 0
      ? commandItems
      : commandItems.filter((item) => matchAll(`${item.label} ${item.keywords}`.toLowerCase()));

    return {
      filteredStacks: fs,
      filteredProjects: fp,
      filteredCommands: fc,
      flatItems: [...fs, ...fp, ...fc] as PaletteItem[],
    };
  }, [query, stackItems, projectItems, commandItems]);

  // Keep selectedIndex within bounds when results change
  useEffect(() => {
    setSelectedIndex((prev) => {
      if (flatItems.length === 0) return 0;
      return Math.min(prev, flatItems.length - 1);
    });
  }, [flatItems.length]);

  // Reset selection to top on query change
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Scroll selected item into view
  useEffect(() => {
    if (!open) return;
    const el = itemRefs.current[selectedIndex];
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex, open]);

  const executeProjectPrimary = (item: ProjectItem) => {
    const s = useStore.getState();
    onClose();
    if (item.reachable) {
      api.openInBrowser(`http://localhost:${item.project.port}`).catch((e) => s.toast(errorMessage(e), "error"));
    } else if (item.status === "starting" || item.status === "no_http") {
      s.openConsole(item.project.id);
    } else {
      void s.startProject(item.project.id);
    }
  };

  const executeStack = (item: StackPaletteItem) => {
    if (item.total === 0) return;
    const s = useStore.getState();
    onClose();
    if (item.activeCount > 0) {
      void s.stopStack(item.stack.id).then(() => s.toast(t("stackToastStopped", { name: item.stack.name })));
    } else {
      void s.startStack(item.stack.id).then(() => s.toast(t("stackToastStarted", { name: item.stack.name })));
    }
  };

  const executeItem = (item: PaletteItem) => {
    if (item.kind === "command") {
      item.run();
    } else if (item.kind === "stack") {
      executeStack(item);
    } else {
      executeProjectPrimary(item);
    }
  };

  const handleToggleStartStop = (item: ProjectItem) => {
    const s = useStore.getState();
    if (item.status === "starting") return;
    onClose();
    if (item.active) {
      void s.stopProject(item.project.id);
    } else if (item.status === "external" && item.external) {
      const ext = item.external;
      if (!window.confirm(ext.processName+" · Stop PID "+ext.pid+"?")) return;
      void s.stopExternalProcess(item.project.port, ext.pid,ext.started).then(() => {
        s.toast(t("toastStoppedExternal", { port: item.project.port }));
      });
    } else {
      void s.startProject(item.project.id);
    }
  };

  const handleOpenBrowser = (item: ProjectItem) => {
    if (!item.reachable) return;
    const s = useStore.getState();
    onClose();
    api.openInBrowser(`http://localhost:${item.project.port}`).catch((e) => s.toast(errorMessage(e), "error"));
  };

  const handleOpenEditor = (item: ProjectItem) => {
    const s = useStore.getState();
    onClose();
    api.openInEditor(item.project.path).catch((e) => {
      const msg = errorMessage(e);
      s.toast(msg.includes("not found in PATH") ? t("errVsCodeNotFound") : msg, "error");
    });
  };

  const handleOpenTerminal = (item: ProjectItem) => {
    const s = useStore.getState();
    onClose();
    api.openInTerminal(item.project.path).catch((e) => s.toast(errorMessage(e), "error"));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (flatItems.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => (i + 1) % flatItems.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => (i - 1 + flatItems.length) % flatItems.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = flatItems[selectedIndex];
      if (target) executeItem(target);
    }
  };

  const selectedItem = flatItems[selectedIndex];
  const enterHint =
    selectedItem?.kind === "stack"
      ? selectedItem.activeCount > 0
        ? t("stackStopAll")
        : t("stackStartAll")
      : selectedItem?.kind === "project"
        ? selectedItem.reachable
          ? t("btnOpen")
          : selectedItem.status === "no_http"
            ? t("btnOpenLog")
            : selectedItem.status === "starting"
              ? t("tipConsole")
              : t("btnStart")
        : t("cmdkHintRun");

  itemRefs.current.length = flatItems.length;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="cmdk-scrim"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            className="cmdk-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t("cmdkAria")}
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            onKeyDown={onKeyDown}
          >
            <div className="cmdk-head">
              <Search size={16} className="shrink-0 text-muted" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                className="cmdk-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("cmdkPlaceholder")}
                aria-label={t("cmdkPlaceholder")}
                autoComplete="off"
                spellCheck={false}
              />
              {query && (
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 24, height: 24 }}
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                  aria-label={t("cmdkClearAria")}
                >
                  <X size={14} />
                </button>
              )}
              <kbd>Esc</kbd>
            </div>

            <div className="cmdk-list" role="listbox" aria-label={t("cmdkAria")}>
              {flatItems.length === 0 ? (
                <div className="cmdk-empty">{t("cmdkEmpty", { q: query.trim() })}</div>
              ) : (
                <>
                  {filteredStacks.length > 0 && (
                    <div className="cmdk-group" role="group" aria-label={t("cmdkGroupStacks")}>
                      <div className="cmdk-group-label">{t("cmdkGroupStacks")}</div>
                      {filteredStacks.map((item, idx) => {
                        const selected = idx === selectedIndex;
                        const anyActive = item.activeCount > 0;
                        const allActive = item.total > 0 && item.activeCount === item.total;
                        return (
                          <div
                            key={item.id}
                            ref={(el) => {
                              itemRefs.current[idx] = el;
                            }}
                            role="option"
                            aria-selected={selected}
                            className={`cmdk-item ${selected ? "is-selected" : ""}`}
                            onMouseEnter={() => setSelectedIndex(idx)}
                            onClick={() => executeStack(item)}
                          >
                            <span
                              className="cmdk-cmd-icon"
                              style={allActive ? { color: "var(--ok)" } : anyActive ? { color: "var(--accent-fg)" } : undefined}
                              aria-hidden="true"
                            >
                              <Layers size={15} strokeWidth={1.9} />
                            </span>
                            <div className="cmdk-item-main">
                              <div className="cmdk-item-title">
                                <span className="truncate">{item.stack.name}</span>
                                <span className={`chip tnum ${allActive ? "chip-ok" : anyActive ? "chip-accent" : ""}`}>
                                  {item.activeCount}/{item.total}
                                </span>
                              </div>
                              <div className="cmdk-item-sub">
                                <span className="truncate">{item.memberNames || t("stackEmptyProjectsHint")}</span>
                              </div>
                            </div>
                            <div
                              className="cmdk-actions"
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                className="cmdk-act-btn"
                                disabled={item.total === 0}
                                title={anyActive ? t("stackStopAll") : t("stackStartAll")}
                                aria-label={anyActive ? t("stackStopAll") : t("stackStartAll")}
                                onClick={() => executeStack(item)}
                              >
                                {anyActive ? (
                                  <Square size={11} fill="currentColor" />
                                ) : (
                                  <Play size={12} fill="currentColor" />
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {filteredProjects.length > 0 && (
                    <div className="cmdk-group" role="group" aria-label={t("cmdkGroupProjects")}>
                      <div className="cmdk-group-label">{t("cmdkGroupProjects")}</div>
                      {filteredProjects.map((item, offset) => {
                        const idx = filteredStacks.length + offset;
                        const selected = idx === selectedIndex;
                        const { project: p, status, active, reachable } = item;
                        return (
                          <div
                            key={item.id}
                            ref={(el) => {
                              itemRefs.current[idx] = el;
                            }}
                            role="option"
                            aria-selected={selected}
                            className={`cmdk-item ${selected ? "is-selected" : ""}`}
                            onMouseEnter={() => setSelectedIndex(idx)}
                            onClick={() => executeProjectPrimary(item)}
                          >
                            <StatusDot status={status} />
                            <div className="cmdk-item-main">
                              <div className="cmdk-item-title">
                                {p.pinned && (
                                  <Pin size={11} fill="currentColor" className="shrink-0" style={{ color: "var(--accent-fg)" }} />
                                )}
                                <span className="truncate">{p.name}</span>
                                <span className="cmdk-port mono">:{p.port}</span>
                              </div>
                              <div className="cmdk-item-sub">
                                <span className="mono truncate">{shortPath(p.path, 3)}</span>
                                <span className="shrink-0">·</span>
                                <span className="shrink-0">{kindLabel(p.kind)}</span>
                              </div>
                            </div>
                            <div
                              className="cmdk-actions"
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                className="cmdk-act-btn"
                                disabled={status === "starting"}
                                title={
                                  status === "starting"
                                    ? t("btnStarting")
                                    : active || status === "external"
                                      ? t("btnStop")
                                      : t("btnStart")
                                }
                                aria-label={
                                  status === "starting"
                                    ? t("btnStarting")
                                    : active || status === "external"
                                      ? t("btnStop")
                                      : t("btnStart")
                                }
                                onClick={() => handleToggleStartStop(item)}
                              >
                                {status === "starting" ? (
                                  <RotateCw size={13} className="spin" />
                                ) : active || status === "external" ? (
                                  <Square size={11} fill="currentColor" />
                                ) : (
                                  <Play size={12} fill="currentColor" />
                                )}
                              </button>
                              <button
                                type="button"
                                className="cmdk-act-btn"
                                disabled={!reachable}
                                title={t("tipOpenBrowser")}
                                aria-label={t("tipOpenBrowser")}
                                onClick={() => handleOpenBrowser(item)}
                              >
                                <ExternalLink size={13} />
                              </button>
                              <button
                                type="button"
                                className="cmdk-act-btn"
                                title={t("tipOpenEditor")}
                                aria-label={t("tipOpenEditor")}
                                onClick={() => handleOpenEditor(item)}
                              >
                                <Code2 size={13} />
                              </button>
                              <button
                                type="button"
                                className="cmdk-act-btn"
                                title={t("tipOpenTerminal")}
                                aria-label={t("tipOpenTerminal")}
                                onClick={() => handleOpenTerminal(item)}
                              >
                                <SquareTerminal size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {filteredCommands.length > 0 && (
                    <div className="cmdk-group" role="group" aria-label={t("cmdkGroupCommands")}>
                      <div className="cmdk-group-label">{t("cmdkGroupCommands")}</div>
                      {filteredCommands.map((item, offset) => {
                        const idx = filteredStacks.length + filteredProjects.length + offset;
                        const selected = idx === selectedIndex;
                        return (
                          <div
                            key={item.id}
                            ref={(el) => {
                              itemRefs.current[idx] = el;
                            }}
                            role="option"
                            aria-selected={selected}
                            className={`cmdk-item cmdk-item-cmd ${selected ? "is-selected" : ""}`}
                            onMouseEnter={() => setSelectedIndex(idx)}
                            onClick={() => item.run()}
                          >
                            <span className="cmdk-cmd-icon" aria-hidden="true">{item.icon}</span>
                            <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
                            {item.badge && <span className="chip tnum">{item.badge}</span>}
                            {item.shortcut && <kbd>{item.shortcut}</kbd>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="cmdk-foot">
              <span><kbd>↑</kbd><kbd>↓</kbd> {t("cmdkHintNavigate")}</span>
              <span><kbd>↵</kbd> {enterHint}</span>
              <span className="ml-auto"><kbd>Esc</kbd> {t("cmdkHintClose")}</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
