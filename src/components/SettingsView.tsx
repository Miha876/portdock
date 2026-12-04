import { useStore } from "../store";
import type { Settings } from "../lib/types";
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
  const settings = useStore((s) => s.settings);
  const save = useStore((s) => s.saveSettings);
  const toast = useStore((s) => s.toast);
  const patch = (p: Partial<Settings>) => save({ ...settings, ...p });

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <div className="mt-0.5 text-[12px] text-muted">Changes apply immediately.</div>
        </div>
      </header>
      <div className="page-scroll">
        <div style={{ maxWidth: 640 }}>
          <Group title="Appearance">
            <Row title="Theme" hint="System follows your Windows setting.">
              <Segmented label="Theme" value={settings.theme} onChange={(theme) => patch({ theme })}
                options={[{ value: "system", label: "System" }, { value: "dark", label: "Dark" }, { value: "light", label: "Light" }]} />
            </Row>
          </Group>
          <Group title="Behavior">
            <Row title="Keep running in the tray" hint="Closing the window hides PortDock. Use Quit in the tray menu to exit.">
              <Switch label="Keep running in the tray" checked={settings.minimizeToTray} onChange={(minimizeToTray) => patch({ minimizeToTray })} />
            </Row>
            <Row title="Start hidden" hint="Open to the tray without showing the window.">
              <Switch label="Start hidden" checked={settings.startMinimized} onChange={(startMinimized) => patch({ startMinimized })} />
            </Row>
          </Group>
          <Group title="Previews">
            <Row title="Capture previews automatically" hint="Take a screenshot a moment after a project starts answering.">
              <Switch label="Capture previews automatically" checked={settings.autoThumbnail} onChange={(autoThumbnail) => patch({ autoThumbnail })} />
            </Row>
            <div className="py-3.5">
              <Field label="Browser for screenshots" hint="Leave empty to use Edge, then Chrome, whichever is installed.">
                <input className="input mono" placeholder="C:\Program Files\Microsoft\Edge\Application\msedge.exe" spellCheck={false}
                  defaultValue={settings.browserPath ?? ""}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v !== (settings.browserPath ?? "")) { patch({ browserPath: v || null }); toast("Browser path saved"); } }} />
              </Field>
            </div>
          </Group>
          <Group title="Radar">
            <Row title="Scan interval" hint="How often PortDock looks for listening ports.">
              <select className="input" style={{ width: 110 }} value={settings.radarIntervalSecs} onChange={(e) => patch({ radarIntervalSecs: Number(e.target.value) })} aria-label="Scan interval">
                {[1, 2, 3, 5, 10, 30].map((n) => <option key={n} value={n}>{n} s</option>)}
              </select>
            </Row>
          </Group>
        </div>
      </div>
    </>
  );
}
