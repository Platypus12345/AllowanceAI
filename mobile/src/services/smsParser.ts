import type { ParsedBankSms, SmsTransactionType } from '@/src/types/sms';
import { getMerchantCategory } from '@/src/services/merchantMapper';

// Identical to the server's, including the trailing UPI/via alternatives — without
// them a merchant can be captured with a longer tail here than the server stores.
const MERCHANT_REGEX =
  /(?:at|to|from|via|by)\s+([A-Za-z0-9\s\-_.]+?)(?:\s+on|\s+ref|\s+upi|\.|\s+Acct|\s+UPI|\s+via)/i;
const UPI_REGEX = /([a-zA-Z0-9.\-_]+@[a-zA-Z]+)/;
const LAST4_REGEX = /(?:xx|XX|\*{2,}|ending)\s*(\d{4})\b/i;
const BANK_HINTS =
  /\b(HDFC|SBI|ICICI|AXIS|KOTAK|YES\s*BANK|BOI|PUNJAB\s*NATIONAL|PNB|UNION|PAYTM|GPAY|PHONEPE|AMAZON\s*PAY)\b/i;

const BANK_SENDER_IDS = [
  'HDFCBK',
  'SBIINB',
  'ICICIB',
  'AXISBK',
  'KOTAKB',
  'PAYTM',
  'GPAY',
  'PHONEPE',
  'AMAZON',
  'YESBNK',
  'BOIIND',
  'PNBSMS',
  'UNIONB',
  'IDBIBK',
  'BARB0',
];

const BANK_SENDER_PREFIXES = ['VK-', 'VM-', 'VD-', 'BP-', 'AD-'];

export function isLikelyBankSender(address: string): boolean {
  const a = (address || '').toUpperCase().replace(/\s/g, '');
  if (!a) return false;
  if (BANK_SENDER_PREFIXES.some((p) => a.startsWith(p.toUpperCase()))) return true;
  return BANK_SENDER_IDS.some((id) => a.includes(id));
}

function parseAmount(match: string | undefined): number | null {
  if (!match) return null;
  const n = parseFloat(match.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function detectType(body: string): SmsTransactionType | null {
  const b = body.toLowerCase();
  if (/\b(refund|reversed|cashback|returned)\b/i.test(b)) return 'refund';
  if (/\b(debited|debit|spent|paid|withdrawn|deducted)\b/i.test(b)) return 'debit';
  if (/\b(credited|credit|received|deposited|added to)\b/i.test(b)) return 'credit';
  return null;
}

/**
 * Drop everything from "Avl Bal" / "Available Balance" onward.
 *
 * Real bank SMS ends with the balance, and the balance is a rupee figure much larger
 * than the spend. Leaving it in the haystack is how a ₹500 debit gets read as the
 * ₹12,345.67 balance.
 */
function withoutBalanceTail(body: string): string {
  return body.replace(/\b(?:avl(?:ailable)?\.?\s*bal(?:ance)?|available balance)\b[\s\S]*$/i, '');
}

/**
 * Amount extraction, kept deliberately identical to server/services/smsParser.js.
 *
 * This used to be a different algorithm, and the difference was not cosmetic. The old
 * version only matched "<verb> ... <amount>", so on the most common Indian format —
 *   "Rs.500.00 debited from a/c XX1234 on 05-Dec-26. Avl Bal Rs.12,345.67"
 * — the verb sits AFTER the amount, and the only rupee figure following "debited" is
 * the closing balance. The phone showed ₹12,345.67 in the confirm sheet while the
 * server stored ₹500. Two of the three commonest formats were wrong this way.
 *
 * So: strip the balance tail, try "<amount> <verb>" FIRST, then "<verb> ... <amount>",
 * then any rupee figure. tests/smsParser.parity.test.js runs one corpus through both
 * implementations and fails if they ever disagree again.
 */
// String.raw so the backslashes mean what they say: in an ordinary template literal
// `\d` collapses to `d`, which silently turns [\d,] into [d,] and matches nothing.
const AMOUNT_SRC = String.raw`(?:INR|Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)`;

function extractAmountForType(body: string, type: SmsTransactionType): number | null {
  const focused = withoutBalanceTail(body);
  const verbs =
    type === 'debit'
      ? 'debited|debit|spent|paid|withdrawn|deducted'
      : type === 'credit'
        ? 'credited|credit|received|deposited'
        : 'refund|reversed|cashback|returned';

  const before = focused.match(new RegExp(AMOUNT_SRC + String.raw`\s*(?:` + verbs + ')', 'i'));
  if (before?.[1]) return parseAmount(before[1]);

  const after = focused.match(new RegExp('(?:' + verbs + ').*?' + AMOUNT_SRC, 'i'));
  if (after?.[1]) return parseAmount(after[1]);

  const generic = focused.match(new RegExp(AMOUNT_SRC, 'i'));
  return generic ? parseAmount(generic[1]) : null;
}

function extractMerchant(body: string, upiId?: string): string {
  const mer = body.match(MERCHANT_REGEX);
  if (mer?.[1]) return mer[1].trim().replace(/\s+/g, ' ');
  if (upiId) {
    const user = upiId.split('@')[0];
    return user?.replace(/[._-]/g, ' ') || 'Unknown';
  }
  const bank = body.match(BANK_HINTS);
  return bank?.[1]?.trim() || 'Transaction';
}

function extractBankName(body: string, sender: string): string | undefined {
  const m = body.match(BANK_HINTS);
  if (m?.[1]) return m[1].replace(/\s+/g, ' ');
  const s = sender.toUpperCase();
  for (const id of BANK_SENDER_IDS) {
    if (s.includes(id)) return id;
  }
  return undefined;
}

/**
 * On-device preview parser. Server ingest re-parses raw SMS
 * (`server/services/smsParser.js`); that copy is what Phase 2 tests cover.
 */
export function parseSMS(
  smsBody: string,
  sender: string,
  androidSmsId: string | number,
  dateMs: number
): ParsedBankSms | null {
  if (!isLikelyBankSender(sender)) return null;

  const type = detectType(smsBody);
  if (!type) return null;

  const amount = extractAmountForType(smsBody, type);
  if (amount == null || amount <= 0) return null;

  const upiMatch = smsBody.match(UPI_REGEX);
  const upiId = upiMatch?.[1];
  const merchant = extractMerchant(smsBody, upiId);
  const last4 = smsBody.match(LAST4_REGEX)?.[1];
  const bankName = extractBankName(smsBody, sender);
  const suggestedCategory = getMerchantCategory(merchant);

  return {
    type,
    amount,
    merchant,
    upiId: upiId || undefined,
    bankName,
    last4: last4 || undefined,
    raw: smsBody,
    sender,
    smsId: String(androidSmsId),
    date: dateMs,
    suggestedCategory,
  };
}
