(() => {
  const RELEASE_API = "https://api.github.com/repos/Miha876/portdock/releases/latest";
  const RELEASE_FALLBACK = "https://github.com/Miha876/portdock/releases/latest";

  const I18N = {
    en: {
      pageTitle: "PortDock — Local web project launcher & port radar for Windows",
      "nav.preview": "Preview",
      "nav.features": "Features",
      "nav.compare": "Compare",
      "hero.title": "Local web projects and ports, in one native window.",
      "hero.subtitle":
        "PortDock is a lightweight (~2.5 MB) Windows launcher and port radar built with Rust and Tauri v2. Start static sites, Node, or Python servers from one grid, watch live 16:10 thumbnails, and inspect or take over any listening port.",
      "hero.downloadExe": "Download for Windows",
      "hero.downloadZip": "Portable (.zip)",
      "hero.github": "GitHub",
      "spec.platformLabel": "Platform",
      "spec.stackLabel": "Runtime",
      "spec.sizeLabel": "Installer",
      "spec.licenseLabel": "License",
      "demo.tabDemo": "Live Demo",
      "demo.tabLibrary": "Project Library",
      "demo.tabRadar": "Port Radar",
      "demo.captionDemo":
        "Add a folder, start the dev server in one click, inspect stdout logs, and switch to Port Radar to check every active listener.",
      "demo.captionLibrary":
        "Visual project grid with 16:10 live thumbnails, search & stack filter, pinned cards, and quick actions (Console, VS Code, QR / LAN link).",
      "demo.captionRadar":
        "Adaptive IPv4/IPv6 port scanner with HTTP title probing, Websites / All ports filtering, process tree kill, and 0% CPU when minimized to tray.",
      "features.heading": "Built for local web workflows",
      "features.lead":
        "Every feature targets a specific friction of running multiple web projects on Windows.",
      "features.f1Title": "Visual Project Library",
      "features.f1Body":
        "Drop any folder onto the window or press Ctrl+N — PortDock auto-detects Static HTML (embedded Rust axum), Node.js (Vite, Next.js, Astro, Nuxt), Python (FastAPI, Flask, Django), or custom commands. Search by name or port, filter by stack, and pin key projects to the top.",
      "features.f2Title": "16:10 Previews & Quick Actions",
      "features.f2Body":
        "Captures crisp 16:10 thumbnails via headless Edge or Chrome and pairs each card with a clean footer: Console, VS Code, and a ••• menu with Open on phone (local SVG QR code + LAN URL), Terminal, folder shortcut, and safe deletion to the Windows Recycle Bin.",
      "features.f3Title": "Adaptive Port Radar & Takeover",
      "features.f3Body":
        "Natively scans listening TCP ports (IPv4/IPv6) and probes HTTP responses to separate real websites from background services. Inspect external PID/RAM or take over in one click — and when minimized to tray, the radar pauses completely for 0% background CPU.",
      "features.f4Title": "Native Footprint, Autostart & Updates",
      "features.f4Body":
        "Built with Rust and Tauri v2 (~2.5 MB installer, WebView2). Supports silent launch with Windows to tray (--minimized), live stdout/stderr console, Windows Job Object cleanup, Dark/Light themes, and signed auto-updates with explicit confirmation.",
      "compare.heading": "How PortDock compares",
      "compare.lead":
        "Skip container overhead for everyday frontend and API work without losing track of terminal tabs.",
      "compare.colMetric": "Dimension",
      "compare.colDocker": "Docker Desktop",
      "compare.colTerminal": "Manual terminals",
      "compare.r1Label": "Footprint",
      "compare.r1Pd": "~2.5 MB installer, 0% CPU in tray",
      "compare.r1Docker": "GBs of RAM + Linux VM overhead",
      "compare.r1Term": "Minimal, but tabs pile up fast",
      "compare.r2Label": "Project setup",
      "compare.r2Pd": "Drag & Drop folder — auto-detects stack, port & Pin",
      "compare.r2Docker": "Write Dockerfile & compose.yml",
      "compare.r2Term": "Remember scripts, flags, and ports",
      "compare.r3Label": "Preview & mobile",
      "compare.r3Pd": "Live 16:10 thumbnails + QR / LAN link for phone",
      "compare.r3Docker": "None",
      "compare.r3Term": "None",
      "compare.r4Label": "Background & cleanup",
      "compare.r4Pd": "Silent autostart to tray, clean Windows Job Object exit",
      "compare.r4Docker": "Container-scoped",
      "compare.r4Term": "Stranded node / python processes",
      "compare.r5Label": "External servers",
      "compare.r5Pd": "Adaptive radar discovers, kills, or takes over",
      "compare.r5Docker": "Only sees containers",
      "compare.r5Term": "Manual netstat + taskkill",
      "oss.licenseTitle": "Open source under GPLv3",
      "oss.licenseBody":
        "PortDock is free and open-source software licensed under GNU GPLv3. No telemetry, no account required, and minimal locked-down Tauri capabilities — all process supervision and port scanning run locally in Rust.",
      "oss.sourceLink": "Browse source code",
      "oss.licenseLink": "Read GPLv3 license",
      "oss.ciTitle": "Verified GitHub Actions builds",
      "oss.ciBody":
        "Every installer (.exe) and portable archive (.zip) is compiled directly from tagged source commits in public GitHub Actions with Rust tests, TypeScript checks, and GitHub Build Provenance Attestation (verifiable via gh attestation verify).",
      "oss.actionsLink": "Inspect CI workflows",
      "oss.releasesLink": "All GitHub releases",
      "footer.copy": "GPLv3 Open Source © 2026 Miha876",
      "footer.releases": "Releases",
      "footer.issues": "Issues"
    },
    ru: {
      pageTitle: "PortDock — Лёгкий лаунчер веб-проектов и радар портов для Windows",
      "nav.preview": "Превью",
      "nav.features": "Возможности",
      "nav.compare": "Сравнение",
      "hero.title": "Локальные веб-проекты и порты в одном нативном окне.",
      "hero.subtitle":
        "PortDock — лёгкий (~2.5 МБ) лаунчер веб-проектов и радар портов для Windows на Rust и Tauri v2. Запускайте статику, Node или Python из одной сетки, смотрите живые 16:10 превью и перехватывайте любые занятые порты.",
      "hero.downloadExe": "Скачать для Windows",
      "hero.downloadZip": "Портативная (.zip)",
      "hero.github": "GitHub",
      "spec.platformLabel": "Платформа",
      "spec.stackLabel": "Стек",
      "spec.sizeLabel": "Установщик",
      "spec.licenseLabel": "Лицензия",
      "demo.tabDemo": "Живое демо",
      "demo.tabLibrary": "Библиотека проектов",
      "demo.tabRadar": "Радар портов",
      "demo.captionDemo":
        "Выберите папку, запустите dev-сервер в один клик, откройте консоль логов и переключитесь на Радар портов, чтобы увидеть все активные процессы.",
      "demo.captionLibrary":
        "Визуальная сетка проектов с 16:10 превью, поиском и фильтром по стеку, закреплением (Pin) и быстрыми действиями (Консоль, VS Code, QR / LAN).",
      "demo.captionRadar":
        "Адаптивный сканер TCP-портов (IPv4/IPv6) с HTTP-проверкой заголовков, фильтром «Веб-сайты / Все порты», остановкой дерева процессов и 0% CPU в трее.",
      "features.heading": "Сделано для локальной веб-разработки",
      "features.lead":
        "Каждая функция решает конкретную боль при работе с несколькими локальными проектами на Windows.",
      "features.f1Title": "Библиотека проектов, Pin и Drag & Drop",
      "features.f1Body":
        "Перетащите папку в окно или нажмите Ctrl+N — PortDock сам определит Static HTML (встроенный Rust axum), Node.js (Vite, Next.js, Astro, Nuxt), Python (FastAPI, Flask, Django) или кастомную команду. Есть поиск по имени и порту, фильтр по типу и закрепление (Pin) сверху.",
      "features.f2Title": "Превью 16:10, QR для телефона и быстрые действия",
      "features.f2Body":
        "Снимает аккуратные превью 16:10 через headless Edge или Chrome. В чистом футере карточки — Консоль, VS Code и меню •••: QR-код и LAN-ссылка для телефона, терминал, папка и безопасное удаление в Корзину Windows.",
      "features.f3Title": "Адаптивный радар портов (0% CPU в трее)",
      "features.f3Body":
        "Нативно сканирует TCP-порты (IPv4/IPv6) и проверяет HTTP-ответы, отделяя реальные сайты от фоновых служб. Показывает PID и память внешних серверов, перехватывает их в один клик и полностью ставит сканирование на паузу в трее — 0% CPU в фоне.",
      "features.f4Title": "Нативный вес ~2.5 МБ, автозапуск и обновления",
      "features.f4Body":
        "Собрано на Rust и Tauri v2 (~2.5 МБ, системный WebView2). Тихий автозапуск с Windows в трей (--minimized), живая консоль stdout/stderr, чистое завершение через Windows Job Object, тёмная/светлая темы и подписанные обновления с подтверждением.",
      "compare.heading": "Сравнение с привычными подходами",
      "compare.lead":
        "Без тяжести контейнеров для повседневной работы с фронтендом и API — и без хаоса из десятка вкладок терминала.",
      "compare.colMetric": "Критерий",
      "compare.colDocker": "Docker Desktop",
      "compare.colTerminal": "Терминалы вручную",
      "compare.r1Label": "Ресурсы",
      "compare.r1Pd": "~2.5 МБ установщик, 0% CPU в трее",
      "compare.r1Docker": "Гигабайты RAM и Linux VM",
      "compare.r1Term": "Минимум, но вкладки быстро путаются",
      "compare.r2Label": "Настройка",
      "compare.r2Pd": "Drag & Drop папки — автоопределение стека, порта и Pin",
      "compare.r2Docker": "Писать Dockerfile и compose.yml",
      "compare.r2Term": "Помнить команды, флаги и порты",
      "compare.r3Label": "Превью и телефон",
      "compare.r3Pd": "Живые 16:10 превью + QR / LAN-ссылка для телефона",
      "compare.r3Docker": "Нет",
      "compare.r3Term": "Нет",
      "compare.r4Label": "Фон и завершение",
      "compare.r4Pd": "Тихий автозапуск в трей, чистое завершение (Job Object)",
      "compare.r4Docker": "Изолировано в контейнере",
      "compare.r4Term": "Повисшие процессы node / python",
      "compare.r5Label": "Внешние серверы",
      "compare.r5Pd": "Адаптивный радар находит, останавливает или перехватывает",
      "compare.r5Docker": "Видит только свои контейнеры",
      "compare.r5Term": "Вручную через netstat и taskkill",
      "oss.licenseTitle": "Открытый исходный код (GPLv3)",
      "oss.licenseBody":
        "PortDock распространяется под свободной лицензией GNU GPLv3. Никакой телеметрии, аккаунтов и лишних прав: минимальные разрешения Tauri, а всё управление процессами и сканирование портов работает локально на Rust.",
      "oss.sourceLink": "Исходный код на GitHub",
      "oss.licenseLink": "Лицензия GPLv3",
      "oss.ciTitle": "Прозрачная сборка и Build Provenance Attestation",
      "oss.ciBody":
        "Каждый установщик (.exe) и портативный архив (.zip) собирается публично в GitHub Actions с прогоном Rust-тестов, проверки типов TypeScript и GitHub Build Provenance Attestation (проверяется через gh attestation verify).",
      "oss.actionsLink": "Посмотреть GitHub Actions",
      "oss.releasesLink": "Все релизы на GitHub",
      "footer.copy": "GPLv3 Open Source © 2026 Miha876",
      "footer.releases": "Релизы",
      "footer.issues": "Задачи"
    }
  };

  const VIEWS = {
    demo: {
      src: "assets/demo.gif",
      captionKey: "demo.captionDemo",
      altEn: "PortDock live demo showing project launch, console logs, and port radar",
      altRu: "Живое демо PortDock: запуск проекта, консоль логов и радар портов"
    },
    library: {
      src: "assets/screenshot-library.png",
      captionKey: "demo.captionLibrary",
      altEn: "PortDock Project Library with 16:10 live thumbnails and slide-up console",
      altRu: "Библиотека проектов PortDock с 16:10 превью и консолью логов"
    },
    radar: {
      src: "assets/screenshot-radar.png",
      captionKey: "demo.captionRadar",
      altEn: "PortDock Smart Port Radar scanning local listening TCP ports",
      altRu: "Умный радар портов PortDock со списком активных TCP-портов"
    }
  };

  let currentLang = "en";
  let currentView = "demo";

  function formatSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    const mb = bytes / (1024 * 1024);
    return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
  }

  function applyLanguage(lang) {
    currentLang = lang === "ru" ? "ru" : "en";
    document.documentElement.lang = currentLang;
    const dict = I18N[currentLang];
    document.title = dict.pageTitle;

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (key && dict[key]) {
        el.textContent = dict[key];
      }
    });

    document.querySelectorAll("[data-lang]").forEach((btn) => {
      const active = btn.getAttribute("data-lang") === currentLang;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    updateStageMeta();

    try {
      localStorage.setItem("portdock-lang", currentLang);
    } catch (_) {
      // Ignore storage errors in restricted environments
    }
  }

  function updateStageMeta() {
    const view = VIEWS[currentView];
    const img = document.getElementById("stage-img");
    const caption = document.getElementById("stage-caption");
    if (!view || !img || !caption) return;

    img.alt = currentLang === "ru" ? view.altRu : view.altEn;
    caption.textContent = I18N[currentLang][view.captionKey];
  }

  function setView(viewKey) {
    if (!VIEWS[viewKey]) return;
    currentView = viewKey;
    const img = document.getElementById("stage-img");
    const stage = document.getElementById("panel-stage");

    document.querySelectorAll(".window-tab").forEach((tab) => {
      const active = tab.getAttribute("data-view") === viewKey;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      if (active && stage) {
        stage.setAttribute("aria-labelledby", tab.id);
      }
    });

    if (img && img.getAttribute("src") !== VIEWS[viewKey].src) {
      img.setAttribute("src", VIEWS[viewKey].src);
    }
    updateStageMeta();
  }

  function initThemeToggle() {
    const toggle = document.getElementById("theme-toggle");
    if (!toggle) return;

    toggle.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
      const next = current === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try {
        localStorage.setItem("portdock-theme", next);
      } catch (_) {
        // Ignore storage errors
      }
    });
  }

  function initTabs() {
    const tabs = Array.from(document.querySelectorAll(".window-tab"));
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => {
        setView(tab.getAttribute("data-view"));
      });

      tab.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        const dir = event.key === "ArrowRight" ? 1 : -1;
        const nextTab = tabs[(index + dir + tabs.length) % tabs.length];
        nextTab.focus();
        setView(nextTab.getAttribute("data-view"));
      });
    });
  }

  function initLanguageSwitcher() {
    document.querySelectorAll("[data-lang]").forEach((btn) => {
      btn.addEventListener("click", () => {
        applyLanguage(btn.getAttribute("data-lang"));
      });
    });

    let initial = "en";
    try {
      const saved = localStorage.getItem("portdock-lang");
      if (saved === "en" || saved === "ru") {
        initial = saved;
      } else if (navigator.language && navigator.language.toLowerCase().startsWith("ru")) {
        initial = "ru";
      }
    } catch (_) {
      // Default to English
    }
    applyLanguage(initial);
  }

  async function hydrateLatestRelease() {
    const navVersion = document.getElementById("nav-version");
    const exeBtn = document.getElementById("btn-download-exe");
    const exeMeta = document.getElementById("exe-meta");
    const zipBtn = document.getElementById("btn-download-zip");
    const zipMeta = document.getElementById("zip-meta");
    const specSize = document.getElementById("spec-size");

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" },
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (!res.ok) return;
      const release = await res.json();
      const tag = typeof release.tag_name === "string" ? release.tag_name.trim() : "";
      const releaseUrl = typeof release.html_url === "string" && release.html_url.startsWith("https://")
        ? release.html_url
        : RELEASE_FALLBACK;
      const assets = Array.isArray(release.assets) ? release.assets : [];

      if (tag && navVersion) {
        navVersion.textContent = tag;
        navVersion.href = releaseUrl;
      }

      const exeAsset =
        assets.find((a) => /setup\.exe$/i.test(a.name || "")) ||
        assets.find((a) => /\.exe$/i.test(a.name || ""));

      const zipAsset =
        assets.find((a) => /portable.*\.zip$/i.test(a.name || "")) ||
        assets.find((a) => /\.zip$/i.test(a.name || "") && !/\.nsis\.zip$/i.test(a.name || ""));

      if (exeAsset && exeAsset.browser_download_url && exeBtn) {
        exeBtn.href = exeAsset.browser_download_url;
        const size = formatSize(exeAsset.size);
        if (exeMeta) {
          exeMeta.textContent = [tag, size].filter(Boolean).join(" / ") || ".exe";
        }
        if (specSize && size) {
          specSize.textContent = size;
        }
      } else if (tag && exeMeta) {
        exeMeta.textContent = `${tag} / .exe`;
      }

      if (zipAsset && zipAsset.browser_download_url && zipBtn) {
        zipBtn.href = zipAsset.browser_download_url;
        const size = formatSize(zipAsset.size);
        if (zipMeta && size) {
          zipMeta.textContent = size;
          zipMeta.hidden = false;
        }
      } else if (zipBtn) {
        zipBtn.href = releaseUrl;
      }
    } catch (_) {
      // Safe fallback: links already point to https://github.com/Miha876/portdock/releases/latest
    }
  }

  initThemeToggle();
  initTabs();
  initLanguageSwitcher();
  hydrateLatestRelease();
})();
