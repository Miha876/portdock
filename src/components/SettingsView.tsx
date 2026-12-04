import { useT } from "../lib/i18n";
import type { Settings } from "../lib/types";
import { useStore } from "../store";
import { Field, Segmented, Switch } from "./ui";

function Row({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-6 border-b border-line py-3.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{title}</div>
        <div className="text-[12px] text-muted">{hint}</div>
      </div>
      {children}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-7">
      <h2 className="m-0 mb-1 text-[13px] font-bold">{title}</h2>
      <div className="rounded-[10px] border border-line bg-raised px-4">{children}</div>
    </section>
  );
}

export function SettingsView() {
  const { t } = useT();
  const settings = useStore((s) => s.settings);
  const appInfo = useStore((s) => s.appInfo);
  const save = useStore((s) => s.saveSettings);
  const toast = useStore((s) => s.toast);
  const patch = (p: Partial<Settings>) => save({ ...settings, ...p });

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{t("settingsTitle")}</h1>
          <div className="mt-0.5 text-[12px] text-muted">{t("settingsSub")}</div>
        </div>
      </header>
      <div className="page-scroll">
        <div style={{ maxWidth: 640 }}>
          <Group title={t("groupAppearance")}>
            <Row title={t("settingThemeTitle")} hint={t("settingThemeHint")}>
              <Segmented
                label={t("settingThemeTitle")}
                value={settings.theme}
                onChange={(theme) => patch({ theme })}
                options={[
                  { value: "system", label: t("themeSystem") },
                  { value: "dark", label: t("themeDark") },
                  { value: "light", label: t("themeLight") },
                ]}
              />
            </Row>
            <Row title={t("settingLangTitle")} hint={t("settingLangHint")}>
              <Segmented
                label={t("settingLangTitle")}
                value={settings.language}
                onChange={(language) => patch({ language })}
                options={[
                  { value: "system", label: t("langSystem") },
                  { value: "ru", label: "Русский" },
                  { value: "en", label: "English" },
                ]}
              />
            </Row>
          </Group>
          <Group title={t("groupBehavior")}>
            <Row title={t("settingTrayTitle")} hint={t("settingTrayHint")}>
              <Switch label={t("settingTrayTitle")} checked={settings.minimizeToTray} onChange={(minimizeToTray) => patch({ minimizeToTray })} />
            </Row>
            <Row title={t("settingStartHiddenTitle")} hint={t("settingStartHiddenHint")}>
              <Switch label={t("settingStartHiddenTitle")} checked={settings.startMinimized} onChange={(startMinimized) => patch({ startMinimized })} />
            </Row>
          </Group>
          <Group title={t("groupPreviews")}>
            <Row title={t("settingAutoThumbTitle")} hint={t("settingAutoThumbHint")}>
              <Switch label={t("settingAutoThumbTitle")} checked={settings.autoThumbnail} onChange={(autoThumbnail) => patch({ autoThumbnail })} />
            </Row>
            <div className="py-3.5">
              <Field label={t("settingBrowserLabel")} hint={t("settingBrowserHint")}>
                <input
                  className="input mono"
                  placeholder="C:\Program Files\Microsoft\Edge\Application\msedge.exe"
                  spellCheck={false}
                  defaultValue={settings.browserPath ?? ""}
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v !== (settings.browserPath ?? "")) {
                      patch({ browserPath: v || null });
                      toast(t("toastBrowserSaved"));
                    }
                  }}
                />
              </Field>
            </div>
          </Group>
          <Group title={t("groupRadar")}>
            <Row title={t("settingIntervalTitle")} hint={t("settingIntervalHint")}>
              <select
                className="input"
                style={{ width: 110 }}
                value={settings.radarIntervalSecs}
                onChange={(e) => patch({ radarIntervalSecs: Number(e.target.value) })}
                aria-label={t("settingIntervalTitle")}
              >
                {[1, 2, 3, 5, 10, 30].map((n) => <option key={n} value={n}>{n} s</option>)}
              </select>
            </Row>
          </Group>
          <Group title={t("groupAbout")}>
            <Row title={t("settingVersionTitle")} hint={t("settingVersionHint")}>
              <span className="mono text-[12px] text-muted">
                v{appInfo.version} · {t("buildLabel", { hash: appInfo.gitHash })}
                {appInfo.buildDate ? ` · ${appInfo.buildDate}` : ""}
              </span>
            </Row>
          </Group>
        </div>
      </div>
    </>
  );
}
