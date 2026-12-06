// CSV export — the quoting and the injection guard.
//
// Pure-function tests. Both failures here are silent: a badly quoted file still opens,
// it just has the wrong number of columns in the rows that matter, and an unguarded
// formula cell looks like ordinary text until a spreadsheet runs it.

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { transactionsToCsv, csvField, parseMonth } = require('../services/exportService');

function rows(...items) {
  return items.map((it, i) => ({
    id: `t${i}`,
    amount: 100,
    merchant: 'X',
    category: null,
    source: 'manual',
    occurredAt: '2026-12-01T00:00:00Z',
    isDuplicateFlag: false,
    ...it,
  }));
}

/** Split a CSV line the way a parser would, honouring quotes. */
function splitCsvLine(line) {
  const out = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(field); field = ''; }
    else field += c;
  }
  out.push(field);
  return out;
}

describe('Phase 6 — CSV export', () => {
  test('a merchant containing a comma does not gain a column', () => {
    // Indian bank narration has commas constantly ("SWIGGY, BENGALURU"). Unquoted,
    // the row silently shifts every later field by one and the amount lands in the
    // source column — a file that still opens and is wrong.
    const csv = transactionsToCsv(rows({ merchant: 'SWIGGY, BENGALURU', amount: 349 }));
    const lines = csv.trim().split('\r\n');
    const header = splitCsvLine(lines[0]);
    const row = splitCsvLine(lines[1]);
    assert.equal(row.length, header.length, 'the row must have exactly as many fields as the header');
    assert.equal(row[1], 'SWIGGY, BENGALURU');
    assert.equal(row[4], '349.00');
  });

  test('a quote in a merchant name is doubled, not dropped', () => {
    const csv = transactionsToCsv(rows({ merchant: 'He said "hi"' }));
    const row = splitCsvLine(csv.trim().split('\r\n')[1]);
    assert.equal(row[1], 'He said "hi"');
  });

  test('a formula is neutralised before a spreadsheet can run it', () => {
    // The merchant string comes from an SMS, which anyone who knows the user's phone
    // number can send. =HYPERLINK / =IMPORTXML in a cell is a real exfiltration path
    // in Excel, LibreOffice and Google Sheets alike.
    for (const hostile of ['=1+1', '+SUM(A1)', '-2+3', '@SUM(A1)']) {
      const csv = transactionsToCsv(rows({ merchant: hostile }));
      const row = splitCsvLine(csv.trim().split('\r\n')[1]);
      assert.equal(row[1][0], '\t', `${hostile} must not start a cell`);
      assert.ok(row[1].includes(hostile), 'and the original text is still readable');
    }
  });

  test('a newline inside a field does not become a new record', () => {
    const csv = transactionsToCsv(rows({ merchant: 'LINE1\nLINE2' }));
    // Two records: header and one row. A raw newline would make three.
    assert.equal(csv.trim().split('\r\n').length, 2);
  });

  test('amounts export as magnitude with direction in its own column', () => {
    // Exporting the signed figure makes every spreadsheet SUM silently net refunds
    // against spending — the same mistake the dashboard's totals are careful to avoid.
    const csv = transactionsToCsv(rows({ amount: -5000, merchant: 'Stipend' }));
    const row = splitCsvLine(csv.trim().split('\r\n')[1]);
    assert.equal(row[3], 'credit');
    assert.equal(row[4], '5000.00', 'not -5000.00');
  });

  test('duplicate rows are included but marked', () => {
    // Dropping them makes the file disagree with the app's transaction list; leaving
    // them unmarked makes a SUM of the file disagree with the dashboard. Marked, both
    // figures are reachable from one file.
    const csv = transactionsToCsv(rows({ isDuplicateFlag: true }));
    const row = splitCsvLine(csv.trim().split('\r\n')[1]);
    assert.equal(row[6], 'no (duplicate)');
  });

  test('csvField leaves ordinary text completely alone', () => {
    assert.equal(csvField('ZORVEX PANTRY'), 'ZORVEX PANTRY');
    assert.equal(csvField(null), '');
  });

  test('parseMonth accepts a real month and rejects everything else', () => {
    const dec = parseMonth('2026-12');
    assert.equal(dec.start.toISOString(), '2026-12-01T00:00:00.000Z');
    assert.equal(dec.end.toISOString(), '2027-01-01T00:00:00.000Z', 'rolls into the next year');
    for (const bad of ['2026-13', '2026-00', 'december', '2026', '', null]) {
      assert.equal(parseMonth(bad), null, `${bad} must not parse`);
    }
  });
});
