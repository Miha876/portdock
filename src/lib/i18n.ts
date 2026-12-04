import { useStore } from "../store";
import type { Language, ProjectKind, Status } from "./types";

export type ResolvedLang = "ru" | "en";

export function resolveLang(lang: Language): ResolvedLang {
  if (lang === "ru" || lang === "en") return lang;
  return typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("ru")
    ? "ru"
    : "en";
}

const en = {
  // Nav & shell
  navLibrary: "Library",
  navRadar: "Radar",
  navSettings: "Settings",
  loading: "Loading...",
  runningCount: "{n} running",
  radarIntervalHint: "Radar scans every {n} s",
  buildLabel: "build {hash}",

  // Statuses
  statusStarting: "Starting",
  statusRunning: "Running",
  statusStopped: "Stopped",
  statusError: "Crashed",
  statusExternal: "External",

  // Kinds
  kindStatic: "Static HTML",
  kindNode: "Node",
  kindPython: "Python",
  kindCustom: "Custom",

  // Library
  libraryTitle: "Library",
  libraryEmptySub: "Nothing here yet",
  librarySummary: "{total} {projects}, {running} running",
  projectSingular: "project",
  projectPlural: "projects",
  filterProjectsPlaceholder: "Filter by name or port",
  filterProjectsAria: "Filter projects",
  addProject: "Add project",
  noMatchFilter: "No project matches “{q}”.",
  emptyTitle: "No projects yet",
  emptyDesc:
    "Add a folder and PortDock figures out how to run it, picks a free port, and keeps a live preview of the site. Already have something running? Radar lists every local web server.",
  openRadar: "Open Radar",

  // Project card
  capturingPreview: "Capturing preview...",
  noPreviewYet: "No preview yet",
  openConsoleAria: "Open console for {name}",
  waitingForPort: "Waiting for :{port} to answer",
  crashedHint: "Exited unexpectedly. See console.",
  builtInStatic: "Built-in static server",
  inProcess: "in-process",
  externalMeta: "pid {pid} · {proc} · {ram}",
  btnStart: "Start",
  btnOpen: "Open",
  btnStop: "Stop",
  btnStarting: "Starting",
  btnRestart: "Restart",
  btnTakeover: "Take over",
  btnTakeoverTitle: "Stop external process and start inside PortDock",
  btnStopExternal: "Stop",
  btnStopExternalConfirm: "Confirm stop",
  btnStopExternalTitle: "Stop external process on this port",
  tipOpenBrowser: "Open in browser",
  tipRefreshPreview: "Refresh preview",
  tipConsole: "Console",
  tipOpenFolder: "Open folder",
  tipEditProject: "Edit project",

  // Console
  consoleAria: "Console",
  consoleEmptyActive: "Waiting for output...",
  consoleEmptyExternal: "Running outside PortDock (pid {pid}, {proc}). Click “Take over” to capture live logs here.",
  consoleEmptyStopped: "No output yet. Start the project to see its logs here.",
  tipCopyLog: "Copy log",
  tipClearLog: "Clear log",
  tipCloseConsole: "Close console (Esc)",
  btnLatest: "Latest",
  toastLogCopied: "Log copied",

  // Radar
  radarTitle: "Radar",
  radarLiveSummary: "Live, every {secs} s. {sites} websites, {http} HTTP, {total} listening.",
  radarFilterPlaceholder: "Port, process or title",
  radarFilterAria: "Filter ports",
  radarScopeAria: "Scope",
  radarScopeSites: "Websites",
  radarScopeHttp: "All HTTP",
  radarScopeAll: "All ports",
  btnScanNow: "Scan now",
  colPort: "Port",
  colType: "Type",
  colProcess: "Process",
  colTitle: "Title",
  colPid: "PID",
  colMemory: "Memory",
  radarTableAria: "Listening ports",
  radarEmptyScanning: "Scanning for listening ports...",
  radarEmptySites: "No local websites detected. Start a dev server and it will show up here.",
  radarEmptyHttp: "No local HTTP servers are running right now.",
  radarEmptyFilter: "Nothing matches that filter.",
  chipPortDock: "PortDock",
  chipSite: "Site",
  chipHttp: "HTTP",
  chipTcp: "TCP",
  noTitle: "No title",
  btnImport: "Import",
  btnKill: "Kill",
  btnKillConfirm: "Confirm kill",
  toastImported: "Imported {name}. Review it before first start.",
  toastStoppedProc: "Stopped {proc} on :{port}",
  toastStoppedExternal: "Stopped external process on :{port}",
  toastTakeoverStarted: "Taking over {name} on :{port}",

  // Add / Edit panel
  panelAria: "Project settings",
  panelAddTitle: "Add project",
  panelEditTitle: "Edit project",
  panelCloseAria: "Close panel",
  fieldFolder: "Folder",
  folderPlaceholder: "No folder selected",
  btnBrowse: "Browse",
  detectedBanner: "Detected {stack}. Command and port are filled in, change anything you like.",
  fieldName: "Name",
  namePlaceholder: "My site",
  fieldType: "Type",
  fieldScript: "Script",
  staticHint: "Served by PortDock's built-in static server on 127.0.0.1. Nothing else to install.",
  fieldCommand: "Start command",
  commandHintBefore: "Use",
  commandHintMiddle: "where the port belongs. It is also passed as",
  fieldPort: "Port",
  btnFindFreePort: "Find free port",
  fieldEnv: "Environment variables",
  btnAddVar: "Add variable",
  removeVarAria: "Remove variable",
  autoStartTitle: "Start with PortDock",
  autoStartHint: "Launch this project whenever the app opens.",
  btnDelete: "Delete",
  btnDeleteConfirm: "Click again to delete",
  btnCancel: "Cancel",
  btnSaveChanges: "Save changes",
  errChooseFolder: "Choose a project folder",
  errGiveName: "Give the project a name",
  errPortRange: "Port must be 1 to 65535",
  errCommandRequired: "Enter a start command",
  toastSaved: "Saved {name}",
  toastAdded: "Added {name}",
  toastDeleted: "Deleted {name}",

  // Settings
  settingsTitle: "Settings",
  settingsSub: "Changes apply immediately.",
  groupAppearance: "Appearance",
  settingThemeTitle: "Theme",
  settingThemeHint: "System follows your Windows setting.",
  themeSystem: "System",
  themeDark: "Dark",
  themeLight: "Light",
  settingLangTitle: "Language",
  settingLangHint: "Interface and tray menu language.",
  langSystem: "System",
  groupBehavior: "Behavior",
  settingTrayTitle: "Keep running in the tray",
  settingTrayHint: "Closing the window hides PortDock. Use Quit in the tray menu to exit.",
  settingStartHiddenTitle: "Start hidden",
  settingStartHiddenHint: "Open to the tray without showing the window.",
  groupPreviews: "Previews",
  settingAutoThumbTitle: "Capture previews automatically",
  settingAutoThumbHint: "Take a screenshot a moment after a project starts answering.",
  settingBrowserLabel: "Browser for screenshots",
  settingBrowserHint: "Leave empty to use Edge, then Chrome, whichever is installed.",
  toastBrowserSaved: "Browser path saved",
  groupRadar: "Radar",
  settingIntervalTitle: "Scan interval",
  settingIntervalHint: "How often PortDock looks for listening ports.",
  groupAbout: "About",
  settingVersionTitle: "PortDock",
  settingVersionHint: "Local port manager and visual web project launcher.",
  toastDismissAria: "Dismiss",
};

