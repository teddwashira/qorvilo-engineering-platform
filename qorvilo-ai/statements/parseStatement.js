'use strict';

const {
  parseStatementText: parseMpesaText,
  parseStatementCsv: parseMpesaCsv,
  txFingerprint,
} = require('./parseMpesa');

const AIRTEL_HEADER_RE =
  /AIRTEL\s+MONEY\s+STATEMENT|Airtel\s+Money\s+Statement\s+Period|www\.airtelkenya\.com/i;

const AIRTEL_TX_RE =
  /\b([A-Z0-9]{9,14})\b[\s\S]{0,260}?\b(\d{2})-(\d{2})-(\d{2})\s+(\d{1,2}:\d{2}\s*(?:AM|PM))\b/gi;

const MONEY_TOKEN_RE = /(?:Ksh\s*)?-?\d[\d.,]*\.\d{2}/g;

function isAirtelStatementText(text) {
  if (!text || typeof text !== 'string') return false;
  return AIRTEL_HEADER_RE.test(text);
}

function parseMoney(raw) {
  if (!raw) return null;
  const cleaned = String(raw).replace(/Ksh/gi, '').trim();
  if (!cleaned) return null;

  // Handle comma thousands and occasional dot-grouped thousands like "13.859.00"
  let normalized = cleaned.replace(/,/g, '');
  const parts = normalized.split('.');
  if (parts.length > 2) {
    const decimals = parts.pop();
    normalized = `${parts.join('')}.${decimals}`;
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? Math.abs(num) : null;
}

function toIsoDate(dd, mm, yy) {
  const year = Number(yy) >= 70 ? `19${yy}` : `20${yy}`;
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function toTime24(ampmStr) {
  const m = String(ampmStr || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return '00:00:00';
  let hours = Number(m[1]);
  const minutes = m[2];
  const period = m[3].toUpperCase();

  if (period === 'AM') {
    if (hours === 12) hours = 0;
  } else if (period === 'PM') {
    if (hours !== 12) hours += 12;
  }

  return `${String(hours).padStart(2, '0')}:${minutes}:00`;
}

function cleanDescription(segment) {
  return String(segment || '')
    .replace(/\|/g, ' ')
    .replace(/Transaction Successful/gi, ' ')
    .replace(/airtel\s*money|AIRTEL MONEY STATEMENT|INSTANT,\s*SECURE\.\s*BORDERLESS/gi, ' ')
    .replace(/Approved\s+\d{1,2}\s+[A-Za-z]+,\s*\d{4}/gi, ' ')
    .replace(/Airtel Money Statement Period\s*[\dA-Za-z-]+/gi, ' ')
    .replace(/Transaction ID|Transaction Date|Description|Status|Credit|Debit|Balance/gi, ' ')
    .replace(/www\.airtelkenya\.com[\s\S]*$/i, ' ')
    .replace(MONEY_TOKEN_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAirtelStatementText(rawText) {
  const text = String(rawText || '');
  if (!text.trim()) return [];

  // Locate each timestamped Airtel transaction anchor and slice up to the next anchor
  const anchorRe = /\b(\d{2})-(\d{2})-(\d{2})\s+(\d{1,2}:\d{2}\s*(?:AM|PM))\b/gi;
  const anchors = [];
  let match;
  while ((match = anchorRe.exec(text)) !== null) {
    anchors.push({
      index: match.index,
      end: match.index + match[0].length,
      dd: match[1],
      mm: match[2],
      yy: match[3],
      ampm: match[4],
    });
  }

  const results = [];

  for (let i = 0; i < anchors.length; i++) {
    const curr = anchors[i];
    const nextStart = i + 1 < anchors.length ? anchors[i + 1].index : text.length;

    const lookBehind = text.slice(Math.max(0, curr.index - 80), curr.index);
    const sliceWindow = text.slice(curr.index, nextStart);

    // Extract nearby transaction ID if present right before timestamp or at start of slice
    const idCandidates = [...`${lookBehind} ${sliceWindow}`.matchAll(/\b([A-Z0-9]{9,14})\b/g)]
      .map((m) => m[1])
      .filter((id) => !/^(TRANSACTION|SUCCESSFUL|STATEMENT|AIRTELKENYA|BORDERLESS)$/i.test(id));

    const date = toIsoDate(curr.dd, curr.mm, curr.yy);
    const time = toTime24(curr.ampm);
    const datetime = `${date}T${time}`;

    const details = cleanDescription(sliceWindow);
    const amounts = [...sliceWindow.matchAll(MONEY_TOKEN_RE)]
      .map((m) => parseMoney(m[0]))
      .filter((v) => v !== null);

    if (!amounts.length) continue;

    // In Airtel rows, trailing numbers typically include Credit/Debit and Balance
    let credit = null;
    let debit = null;
    let balance = null;

    if (amounts.length >= 3) {
      const [cVal, dVal, bVal] = amounts.slice(-3);
      balance = bVal;
      if (cVal > 0 && dVal === 0) credit = cVal;
      else if (dVal > 0 && cVal === 0) debit = dVal;
      else if (/^Received Money/i.test(details)) credit = cVal || dVal;
      else debit = dVal || cVal;
    } else if (amounts.length === 2) {
      const [firstAmt, balAmt] = amounts;
      balance = balAmt;
      if (/^Received Money/i.test(details)) credit = firstAmt;
      else debit = firstAmt;
    } else {
      if (/^Received Money/i.test(details)) credit = amounts[0];
      else debit = amounts[0];
    }

    const amount = credit != null ? credit : debit;
    const direction = credit != null ? 'in' : 'out';
    if (amount == null || amount <= 0) continue;

    const txId = idCandidates[0] || `AIRTEL-${results.length + 1}-${date}`;

    results.push({
      id: txId,
      date,
      time,
      datetime,
      details: details || 'Airtel Money Transaction',
      amount,
      direction,
      credit,
      debit,
      balance,
      source: 'airtel-money',
    });
  }

  return results;
}

function parseAnyStatementText(rawText) {
  if (isAirtelStatementText(rawText)) {
    const airtelRows = parseAirtelStatementText(rawText);
    if (airtelRows.length) return airtelRows;
  }
  return parseMpesaText(rawText);
}

function parseAnyStatementCsv(csvText) {
  return parseMpesaCsv(csvText);
}

module.exports = {
  isAirtelStatementText,
  parseAirtelStatementText,
  parseAnyStatementText,
  parseAnyStatementCsv,
  txFingerprint,
};
