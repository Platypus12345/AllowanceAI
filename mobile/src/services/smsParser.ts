import type { ParsedBankSms, SmsTransactionType } from '@/src/types/sms';
import { getMerchantCategory } from '@/src/services/merchantMapper';

// Identical to the server's, including the trailing UPI/via alternatives — without
// them a merchant can be captured with a longer tail here than the server stores.
const MERCHANT_REGEX =
  /(?:at|to|from|via|by)\s+([A-Za-z0-9\s\-_.]+?)(?:\s+on|\s+ref|\s+upi|[.;,]|\s+Acct|\s+UPI|\s+via)/i;
const UPI_REGEX = /([a-zA-Z0-9.\-_]+@[a-zA-Z]+)/;
const LAST4_REGEX = /(?:xx|XX|\*{2,}|ending)\s*(\d{4})\b/i;
const BANK_HINTS =
  /\b(HDFC|SBI|ICICI|AXIS|KOTAK|YES\s*BANK|BOI|PUNJAB\s*NATIONAL|PNB|UNION|CANARA|BANK\s*OF\s*BARODA|INDIAN\s*BANK|IDFC|RBL|INDUSIND|PAYTM|GPAY|PHONEPE|AMAZON\s*PAY)\b/i;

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
  'CANBNK',
  'CANARA',
  'INDBNK',
  'IDFCFB',
  'RBLBNK',
  'INDUSB',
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

/**
 * "Dr." and "Cr." -- the abbreviations, not the words.
 *
 * Canara Bank (and several others) never write "debited" at all:
 *   "Acct XXX930 Dr. INR 100.00 on 07/12/26 to Aditya Singh"
 * No verb in the list matched, so a real debit scored as "not a transaction" and the
 * message was dropped silently: no sheet, no notification, and a sync that truthfully
 * reported "nothing new".
 *
 * They are matched ONLY when immediately followed by a currency token. A bare /\bdr\b/
 * would read "paid to Dr. Sharma" as a debit marker, which is a real payee in a real
 * SMS, so the currency token is what separates the abbreviation from the title.
 */
const DR_ABBREV = /\bdr\.?\s*(?:inr|rs\.?|₹)/i;
const CR_ABBREV = /\bcr\.?\s*(?:inr|rs\.?|₹)/i;

function detectType(body: string): SmsTransactionType | null {
  const b = body.toLowerCase();
  if (/\b(refund(?:ed)?|reversed|cashback|returned)\b/i.test(b)) return 'refund';
  if (/\b(debited|debit|spent|paid|withdrawn|deducted)\b/i.test(b)) return 'debit';
  if (/\b(credited|credit|received|deposited|added to)\b/i.test(b)) return 'credit';
  if (DR_ABBREV.test(b)) return 'debit';
  if (CR_ABBREV.test(b)) return 'credit';
  return null;
}

/**
 * Drop everything from "Avl Bal" / "Available Balance" onward.
 *
 * Real bank SMS ends with the balance, and the balance is a rupee figure much larger
 * than the spend. Leaving it in the haystack is how a ₹500 debit gets read as the
 * ₹12,345.67 balance.
 */
/**
 * Drop everything from the closing balance onward.
 *
 * Canara writes "Bal INR 2,001.30" with no "Avl" in front of it, so the original
 * pattern -- which required "avl" or "available" -- left the balance in the haystack.
 * The balance is always a larger figure than the spend and always last, which is
 * exactly how a 100 rupee debit gets read as 2,001.30.
 */
