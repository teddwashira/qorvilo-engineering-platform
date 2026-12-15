'use strict';
// The dashboard sends the AI chat month and category summaries that cover the WHOLE history, plus only
// its most recent transactions. These helpers validate those summaries and rebuild trusted totals from them,
// so the AI never mistakes "the last 150 transactions" for "everything".

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const money = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 1e12 ? n : null; };

function cleanMonthly(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(-60).flatMap((m) => {
    if (!m || typeof m !== 'object' || !MONTH.test(String(m.month))) return [];
    const income = money(m.income); const expenses = money(m.expenses);
    return income === null || expenses === null ? [] : [{ month: String(m.month), income, expenses }];
  });
}

function cleanCategories(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw).slice(0, 50)) {
    const n = money(v);
    if (n !== null) out[String(k).slice(0, 100)] = n;
  }
  return out;
}

// safe: the server's own validated financial data. raw: the untrusted financialData from the request.
function withFullHistory(safe, raw) {
  const monthly = cleanMonthly(raw && raw.monthlySummary);
  if (!monthly.length) return safe; // older client: keep the original behaviour

  const income = monthly.reduce((s, m) => s + m.income, 0);
  const expenses = monthly.reduce((s, m) => s + m.expenses, 0);
  const savings = income - expenses;
  const count = Number(raw.transactionCount);

  return {
    ...safe,
    totalIncome: income,
    totalExpenses: expenses,
    netBalance: savings,
    savings,
    savingsRate: income > 0 ? Number(((savings / income) * 100).toFixed(2)) : 0,
    transactionCount: Number.isInteger(count) && count >= 0 && count <= 1e7 ? count : safe.transactions.length,
    transactionsIncluded: safe.transactions.length,
    monthlySummary: monthly,
    expenseByCategory: cleanCategories(raw.expenseByCategory),
  };
}

module.exports = { withFullHistory, cleanMonthly, cleanCategories };
