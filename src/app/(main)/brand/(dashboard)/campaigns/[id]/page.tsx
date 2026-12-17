"use client";

import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Lock,
  MapPin,
  Pencil,
  ShieldCheck,
  Tag,
  Target,
  Trash2,
  User,
  Users,
  Video,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useId, useRef, useState } from "react";

import { fillAgreementPlaceholders, usageAgreementPoints } from "@/components/collabhub/campaignDisplay";
import { SubmissionVideoPlayer } from "@/components/collabhub/SubmissionVideoPlayer";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Toast } from "@/components/Toast";
import OptimizedImage from "@/components/OptimizedImage";
import { useAuth } from "@/contexts/AuthContext";
import {
  collabHubApi,
  type Campaign,
  type CampaignApplication,
  type CampaignSubmission,
  type CampaignUnlock,
  type CreatorProfile,
} from "@/lib/api/collabHubApi";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/client";

function formatFollowerCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}K`;
  return String(count);
}

function formatDeadline(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

// Everything the brand filled in on the campaign form that isn't already
// shown as a stat tile — without this, the only way to see what you'd
// entered (objectives, category, eligibility, deadlines, etc.) was to open
// Edit and read the form fields back.
function DetailRow({ icon: Icon, label, value }: { icon: typeof Tag; label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border-light bg-surface-sheet p-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-link/10 text-accent-link">
        <Icon size={14} />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">{label}</span>
        <span className="text-sm leading-snug text-text-secondary">{value}</span>
      </div>
    </div>
  );
}

const APPLICANTS_PAGE_SIZE = 10;

type TabKey = "new" | "needsReview" | "videos" | "all";

const APPLICATION_STATUS_STYLES: Record<CampaignApplication["status"], string> = {
  pending: "bg-surface-chip text-text-muted",
  shortlisted: "bg-accent-link/10 text-accent-link",
  accepted: "bg-accent-success/10 text-accent-success",
  rejected: "bg-accent-error/10 text-accent-error",
};

const SUBMISSION_STATUS_META: Record<CampaignSubmission["status"], { icon: typeof Clock; label: string; className: string }> = {
  processing: { icon: Loader2, label: "Processing", className: "bg-surface-chip text-text-muted" },
  submitted: { icon: Clock, label: "Awaiting your review", className: "bg-accent-link/10 text-accent-link" },
  revision_requested: { icon: Clock, label: "Revision requested", className: "bg-accent-primary/10 text-accent-primary" },
  approved: { icon: CheckCircle2, label: "Approved", className: "bg-accent-success/10 text-accent-success" },
  rejected: { icon: XCircle, label: "Rejected", className: "bg-accent-error/10 text-accent-error" },
};

function StatTile({ label, value, accent }: { label: string; value: string | number; accent?: string }) {
  return (
    <div className="flex flex-col items-center gap-0.5 rounded-xl border border-border-light bg-surface-panel py-3">
      <span className={`text-lg font-bold ${accent || "text-text-primary"}`}>{value}</span>
      <span className="text-[11px] text-text-muted">{label}</span>
    </div>
  );
}

function ApplicantCard({
  app,
  submission,
  unlock,
  budgetPerWinner,
  hasAdvancePaid,
  brandName,
  campaignTitle,
  agreementTemplate,
  creatorProfile,
  busyId,
  feedbackDrafts,
  setFeedbackDrafts,
  handleDecision,
  handleSubmissionDecision,
  handleUnlockPayment,
  handleDownloadClean,
  onError,
}: {
  app: CampaignApplication;
  submission?: CampaignSubmission;
  unlock?: CampaignUnlock;
  budgetPerWinner: number;
  /** Whether this campaign's 50% launch advance was ever paid — campaigns
   * from before the wallet system existed never paid one, so they owe the
   * full amount at unlock instead of just the remaining half. */
  hasAdvancePaid: boolean;
  brandName: string;
  campaignTitle: string;
  agreementTemplate: string[] | null;
  creatorProfile?: CreatorProfile;
  busyId: string | null;
  feedbackDrafts: Record<string, string>;
  setFeedbackDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  handleDecision: (applicationId: string, status: CampaignApplication["status"]) => void;
  handleSubmissionDecision: (submissionId: string, status: "revision_requested" | "approved" | "rejected") => void;
  handleUnlockPayment: (applicationId: string) => void;
  handleDownloadClean: (applicationId: string) => void;
  onError: (message: string) => void;
}) {
  const [showAgreement, setShowAgreement] = useState(false);
  const agreementPoints = agreementTemplate
    ? fillAgreementPlaceholders(agreementTemplate, brandName)
    : usageAgreementPoints(brandName);

  const handleDownloadReceipt = () => {
    if (!unlock) return;
    try {
      downloadReceipt();
    } catch (err) {
      onError((err as Error)?.message || "Could not generate the receipt");
    }
  };

  const downloadReceipt = () => {
    if (!unlock) return;
    const creatorName = app.creator?.name || "the creator";
    const receiptNo = `CIQ-OWN-${String(unlock.receipt_number).padStart(6, "0")}`;
    const fmtDate = (iso: string) =>
      new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
    const unlockDate = fmtDate(unlock.unlocked_at);
    const agreementDate = submission?.agreement_accepted_at ? fmtDate(submission.agreement_accepted_at) : "an unknown date";
    const submissionUrl = `${window.location.origin}${ROUTES.brandCampaign(app.campaign_id)}#app-${app.id}`;
    // Wallet-paid unlocks (pay_campaign_final) have no razorpay_payment_id —
    // only unlocks paid through the old per-unlock Razorpay checkout do.
    const esc = (s: string | null | undefined) =>
      (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const paymentRow = unlock.razorpay_payment_id
      ? `<tr><td>Transaction ID (Razorpay)</td><td>${esc(unlock.razorpay_payment_id)}</td></tr>`
      : `<tr><td>Payment method</td><td>Wallet balance</td></tr>`;

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Ownership Transfer Receipt — ${esc(receiptNo)}</title>
<style>
  body { font-family: -apple-system, Segoe UI, Roboto, Arial, sans-serif; color: #1a1a1a; max-width: 720px; margin: 0 auto; padding: 48px 32px; }
  .brand { font-size: 22px; font-weight: 800; letter-spacing: -0.02em; }
  header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1a1a1a; padding-bottom: 20px; margin-bottom: 24px; }
  header h1 { font-size: 16px; margin: 0 0 6px; text-align: right; }
  header p { margin: 2px 0; font-size: 13px; color: #555; text-align: right; }
  .parties { display: flex; gap: 32px; margin-bottom: 24px; }
  .parties div { flex: 1; }
  .parties span { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #888; margin-bottom: 4px; }
  .parties strong { font-size: 15px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 28px; }
  table td { padding: 8px 0; font-size: 14px; border-bottom: 1px solid #eee; }
  table td:first-child { color: #666; }
  table td:last-child { text-align: right; font-weight: 600; }
  table tr.total td { border-top: 2px solid #1a1a1a; border-bottom: none; font-size: 16px; padding-top: 12px; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; color: #555; margin: 0 0 12px; }
  ol { padding-left: 18px; font-size: 12.5px; line-height: 1.6; color: #333; }
  ol li { margin-bottom: 8px; text-align: justify; }
  footer { margin-top: 32px; padding-top: 16px; border-top: 1px solid #eee; font-size: 11px; color: #888; line-height: 1.6; }
  .print-btn { position: fixed; top: 20px; right: 20px; background: #7c3aed; color: #fff; border: none; border-radius: 999px; padding: 10px 20px; font-size: 13px; font-weight: 600; cursor: pointer; }
  @media print { .print-btn { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  <header>
    <div class="brand">Connectiqo</div>
    <div>
      <h1>Ownership Transfer Receipt</h1>
      <p>No. ${esc(receiptNo)}</p>
      <p>Date: ${unlockDate}</p>
    </div>
  </header>
  <div class="parties">
    <div><span>Brand</span><strong>${esc(brandName)}</strong></div>
    <div><span>Creator</span><strong>${esc(creatorName)}</strong></div>
  </div>
  <h2>Transaction Details</h2>
  <table>
    <tr><td>Campaign</td><td>${esc(campaignTitle)}</td></tr>
    <tr><td>Amount to creator</td><td>₹${budgetPerWinner}</td></tr>
    <tr><td>Platform fee (incl. GST)</td><td>₹${unlock.amount_paid - budgetPerWinner}</td></tr>
    <tr class="total"><td>Total paid</td><td>₹${unlock.amount_paid}</td></tr>
    ${paymentRow}
    <tr><td>Submission reference</td><td>${esc(app.id)}</td></tr>
    <tr><td>Creator agreed to usage terms</td><td>${agreementDate}</td></tr>
    <tr><td>Ownership transferred</td><td>${unlockDate}</td></tr>
  </table>
  <p style="margin: -16px 0 24px;"><a href="${esc(submissionUrl)}" target="_blank" rel="noopener noreferrer" style="font-size: 13px; color: #7c3aed; font-weight: 600;">View this submission in Connectiqo →</a></p>
  <h2>Full Terms</h2>
  <ol>
    ${agreementPoints.map((point) => `<li>${esc(point)}</li>`).join("\n    ")}
  </ol>
  <footer>
    This is an informational record generated from Connectiqo's records at the time of transfer, not a notarized legal certificate. For any dispute or verification, reference receipt number ${esc(receiptNo)} and the submission reference above.
  </footer>
</body>
</html>`;

    // A blob: URL is a direct file download, not a popup — avoids the
    // browser blocking window.open("", "_blank") as an unexpected popup.
    const blob = new Blob([html], { type: "text/html" });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = `connectiqo-receipt-${receiptNo}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Revoking immediately can race ahead of the download actually starting
    // in some browsers (notably Safari) — give it a moment first.
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  };

  return (
    <div id={`app-${app.id}`} className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-panel p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-chip ring-2 ring-surface-panel">
          {app.creator?.avatar_url ? (
            <OptimizedImage
              src={app.creator.avatar_url}
              alt={app.creator.name || "Creator"}
              width={40}
              height={40}
              className="h-full w-full object-cover"
            />
          ) : (
            <User size={16} className="text-text-muted" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-text-primary">{app.creator?.name || "Creator"}</p>
          <p className="text-xs text-text-muted">Applied {new Date(app.applied_at).toLocaleDateString()}</p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${APPLICATION_STATUS_STYLES[app.status]}`}>
          {app.status}
        </span>
      </div>

      <Link
        href={ROUTES.mentorProfile(app.creator_id)}
        className="flex w-fit items-center gap-1.5 rounded-full border border-accent-link/25 bg-accent-link/5 px-3 py-1.5 text-xs font-semibold text-accent-link hover:bg-accent-link/10"
      >
        View full profile, videos & book a call
        <ExternalLink size={12} />
      </Link>
      {creatorProfile &&
      (creatorProfile.location ||
        creatorProfile.bio ||
        creatorProfile.portfolio_links?.length ||
        (creatorProfile.social_links && Object.keys(creatorProfile.social_links).length)) ? (
        <div className="flex flex-col gap-2 rounded-lg bg-surface-sheet p-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
            {creatorProfile.location ? (
              <span className="flex items-center gap-1">
                <MapPin size={12} />
                {creatorProfile.location}
              </span>
            ) : null}
          </div>
          {creatorProfile.bio ? <p className="text-xs text-text-secondary">{creatorProfile.bio}</p> : null}
          {(creatorProfile.portfolio_links?.length || 0) > 0 ||
          (creatorProfile.social_links && Object.keys(creatorProfile.social_links).length > 0) ? (
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(creatorProfile.social_links || {}).map(([platform, url]) =>
                url ? (
                  <a
                    key={platform}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 rounded-full border border-border-light px-2.5 py-1 text-[11px] font-medium capitalize text-accent-link hover:bg-surface-chip"
                  >
                    {platform}
                    <ExternalLink size={9} />
                  </a>
                ) : null,
              )}
              {(creatorProfile.portfolio_links || []).map((link, i) => (
                <a
                  key={`${link}-${i}`}
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 rounded-full border border-border-light px-2.5 py-1 text-[11px] font-medium text-accent-link hover:bg-surface-chip"
                >
                  Portfolio
                  <ExternalLink size={9} />
                </a>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-1 rounded-lg border border-border-light bg-surface-sheet p-3">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Pitch</span>
        <p className="text-sm leading-relaxed text-text-secondary">{app.pitch}</p>
      </div>

      {app.status === "shortlisted" || app.status === "accepted" ? (
        !submission ? (
          <div className="flex items-center gap-2 rounded-lg border border-dashed border-border-light px-3 py-2.5">
            <Clock size={13} className="shrink-0 text-text-muted" />
            <p className="text-xs text-text-muted">Shortlisted — waiting for the creator to submit a video.</p>
          </div>
        ) : (
          (() => {
            const meta = SUBMISSION_STATUS_META[submission.status];
            const StatusIcon = meta.icon;
            return (
              <div className="flex flex-col gap-2.5 rounded-lg border border-border-light bg-surface-sheet p-3">
                <span className={`flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${meta.className}`}>
                  <StatusIcon size={12} className={submission.status === "processing" ? "animate-spin" : ""} />
                  {meta.label}
                </span>
                {/* Video fixed-width on the left, status/agreement/payment
                  * content filling the rest on the right — stacked on
                  * narrow screens, side by side from sm up. */}
                <div className="flex flex-col gap-3 sm:flex-row">
                {submission.watermarked_video_url && submission.status !== "processing" ? (
                  <div className="sm:w-64 sm:shrink-0">
                    <SubmissionVideoPlayer src={submission.watermarked_video_url} />
                  </div>
                ) : null}
                <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                {submission.agreement_accepted_at ? (
                  <div className="flex flex-col gap-2 rounded-xl border border-accent-success/20 bg-accent-success/5 p-3">
                    <div className="flex items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-success/15 text-accent-success">
                        <CheckCircle2 size={16} />
                      </span>
                      <p className="min-w-0 flex-1 text-sm text-text-primary">
                        <span className="font-bold text-accent-success">Approved</span>
                        <span className="text-text-secondary">
                          {" "}
                          Usage agreement accepted{" "}
                          {new Date(submission.agreement_accepted_at).toLocaleDateString("en-IN", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                          .
                        </span>
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowAgreement((v) => !v)}
                        className="shrink-0 text-sm font-semibold text-accent-link hover:underline"
                      >
                        {showAgreement ? "Hide" : "View"}
                      </button>
                    </div>
                    {showAgreement ? (
                      <ul className="flex max-h-56 flex-col gap-2 overflow-y-auto rounded-lg border border-border-light bg-surface-panel p-2.5 text-[11px] leading-relaxed text-text-secondary">
                        {agreementPoints.map((point, i) => (
                          <li key={i} className="flex gap-1.5">
                            <span className="shrink-0 text-text-muted">{i + 1}.</span>
                            <span className="text-justify">{point}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
                {submission.status === "submitted" ? (
                  <div className="flex flex-col gap-2">
                    <textarea
                      value={feedbackDrafts[submission.id] || ""}
                      onChange={(e) => setFeedbackDrafts((prev) => ({ ...prev, [submission.id]: e.target.value }))}
                      rows={2}
                      placeholder="Feedback (shown to the creator, e.g. if requesting a revision)"
                      className="rounded-lg border border-border-light bg-surface-panel px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleSubmissionDecision(submission.id, "approved")}
                        disabled={busyId === submission.id}
                        className="h-9 rounded-full bg-accent-success/10 px-4 text-xs font-semibold text-accent-success disabled:opacity-60"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSubmissionDecision(submission.id, "revision_requested")}
                        disabled={busyId === submission.id}
                        className="h-9 rounded-full border border-border-light px-4 text-xs font-semibold text-text-primary disabled:opacity-60"
                      >
                        Request Revision
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSubmissionDecision(submission.id, "rejected")}
                        disabled={busyId === submission.id}
                        className="h-9 rounded-full bg-accent-error/10 px-4 text-xs font-semibold text-accent-error disabled:opacity-60"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ) : submission.status === "approved" ? (
                  unlock ? (
                    <div className="flex flex-col gap-4 rounded-2xl border border-border-light bg-surface-panel p-4">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-success/15 text-accent-success">
                          <CheckCircle2 size={20} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-base font-bold text-accent-success">You own this video</p>
                          <p className="text-sm text-text-secondary">
                            ₹{unlock.amount_paid} paid — ₹{budgetPerWinner} credited to the creator&apos;s wallet.
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2.5">
                        <button
                          type="button"
                          onClick={handleDownloadReceipt}
                          className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-border-light px-5 text-sm font-semibold text-text-primary hover:bg-surface-chip"
                        >
                          <FileText size={15} />
                          Receipt
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadClean(app.id)}
                          disabled={busyId === app.id}
                          className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-5 text-sm font-semibold text-text-on-accent disabled:opacity-60"
                          style={{ backgroundImage: "var(--gradient-button-primary)" }}
                        >
                          <Download size={15} />
                          {busyId === app.id ? "Loading…" : "Download"}
                        </button>
                      </div>
                    </div>
                  ) : (() => {
                      const payNow = Math.round(hasAdvancePaid ? budgetPerWinner * 0.5 : budgetPerWinner);
                      return (
                        <div className="flex items-center gap-3 rounded-xl border border-dashed border-accent-link/30 bg-accent-link/5 p-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-link/10 text-accent-link">
                            <Lock size={15} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-text-primary">Buy full ownership of this video</p>
                            <p className="text-xs text-text-muted">
                              {hasAdvancePaid
                                ? `₹${payNow} remaining balance, from your wallet (the other 50% was paid as the campaign's launch advance)`
                                : `₹${payNow} to creator, from your wallet`}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleUnlockPayment(app.id)}
                            disabled={busyId === app.id}
                            className="flex h-9 shrink-0 items-center justify-center rounded-full px-4 text-xs font-semibold text-text-on-accent disabled:opacity-60"
                            style={{ backgroundImage: "var(--gradient-button-primary)" }}
                          >
                            {busyId === app.id ? "Processing…" : `Pay ₹${payNow}`}
                          </button>
                        </div>
                      );
                    })()
                ) : submission.feedback ? (
                  <p className="text-xs text-text-muted">Your feedback: &ldquo;{submission.feedback}&rdquo;</p>
                ) : null}
                </div>
                </div>
              </div>
            );
          })()
        )
      ) : null}

      {app.status === "pending" ? (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => handleDecision(app.id, "shortlisted")}
            disabled={busyId === app.id}
            className="h-9 rounded-full bg-accent-success/10 px-4 text-xs font-semibold text-accent-success disabled:opacity-60"
          >
            Shortlist
          </button>
          <button
            type="button"
            onClick={() => handleDecision(app.id, "rejected")}
            disabled={busyId === app.id}
            className="h-9 rounded-full bg-accent-error/10 px-4 text-xs font-semibold text-accent-error disabled:opacity-60"
          >
            Reject
          </button>
        </div>
      ) : null}
    </div>
  );
}

