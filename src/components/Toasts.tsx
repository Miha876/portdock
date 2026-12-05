import { AlertCircle, Check, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useT } from "../lib/i18n";
import { useStore } from "../store";

export function Toasts() {
  const { t } = useT();
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div className="toasts" role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            className={`toast ${toast.kind}`}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 24, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 460, damping: 34 }}
          >
            {toast.kind === "error"
              ? <AlertCircle size={16} style={{ color: "var(--err)", marginTop: 1, flex: "none" }} />
              : <Check size={16} style={{ color: "var(--ok)", marginTop: 1, flex: "none" }} />}
            <span className="selectable min-w-0 flex-1 break-words">{toast.text}</span>
            {toast.action && (
              <button
                type="button"
                className="btn btn-sm btn-primary flex-none"
                onClick={() => {
                  toast.action?.onClick();
                  dismiss(toast.id);
                }}
              >
                {toast.action.label}
              </button>
            )}
            <button className="icon-btn" style={{ width: 20, height: 20 }} aria-label={t("toastDismissAria")} onClick={() => dismiss(toast.id)}>
              <X size={12} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
