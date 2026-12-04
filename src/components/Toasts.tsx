import { AlertCircle, Check, X } from "lucide-react";
import { useT } from "../lib/i18n";
import { useStore } from "../store";

export function Toasts() {
  const { t } = useT();
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.kind}`}>
          {toast.kind === "error"
            ? <AlertCircle size={16} style={{ color: "var(--err)", marginTop: 1, flex: "none" }} />
            : <Check size={16} style={{ color: "var(--ok)", marginTop: 1, flex: "none" }} />}
          <span className="selectable min-w-0 flex-1 break-words">{toast.text}</span>
          <button className="icon-btn" style={{ width: 20, height: 20 }} aria-label={t("toastDismissAria")} onClick={() => dismiss(toast.id)}><X size={12} /></button>
        </div>
      ))}
    </div>
  );
}
