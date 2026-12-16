"use client";

/** In-app replacement for window.confirm — a centered modal instead of the
 * browser's own top-anchored dialog (which shows the page's URL and reads
 * oddly for a destructive in-app action like deleting a campaign). */
export function ConfirmDialog({
  message,
  confirmLabel = "Confirm",
  danger,
  onConfirm,
  onCancel,
}: {
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-surface-panel p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm text-text-primary">{message}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 rounded-full border border-border-light px-4 text-sm font-semibold text-text-primary hover:bg-surface-chip"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`h-9 rounded-full px-4 text-sm font-semibold text-text-on-accent ${danger ? "bg-accent-error" : ""}`}
            style={!danger ? { backgroundImage: "var(--gradient-button-primary)" } : undefined}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
