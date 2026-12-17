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
    .replace(/\b\d{2}-\d{2}-\d{2}\s+\d{1,2}:\d{2}\s*(?:AM|PM)\b/gi, ' ')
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
  const lines = String(rawText || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const rowRe = /^([A-Z0-9]{9,14})\s+(\d{2}-\d{2}-\d{2})\s+(\d{1,2}:\d{2}\s*(?:AM|PM))(?:\s+(.*))?$/i;
  const results = [];

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(rowRe);
    if (!match) continue;

    const id = match[1];
    const date = toIsoDate(match[2].slice(0, 2), match[2].slice(3, 5), match[2].slice(6, 8));
    const time = toTime24(match[3]);
    const rowParts = [match[4] || ''];

    let j = i + 1;
    while (j < lines.length && !rowRe.test(lines[j]) && !/^(?:1|www\.airtelkenya\.com|Disclaimer:|For self-service)/i.test(lines[j])) {
      rowParts.push(lines[j]);
      j++;
    }

    const rowText = rowParts.join(' ').replace(/\s+/g, ' ').trim();
    const successfulIndex = rowText.search(/Transaction Successful/i);
    if (successfulIndex < 0) continue;

    const description = cleanDescription(rowText.slice(0, successfulIndex));
    const tail = rowText.slice(successfulIndex).replace(/Transaction Successful/i, '').trim();
    const amounts = [...tail.matchAll(/-?\d[\d,.]*\.\d{2}/g)]
      .map((m) => parseMoney(m[0]))
      .filter((value) => value !== null);

    if (amounts.length < 1) continue;

    const balance = amounts.length >= 2 ? amounts[amounts.length - 1] : null;
    const transactionAmount = amounts.length >= 2 ? amounts[0] : amounts[0];
    const isCredit = /\bReceived\b|Received\s+from|Received\s+From/i.test(description);
    const credit = isCredit ? transactionAmount : null;
    const debit = isCredit ? null : transactionAmount;

    results.push({
      id,
      date,
      time,
      datetime: `${date}T${time}`,
      details: description || 'Airtel Money Transaction',
      amount: transactionAmount,
      direction: isCredit ? 'in' : 'out',
      credit,
      debit,
      balance,
      source: 'airtel-money',
    });

    i = j - 1;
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
