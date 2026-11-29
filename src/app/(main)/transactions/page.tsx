"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useAuth } from "@/contexts/AuthContext";
import { paymentApi, type TransactionRow } from "@/lib/api/paymentApi";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/client";
import { openReceipt, receiptNumberFor, type Receipt } from "@/lib/utils/receiptHtml";

interface Profile {
  id: string;
  name: string | null;
}

const PAGE_SIZE = 15;

/**
 * Receipt for one transaction, from the signed-in user's side of it.
 *
 * Payer first, payee second, both named: labelling one slot "me" and the
 * other by role made an earning read as a bill (same fix as the mobile app's
 * buildReceipt).
 */
function receiptFor(
  txn: TransactionRow,
  asLearner: boolean,
  selfName: string,
  otherName: string,
): Receipt {
  const gross = txn.amount_total_paise / 100;
  const fee = txn.platform_fee_paise / 100;
  const earning = txn.mentor_earning_paise / 100;
  const base = {
    number: receiptNumberFor(txn.id),
    date: new Date(txn.created_at).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }),
    status: "Paid",
    reference: [
      ...(txn.razorpay_payment_id
        ? [{ label: "Payment ID", value: txn.razorpay_payment_id }]
        : []),
      ...(txn.razorpay_order_id ? [{ label: "Order ID", value: txn.razorpay_order_id }] : []),
    ],
  };

  if (asLearner) {
    return {
      ...base,
      paidBy: selfName,
      paidTo: otherName,
      lines: [{ label: "1:1 mentoring session", amount: gross }],
      total: gross,
      totalLabel: "Amount paid",
      note: "Payment receipt. Amount is inclusive of applicable taxes.",
    };
  }

  return {
    ...base,
    paidBy: otherName,
    paidTo: selfName,
    lines: [
      { label: "1:1 mentoring session", amount: gross },
      ...(fee > 0 ? [{ label: "Platform fee (incl. taxes)", amount: -fee }] : []),
    ],
    total: earning,
    totalLabel: "Amount received",
    note: "Payment receipt. Platform fee is inclusive of applicable taxes.",
  };
}

export default function TransactionsPage() {
  const router = useRouter();
  const { user, profile, loading: authLoading } = useAuth();
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    if (!authLoading && !user) router.replace(ROUTES.login);
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const rows = await paymentApi.getTransactions(user.id);
        if (cancelled) return;
        setTransactions(rows);

        const otherIds = [
          ...new Set(
            rows.map((t) => (t.learner_id === user.id ? t.mentor_id : t.learner_id)),
          ),
        ];
        if (otherIds.length) {
          const supabase = createClient();
          const { data } = await supabase.from("profiles").select("id, name").in("id", otherIds);
          if (!cancelled && data) {
            setProfiles(Object.fromEntries(data.map((p) => [p.id, p as Profile])));
          }
        }
      } catch (err) {
        if (!cancelled) setError((err as Error)?.message || "Could not load transactions");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (!user) return null;

  const selfName = profile?.name || "Connectiqo user";

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-12">
      <div>
        <h1 className="text-2xl font-bold text-text-primary">Transaction History</h1>
        {transactions.length > 0 ? (
          <p className="mt-1 text-sm text-text-muted">Select a transaction for its receipt.</p>
        ) : null}
      </div>

      {error ? <p className="text-sm text-accent-error">{error}</p> : null}

      {loading ? (
        <p className="py-8 text-center text-sm text-text-muted">Loading…</p>
      ) : transactions.length === 0 ? (
        <p className="py-8 text-center text-sm text-text-muted">No transactions yet.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {transactions.slice(0, visibleCount).map((txn) => {
            const asLearner = txn.learner_id === user.id;
            const otherId = asLearner ? txn.mentor_id : txn.learner_id;
            const otherName = profiles[otherId]?.name || "Creator";
            const amount = asLearner
              ? txn.amount_total_paise / 100
              : txn.mentor_earning_paise / 100;

            return (
              <button
                key={txn.id}
                type="button"
                onClick={() => openReceipt(receiptFor(txn, asLearner, selfName, otherName))}
                title="Open receipt"
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-border-light bg-surface-panel px-4 py-3.5 text-left transition hover:border-accent-link/60 hover:bg-surface-chip"
              >
                <span className="block">
                  <span className="block text-sm font-semibold text-text-primary">
                    {asLearner ? `Session with ${otherName}` : `Payment from ${otherName}`}
                  </span>
                  <span className="block text-xs text-text-muted">
                    {new Date(txn.created_at).toLocaleDateString("en-IN", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span
                    className={`text-sm font-semibold ${asLearner ? "text-text-primary" : "text-accent-success"}`}
                  >
                    {asLearner ? "−" : "+"}₹{amount.toFixed(0)}
                  </span>
                  <span aria-hidden className="text-text-muted">
                    ›
                  </span>
                </span>
              </button>
            );
          })}
          {visibleCount < transactions.length ? (
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              className="mt-2 rounded-xl border border-border-light py-2.5 text-sm font-semibold text-accent-link hover:bg-surface-chip"
            >
              Load more
            </button>
          ) : null}
        </div>
      )}
    </main>
  );
}
