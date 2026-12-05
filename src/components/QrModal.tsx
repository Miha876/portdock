import { Copy, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { renderSVG } from "uqr";
import { useT } from "../lib/i18n";
import { api, errorMessage } from "../lib/ipc";
import type { Project } from "../lib/types";
import { useStore } from "../store";

export function QrModal({ p, onClose }: { p: Project; onClose: () => void }) {
  const { t } = useT();
  const toast = useStore((s) => s.toast);
  const [lan, setLan] = useState<string | null | undefined>(undefined); // undefined = loading

  useEffect(() => {
    let alive = true;
    api.getLanIp().then((ip) => alive && setLan(ip)).catch(() => alive && setLan(null));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const url = `http://${lan || "localhost"}:${p.port}`;
  const svg = useMemo(
    () => (lan === undefined ? "" : renderSVG(url, { border: 0, ecc: "M", whiteColor: "#ffffff", blackColor: "#000000" })),
    [url, lan],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast(t("toastLinkCopied"));
    } catch (e) {
      toast(errorMessage(e), "error");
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
        {lan === undefined ? (
          <div className="grid h-[240px] place-items-center text-muted">{t("qrLoading")}</div>
        ) : (
          <div
            className="qr-box" role="img" aria-label={t("qrAria", { name: p.name })}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        )}
        <div className="grid gap-1 text-center">
          <div className="mono select-text break-all text-[12.5px]">{url}</div>
          {lan === null && <div className="text-[12px]" style={{ color: "var(--accent-fg)" }}>{t("qrLanMissing")}</div>}
        </div>
        <button className="btn" onClick={copy} disabled={lan === undefined}>
          <Copy size={14} /> {t("qrCopyLink")}
        </button>
        <p className="m-0 text-center text-[11.5px] text-faint">
          {p.kind === "static" ? t("qrNetworkHintStatic") : t("qrNetworkHint")}
        </p>
      </motion.div>
    </>,
    document.body,
  );
}
