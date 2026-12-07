// The phone's parser and the server's parser must agree.
//
// Why this test exists. The mobile app parses an SMS on-device to show a confirm sheet
// ("₹500 at SWIGGY — add this?"), then posts the RAW text to POST /api/ingest/sms,
// where the server parses it AGAIN and that second result is what gets stored. Two
// implementations, one user-visible number. When they disagree, the sheet says one
// figure and the dashboard shows another, and nothing errors — which is the worst
// kind of bug to find during a demo.
//
// They did disagree. The mobile copy only matched "<verb> ... <amount>", so on the
// commonest Indian bank format —
//   "Rs.500.00 debited from a/c XX1234 on 05-Dec-26. Avl Bal Rs.12,345.67"
// — the only rupee figure after "debited" is the closing BALANCE. The phone showed
// ₹12,345.67 for a ₹500 spend. Two of the three commonest formats were wrong this way.
//
// Rather than trust that the two files stay in step by inspection, this test compiles
// the real mobile TypeScript and runs one corpus through both.

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const serverParser = require('../services/smsParser');

const MOBILE = path.join(__dirname, '..', '..', 'mobile');

/** Compile one mobile .ts file and return its exports. */
function loadMobileModule(relPath, stubs = {}) {
  // typescript lives in mobile/node_modules; resolve it from there.
  const ts = require(require.resolve('typescript', { paths: [MOBILE] }));
  const source = fs.readFileSync(path.join(MOBILE, relPath), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;

  const m = new Module(relPath, null);
  m.filename = path.join(MOBILE, relPath);
  m.paths = [];
  // The mobile files import through the '@/...' alias, which only Metro understands.
  m.require = (id) => {
    if (stubs[id]) return stubs[id];
    throw new Error(`unstubbed import in ${relPath}: ${id}`);
  };
  m._compile(js, m.filename);
  return m.exports;
}

const merchantMapper = loadMobileModule('src/services/merchantMapper.ts');
const mobileParser = loadMobileModule('src/services/smsParser.ts', {
  '@/src/services/merchantMapper': merchantMapper,
  '@/src/types/sms': {},
});

// Real-shaped Indian bank/UPI SMS. `amount` is what a human reads off the message.
const CORPUS = [
  {
    name: 'amount before verb, balance tail (HDFC style)',
    sender: 'VK-HDFCBK',
    body: 'Rs.500.00 debited from a/c XX1234 on 05-Dec-26. Avl Bal Rs.12,345.67',
    amount: 500,
    direction: 'debit',
  },
  {
    name: 'INR prefix, merchant, balance tail',
    sender: 'VM-ICICIB',
    body: 'INR 1,250.00 debited from A/c XX8891 on 05-12-26 to SWIGGY. Avl Bal INR 9,870.10',
    amount: 1250,
    direction: 'debit',
  },
  {
    name: 'verb before amount',
    sender: 'AD-AXISBK',
    body: 'Your a/c XX1234 is debited for Rs.349.00 at ZOMATO on 05-Dec-26. Available Balance Rs.5,432.10',
    amount: 349,
    direction: 'debit',
  },
  {
    name: 'UPI debit with handle',
    sender: 'VM-SBIINB',
    body: 'Rs.85.00 debited from A/c XX4417 to chaiwala@okaxis on 05-Dec-26 ref 533012345678. Avl Bal Rs.2,210.00',
    amount: 85,
    direction: 'debit',
  },
  {
    name: 'credit (salary / top-up)',
    sender: 'VK-HDFCBK',
    body: 'Rs.5,000.00 credited to a/c XX1234 on 01-Dec-26 by UPI from mum@oksbi. Avl Bal Rs.17,345.67',
    amount: 5000,
    direction: 'credit',
  },
  {
    name: 'card spend, no balance tail',
    sender: 'VD-KOTAKB',
    body: 'Spent Rs.2,499.00 on Kotak Card XX7788 at AMAZON on 03-Dec-26',
    amount: 2499,
    direction: 'debit',
  },
  {
    name: 'refund',
    sender: 'VM-ICICIB',
    body: 'Rs.799.00 refund credited to A/c XX8891 from MYNTRA on 04-Dec-26. Avl Bal INR 10,669.10',
    amount: 799,
    direction: 'refund',
  },
  {
    name: 'large amount with two comma groups',
    sender: 'VK-HDFCBK',
    body: 'Rs.1,12,500.00 debited from a/c XX1234 on 05-Dec-26 to LANDLORD. Avl Bal Rs.45,000.00',
    // Lakh grouping (1,12,500 rather than 112,500). Both strip commas before
    // parseFloat, so both read 112500 — worth pinning, since a parser that split on
    // the first comma group would read 1 and nobody would notice until rent day.
    amount: 112500,
    direction: 'debit',
  },
  {
    name: 'SBI bare amount, no currency token anywhere',
    sender: 'AD-SBIUPI',
    body: 'Dear UPI user A/C X8901 debited by 85.0 on date 04Dec25 trf to ZOMATO Refno 123456789012. If not u? call 1800111109.-SBI',
    // SBI is the largest bank in the country and it writes the amount with no Rs, no
    // INR and no rupee sign. Every amount pattern required a currency token, so this
    // entire format returned null: no confirm sheet, no ingest, and no error to notice.
    amount: 85,
    direction: 'debit',
    merchant: 'ZOMATO',
  },
  {
    name: 'refundED, not refund',
    sender: 'JD-PAYTMB',
    body: 'Rs 150 refunded to your account XX2222 for order at MYNTRA on 03-12-25. UPI Ref 998877665544.',
    // detectType tested /\brefund\b/, and the word boundary after "refund" does not
    // match "refunded" -- so the commonest spelling of a refund was read as no
    // transaction at all.
    amount: 150,
    direction: 'refund',
  },
  {
    name: 'card spend names the payee with no preposition',
    sender: 'VK-AXISBK',
    body: 'Spent Card no. XX4455 INR 599 05-12-25 BLINKIT Avl Lmt INR 24401',
    // MERCHANT_REGEX keys off "at|to|from|via|by" and this format has none, so the
    // merchant used to come out as the 'Transaction' placeholder while BLINKIT sat in
    // plain sight -- and the suggested category went to Other with it.
    amount: 599,
    direction: 'debit',
    merchant: 'BLINKIT',
  },
  {
    name: 'UPI handle that is a phone number, not a name',
    sender: 'VM-KOTAKB',
    body: 'Received Rs.5000.00 in your Kotak Bank AC X1111 from 9123456789@paytm on 01-12-25. UPI Ref 445566778899.',
    // The local part of a UPI id is very often the phone number. Using it bare put a
    // 10-digit figure where the payee goes, which reads as noise even though it is the
    // real counterparty; the full handle at least reads as an identifier.
    amount: 5000,
    direction: 'credit',
    merchant: '9123456789@paytm',
  },
  {
    name: 'Canara writes "Dr." and a bare "Bal", and was dropped entirely',
    sender: 'VM-CANBNK-S',
    body: 'Dear Customer, Acct XXX930 Dr. INR 100.00 on 07/12/26 to Aditya Singh; UPI: 634151596924; Bal INR 2,001.30.Not you?SMS BLOCKUPI to 9901771222-CanaraBank',
    // A real message from a real phone, kept verbatim. It broke four things at once:
    // no verb in the list matched "Dr."; the balance tail needed "Avl" before "Bal" so
    // 2,001.30 stayed in the haystack; the payee is terminated by a semicolon, which
    // was in neither the character class nor the terminator list; and CANBNK was in no
    // bank table. The result was silent -- the scan truthfully reported "nothing new".
    amount: 100,
    direction: 'debit',
    merchant: 'Aditya Singh',
  },
];

// Messages that are NOT transactions. If either parser accepts one, the app queues
// junk for the user to confirm — or worse, records it.
const NEGATIVE_CORPUS = [
  { name: 'OTP', sender: 'VK-HDFCBK', body: 'Your OTP for login is 882914. Valid for 10 minutes. Do not share.' },
  { name: 'promotional', sender: 'VM-ICICIB', body: 'Get a personal loan up to Rs.5,00,000 at 10.5% p.a. Apply now!' },
  { name: 'balance enquiry', sender: 'VK-HDFCBK', body: 'Avl Bal in a/c XX1234 is Rs.12,345.67 as on 05-Dec-26.' },
  { name: 'not a bank sender', sender: 'MUM', body: 'Rs.500 debited from a/c XX1234. Avl Bal Rs.1,000' },
  // Negative control for the "Dr."/"Cr." abbreviations. They are only read as debit and
  // credit markers when a currency token follows, precisely so that paying a DOCTOR is
  // not mistaken for a debit marker. If that guard is ever loosened, this fails.
  {
    name: 'Dr. as a title, not a debit marker',
    sender: 'VK-HDFCBK',
    body: 'Appointment confirmed with Dr. Sharma on 09-Dec-26. Reply STOP to opt out.',
  },
  // Negative control for the bare-amount pattern added for SBI. It keys off
  // "<verb> by <number>", and "paid by" introduces a METHOD, not a figure -- if it
  // ever starts reading a reference number or a date as the amount, this fails.
  {
    name: 'bare-amount pattern must not fire on a reference number',
    sender: 'VK-HDFCBK',
    body: 'Payment paid by UPI Refno 123456789012 for a/c XX1234 on 05-Dec-26.',
  },
];

describe('SMS parser parity — phone and server must read the same number', () => {
  test('the mobile parser is loadable and really is the mobile one', () => {
    assert.equal(typeof mobileParser.parseSMS, 'function');
    assert.equal(typeof mobileParser.isLikelyBankSender, 'function');
    // Negative control for the harness itself: if the stub loader silently handed back
    // the SERVER parser, every parity assertion below would pass for the wrong reason.
    assert.notEqual(mobileParser.parseSMS, serverParser.parseSMS);
  });

  for (const c of CORPUS) {
    test(`agree on: ${c.name}`, () => {
      const when = Date.UTC(2026, 11, 5, 9, 30);
      const srv = serverParser.parseSMS(c.body, c.sender, when);
      const mob = mobileParser.parseSMS(c.body, c.sender, 'sms-1', when);

      assert.ok(srv, 'server parsed it');
      assert.ok(mob, 'phone parsed it');

      assert.equal(
        mob.amount,
        srv.amount,
        `phone read ${mob.amount}, server stored ${srv.amount}`
      );
      assert.equal(mob.type, srv.direction, 'same direction');
      assert.equal(mob.merchant, srv.merchant, 'same merchant');

      if (c.amount != null) {
        assert.equal(srv.amount, c.amount, 'and it is the amount a human reads');
        assert.equal(srv.direction, c.direction);
      }
      // Only a few cases pin the merchant: it is the description the user is shown and
      // offered as a default, so where a format used to produce a placeholder or a bare
      // reference number, say what it must produce now.
      if (c.merchant != null) {
        assert.equal(srv.merchant, c.merchant, 'and it is the payee a human reads');
      }
    });
  }

  for (const c of NEGATIVE_CORPUS) {
    test(`both reject: ${c.name}`, () => {
      const when = Date.UTC(2026, 11, 5, 9, 30);
      assert.equal(serverParser.parseSMS(c.body, c.sender, when), null, 'server rejected it');
      assert.equal(mobileParser.parseSMS(c.body, c.sender, 'sms-x', when), null, 'phone rejected it');
    });
  }

  test('the balance tail is what used to be read as the spend', () => {
    // The specific regression, named. Before the fix the phone returned 12345.67 here.
    const body = 'Rs.500.00 debited from a/c XX1234 on 05-Dec-26. Avl Bal Rs.12,345.67';
    const mob = mobileParser.parseSMS(body, 'VK-HDFCBK', 'sms-2', Date.now());
    assert.equal(mob.amount, 500);
    assert.notEqual(mob.amount, 12345.67, 'the closing balance is not the spend');
  });
});
