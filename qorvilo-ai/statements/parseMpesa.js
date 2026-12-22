'use strict';
// Parses Safaricom M-PESA statement text (from the PDF) or the CSV export.
// Columns: Receipt No | Completion Time | Details | Status | Paid in | Withdrawn | Balance
const RECORD_START = /\b[A-Z0-9]{10}\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}/g;
const RECORD = /^([A-Z0-9]{10})\s+(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})\s+(.*?)\s+(Completed|Failed|Reversed|Cancelled|Pending)\s+(-?[\d,]+\.\d{2})(?:\s+(-?[\d,]+\.\d{2}))?(?:\s+(-?[\d,]+\.\d{2}))?/is;

const num = (s) => parseFloat(String(s).replace(/,/g, ''));
const IN_WORDS = /funds received|received from|business payment from|salary|deposit of funds|promotion|overdraft of credit|loan disbursement/i;
const OUT_WORDS = /customer transfer to|merchant payment to|pay ?bill to|send money to|withdrawal at agent|airtime purchase|funds sent to/i;

function isValidDate(date) {
  const parsed = new Date(`${date}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date;
}

function isValidTime(time) {
  const match = /^(\d{2}):(\d{2}):(\d{2})$/.exec(time);
  return Boolean(match) &&
    Number(match[1]) <= 23 &&
    Number(match[2]) <= 59 &&
    Number(match[3]) <= 59;
}

function txFingerprint(t) {
  const id = String(t.id).replace(/~qorvilo-[a-f0-9]{12}(?:-\d+)?$/i, '');
  return `${id}|${t.datetime || `${t.date}T${t.time || '00:00:00'}`}|${Number(t.amount)}|${t.direction || ''}`;
}

function buildTx(receipt, date, time, details, status, nums) {
  if (!/^(completed|reversed)$/i.test(status)) return null;
  if (!isValidDate(date) || !isValidTime(time)) return null;
  const originalDescription = String(details).trim();
  const cleanDetails = originalDescription.replace(/\s+/g, ' ').trim();
  let amount;
  let direction;
  let balance = null;

  if (nums.length >= 3) {
    const [paidIn, withdrawn, bal] = nums;
    balance = bal;
    if (paidIn > 0 && withdrawn === 0) {
      amount = paidIn;
      direction = 'in';
    } else if (withdrawn > 0 && paidIn === 0) {
      amount = Math.abs(withdrawn);
      direction = 'out';
    } else {
      return null;
    }
  } else if (nums.length === 2) {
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
    originalDescription,
    normalizedDescription: cleanDetails,
    amount,
    direction,
    balance,
    status: status.toLowerCase(),
  };
}

function pageForOffset(pageRanges, offset) {
  const page = pageRanges.find((range) => offset >= range.start && offset < range.end);
  return page ? page.pageNumber : null;
}

function parseStatementTextDetailed(text, pageRanges = []) {
  const source = String(text || '').replace(/\r\n?/g, '\n');
  const starts = [...source.matchAll(RECORD_START)];
  const txs = [];

  let rejectedRecords = 0;
  let ignoredRecords = 0;

  starts.forEach((start, index) => {
    const end = starts[index + 1] ? starts[index + 1].index : source.length;
    const chunk = source.slice(start.index, end).trim();
    const m = RECORD.exec(chunk);
    if (!m) {
      rejectedRecords++;
      return;
    }

    if (!/^(completed|reversed)$/i.test(m[5])) {
      ignoredRecords++;
      return;
    }

    const nums = [m[6], m[7], m[8]].filter((x) => x !== undefined).map(num);
    const tx = buildTx(m[1], m[2], m[3], m[4], m[5], nums);
    if (!tx || !Number.isFinite(tx.amount) || tx.amount <= 0) {
      rejectedRecords++;
      return;
    }
    tx.pageNumber = pageForOffset(pageRanges, start.index);
    txs.push(tx);
  });

  const transactions = finalize(txs);
  return {
    transactions,
    recordsFound: starts.length,
    rejectedRecords,
    ignoredRecords,
    duplicateRecords: Math.max(
      0,
      starts.length - rejectedRecords - ignoredRecords - transactions.length
    ),
  };
}

function parseStatementText(text) {
  return parseStatementTextDetailed(text).transactions;
}

function parseStatementPagesDetailed(pages) {
  const chunks = [];
  const pageRanges = [];
  let length = 0;

  pages.forEach((page) => {
    const text = String(page.text || '');
    const start = length;
    chunks.push(text);
    length += text.length;
    pageRanges.push({
      start,
      end: length,
      pageNumber: Number(page.pageNumber) || null,
    });
    chunks.push('\n');
    length++;
  });

  return parseStatementTextDetailed(chunks.join(''), pageRanges);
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

// Sort oldest-first, drop duplicates, and infer direction only from explicit evidence.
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
      if (prev !== null && t.balance !== null && t.balance !== prev) {
        t.direction = t.balance > prev ? 'in' : 'out';
      } else if (IN_WORDS.test(t.details)) {
        t.direction = 'in';
      } else if (OUT_WORDS.test(t.details)) {
        t.direction = 'out';
      }
    }
    if (t.balance !== null) prev = t.balance;
  }
  return uniq;
}

module.exports = {
  parseStatementText,
  parseStatementTextDetailed,
  parseStatementPagesDetailed,
  parseStatementCsv,
  txFingerprint,
};