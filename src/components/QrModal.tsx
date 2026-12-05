import { Copy, ExternalLink, Globe, Loader2, RefreshCw, Square, Terminal, WifiOff, X } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { renderSVG } from "uqr";
import { useT } from "../lib/i18n";
import { api, errorMessage, on } from "../lib/ipc";
import type { Project, TunnelInfo, TunnelStatusEvent } from "../lib/types";
import { useStore } from "../store";
import { Segmented } from "./ui";

const WINGET_CMD = "winget install Cloudflare.cloudflared";

export function QrModal({ p, onClose }: { p: Project; onClose: () => void }) {
  const { t } = useT();
  const toast = useStore((s) => s.toast);
  const [tab, setTab] = useState<"lan" | "internet">("lan");
  const [lan, setLan] = useState<string | null | undefined>(undefined); // undefined = loading
  const [enablingLan, setEnablingLan] = useState(false);
  const [lanErr, setLanErr] = useState<string | null>(null);

  const [cloudflared, setCloudflared] = useState<boolean | undefined>(undefined);
  const [tunnel, setTunnel] = useState<TunnelInfo | null>(null);
  const [tunnelBusy, setTunnelBusy] = useState<"starting" | "stopping" | null>(null);
  const [tunnelErr, setTunnelErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api.getLanIp().then((ip) => alive && setLan(ip)).catch(() => alive && setLan(null));
    return () => { alive = false; };
  }, []);

  const refreshCloudflared = useCallback(async () => {
    setCloudflared(undefined);
    setTunnelErr(null);
    try {
      const [installed, existing] = await Promise.all([
        api.checkCloudflared(),
        api.getTunnel(p.id),
      ]);
      setCloudflared(installed);
      setTunnel(existing);
    } catch {
      setCloudflared(false);
    }
  }, [p.id]);

  useEffect(() => {
    if (tab !== "internet") return;
    void refreshCloudflared();
  }, [tab, refreshCloudflared]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void on<TunnelStatusEvent>("tunnel://status", (ev) => {
      if (ev.projectId === p.id) {
        setTunnel(ev.tunnel);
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

  const handleStartTunnel = async () => {
    setTunnelBusy("starting");
    setTunnelErr(null);
    try {
      const info = await api.startTunnel(p.id);
      setTunnel(info);
      toast(t("tunnelToastStarted"));
    } catch (e) {
      setTunnelErr(errorMessage(e));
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

  return createPortal(
    <>
      <motion.div
        className="scrim" style={{ zIndex: 49 }}
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }} onClick={onClose}
      />
      <motion.div
        className="modal" role="dialog" aria-label={t("qrTitle")}
        style={{ width: "min(380px, calc(100vw - 32px))" }}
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
        ) : cloudflared === undefined ? (
          <div className="grid h-[220px] place-items-center text-muted">
            <div className="flex items-center gap-2">
              <Loader2 size={16} className="animate-spin" />
              <span>{t("tunnelChecking")}</span>
            </div>
          </div>
        ) : !cloudflared ? (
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
            <button type="button" className="btn btn-sm" onClick={() => void refreshCloudflared()}>
              <RefreshCw size={13} /> {t("tunnelCheckAgain")}
            </button>
          </div>
        ) : tunnelBusy === "starting" ? (
          <div className="grid h-[220px] place-items-center text-muted">
            <div className="flex items-center gap-2">
              <Loader2 size={16} className="animate-spin" />
              <span>{t("tunnelStarting")}</span>
            </div>
          </div>
        ) : tunnel ? (
          <>
            <div
              className="qr-box" role="img" aria-label={t("qrAria", { name: p.name })}
              dangerouslySetInnerHTML={{ __html: tunnelSvg }}
            />
            <div className="grid gap-1 text-center">
              <div className="mono select-text break-all text-[12.5px]">{tunnel.url}</div>
            </div>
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
              disabled={tunnelBusy === "stopping"}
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
              {t("tunnelReadyDesc", { port: p.port })}
            </p>
            {tunnelErr && (
              <div className="rounded-md border border-line bg-bg px-2.5 py-2 text-left text-[12px] break-words" style={{ color: "var(--err)" }}>
                {tunnelErr}
              </div>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleStartTunnel()}
            >
              <Globe size={14} /> {tunnelErr ? t("tunnelRetryBtn") : t("tunnelStartBtn")}
            </button>
            <p className="m-0 text-[11.5px] text-faint">
              {t("tunnelAutoStopHint")}
            </p>
          </div>
        )}
      </motion.div>
    </>,
    document.body,
  );
}
