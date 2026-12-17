const TX_ID_RE = /^[A-Z0-9]{9,14}$/;
const DATE_TIME_RE = /^(\d{2})-(\d{2})-(\d{2})\s+(\d{1,2}:\d{2}\s*(?:AM|PM))$/i;
const MONEY_RE = /^-?\d[\d.,]*\.\d{2}$/;

function isAirtelStatementText(text) {
  if (!text || typeof text !== "string") return false;
  return (
    /AIRTEL\s+MONEY\s+STATEMENT/i.test(text) ||
    /Airtel\s+Money\s+Statement\s+Period/i.test(text)
  );
}

function parseMoneyToken(token) {
  if (!token) return null;
  const cleaned = String(token).trim();
  if (!MONEY_RE.test(cleaned)) return null;

  // Normalize comma thousands and occasional dot-grouped thousands like "13.859.00"
  let normalized = cleaned.replace(/,/g, "");
  const parts = normalized.split(".");
  if (parts.length > 2) {
    const decimals = parts.pop();
    normalized = `${parts.join("")}.${decimals}`;
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? Math.abs(num) : null;
}

function toIsoDate(dd, mm, yy) {
  const year = Number(yy) >= 70 ? `19${yy}` : `20${yy}`;
  return `${year}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
}

function isNoiseLine(line) {
  return (
    /^airtel$/i.test(line) ||
    /^money$/i.test(line) ||
    /^AIRTEL\s+MONEY\s+STATEMENT/i.test(line) ||
    /^(Customer Name|Mobile Number|Email Address|Statement Period|Request Date)\s*:?$/i.test(line) ||
    /^(Opening Balance|Closing Balance|Total Credit|Total Debit)\s*:?$/i.test(line) ||
    /^Approved\s+\d{1,2}\s+[A-Za-z]+,\s*\d{4}/i.test(line) ||
    /^Airtel\s+Money\s+Statement\s+Period/i.test(line) ||
    /^INSTANT,\s*SECURE\./i.test(line) ||
    /^Transaction ID$/i.test(line) ||
    /^Transaction Date$/i.test(line) ||
    /^Description$/i.test(line) ||
    /^Status$/i.test(line) ||
    /^Credit$/i.test(line) ||
    /^Debit$/i.test(line) ||
    /^Balance$/i.test(line) ||
    /^Transaction Successful$/i.test(line) ||
    /^www\.airtelkenya\.com/i.test(line) ||
    /^Disclaimer:/i.test(line) ||
    /^For self-service Dial/i.test(line)
  );
}

function splitTokens(line) {
  return line
    .split(/\s*\|\s*|\t+|\s{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseAirtelStatementText(rawText) {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const transactions = [];
  let current = null;

  function pushCurrent() {
    if (!current) return;
    const details = current.detailParts.join(" ").replace(/\s+/g, " ").trim();
    const amount = current.credit != null ? current.credit : current.debit;
    const direction = current.credit != null ? "in" : "out";

    if (amount != null && current.date) {
      transactions.push({
        id: current.id || `AIRTEL-${transactions.length + 1}`,
        date: current.date,
        time: current.time || "",
        details: details || "Airtel Money Transaction",
        amount,
        direction,
        credit: current.credit,
        debit: current.debit,
        balance: current.balance,
        source: "airtel-money"
      });
    }
    current = null;
  }

  for (const rawLine of lines) {
    if (isNoiseLine(rawLine)) continue;

    const tokens = splitTokens(rawLine);

    // Check if the line starts a new transaction (ID token or DD-MM-YY HH:MM AM/PM timestamp)
    const firstToken = tokens[0] || "";
    const dtMatch = firstToken.match(DATE_TIME_RE) || rawLine.match(DATE_TIME_RE);
    const hasTxId = TX_ID_RE.test(firstToken);

    if (hasTxId || (dtMatch && !current)) {
      pushCurrent();
      current = {
        id: hasTxId ? firstToken : "",
        date: "",
        time: "",
        detailParts: [],
        credit: null,
        debit: null,
        balance: null
      };
    }

    if (!current) continue;

    // Extract date/time, money columns, and description text across tokens
    const moneyValues = [];
    for (const tok of tokens) {
      if (tok === current.id) continue;
      if (/^Transaction Successful$/i.test(tok)) continue;

      const mDt = tok.match(DATE_TIME_RE);
      if (mDt) {
        current.date = toIsoDate(mDt[1], mDt[2], mDt[3]);
        current.time = mDt[4].toUpperCase();
        continue;
      }

      const amt = parseMoneyToken(tok);
      if (amt !== null) {
        moneyValues.push(amt);
        continue;
      }

      if (!/^[A-Z0-9]{10,14}$/.test(tok) || /\s/.test(tok)) {
        current.detailParts.push(tok);
      }
    }

    // In Airtel Money PDFs, rows have Credit, Debit, and Balance columns (or fewer if blank)
    if (moneyValues.length >= 3) {
      const [cVal, dVal, bVal] = moneyValues.slice(-3);
      if (cVal > 0 && current.credit == null) current.credit = cVal;
      if (dVal > 0 && current.debit == null) current.debit = dVal;
      current.balance = bVal;
    } else if (moneyValues.length === 2) {
      const [firstAmt, balAmt] = moneyValues;
      current.balance = balAmt;
      if (current.credit == null && current.debit == null) {
        const descSoFar = current.detailParts.join(" ");
        if (/^Received Money/i.test(descSoFar)) {
          current.credit = firstAmt;
        } else {
          current.debit = firstAmt;
        }
      }
    } else if (moneyValues.length === 1 && current.credit == null && current.debit == null) {
      const descSoFar = current.detailParts.join(" ");
      if (/^Received Money/i.test(descSoFar)) {
        current.credit = moneyValues[0];
      } else {
        current.debit = moneyValues[0];
      }
    }
  }

  pushCurrent();
  return transactions;
}

module.exports = {
  isAirtelStatementText,
  parseAirtelStatementText
};