function BrandCampaignDetailPageInner() {
  const params = useParams<{ id: string }>();
  const campaignId = params.id;
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const [deleting, setDeleting] = useState(false);

  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [applications, setApplications] = useState<CampaignApplication[]>([]);
  const [submissions, setSubmissions] = useState<Record<string, CampaignSubmission>>({});
  const [unlocks, setUnlocks] = useState<Record<string, CampaignUnlock>>({});
  const [creatorProfiles, setCreatorProfiles] = useState<Record<string, CreatorProfile>>({});
  const [agreementTemplate, setAgreementTemplate] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<{
    message: string;
    confirmLabel?: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>({});
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>("new");
  const [visibleCount, setVisibleCount] = useState(APPLICANTS_PAGE_SIZE);
  const [walletBalance, setWalletBalance] = useState(0);
  const [launching, setLaunching] = useState(false);
  const [hasAdvancePaid, setHasAdvancePaid] = useState(false);

  const load = async () => {
    try {
      const [c, apps, subs, unlockRows, wallet, advancePaid] = await Promise.all([
        collabHubApi.getCampaign(campaignId),
        collabHubApi.getApplicationsForCampaign(campaignId),
        collabHubApi.getSubmissionsForCampaign(campaignId),
        collabHubApi.getUnlocksForCampaign(campaignId),
        user ? collabHubApi.getBrandWallet(user.id).catch(() => null) : Promise.resolve(null),
        collabHubApi.hasCampaignAdvance(campaignId).catch(() => false),
      ]);
      setCampaign(c);
      setApplications(apps);
      setSubmissions(subs);
      setUnlocks(unlockRows);
      setWalletBalance(wallet?.balance || 0);
      setHasAdvancePaid(advancePaid);
      const creatorIds = [...new Set(apps.map((a) => a.creator_id))];
      setCreatorProfiles(await collabHubApi.getCreatorProfiles(creatorIds));
    } catch (err) {
      setError((err as Error)?.message || "Could not load campaign");
    } finally {
      setLoading(false);
    }
  };

  // Shared source for the agreement wording (legal_agreements table) — falls
  // back to the hardcoded copy in ApplicantCard if the fetch fails.
  useEffect(() => {
    collabHubApi.getVideoUsageAgreement().then(setAgreementTemplate);
  }, []);

  useEffect(() => {
    if (!campaignId) return;
    // Deferred by a microtask so load()'s setState calls aren't synchronous
    // within the effect's own call stack (react-hooks/set-state-in-effect).
    queueMicrotask(() => {
      void load();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

  // A receipt's "View this submission" link points at #app-<id>, but the
  // applicant cards don't exist in the DOM until this fetch finishes — the
  // browser's native on-load hash scroll has already fired (and found
  // nothing) by then, so it has to be done manually once loading flips off.
  useEffect(() => {
    if (loading) return;
    const hash = window.location.hash.slice(1);
    if (!hash) return;
    const el = document.getElementById(hash);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [loading]);

  // Keeps the applicant list's own ids current for the submissions realtime
  // filter below without re-subscribing every time applications changes.
  const applicationIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    applicationIdsRef.current = new Set(applications.map((a) => a.id));
  }, [applications]);

  // Live updates so the brand doesn't have to manually refresh to see a new
  // application land, or a submission move from "processing" to "submitted"
  // once watermarking finishes — same channel-per-instance pattern used by
  // the sidebar's unread-messages badge (see DashboardSidebar.tsx).
  const instanceId = useId();
  useEffect(() => {
    if (!campaignId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`brand-campaign-${campaignId}-${instanceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "campaign_applications", filter: `campaign_id=eq.${campaignId}` },
        () => void load(),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "campaign_submissions" }, (payload) => {
        const row = (payload.new ?? payload.old) as { application_id?: string } | null;
        if (row?.application_id && applicationIdsRef.current.has(row.application_id)) void load();
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "campaign_unlocks", filter: `campaign_id=eq.${campaignId}` },
        () => void load(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, instanceId]);

  const handleDecision = async (applicationId: string, status: CampaignApplication["status"]) => {
    const run = async () => {
      setBusyId(applicationId);
      setError("");
      try {
        await collabHubApi.setApplicationStatus({ applicationId, status });
        await load();
      } catch (err) {
        setError((err as Error)?.message || "Could not update application");
      } finally {
        setBusyId(null);
      }
    };
    if (status === "rejected") {
      setConfirm({
        message: "Reject this applicant? They'll be notified and won't be able to submit a video.",
        confirmLabel: "Reject",
        danger: true,
        onConfirm: run,
      });
      return;
    }
    await run();
  };

  const handleSubmissionDecision = async (
    submissionId: string,
    status: "revision_requested" | "approved" | "rejected",
  ) => {
    const run = async () => {
      setBusyId(submissionId);
      setError("");
      try {
        await collabHubApi.setSubmissionStatus({ submissionId, status, feedback: feedbackDrafts[submissionId] });
        await load();
      } catch (err) {
        setError((err as Error)?.message || "Could not update submission");
      } finally {
        setBusyId(null);
      }
    };
    if (status === "rejected") {
      setConfirm({
        message: "Reject this submission? The creator will see this as final — they won't be asked to revise it.",
        confirmLabel: "Reject",
        danger: true,
        onConfirm: run,
      });
      return;
    }
    await run();
  };

  // Pays the remaining 50% for this winner out of the wallet — only
  // reachable once the submission is 'approved' (server re-verifies this
  // too). The other 50% was already paid collectively as the campaign's
  // launch advance, so this is a plain wallet deduction, not a fresh
  // Razorpay charge.
  const handleUnlockPayment = async (applicationId: string) => {
    if (!user) return;
    setBusyId(applicationId);
    setError("");
    try {
      await collabHubApi.payCampaignFinalFromWallet({ applicationId, brandId: user.id });
      await load();
    } catch (err) {
      const msg = (err as Error)?.message || "";
      setError(
        msg.includes("insufficient_balance")
          ? "Your wallet balance is too low to unlock this video — top up your wallet first."
          : msg || "Could not unlock the video",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadClean = async (applicationId: string) => {
    setBusyId(applicationId);
    setError("");
    try {
      const url = await collabHubApi.getCleanVideoUrl(applicationId);
      // The signed URL already carries a Content-Disposition: attachment
      // header (see clean-video-url/route.ts's `download` option), so a
      // plain anchor click downloads the file directly — no new tab, no
      // navigating away from the page.
      const link = document.createElement("a");
      link.href = url;
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      setError((err as Error)?.message || "Could not get the download link");
    } finally {
      setBusyId(null);
    }
  };

  const handlePublish = async () => {
    if (!campaign) return;
    try {
      await collabHubApi.setCampaignStatus({ campaignId: campaign.id, status: "published" });
      void load();
    } catch (err) {
      setError((err as Error)?.message || "Could not publish campaign");
    }
  };

  // Launching is free — no wallet deduction — but is gated on the wallet
  // having enough balance to cover every winner in full, checked
  // server-side by launch_campaign_free. Each winner's full payout is
  // still charged individually out of the wallet at their own unlock.
  const handleLaunch = async () => {
    if (!campaign || !user) return;
    setLaunching(true);
    setError("");
    try {
      await collabHubApi.launchCampaign({ campaignId: campaign.id, brandId: user.id });
      void load();
    } catch (err) {
      const msg = (err as Error)?.message || "";
      setError(
        msg.includes("insufficient_balance")
          ? "Your wallet balance is too low to launch this campaign — top up your wallet first."
          : msg || "Could not launch campaign",
      );
    } finally {
      setLaunching(false);
    }
  };

  // The New Campaign form tries to launch immediately after creating a
  // draft, but if that launch fails (e.g. insufficient balance) it can't
  // show why — it's already navigating away. Retrying it here, once, the
  // moment this page loads surfaces that same error as a toast instead of
  // silently leaving the brand on a draft with no explanation.
  useEffect(() => {
    if (!campaign || campaign.status !== "draft") return;
    if (searchParams.get("autoLaunch") !== "1") return;
    router.replace(ROUTES.brandCampaign(campaign.id));
    const timer = setTimeout(() => void handleLaunch(), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign, searchParams]);

  const handleClose = async () => {
    if (!campaign) return;
    setConfirm({
      message: "Close this campaign? It will stop accepting new applications and disappear from Collab Hub.",
      confirmLabel: "Close",
      danger: true,
      onConfirm: async () => {
        try {
          await collabHubApi.setCampaignStatus({ campaignId: campaign.id, status: "closed" });
          void load();
        } catch (err) {
          setError((err as Error)?.message || "Could not close campaign");
        }
      },
    });
  };

  // Only offered for campaigns with zero applications — campaigns cascade-
  // delete their applications, submissions and unlocks, so this is safe only
  // when there's no history to lose. A campaign with applicants should be
  // closed instead (see handleClose).
  const handleDelete = async () => {
    if (!campaign) return;
    setConfirm({
      message: `Permanently delete "${campaign.title}"? This can't be undone.`,
      confirmLabel: "Delete",
      danger: true,
      onConfirm: async () => {
        setDeleting(true);
        setError("");
        try {
          await collabHubApi.deleteCampaign(campaign.id);
          router.push(ROUTES.brandCampaigns);
        } catch (err) {
          setError((err as Error)?.message || "Could not delete campaign");
          setDeleting(false);
        }
      },
    });
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <div className="h-32 animate-pulse rounded-2xl bg-surface-chip" />
        <div className="h-20 animate-pulse rounded-xl bg-surface-chip" />
      </div>
    );
  }
  if (!campaign) return <p className="text-sm text-accent-error">Campaign not found.</p>;
  if (campaign.brand_id !== user?.id) return <p className="text-sm text-accent-error">Not authorized.</p>;

  const newApplicants = applications.filter((a) => a.status === "pending");
  // A submission sitting in "submitted" is the one state that's actually
  // waiting on a decision from the brand right now — processing/revision/
  // approved/rejected all have nothing left for the brand to do (or have
  // already been decided), so they belong in the broader Videos tab, not here.
  const needsReviewSubmissions = applications.filter((a) => submissions[a.id]?.status === "submitted");
  // Everyone with a video attached at all, regardless of status — this is
  // what "shortlisted but hasn't submitted yet" never qualifies for, so the
  // brand doesn't have to scroll past applicants there's nothing to watch yet.
  const videoSubmissions = applications.filter((a) => submissions[a.id]);
  const shortlistedCount = applications.filter((a) => a.status === "shortlisted" || a.status === "accepted").length;

  const TABS: { key: TabKey; label: string; list: CampaignApplication[] }[] = [
    { key: "new", label: "New Applicants", list: newApplicants },
    { key: "needsReview", label: "Needs Review", list: needsReviewSubmissions },
    { key: "videos", label: "Videos", list: videoSubmissions },
    { key: "all", label: "All", list: applications },
  ];
  const activeList = TABS.find((t) => t.key === activeTab)?.list ?? [];

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={ROUTES.brandCampaigns}
        className="flex w-fit items-center gap-1.5 text-sm font-medium text-text-secondary hover:text-text-primary"
      >
        <ArrowLeft size={16} />
        Back to Campaigns
      </Link>

      {error ? <Toast message={error} variant="error" onDismiss={() => setError("")} /> : null}
      {confirm ? (
        <ConfirmDialog
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          danger={confirm.danger}
          onConfirm={() => {
            const run = confirm.onConfirm;
            setConfirm(null);
            void run();
          }}
          onCancel={() => setConfirm(null)}
        />
      ) : null}

      <div className="flex flex-col gap-4 rounded-2xl border border-border-light bg-surface-panel p-5">
        {campaign.cover_image_url ? (
          <div
            className="-m-5 mb-0 h-40 w-[calc(100%+2.5rem)] rounded-t-2xl bg-surface-chip bg-cover bg-center sm:h-48"
            style={{ backgroundImage: `url(${campaign.cover_image_url})` }}
            role="img"
            aria-label={campaign.title}
          />
        ) : null}
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold text-text-primary">{campaign.title}</h2>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href={ROUTES.brandCampaignEdit(campaign.id)}
              aria-label="Edit campaign"
              title="Edit campaign"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-border-light text-text-secondary hover:bg-surface-chip hover:text-text-primary"
            >
              <Pencil size={14} />
            </Link>
            {applications.length === 0 ? (
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                aria-label="Delete campaign"
                title="Delete campaign"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-border-light text-accent-error hover:bg-accent-error/10 disabled:opacity-60"
              >
                <Trash2 size={14} />
              </button>
            ) : null}
            {campaign.status === "draft" ? (
              <button
                type="button"
                onClick={handleLaunch}
                disabled={launching}
                className="h-9 rounded-full px-4 text-xs font-semibold text-text-on-accent disabled:opacity-60"
                style={{ backgroundImage: "var(--gradient-button-primary)" }}
              >
                {launching ? "Launching…" : "Launch Campaign"}
              </button>
            ) : campaign.status === "published" ? (
              <>
                <span className="rounded-full bg-accent-success/10 px-2.5 py-1 text-xs font-semibold capitalize text-accent-success">
                  {campaign.status}
                </span>
                <button
                  type="button"
                  onClick={handleClose}
                  className="h-9 rounded-full border border-border-light px-4 text-xs font-semibold text-text-secondary hover:bg-surface-chip"
                >
                  Close Campaign
                </button>
              </>
            ) : campaign.status === "closed" ? (
              <>
                <span className="rounded-full bg-surface-chip px-2.5 py-1 text-xs font-semibold capitalize text-text-muted">
                  {campaign.status}
                </span>
                <button
                  type="button"
                  onClick={handlePublish}
                  className="h-9 rounded-full px-4 text-xs font-semibold text-text-on-accent"
                  style={{ backgroundImage: "var(--gradient-button-primary)" }}
                >
                  Relaunch Campaign
                </button>
              </>
            ) : (
              <span className="rounded-full bg-surface-chip px-2.5 py-1 text-xs font-semibold capitalize text-text-muted">
                {campaign.status}
              </span>
            )}
          </div>
        </div>
        {campaign.status === "draft" ? (
          <div className="flex flex-col gap-1 rounded-xl border border-border-light bg-surface-sheet p-3 text-xs">
            <p className="text-text-secondary">
              Launching is free — nothing is charged now. But your wallet needs at least{" "}
              <span className="font-semibold text-text-primary">
                ₹{Math.round((campaign.budget_per_winner || 0) * (campaign.winner_count || 1))}
              </span>{" "}
              (balance: ₹{walletBalance.toLocaleString("en-IN")}) to cover every winner before you can launch.
              You&apos;re charged per winner, from your wallet, only once you approve their video.
            </p>
            {walletBalance < (campaign.budget_per_winner || 0) * (campaign.winner_count || 1) ? (
              <Link href={ROUTES.brandWallet} className="font-semibold text-accent-link">
                Top up your wallet →
              </Link>
            ) : null}
          </div>
        ) : null}
        <p className="text-sm text-text-secondary">{campaign.description}</p>

        <div className="grid grid-cols-4 gap-2.5">
          <StatTile label="Per Winner" value={`₹${campaign.budget_per_winner}`} />
          <StatTile label="Winners Needed" value={campaign.winner_count} />
          <StatTile label="Applicants" value={applications.length} accent="text-accent-link" />
          <StatTile label="Shortlisted" value={shortlistedCount} accent="text-accent-success" />
        </div>

        <button
          type="button"
          onClick={() => setDetailsExpanded((v) => !v)}
          className="flex items-center gap-1.5 border-t border-border-light pt-4 text-xs font-semibold text-accent-link"
        >
          <ChevronDown size={14} className={`transition-transform ${detailsExpanded ? "rotate-180" : ""}`} />
          {detailsExpanded ? "Hide full details" : "Show full details"}
        </button>

        {detailsExpanded ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <DetailRow icon={Tag} label="Category" value={campaign.category} />
            <DetailRow icon={Video} label="Content Type" value={campaign.content_type} />
            <DetailRow icon={Target} label="Objectives" value={campaign.objectives} />
            <DetailRow icon={Users} label="Target Audience" value={campaign.target_audience} />
            <DetailRow
              icon={Users}
              label="Minimum Followers"
              value={campaign.min_followers ? formatFollowerCount(campaign.min_followers) : null}
            />
            <DetailRow
              icon={Clock}
              label="Video Duration"
              value={campaign.video_duration_seconds ? `${campaign.video_duration_seconds}s` : null}
            />
            <DetailRow icon={ShieldCheck} label="Eligibility" value={campaign.eligibility_criteria} />
            <DetailRow icon={FileText} label="Content Usage Rights" value={campaign.content_usage_rights} />
            <DetailRow icon={CalendarClock} label="Application Deadline" value={formatDeadline(campaign.application_deadline)} />
            <DetailRow icon={CalendarClock} label="Submission Deadline" value={formatDeadline(campaign.submission_deadline)} />
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setActiveTab(tab.key);
                setVisibleCount(APPLICANTS_PAGE_SIZE);
              }}
              className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors ${
                activeTab === tab.key
                  ? "border-accent-link bg-accent-link text-white"
                  : "border-border-light text-text-muted hover:bg-surface-chip"
              }`}
            >
              {tab.label} ({tab.list.length})
            </button>
          ))}
        </div>

        {activeList.length > 0 ? (
          <div className="flex flex-col gap-2">
            {activeList.slice(0, visibleCount).map((app) => (
              <ApplicantCard
                key={app.id}
                app={app}
                submission={submissions[app.id]}
                unlock={unlocks[app.id]}
                budgetPerWinner={campaign.budget_per_winner}
                hasAdvancePaid={hasAdvancePaid}
                brandName={campaign.brand?.name || "the brand"}
                campaignTitle={campaign.title}
                agreementTemplate={agreementTemplate}
                creatorProfile={creatorProfiles[app.creator_id]}
                busyId={busyId}
                feedbackDrafts={feedbackDrafts}
                setFeedbackDrafts={setFeedbackDrafts}
                handleDecision={handleDecision}
                handleSubmissionDecision={handleSubmissionDecision}
                handleUnlockPayment={handleUnlockPayment}
                handleDownloadClean={handleDownloadClean}
                onError={setError}
              />
            ))}
            {visibleCount < activeList.length ? (
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + APPLICANTS_PAGE_SIZE)}
                className="rounded-xl border border-border-light py-2.5 text-sm font-semibold text-accent-link hover:bg-surface-chip"
              >
                Load more
              </button>
            ) : null}
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-text-muted">No applicants in this tab yet.</p>
        )}
      </div>

      {applications.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border-light py-16 text-center">
          <Users size={24} className="text-text-muted" />
          <p className="max-w-xs text-sm text-text-muted">
            {campaign.status === "draft"
              ? "This campaign is still a draft — publish it so creators can find and apply to it."
              : campaign.status === "published"
                ? "No applications yet — your campaign is live on Collab Hub. Creators will start applying soon."
                : "No applications came in before this campaign closed."}
          </p>
        </div>
      ) : null}
    </div>
  );
}

export default function BrandCampaignDetailPage() {
  return (
    <Suspense fallback={<p className="text-sm text-text-muted">Loading…</p>}>
      <BrandCampaignDetailPageInner />
    </Suspense>
  );
}
