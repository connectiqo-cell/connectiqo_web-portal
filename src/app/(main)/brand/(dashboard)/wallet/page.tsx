"use client";

import { ArrowDownToLine, ArrowUpToLine, Receipt, Wallet as WalletIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Toast } from "@/components/Toast";
import { useAuth } from "@/contexts/AuthContext";
import { collabHubApi, type BrandWallet, type BrandWalletTransaction } from "@/lib/api/collabHubApi";
import { openRazorpayCheckout } from "@/lib/utils/razorpayCheckout";

function fmt(n: number) {
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

const TYPE_LABEL: Record<BrandWalletTransaction["type"], string> = {
  topup: "Wallet top-up",
  advance: "Campaign launch (advance)",
  final: "Video unlock (final payment)",
  refund: "Refund",
};

export default function BrandWalletPage() {
  const { user, profile } = useAuth();
  const [wallet, setWallet] = useState<BrandWallet | null>(null);
  const [transactions, setTransactions] = useState<BrandWalletTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [topupAmount, setTopupAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = async (userId: string) => {
    const [w, tx] = await Promise.all([
      collabHubApi.getBrandWallet(userId),
      collabHubApi.getBrandWalletTransactions(userId),
    ]);
    setWallet(w);
    setTransactions(tx);
  };

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        await load(user.id);
      } catch (err) {
        if (!cancelled) setError((err as Error)?.message || "Could not load wallet");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleTopup = async () => {
    if (!user) return;
    const net = parseFloat(topupAmount);
    setError("");
    setSuccess("");
    if (!net || Number.isNaN(net) || net <= 0) {
      setError("Enter a valid amount");
      return;
    }
    setSubmitting(true);
    try {
      const order = await collabHubApi.createWalletTopupOrder({ brandId: user.id, netAmount: net });
      const result = await openRazorpayCheckout({
        keyId: order.keyId,
        amount: order.amount,
        orderId: order.orderId,
        name: "Connectiqo",
        description: "Wallet top-up",
        prefill: { name: profile?.name || undefined, email: profile?.email || user.email || undefined },
      });
      await collabHubApi.verifyWalletTopupPayment({
        razorpayOrderId: result.razorpay_order_id,
        razorpayPaymentId: result.razorpay_payment_id,
        razorpaySignature: result.razorpay_signature,
        brandId: user.id,
        netAmount: order.netAmount,
        platformFee: order.platformFee,
        gstOnFee: order.gstOnFee,
        totalAmount: order.totalAmount,
      });
      setSuccess(`${fmt(net)} added to your wallet.`);
      setTopupAmount("");
      await load(user.id);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== "PAYMENT_CANCELLED") {
        setError((err as Error)?.message || "Top-up failed");
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!user) return null;
  if (loading) return <p className="text-sm text-text-muted">Loading…</p>;

  const previewNet = parseFloat(topupAmount) || 0;

  return (
    <div className="flex flex-col gap-6">
      <div
        className="flex items-center gap-4 rounded-2xl border border-border-light p-6"
        style={{ backgroundImage: "linear-gradient(135deg, var(--color-accent-link)/8, var(--color-accent-secondary)/8)" }}
      >
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-accent-link/15 text-accent-link">
          <WalletIcon size={32} />
        </span>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Wallet Balance</p>
          <p className="text-3xl font-bold text-text-primary">{fmt(wallet?.balance || 0)}</p>
          <p className="text-xs text-text-muted">
            Topped up {fmt(wallet?.total_topped_up || 0)} · Spent {fmt(wallet?.total_spent || 0)}
          </p>
        </div>
      </div>

      {error ? <Toast message={error} variant="error" onDismiss={() => setError("")} /> : null}
      {success ? <Toast message={success} variant="success" onDismiss={() => setSuccess("")} /> : null}

      <div className="flex flex-col gap-3 rounded-2xl border border-border-light bg-surface-panel p-4">
        <h2 className="flex items-center gap-1.5 text-sm font-bold text-text-primary">
          <ArrowUpToLine size={15} className="text-accent-link" />
          Add money
        </h2>
        <p className="text-xs text-text-muted">
          Platform fee and GST are added on top of the amount you enter — only the amount below is credited to your
          wallet.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="number"
            value={topupAmount}
            onChange={(e) => setTopupAmount(e.target.value)}
            placeholder="Amount to add, e.g. 2000"
            disabled={submitting}
            className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none disabled:opacity-50 sm:flex-1"
          />
          <button
            type="button"
            onClick={handleTopup}
            disabled={submitting || !topupAmount}
            className="flex h-10 shrink-0 items-center justify-center rounded-full px-6 text-sm font-semibold text-text-on-accent disabled:opacity-60"
            style={{ backgroundImage: "var(--gradient-button-primary)" }}
          >
            {submitting ? "Processing…" : "Add Money"}
          </button>
        </div>
        {previewNet > 0 ? (
          <p className="text-xs text-text-muted">You&apos;ll be charged {fmt(previewNet)} + platform fee + GST via Razorpay.</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-border-light bg-surface-panel p-4">
        <h2 className="flex items-center gap-1.5 text-sm font-bold text-text-primary">
          <Receipt size={15} className="text-accent-link" />
          Transaction history
        </h2>
        {transactions.length === 0 ? (
          <p className="py-6 text-center text-sm text-text-muted">No transactions yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {transactions.map((tx) => (
              <div key={tx.id} className="flex items-center gap-2.5 border-t border-border-light pt-2.5 first:border-t-0 first:pt-0">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                    tx.wallet_delta >= 0 ? "bg-accent-success/10 text-accent-success" : "bg-accent-secondary/10 text-accent-secondary"
                  }`}
                >
                  {tx.wallet_delta >= 0 ? <ArrowUpToLine size={14} /> : <ArrowDownToLine size={14} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-text-primary">{TYPE_LABEL[tx.type]}</p>
                  <p className="text-[11px] text-text-muted">
                    {new Date(tx.created_at).toLocaleDateString("en-IN", { month: "short", day: "numeric", year: "numeric" })}
                    {" · "}Receipt #{tx.receipt_number}
                  </p>
                </div>
                <span className={`shrink-0 text-xs font-semibold ${tx.wallet_delta >= 0 ? "text-accent-success" : "text-accent-error"}`}>
                  {tx.wallet_delta >= 0 ? "+" : "−"}
                  {fmt(Math.abs(tx.wallet_delta))}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