const ru: typeof en = {
  // Nav & shell
  navLibrary: "Библиотека",
  navRadar: "Радар",
  navSettings: "Настройки",
  loading: "Загрузка...",
  runningCount: "Запущено: {n}",
  radarIntervalHint: "Радар обновляется раз в {n} с",
  buildLabel: "билд {hash}",

  // Statuses
  statusStarting: "Запуск",
  statusRunning: "Работает",
  statusStopped: "Остановлен",
  statusError: "Ошибка",
  statusExternal: "Запущен извне",

  // Kinds
  kindStatic: "Статика HTML",
  kindNode: "Node",
  kindPython: "Python",
  kindCustom: "Своя команда",

  // Library
  libraryTitle: "Библиотека",
  libraryEmptySub: "Проектов пока нет",
  librarySummary: "Проектов: {total}, запущено: {running}",
  projectSingular: "проект",
  projectPlural: "проектов",
  filterProjectsPlaceholder: "Фильтр по имени или порту",
  filterProjectsAria: "Фильтр проектов",
  addProject: "Добавить проект",
  noMatchFilter: "Ничего не найдено по запросу «{q}».",
  emptyTitle: "Проектов пока нет",
  emptyDesc:
    "Выберите папку — PortDock сам определит стек, подберёт свободный порт и снимет живое превью сайта. Если сервер уже запущен, откройте Радар и импортируйте его.",
  openRadar: "Открыть Радар",

  // Project card
  capturingPreview: "Снимаю превью...",
  noPreviewYet: "Нет превью",
  openConsoleAria: "Открыть консоль для {name}",
  waitingForPort: "Ожидаю ответа на :{port}",
  crashedHint: "Процесс завершился с ошибкой. Откройте консоль.",
  builtInStatic: "Встроенный сервер статики",
  inProcess: "встроенный",
  externalMeta: "pid {pid} · {proc} · {ram}",
  btnStart: "Запустить",
  btnOpen: "Открыть",
  btnStop: "Остановить",
  btnStarting: "Запуск",
  btnRestart: "Перезапустить",
  btnTakeover: "Перехватить",
  btnTakeoverTitle: "Остановить внешний процесс и перезапустить в PortDock",
  btnStopExternal: "Стоп",
  btnStopExternalConfirm: "Точно?",
  btnStopExternalTitle: "Остановить внешний процесс на этом порту",
  tipOpenBrowser: "Открыть в браузере",
  tipRefreshPreview: "Обновить превью",
  tipConsole: "Консоль",
  tipOpenFolder: "Открыть папку",
  tipEditProject: "Настройки проекта",

  // Console
  consoleAria: "Консоль",
  consoleEmptyActive: "Ожидаю вывод...",
  consoleEmptyExternal: "Запущен вне PortDock (pid {pid}, {proc}). Нажмите «Перехватить», чтобы перезапустить его здесь и видеть логи.",
  consoleEmptyStopped: "Логов пока нет. Запустите проект, чтобы увидеть вывод.",
  tipCopyLog: "Копировать лог",
  tipClearLog: "Очистить лог",
  tipCloseConsole: "Закрыть консоль (Esc)",
  btnLatest: "Вниз",
  toastLogCopied: "Лог скопирован",

  // Radar
  radarTitle: "Радар",
  radarLiveSummary: "Раз в {secs} с. Сайтов: {sites}, HTTP: {http}, всего портов: {total}.",
  radarFilterPlaceholder: "Порт, процесс или заголовок",
  radarFilterAria: "Фильтр портов",
  radarScopeAria: "Фильтр",
  radarScopeSites: "Сайты",
  radarScopeHttp: "Все HTTP",
  radarScopeAll: "Все порты",
  btnScanNow: "Сканировать",
  colPort: "Порт",
  colType: "Тип",
  colProcess: "Процесс",
  colTitle: "Заголовок",
  colPid: "PID",
  colMemory: "Память",
  radarTableAria: "Открытые порты",
  radarEmptyScanning: "Сканирую открытые порты...",
  radarEmptySites: "Локальные сайты не найдены. Запустите dev-сервер — он появится здесь.",
  radarEmptyHttp: "Активных HTTP-серверов сейчас нет.",
  radarEmptyFilter: "Ничего не подходит под фильтр.",
  chipPortDock: "PortDock",
  chipSite: "Сайт",
  chipHttp: "HTTP",
  chipTcp: "TCP",
  noTitle: "Без заголовка",
  btnImport: "Импорт",
  btnKill: "Убить",
  btnKillConfirm: "Точно убить?",
  toastImported: "Импортирован «{name}». Проверьте настройки перед запуском.",
  toastStoppedProc: "Остановлен {proc} на :{port}",
  toastStoppedExternal: "Внешний процесс на :{port} остановлен",
  toastTakeoverStarted: "Перехватываю «{name}» на :{port}",

  // Add / Edit panel
  panelAria: "Настройки проекта",
  panelAddTitle: "Добавить проект",
  panelEditTitle: "Редактировать проект",
  panelCloseAria: "Закрыть панель",
  fieldFolder: "Папка",
  folderPlaceholder: "Папка не выбрана",
  btnBrowse: "Выбрать",
  detectedBanner: "Определён стек: {stack}. Команда и порт заполнены автоматически.",
  fieldName: "Название",
  namePlaceholder: "Мой сайт",
  fieldType: "Тип",
  fieldScript: "Скрипт",
  staticHint: "Раздаётся встроенным сервером статики PortDock на 127.0.0.1. Ничего доустанавливать не нужно.",
  fieldCommand: "Команда запуска",
  commandHintBefore: "Используйте",
  commandHintMiddle: "для подстановки порта. Он также передаётся в",
  fieldPort: "Порт",
  btnFindFreePort: "Найти свободный",
  fieldEnv: "Переменные окружения",
  btnAddVar: "Добавить переменную",
  removeVarAria: "Удалить переменную",
  autoStartTitle: "Запускать вместе с PortDock",
  autoStartHint: "Автоматически стартовать этот проект при открытии приложения.",
  btnDelete: "Удалить",
  btnDeleteConfirm: "Нажмите ещё раз для удаления",
  btnCancel: "Отмена",
  btnSaveChanges: "Сохранить",
  errChooseFolder: "Выберите папку проекта",
  errGiveName: "Укажите название проекта",
  errPortRange: "Порт должен быть от 1 до 65535",
  errCommandRequired: "Укажите команду запуска",
  toastSaved: "Сохранено: {name}",
  toastAdded: "Добавлено: {name}",
  toastDeleted: "Удалено: {name}",

  // Settings
  settingsTitle: "Настройки",
  settingsSub: "Изменения применяются сразу.",
  groupAppearance: "Внешний вид",
  settingThemeTitle: "Тема",
  settingThemeHint: "Системная следует настройке Windows.",
  themeSystem: "Системная",
  themeDark: "Тёмная",
  themeLight: "Светлая",
  settingLangTitle: "Язык",
  settingLangHint: "Язык интерфейса и меню в трее.",
  langSystem: "Системный",
  groupBehavior: "Поведение",
  settingTrayTitle: "Сворачивать в трей",
  settingTrayHint: "Закрытие окна скрывает PortDock. Полный выход — через меню в трее.",
  settingStartHiddenTitle: "Запускать свёрнутым",
  settingStartHiddenHint: "Открывать сразу в трей без показа окна.",
  groupPreviews: "Превью сайтов",
  settingAutoThumbTitle: "Снимать превью автоматически",
  settingAutoThumbHint: "Делать скриншот сразу после того, как проект начнёт отвечать по HTTP.",
  settingBrowserLabel: "Браузер для скриншотов",
  settingBrowserHint: "Оставьте пустым — используется Edge или Chrome из системы.",
  toastBrowserSaved: "Путь к браузеру сохранён",
  groupRadar: "Радар",
  settingIntervalTitle: "Интервал сканирования",
  settingIntervalHint: "Как часто PortDock проверяет открытые порты.",
  groupAbout: "О программе",
  settingVersionTitle: "PortDock",
  settingVersionHint: "Лёгкий локальный менеджер портов и визуальный лаунчер веб-проектов.",
  toastDismissAria: "Закрыть",
};

export type Key = keyof typeof en;
const dicts = { en, ru };

export function fmt(lang: ResolvedLang, key: Key, vars?: Record<string, string | number>): string {
  let s = dicts[lang][key];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.replaceAll(`{${k}}`, String(v));
    }
  }
  return s;
}

export function statusText(lang: ResolvedLang, status: Status): string {
  const map: Record<Status, Key> = {
    starting: "statusStarting",
    running: "statusRunning",
    stopped: "statusStopped",
    error: "statusError",
    external: "statusExternal",
  };
  return dicts[lang][map[status]];
}

export function kindText(lang: ResolvedLang, kind: ProjectKind): string {
  const map: Record<ProjectKind, Key> = {
    static: "kindStatic",
    node: "kindNode",
    python: "kindPython",
    custom: "kindCustom",
  };
  return dicts[lang][map[kind]];
}

export function useT() {
  const langSetting = useStore((s) => s.settings.language);
  const lang = resolveLang(langSetting);
  return {
    lang,
    t: (key: Key, vars?: Record<string, string | number>) => fmt(lang, key, vars),
    statusLabel: (s: Status) => statusText(lang, s),
    kindLabel: (k: ProjectKind) => kindText(lang, k),
  };
}
