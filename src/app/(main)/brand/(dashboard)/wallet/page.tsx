"use client";

import { AlertTriangle, ArrowDownToLine, ArrowUpToLine, Receipt, Wallet as WalletIcon } from "lucide-react";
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

/** Everything verifyWalletTopupPayment needs — saved to localStorage the
 * moment Razorpay confirms payment, before the verify call, so a dropped
 * network request or closed tab doesn't strand a charge with no way back.
 * credit_brand_wallet_topup is idempotent on razorpayPaymentId, so retrying
 * this exact payload is always safe. */
type PendingTopup = {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  netAmount: number;
  platformFee: number;
  gstOnFee: number;
  totalAmount: number;
};

const pendingTopupKey = (userId: string) => `connectiqo_pending_wallet_topup_${userId}`;

export default function BrandWalletPage() {
  const { user, profile } = useAuth();
  const [wallet, setWallet] = useState<BrandWallet | null>(null);
  const [transactions, setTransactions] = useState<BrandWalletTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [topupAmount, setTopupAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [pendingTopup, setPendingTopup] = useState<PendingTopup | null>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => {
      const raw = localStorage.getItem(pendingTopupKey(user.id));
      if (!raw) return;
      try {
        setPendingTopup(JSON.parse(raw) as PendingTopup);
      } catch {
        localStorage.removeItem(pendingTopupKey(user.id));
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [user]);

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
      const pending: PendingTopup = {
        razorpayOrderId: result.razorpay_order_id,
        razorpayPaymentId: result.razorpay_payment_id,
        razorpaySignature: result.razorpay_signature,
        netAmount: order.netAmount,
        platformFee: order.platformFee,
        gstOnFee: order.gstOnFee,
        totalAmount: order.totalAmount,
      };
      localStorage.setItem(pendingTopupKey(user.id), JSON.stringify(pending));
      setPendingTopup(pending);

      await collabHubApi.verifyWalletTopupPayment({ ...pending, brandId: user.id });

      localStorage.removeItem(pendingTopupKey(user.id));
      setPendingTopup(null);
      setSuccess(`${fmt(net)} added to your wallet.`);
      setTopupAmount("");
      await load(user.id);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== "PAYMENT_CANCELLED") {
        setError(
          `${(err as Error)?.message || "Top-up failed"} — your payment may have been charged. Use "Retry verification" below once resolved.`
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryVerification = async () => {
    if (!user || !pendingTopup) return;
    setError("");
    setSuccess("");
    setRetrying(true);
    try {
      await collabHubApi.verifyWalletTopupPayment({ ...pendingTopup, brandId: user.id });
      localStorage.removeItem(pendingTopupKey(user.id));
      setPendingTopup(null);
      setSuccess(`${fmt(pendingTopup.netAmount)} added to your wallet.`);
      await load(user.id);
    } catch (err) {
      setError((err as Error)?.message || "Verification failed — payment is still pending.");
    } finally {
      setRetrying(false);
    }
  };

  const handleDiscardPendingTopup = () => {
    if (!user) return;
    localStorage.removeItem(pendingTopupKey(user.id));
    setPendingTopup(null);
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

      {pendingTopup ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-accent-error/30 bg-accent-error/5 p-4">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-accent-error" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-text-primary">Unconfirmed top-up of {fmt(pendingTopup.netAmount)}</p>
              <p className="mt-0.5 text-xs text-text-muted">
                Your payment may have been charged by Razorpay but we couldn&apos;t confirm it with our server. Retry
                verification — this is safe to repeat and won&apos;t double-charge you.
              </p>
              <p className="mt-0.5 text-[11px] text-text-muted">Payment ID: {pendingTopup.razorpayPaymentId}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleRetryVerification}
              disabled={retrying}
              className="rounded-full bg-accent-error px-4 py-1.5 text-xs font-semibold text-text-on-accent disabled:opacity-60"
            >
              {retrying ? "Retrying…" : "Retry verification"}
            </button>
            <button
              type="button"
              onClick={handleDiscardPendingTopup}
              disabled={retrying}
              className="rounded-full border border-border-light px-4 py-1.5 text-xs font-semibold text-text-muted disabled:opacity-60"
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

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
