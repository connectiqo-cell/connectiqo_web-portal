/**
 * Printable receipt, shared by anything on the portal that issues one.
 *
 * Deliberately the same fields the mobile app's PDF builder takes
 * (src/utils/receipt.js there), including the CIQ-… numbering, so a receipt
 * for the same transaction says the same thing whichever app produced it.
 * Rendered as HTML in a new window rather than a generated PDF: the browser's
 * own "Save as PDF" is better than anything worth hand-rolling here.
 */

export interface ReceiptLine {
  label: string;
  amount: number;
}

export interface ReceiptReference {
  label: string;
  value: string;
}

export interface Receipt {
  /** Human-facing receipt number, e.g. CIQ-9F3C1B2204. */
  number: string;
  /** Already formatted for display, e.g. "20 November 2026". */
  date: string;
  status: string;
  /** Who paid. */
  paidBy: string;
  /** Who was paid. */
  paidTo: string;
  lines: ReceiptLine[];
  total: number;
  totalLabel: string;
  reference?: ReceiptReference[];
  note?: string;
  /** Optional numbered appendix, e.g. agreed usage terms. */
  terms?: string[];
}

const BRAND = "Connectiqo";
const BRAND_SITE = "app.connectiqo.com";

/** Mirrors the mobile app's receiptNumber() so both sides agree. */
export function receiptNumberFor(id: string) {
  return `CIQ-${id.replace(/-/g, "").slice(0, 10).toUpperCase()}`;
}

export function receiptMoney(amount: number) {
  const sign = amount < 0 ? "-" : "";
  return `${sign}₹${Math.abs(amount).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const esc = (s: string) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function buildReceiptHtml(receipt: Receipt) {
  const lines = receipt.lines
    .map(
      (line) =>
        `<tr><td>${esc(line.label)}</td><td>${esc(receiptMoney(line.amount))}</td></tr>`,
    )
    .join("\n    ");

  const reference = (receipt.reference || []).length
    ? `<h2>Payment reference</h2>
  <table>
    ${(receipt.reference || [])
      .map((ref) => `<tr><td>${esc(ref.label)}</td><td>${esc(ref.value)}</td></tr>`)
      .join("\n    ")}
  </table>`
    : "";

  const terms = (receipt.terms || []).length
    ? `<h2>Agreed terms</h2>
  <ol>
    ${(receipt.terms || []).map((term) => `<li>${esc(term)}</li>`).join("\n    ")}
  </ol>`
    : "";

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Receipt ${esc(receipt.number)}</title>
<style>
  body { font-family: -apple-system, Segoe UI, Roboto, Arial, sans-serif; color: #1a1a1a; max-width: 720px; margin: 0 auto; padding: 48px 32px; }
  .brand { font-size: 22px; font-weight: 800; letter-spacing: -0.02em; }
  .brand span { display: block; font-size: 11px; font-weight: 500; color: #777; letter-spacing: 0.08em; text-transform: uppercase; margin-top: 3px; }
  header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1a1a1a; padding-bottom: 20px; margin-bottom: 24px; }
  header h1 { font-size: 16px; margin: 0 0 6px; text-align: right; text-transform: uppercase; letter-spacing: 0.08em; }
  header p { margin: 2px 0; font-size: 13px; color: #555; text-align: right; }
  .parties { display: flex; gap: 32px; margin-bottom: 28px; }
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
    <div class="brand">${BRAND}<span>Connect · Create · Collab</span></div>
    <div>
      <h1>Receipt</h1>
      <p>No. ${esc(receipt.number)}</p>
      <p>Date: ${esc(receipt.date)}</p>
      <p>Status: ${esc(receipt.status)}</p>
    </div>
  </header>
  <div class="parties">
    <div><span>Paid by</span><strong>${esc(receipt.paidBy)}</strong></div>
    <div><span>Paid to</span><strong>${esc(receipt.paidTo)}</strong></div>
  </div>
  <table>
    ${lines}
    <tr class="total"><td>${esc(receipt.totalLabel)}</td><td>${esc(receiptMoney(receipt.total))}</td></tr>
  </table>
  ${reference}
  ${terms}
  <footer>
    ${esc(receipt.note || "Computer-generated receipt. Amounts are inclusive of applicable taxes.")}
    <br>${BRAND} · ${BRAND_SITE}
  </footer>
</body>
</html>`;
}

/** Open the receipt in its own window, where it can be printed or saved. */
export function openReceipt(receipt: Receipt) {
  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.write(buildReceiptHtml(receipt));
  win.document.close();
  return true;
}
