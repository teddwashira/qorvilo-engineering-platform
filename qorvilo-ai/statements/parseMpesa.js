'use strict';
// Parses Safaricom M-PESA statement text (from the PDF) or the CSV export.
// Columns: Receipt No | Completion Time | Details | Status | Paid in | Withdrawn | Balance

const RECORD_START = /(?=\b[A-Z0-9]{10}\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/;
const RECORD = /^([A-Z0-9]{10})\s+(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})\s+(.*?)\s+(Completed|Failed|Reversed|Cancelled|Pending)\s+(-?[\d,]+\.\d{2})(?:\s+(-?[\d,]+\.\d{2}))?(?:\s+(-?[\d,]+\.\d{2}))?/is;

const num = (s) => parseFloat(String(s).replace(/,/g, ''));
const IN_WORDS = /funds received|received from|business payment from|salary|deposit of funds|promotion|overdraft of credit|reversal|withdraw from|loan disbursement/i;

function txFingerprint(t) {
  const id = String(t.id).replace(/~qorvilo-[a-f0-9]{12}(?:-\d+)?$/i, '');
  return `${id}|${t.datetime || `${t.date}T${t.time || '00:00:00'}`}|${Number(t.amount)}|${t.direction || ''}`;
}

function buildTx(receipt, date, time, details, status, nums) {
  if (!/^completed$/i.test(status)) return null; // ignore failed/pending/cancelled
  const cleanDetails = details.replace(/\s+/g, ' ').trim();
  let amount;
  let direction;
  let balance = null;

  if (nums.length >= 3) {
    const [paidIn, withdrawn, bal] = nums;
    balance = bal;
    if (paidIn > 0 && !(withdrawn > 0)) {
      amount = paidIn;
      direction = 'in';
    } else if (Math.abs(withdrawn) > 0) {
      amount = Math.abs(withdrawn);
      direction = 'out';
    } else {
      return null;
    }
  } else if (nums.length === 2) {
    // amount + balance, direction resolved later from balance movement
    amount = Math.abs(nums[0]);
    balance = nums[1];
    direction = nums[0] < 0 ? 'out' : null;
  } else {
    return null;
  }

  return {
    id: receipt,
    date,
    time,
    datetime: `${date}T${time}`,
    details: cleanDetails,
    amount,
    direction,
    balance,
  };
}

function parseStatementText(text) {
  const flat = String(text)
    .replace(/\b(Receipt No\.?|Completion Time|Details|Transaction Status|Paid In|Withdrawn|Balance)\b/gi, ' ')
    .replace(/\s+/g, ' ');
  const txs = [];
  for (const chunk of flat.split(RECORD_START)) {
    const m = RECORD.exec(chunk.trim());
    if (!m) continue;
    const nums = [m[6], m[7], m[8]].filter((x) => x !== undefined).map(num);
    const tx = buildTx(m[1], m[2], m[3], m[4], m[5], nums);
    if (tx) txs.push(tx);
  }
  return finalize(txs);
}

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        q = !q;
      }
    } else if (c === ',' && !q) {
      out.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function parseStatementCsv(text) {
  const lines = String(text).split(/\r?\n/).filter((l) => l.trim());
  const hIdx = lines.findIndex((l) => /receipt/i.test(l) && /details/i.test(l));
  if (hIdx < 0) return [];
  const head = splitCsvLine(lines[hIdx]).map((h) => h.toLowerCase());
  const col = (re) => head.findIndex((h) => re.test(h));
  const c = {
    receipt: col(/receipt/),
    time: col(/completion|time|date/),
    details: col(/details/),
    status: col(/status/),
    paidIn: col(/paid in|paid_in|credit/),
    out: col(/withdrawn|paid out|debit/),
    bal: col(/balance/),
  };
  const txs = [];
  for (const line of lines.slice(hIdx + 1)) {
    const f = splitCsvLine(line);
    const dt = /(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(f[c.time] || '');
    if (!dt || !f[c.receipt]) continue;
    const get = (i) => (i >= 0 && f[i] !== '' && f[i] !== undefined ? num(f[i]) : 0);
    const tx = buildTx(
      f[c.receipt],
      dt[1],
      dt[2],
      f[c.details] || '',
      f[c.status] || 'Completed',
      [get(c.paidIn), get(c.out), get(c.bal)]
    );
    if (tx) txs.push(tx);
  }
  return finalize(txs);
}

// Sort oldest-first, drop duplicate entries, resolve ambiguous directions.
function finalize(txs) {
  const seen = new Set();
  const uniq = [];
  for (const t of txs) {
    const fp = txFingerprint(t);
    if (seen.has(fp)) continue;
    seen.add(fp);
    uniq.push(t);
  }
  uniq.sort((a, b) => a.datetime.localeCompare(b.datetime));
  let prev = null;
  for (const t of uniq) {
    if (!t.direction) {
      if (prev !== null && t.balance !== null) t.direction = t.balance > prev ? 'in' : 'out';
      else t.direction = IN_WORDS.test(t.details) ? 'in' : 'out';
    }
    if (t.balance !== null) prev = t.balance;
  }
  return uniq;
}

module.exports = { parseStatementText, parseStatementCsv, txFingerprint };