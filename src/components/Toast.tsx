"use client";

import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { useEffect, useState } from "react";

/** Floating top-right toast for an error or success message — animates in,
 * auto-dismisses after `duration`, and can be closed manually. Re-triggers
 * its entrance animation whenever `message` changes (even to the same
 * error twice in a row needs the key bump from the caller to be visible). */
export function Toast({
  message,
  variant = "error",
  onDismiss,
  duration = 5000,
}: {
  message: string;
  variant?: "error" | "success";
  onDismiss: () => void;
  duration?: number;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Double rAF: flipping straight to visible on mount can land in the same
    // paint pass as the initial render, so the transition has nothing to
    // interpolate from and just snaps in.
    let showFrame = 0;
    const resetFrame = requestAnimationFrame(() => {
      setVisible(false);
      showFrame = requestAnimationFrame(() => setVisible(true));
    });
    const hideTimer = setTimeout(() => setVisible(false), duration);
    const dismissTimer = setTimeout(onDismiss, duration + 300);
    return () => {
      cancelAnimationFrame(resetFrame);
      cancelAnimationFrame(showFrame);
      clearTimeout(hideTimer);
      clearTimeout(dismissTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message]);

  const isError = variant === "error";
  const Icon = isError ? AlertCircle : CheckCircle2;

  return (
    <div
      role="alert"
      className={`fixed top-4 right-4 z-50 flex w-full max-w-sm items-start gap-2.5 rounded-2xl border bg-surface-panel p-4 shadow-xl transition-all duration-300 ease-out ${
        isError ? "border-accent-error/20" : "border-accent-success/20"
      } ${visible ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0"}`}
    >
      <Icon size={18} className={`mt-0.5 shrink-0 ${isError ? "text-accent-error" : "text-accent-success"}`} />
      <p className="flex-1 text-sm text-text-primary">{message}</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="shrink-0 text-text-muted hover:text-text-primary"
      >
        <X size={16} />
      </button>
    </div>
  );
}
