import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Status } from "../lib/types";

export function StatusDot({ status }: { status: Status }) {
  return <span className={`dot dot-${status}`} aria-hidden="true" />;
}

export const statusLabel: Record<Status, string> = {
  starting: "Starting",
  running: "Running",
  no_http: "No HTTP",
  stopped: "Stopped",
  error: "Crashed",
  external: "External",
};

export function Switch({
  checked, onChange, label,
}: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button" role="switch" className="switch" aria-checked={checked} aria-label={label}
      onClick={() => onChange(!checked)}
    />
  );
}

export function Segmented<T extends string>({
  value, options, onChange, label,
}: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({
  label, hint, children, htmlFor,
}: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label className="field-label" htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  );
}

/** Keeps a component mounted while its exit transition plays. */
export function useDelayedUnmount(open: boolean, ms: number) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (open) {
      setMounted(true);
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(r);
    }
    setShown(false);
    const t = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(t);
  }, [open, ms]);
  return { mounted, shown };
}

/** Two-step destructive button: first click arms it for 3 s, second click confirms. */
export function ConfirmButton({
  label, armedLabel, onConfirm, icon, small, className = "",
}: { label: string; armedLabel: string; onConfirm: () => void; icon?: ReactNode; small?: boolean; className?: string }) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<number>(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className={`btn btn-danger ${small ? "btn-sm" : ""} ${armed ? "armed" : ""} ${className}`}
      onClick={() => {
        if (armed) { clearTimeout(timer.current); setArmed(false); onConfirm(); return; }
        setArmed(true);
        timer.current = window.setTimeout(() => setArmed(false), 3000);
      }}
      onBlur={() => { clearTimeout(timer.current); setArmed(false); }}
    >
      {icon}{armed ? armedLabel : label}
    </button>
  );
}
