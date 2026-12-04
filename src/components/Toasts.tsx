import { AlertCircle, Check, X } from "lucide-react";
import { useStore } from "../store";

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.kind === "error"
            ? <AlertCircle size={16} style={{ color: "var(--err)", marginTop: 1, flex: "none" }} />
            : <Check size={16} style={{ color: "var(--ok)", marginTop: 1, flex: "none" }} />}
          <span className="selectable min-w-0 flex-1 break-words">{t.text}</span>
          <button className="icon-btn" style={{ width: 20, height: 20 }} aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={12} /></button>
        </div>
      ))}
    </div>
  );
}