function withoutBalanceTail(body: string): string {
  return body.replace(/\b(?:avl(?:ailable)?\.?\s*)?bal(?:ance)?\b[\s\S]*$/i, '');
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

/**
 * A bare amount with no currency token, directly after the verb.
 *
 * SBI -- the country's largest bank -- writes "A/C X8901 debited by 85.0 on date
 * 04Dec25", with no Rs/INR/rupee sign anywhere in the message. Every pattern above
 * needs a currency token, so this whole format parsed to null and the message was
 * dropped on the floor: no confirm sheet, no ingest, and no error either.
 *
 * It is tried LAST, and only as "<verb> by <number>", so a message that does carry a
 * currency-marked figure always wins. Requiring "by" immediately after the verb is
 * what keeps this off the reference numbers and dates that follow.
 */
function extractAmountForType(body: string, type: SmsTransactionType): number | null {
  const focused = withoutBalanceTail(body);
  const verbs =
    type === 'debit'
      ? 'debited|debit|spent|paid|withdrawn|deducted|dr\\.?'
      : type === 'credit'
        ? 'credited|credit|received|deposited|cr\\.?'
        : 'refund(?:ed)?|reversed|cashback|returned';

  const before = focused.match(new RegExp(AMOUNT_SRC + String.raw`\s*(?:` + verbs + ')', 'i'));
  if (before?.[1]) return parseAmount(before[1]);

  const after = focused.match(new RegExp('(?:' + verbs + ').*?' + AMOUNT_SRC, 'i'));
  if (after?.[1]) return parseAmount(after[1]);

  const generic = focused.match(new RegExp(AMOUNT_SRC, 'i'));
  if (generic?.[1]) return parseAmount(generic[1]);

  const bare = focused.match(
    new RegExp('(?:' + verbs + String.raw`)\s+by\s+([\d,]+(?:\.\d{1,2})?)`, 'i')
  );
  return bare ? parseAmount(bare[1]) : null;
}

/**
 * The first prepositional capture that actually looks like a payee.
 *
 * MERCHANT_REGEX keys off "at|to|from|via|by", and "by" also introduces the AMOUNT in
 * the SBI format ("debited by 85.0 on date 04Dec25 trf to ZOMATO"). Taking the first
 * match there put the number 85 in the merchant field and sent the category to Other,
 * when "trf to ZOMATO" was sitting right behind it. So walk the matches in order and
 * skip any capture with no letter in it -- a payee is never a bare figure.
 */
function firstPayeeLikeMatch(body: string): RegExpMatchArray | null {
  const global = new RegExp(MERCHANT_REGEX.source, 'gi');
  for (const m of body.matchAll(global)) {
    if (m[1] && /[A-Za-z]/.test(m[1])) return m;
  }
  return null;
}

/**
 * The payee in a card-spend SMS, which names it with no preposition at all:
 *   "Spent Card no. XX4455 INR 599 05-12-25 BLINKIT Avl Lmt INR 24401"
 * MERCHANT_REGEX keys off "at|to|from|via|by" and there is none here, so this whole
 * family fell through to the 'Transaction' placeholder while the merchant sat in plain
 * sight. Anchored between the date and the balance/limit tail, which is what makes it
 * specific enough not to grab the card number or the SMS-BLOCK instructions.
 */
const CARD_MERCHANT_REGEX =
  /\b\d{2}[-/]\d{2}[-/]\d{2,4}\s+([A-Za-z][A-Za-z0-9\s&.\-]{1,30}?)\s+(?:avl|available)\b/i;

/**
 * A UPI handle's local part, but only when it reads as a name.
 *
 * Half of India's UPI ids are the phone number ("9123456789@paytm"), and using that as
 * the description put a bare 10-digit number in front of the user where a payee should
 * be -- it looks like noise even though it is the real counterparty. When there is no
 * name in the handle the FULL id is used instead, because "9123456789@paytm" at least
 * reads as an identifier rather than a random figure.
 */
function upiLocalPartAsName(upiId: string): string {
  const local = upiId.split('@')[0] || '';
  if (!/[A-Za-z]/.test(local)) return upiId;
  return local.replace(/[._-]/g, ' ');
}

function extractMerchant(body: string, upiId?: string): string {
  const mer = firstPayeeLikeMatch(body);
  if (mer?.[1]) return mer[1].trim().replace(/\s+/g, ' ');
  const card = body.match(CARD_MERCHANT_REGEX);
  if (card?.[1]) return card[1].trim().replace(/\s+/g, ' ');
  if (upiId) return upiLocalPartAsName(upiId);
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
