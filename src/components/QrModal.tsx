import {
  AlertTriangle, CheckCircle2, Copy, ExternalLink, Globe, Loader2, RefreshCw, Square, Terminal, WifiOff, X,
} from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { renderSVG } from "uqr";
import { useT } from "../lib/i18n";
import { api, errorMessage, on } from "../lib/ipc";
import type { Project, TunnelInfo, TunnelProvider, TunnelStatusEvent } from "../lib/types";
import { useStore } from "../store";
import { Segmented } from "./ui";

const WINGET_CMD = "winget install Cloudflare.cloudflared";

export function QrModal({ p, onClose }: { p: Project; onClose: () => void }) {
  const { t, lang } = useT();
  const toast = useStore((s) => s.toast);
  const [tab, setTab] = useState<"lan" | "internet">("lan");
  const [lan, setLan] = useState<string | null | undefined>(undefined); // undefined = loading
  const [enablingLan, setEnablingLan] = useState(false);
  const [lanErr, setLanErr] = useState<string | null>(null);

  const [provider, setProvider] = useState<TunnelProvider>("cloudflare");
  const [cloudflared, setCloudflared] = useState<boolean | undefined>(undefined);
  const [sshAvailable, setSshAvailable] = useState<boolean | undefined>(undefined);
  const [tunnel, setTunnel] = useState<TunnelInfo | null>(null);
  const [tunnelBusy, setTunnelBusy] = useState<"starting" | "stopping" | "checking" | null>(null);
  const [tunnelErr, setTunnelErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api.getLanIp().then((ip) => alive && setLan(ip)).catch(() => alive && setLan(null));
    return () => { alive = false; };
  }, []);

  const refreshProviders = useCallback(async () => {
    setCloudflared(undefined);
    setSshAvailable(undefined);
    setTunnelErr(null);
    try {
      const [cfInstalled, sshInstalled, existing] = await Promise.all([
        api.checkCloudflared(),
        api.checkSsh(),
        api.getTunnel(p.id),
      ]);
      setCloudflared(cfInstalled);
      setSshAvailable(sshInstalled);
      setTunnel(existing);
      if (existing) {
        setProvider(existing.provider);
      } else if (!cfInstalled && sshInstalled) {
        setProvider("ssh");
      }
    } catch {
      setCloudflared(false);
      setSshAvailable(false);
    }
  }, [p.id]);

  useEffect(() => {
    if (tab !== "internet") return;
    void refreshProviders();
  }, [tab, refreshProviders]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void on<TunnelStatusEvent>("tunnel://status", (ev) => {
      if (ev.projectId === p.id) {
        setTunnel(ev.tunnel);
        if (ev.tunnel) {
          setProvider(ev.tunnel.provider);
        }
      }
    }).then((fn) => { unlisten = fn; });
    return () => { unlisten?.(); };
  }, [p.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const lanUrl = `http://${lan || "localhost"}:${p.port}`;
  const lanSvg = useMemo(
    () => (lan === undefined ? "" : renderSVG(lanUrl, { border: 0, ecc: "M", whiteColor: "#ffffff", blackColor: "#000000" })),
    [lanUrl, lan],
  );
  const tunnelSvg = useMemo(
    () => (tunnel ? renderSVG(tunnel.url, { border: 0, ecc: "M", whiteColor: "#ffffff", blackColor: "#000000" }) : ""),
    [tunnel],
  );

  const copyText = async (text: string, msgKey: "toastLinkCopied" | "tunnelToastCmdCopied") => {
    try {
      await navigator.clipboard.writeText(text);
      toast(t(msgKey));
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const handleEnableLan = async () => {
    if (enablingLan) return;
    setEnablingLan(true);
    setLanErr(null);
    try {
      await api.updateProject({ ...p, lanAccess: true });
      await api.restartProject(p.id);
      await useStore.getState().reloadProjects();
      toast(t("qrToastLanEnabled", { name: p.name }));
    } catch (e) {
      setLanErr(errorMessage(e));
    } finally {
      setEnablingLan(false);
    }
  };

  const handleStartTunnel = async (targetProvider: TunnelProvider = provider) => {
    if (!window.confirm(lang === "ru" ? "Открыть доступ из интернета? По ссылке будут доступны все маршруты сервера, включая API и отладочные страницы. Проверь файлы и секреты." : "Share this server publicly? All routes including API and debug pages may become reachable. Check files and secrets first.")) return;
    setProvider(targetProvider);
    setTunnelBusy("starting");
    setTunnelErr(null);
    try {
      const info = await api.startTunnel(p.id, targetProvider);
      setTunnel(info);
      if (info.reachable === false) {
        toast(t("tunnelToastStartedUnreachable"), "error");
      } else {
        toast(t("tunnelToastStarted"));
      }
    } catch (e) {
      setTunnel(null);
      setTunnelErr(errorMessage(e));
    } finally {
      setTunnelBusy(null);
    }
  };

  const handleRecheckTunnel = async () => {
    if (tunnelBusy) return;
    setTunnelBusy("checking");
    try {
      const info = await api.recheckTunnel(p.id);
      if (info) setTunnel(info);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setTunnelBusy(null);
    }
  };

  const handleStopTunnel = async () => {
    setTunnelBusy("stopping");
    setTunnelErr(null);
    try {
      await api.stopTunnel(p.id);
      setTunnel(null);
      toast(t("tunnelToastStopped"));
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setTunnelBusy(null);
    }
  };

  const handleProviderSelect = (next: TunnelProvider) => {
    if (next === provider || tunnelBusy !== null) return;
    setTunnelErr(null);
    if (tunnel && tunnel.provider !== next) {
      void handleStartTunnel(next);
    } else {
      setProvider(next);
    }
  };

  const altProvider: TunnelProvider = provider === "cloudflare" ? "ssh" : "cloudflare";
  const altProviderAvailable = altProvider === "ssh" ? sshAvailable !== false : cloudflared === true;
  const activeTunnelMatchesProvider = tunnel !== null && tunnel.provider === provider;
  const checkingProviders = cloudflared === undefined || sshAvailable === undefined;

  return createPortal(
    <>
      <motion.div
        className="scrim" style={{ zIndex: 49 }}
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }} onClick={onClose}
      />
      <motion.div
        className="modal" role="dialog" aria-label={t("qrTitle")}
        style={{ width: "min(400px, calc(100vw - 32px))" }}
        initial={{ opacity: 0, scale: 0.96, x: "-50%", y: "-48%" }}
        animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
        exit={{ opacity: 0, scale: 0.97, x: "-50%", y: "-50%" }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="m-0 truncate text-[15px] font-bold tracking-tight">{t("qrTitle")}</h2>
            <div className="truncate text-[12px] text-muted" title={p.name}>{p.name}</div>
          </div>
          <button type="button" className="icon-btn shrink-0" onClick={onClose} aria-label={t("qrCloseAria")}><X size={16} /></button>
        </div>

        <div className="flex justify-center">
          <Segmented
            label={t("qrModeAria")}
            value={tab}
            onChange={setTab}
            options={[
              { value: "lan", label: t("qrTabLan") },
              { value: "internet", label: t("qrTabInternet") },
            ]}
          />
        </div>

        {tab === "lan" ? (
          p.kind === "static" && !p.lanAccess ? (
            <div className="grid gap-3 rounded-lg border border-line bg-raised p-4 text-center">
              <div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-bg text-muted">
                <WifiOff size={18} />
              </div>
              <div className="grid gap-1">
                <div className="font-semibold">{t("qrLanDisabledTitle")}</div>
                <p className="m-0 text-[12.5px] text-muted">{t("qrLanDisabledHint")}</p>
              </div>
              {lanErr && (
                <div className="rounded-md border border-line bg-bg px-2.5 py-2 text-left text-[12px] break-words" style={{ color: "var(--err)" }}>
                  {lanErr}
                </div>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={enablingLan}
                onClick={() => void handleEnableLan()}
              >
                {enablingLan ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                {enablingLan ? t("qrEnablingLanBtn") : t("qrEnableLanBtn")}
              </button>
            </div>
          ) : (
            <>
              {lan === undefined ? (
                <div className="grid h-[240px] place-items-center text-muted">{t("qrLoading")}</div>
              ) : (
                <div
                  className="qr-box" role="img" aria-label={t("qrAria", { name: p.name })}
                  dangerouslySetInnerHTML={{ __html: lanSvg }}
                />
              )}
              <div className="grid gap-1 text-center">
                <div className="mono select-text break-all text-[12.5px]">{lanUrl}</div>
                {lan === null && <div className="text-[12px]" style={{ color: "var(--accent-fg)" }}>{t("qrLanMissing")}</div>}
              </div>
              <button type="button" className="btn" onClick={() => void copyText(lanUrl, "toastLinkCopied")} disabled={lan === undefined}>
                <Copy size={14} /> {t("qrCopyLink")}
              </button>
              <p className="m-0 text-center text-[11.5px] text-faint">
                {p.kind === "static" ? t("qrNetworkHintStatic") : t("qrNetworkHint")}
              </p>
            </>
          )
        ) : (
          <div className="grid gap-3">
            <div className="flex justify-center">
              <Segmented
                label={t("tunnelProviderAria")}
                value={provider}
                onChange={handleProviderSelect}
                options={[
                  { value: "cloudflare", label: t("tunnelProviderCloudflare") },
                  { value: "ssh", label: t("tunnelProviderSsh") },
                ]}
              />
            </div>

            {checkingProviders ? (
              <div className="grid h-[200px] place-items-center text-muted">
                <div className="flex items-center gap-2">
                  <Loader2 size={16} className="animate-spin" />
                  <span>{t("tunnelChecking")}</span>
                </div>
              </div>
            ) : tunnelBusy === "starting" && !activeTunnelMatchesProvider ? (
              <div className="grid h-[200px] place-items-center text-muted">
                <div className="flex items-center gap-2">
                  <Loader2 size={16} className="animate-spin" />
                  <span>{provider === "ssh" ? t("tunnelStartingSsh") : t("tunnelStarting")}</span>
                </div>
              </div>
            ) : provider === "cloudflare" && !cloudflared && !activeTunnelMatchesProvider ? (
              <div className="grid gap-3 rounded-lg border border-line bg-raised p-4">
                <div className="flex items-center gap-2 font-semibold">
                  <Terminal size={15} style={{ color: "var(--accent-fg)" }} />
                  <span>{t("tunnelNotInstalledTitle")}</span>
                </div>
                <p className="m-0 text-[12px] text-muted">{t("tunnelNotInstalledHint")}</p>
                <div className="flex items-center gap-1.5 rounded-md border border-line bg-bg px-2.5 py-2">
                  <code className="mono selectable flex-1 break-all text-[12px]">{WINGET_CMD}</code>
                  <button
                    type="button"
                    className="icon-btn shrink-0"
                    title={t("tunnelCopyInstallCmd")}
                    aria-label={t("tunnelCopyInstallCmd")}
                    onClick={() => void copyText(WINGET_CMD, "tunnelToastCmdCopied")}
                  >
                    <Copy size={13} />
                  </button>
                </div>
                {sshAvailable && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void handleStartTunnel("ssh")}
                  >
                    <Globe size={14} /> {t("tunnelUseSshInstead")}
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => void refreshProviders()}>
                  <RefreshCw size={13} /> {t("tunnelCheckAgain")}
                </button>
              </div>
            ) : provider === "ssh" && !sshAvailable && !activeTunnelMatchesProvider ? (
              <div className="grid gap-3 rounded-lg border border-line bg-raised p-4">
                <div className="flex items-center gap-2 font-semibold">
                  <Terminal size={15} style={{ color: "var(--accent-fg)" }} />
                  <span>{t("tunnelSshMissingTitle")}</span>
                </div>
                <p className="m-0 text-[12px] text-muted">{t("tunnelSshMissingHint")}</p>
                <div className="flex gap-2">
                  {cloudflared && (
                    <button
                      type="button"
                      className="btn btn-primary flex-1"
                      onClick={() => setProvider("cloudflare")}
                    >
                      {t("tunnelSwitchToCloudflare")}
                    </button>
                  )}
                  <button type="button" className="btn btn-sm" onClick={() => void refreshProviders()}>
                    <RefreshCw size={13} /> {t("tunnelCheckAgain")}
                  </button>
                </div>
              </div>
            ) : activeTunnelMatchesProvider && tunnel ? (
              <>
                <div
                  className="qr-box" role="img" aria-label={t("qrAria", { name: p.name })}
                  dangerouslySetInnerHTML={{ __html: tunnelSvg }}
                />
                <div className="grid gap-1 text-center">
                  <div className="mono select-text break-all text-[12.5px]">{tunnel.url}</div>
                </div>

                {tunnel.reachable === null || tunnelBusy === "checking" ? (
                  <div className="flex items-center justify-center gap-2 rounded-lg border border-line bg-raised px-3 py-2 text-[12px] text-muted">
                    <Loader2 size={13} className="animate-spin shrink-0" />
                    <span>{t("tunnelCheckingReachability")}</span>
                  </div>
                ) : tunnel.reachable === true ? (
                  <div className="flex items-center justify-center gap-1.5 text-[12px]" style={{ color: "var(--ok)" }}>
                    <CheckCircle2 size={14} className="shrink-0" />
                    <span>{t("tunnelReachableOk")}</span>
                  </div>
                ) : (
                  <div
                    className="grid gap-2 rounded-lg border px-3 py-2.5 text-left"
                    style={{
                      borderColor: "color-mix(in srgb, var(--err) 50%, var(--line))",
                      background: "var(--err-soft)",
                    }}
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle size={15} className="mt-0.5 shrink-0" style={{ color: "var(--err)" }} />
                      <div className="min-w-0 flex-1 grid gap-0.5">
                        <div className="text-[12.5px] font-semibold" style={{ color: "var(--err)" }}>
                          {t("tunnelUnreachableTitle")}
                        </div>
                        <p className="m-0 text-[11.5px] text-muted">
                          {tunnel.provider === "cloudflare"
                            ? t("tunnelUnreachableHintCloudflare")
                            : t("tunnelUnreachableHintSsh")}
                        </p>
                        {tunnel.reachabilityError && (
                          <div className="mono break-words text-[11px] text-faint">
                            {tunnel.reachabilityError}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {altProviderAvailable && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary flex-1"
                          disabled={tunnelBusy !== null}
                          onClick={() => void handleStartTunnel(altProvider)}
                        >
                          <Globe size={12} />{" "}
                          {altProvider === "ssh" ? t("tunnelSwitchToSsh") : t("tunnelSwitchToCloudflare")}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={tunnelBusy !== null}
                        onClick={() => void handleRecheckTunnel()}
                      >
                        <RefreshCw size={12} /> {t("tunnelRecheckBtn")}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex gap-2">
                  <button type="button" className="btn flex-1" onClick={() => void copyText(tunnel.url, "toastLinkCopied")}>
                    <Copy size={14} /> {t("qrCopyLink")}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => api.openInBrowser(tunnel.url).catch((e) => toast(errorMessage(e), "error"))}
                  >
                    <ExternalLink size={14} /> {t("tunnelOpenBtn")}
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={tunnelBusy !== null}
                  onClick={() => void handleStopTunnel()}
                >
                  <Square size={12} fill="currentColor" /> {t("tunnelStopBtn")}
                </button>
                <p className="m-0 text-center text-[11.5px] text-faint">
                  {t("tunnelAutoStopHint")}
                </p>
              </>
            ) : (
              <div className="grid gap-3 rounded-lg border border-line bg-raised p-4 text-center">
                <div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-bg text-muted">
                  <Globe size={18} />
                </div>
                <p className="m-0 text-[12.5px] text-muted">
                  {provider === "ssh"
                    ? t("tunnelReadyDescSsh", { port: p.port })
                    : t("tunnelReadyDesc", { port: p.port })}
                </p>
                {tunnelErr && (
                  <div className="grid gap-2 rounded-md border border-line bg-bg px-2.5 py-2 text-left text-[12px] break-words">
                    <div style={{ color: "var(--err)" }}>{tunnelErr}</div>
                    {altProviderAvailable && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => void handleStartTunnel(altProvider)}
                      >
                        <Globe size={12} />{" "}
                        {altProvider === "ssh" ? t("tunnelSwitchToSsh") : t("tunnelSwitchToCloudflare")}
                      </button>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleStartTunnel(provider)}
                >
                  <Globe size={14} /> {tunnelErr ? t("tunnelRetryBtn") : t("tunnelStartBtn")}
                </button>
                <p className="m-0 text-[11.5px] text-faint">
                  {t("tunnelAutoStopHint")}
                </p>
              </div>
            )}
          </div>
        )}
      </motion.div>
    </>,
    document.body,
  );
}
