'use strict';
// Monthly totals, suggested budgets, the budget view and the "AI" insights.
const { NON_SPENDING } = require('./categorize');

const kes = (n) => `KES ${Math.round(n).toLocaleString('en-KE')}`;
const monthOf = (t) => t.date.slice(0, 7);
const currentMonth = (now = new Date()) => now.toISOString().slice(0, 7);

function groupByMonth(txs) {
  const months = {};
  for (const t of txs) {
    const m = (months[monthOf(t)] ||= { income: 0, expenses: 0, byCategory: {} });
    if (t.category === 'Income') m.income += t.amount;
    if (t.direction === 'out' && !NON_SPENDING.has(t.category)) {
      m.expenses += t.amount;
      m.byCategory[t.category] = (m.byCategory[t.category] || 0) + t.amount;
    }
  }
  return months;
}

// Same shape your getTypicalMonthData needs: [{month, income, expenses}] for completed months.
function monthlySummary(txs, now = new Date()) {
  const cur = currentMonth(now);
  const g = groupByMonth(txs);
  return Object.keys(g).filter((m) => m < cur).sort()
    .map((month) => ({ month, income: g[month].income, expenses: g[month].expenses }));
}

function lastCompleted(g, now, n = 3) {
  const cur = currentMonth(now);
  return Object.keys(g).filter((m) => m < cur).sort().reverse().slice(0, n);
}

function suggestedBudgets(g, now) {
  const months = lastCompleted(g, now);
  const totals = {};
  for (const m of months) for (const [c, v] of Object.entries(g[m].byCategory)) totals[c] = (totals[c] || 0) + v;
  const out = {};
  for (const [c, v] of Object.entries(totals)) out[c] = Math.round(v / months.length / 100) * 100;
  return out;
}

function typicalIncome(g, now) {
  const months = lastCompleted(g, now).filter((m) => g[m].income > 0);
  if (!months.length) return null;
  return months.reduce((s, m) => s + g[m].income, 0) / months.length;
}

function budgetView(db, month, now = new Date()) {
  const g = groupByMonth(db.transactions);
  const sel = g[month] || { income: 0, expenses: 0, byCategory: {} };
  const suggested = suggestedBudgets(g, now);
  const cats = new Set([...Object.keys(sel.byCategory), ...Object.keys(db.budgets), ...Object.keys(suggested)]);

  const rows = [...cats].map((category) => {
    const spent = sel.byCategory[category] || 0;
    const custom = db.budgets[category];
    const budget = custom ?? suggested[category] ?? 0;
    return {
      category, spent, budget, suggested: suggested[category] ?? 0,
      source: custom !== undefined ? 'custom' : 'suggested',
      remaining: budget - spent,
      pct: budget > 0 ? Math.round((spent / budget) * 100) : null,
    };
  }).sort((a, b) => b.spent - a.spent || b.budget - a.budget);

  const income = sel.income || typicalIncome(g, now);
  const savingsTarget = db.savingsTarget || 0;
  const available = income === null ? null : income - savingsTarget;
  const totalBudgeted = rows.reduce((s, r) => s + r.budget, 0);

  return {
    month, rows, income, incomeIsEstimate: !sel.income && income !== null,
    savingsTarget, available, totalBudgeted,
    unassigned: available === null ? null : available - totalBudgeted,
    totalSpent: sel.expenses,
    notEnoughHistory: income === null,
  };
}

function insights(db, month, now = new Date()) {
  const view = budgetView(db, month, now);
  const out = [];
  const monthTx = db.transactions.filter((t) => monthOf(t) === month);

  const review = monthTx.filter((t) => t.confidence === 'low' && !t.manual).length;
  if (review) out.push({ type: 'review', text: `${review} transaction${review > 1 ? 's need' : ' needs'} a category check. Fixing ${review > 1 ? 'them' : 'it'} teaches Qorvilo your habits.` });

  if (view.totalSpent > 0) {
    const top = view.rows[0];
    out.push({ type: 'top', text: `${top.category} is your biggest expense: ${kes(top.spent)} (${Math.round((top.spent / view.totalSpent) * 100)}% of spending).` });
  }

  for (const r of view.rows) if (r.budget > 0 && r.spent > r.budget) {
    out.push({ type: 'over', text: `${r.category} is over budget by ${kes(r.spent - r.budget)}.` });
  }

  // Month-end projection (current month only, after day 5 so it isn't noise)
  if (month === currentMonth(now) && now.getDate() >= 5) {
    const [y, m] = month.split('-').map(Number);
    const days = new Date(y, m, 0).getDate();
    for (const r of view.rows) {
      if (r.budget > 0 && r.spent <= r.budget) {
        const projected = (r.spent / now.getDate()) * days;
        if (projected > r.budget * 1.1) out.push({ type: 'pace', text: `At this pace ${r.category} will reach about ${kes(projected)} by month end, above your ${kes(r.budget)} budget.` });
      }
    }
  }

  const fuliza = monthTx.filter((t) => /fuliza|overdraft of credit/i.test(t.details) && t.direction === 'in');
  if (fuliza.length) out.push({ type: 'fuliza', text: `You used Fuliza ${fuliza.length} time${fuliza.length > 1 ? 's' : ''} (${kes(fuliza.reduce((s, t) => s + t.amount, 0))}). Fuliza fees add up quickly.` });

  // Recurring payments: same payee, 3+ different months, similar amount
  const byPayee = {};
  for (const t of db.transactions) {
    if (t.direction !== 'out' || NON_SPENDING.has(t.category) || !t.merchant) continue;
    (byPayee[t.merchant] ||= []).push(t);
  }
  const recurring = Object.entries(byPayee)
    .map(([merchant, list]) => ({ merchant, months: new Set(list.map(monthOf)).size, avg: list.reduce((s, t) => s + t.amount, 0) / list.length }))
    .filter((r) => r.months >= 3).sort((a, b) => b.avg - a.avg).slice(0, 3);
  for (const r of recurring) out.push({ type: 'recurring', text: `Likely recurring: ${r.merchant} (about ${kes(r.avg)} per payment, seen in ${r.months} months).` });

  if (view.unassigned !== null && view.unassigned < 0) out.push({ type: 'plan', text: `Your budgets total ${kes(view.totalBudgeted)}, which is ${kes(-view.unassigned)} more than you have after your savings target.` });
  return out;
}

const LOAN_PURPOSES = {
  personal: {
    type: 'Regulated personal installment loan',
    guidance: 'Compare the annual rate, all fees, total repayment and early-repayment terms before accepting.',
  },
  emergency: {
    type: 'Emergency funding or a small personal installment loan',
    guidance: 'Check savings or a payment plan first. If borrowing is unavoidable, compare the full cost and avoid repeat short-term borrowing.',
  },
  business: {
    type: 'Business working-capital loan',
    guidance: 'Match repayments to reliable business cash flow and keep business borrowing separate from essential household spending.',
  },
  asset: {
    type: 'Asset-finance loan',
    guidance: 'Compare the deposit, total cost, insurance and what happens to the asset if you miss payments.',
  },
  education: {
    type: 'Education loan or institution payment plan',
    guidance: 'Compare disbursement timing, fees and repayment start dates against the school or institution payment plan.',
  },
  consolidation: {
    type: 'Debt-consolidation loan',
    guidance: 'Consolidate only if the total cost after fees is lower; a longer term can increase the total you repay.',
  },
};

function loanAssessment(txs, options = {}, now = new Date()) {
  const purpose = Object.prototype.hasOwnProperty.call(LOAN_PURPOSES, options.purpose)
    ? options.purpose
    : 'personal';
  const annualRatePct = Number.isFinite(options.annualRatePct) ? options.annualRatePct : 18;
  const termMonths = Number.isInteger(options.termMonths) ? options.termMonths : 12;
  const requestedAmount = Number.isFinite(options.requestedAmount) && options.requestedAmount > 0
    ? options.requestedAmount
    : null;
  const current = currentMonth(now);
  const byMonth = {};

  for (const t of txs) {
    if (!t.date || monthOf(t) >= current) continue;
    const month = (byMonth[monthOf(t)] ||= { income: 0, outflow: 0 });
    if (t.direction === 'in' && t.category === 'Income') month.income += Number(t.amount) || 0;
    if (t.direction === 'out' && t.category !== 'Reversal') month.outflow += Number(t.amount) || 0;
  }

  const months = Object.keys(byMonth).sort().reverse().slice(0, 3);
  const historyMonths = months.length;
  const averageMonthlyIncome = historyMonths
    ? months.reduce((sum, month) => sum + byMonth[month].income, 0) / historyMonths
    : null;
  const averageMonthlyOutflow = historyMonths
    ? months.reduce((sum, month) => sum + byMonth[month].outflow, 0) / historyMonths
    : null;
  const hasIncomeOverride = Number.isFinite(options.monthlyIncome);
  const hasOutflowOverride = Number.isFinite(options.monthlyOutflow);
  const monthlyIncome = hasIncomeOverride ? options.monthlyIncome : averageMonthlyIncome;
  const monthlyOutflow = hasOutflowOverride ? options.monthlyOutflow : averageMonthlyOutflow;
  const manualValuesDiffer =
    (hasIncomeOverride && Math.round(options.monthlyIncome) !== Math.round(averageMonthlyIncome ?? NaN)) ||
    (hasOutflowOverride && Math.round(options.monthlyOutflow) !== Math.round(averageMonthlyOutflow ?? NaN));
  const hasCashflow = (monthlyIncome !== null && monthlyOutflow !== null) &&
    (historyMonths > 0 || (hasIncomeOverride && hasOutflowOverride));
  const monthlySurplus = hasCashflow ? monthlyIncome - monthlyOutflow : null;
  const maxMonthlyPayment = hasCashflow && monthlyIncome > 0 && monthlySurplus > 0
    ? Math.floor(Math.min(monthlySurplus * 0.3, monthlyIncome * 0.2))
    : 0;
  const monthlyRate = annualRatePct / 1200;
  const estimatePrincipal = (payment) => {
    if (payment <= 0) return 0;
    if (monthlyRate === 0) return Math.floor(payment * termMonths);
    return Math.floor(payment * (1 - Math.pow(1 + monthlyRate, -termMonths)) / monthlyRate);
  };
  const estimatedMaxLoan = estimatePrincipal(maxMonthlyPayment);
  const estimatedMonthlyPayment = requestedAmount === null
    ? null
    : monthlyRate === 0
      ? requestedAmount / termMonths
      : requestedAmount * monthlyRate / (1 - Math.pow(1 + monthlyRate, -termMonths));
  const estimatedTotalRepayment = estimatedMonthlyPayment === null
    ? null
    : Math.ceil(estimatedMonthlyPayment * termMonths);
  const cashflowStatus = !hasCashflow
    ? 'limited_data'
    : monthlyIncome <= 0
      ? 'no_income'
      : maxMonthlyPayment <= 0
        ? 'no_surplus'
        : requestedAmount === null
          ? 'amount_available'
          : estimatedMonthlyPayment <= maxMonthlyPayment
            ? 'within_limit'
            : 'above_limit';
  const purposeAdvice = LOAN_PURPOSES[purpose];

  return {
    purpose,
    recommendedType: purposeAdvice.type,
    purposeGuidance: purposeAdvice.guidance,
    historyMonths,
    dataConfidence: manualValuesDiffer && (hasIncomeOverride || hasOutflowOverride)
      ? 'self_reported'
      : historyMonths >= 3
        ? 'better'
        : historyMonths > 0
          ? 'limited'
          : 'none',
    averageMonthlyIncome: averageMonthlyIncome === null ? null : Math.round(averageMonthlyIncome),
    averageMonthlyOutflow: averageMonthlyOutflow === null ? null : Math.round(averageMonthlyOutflow),
    monthlyIncome: monthlyIncome === null ? null : Math.round(monthlyIncome),
    monthlyOutflow: monthlyOutflow === null ? null : Math.round(monthlyOutflow),
    monthlySurplus: monthlySurplus === null ? null : Math.round(monthlySurplus),
    maxMonthlyPayment,
    estimatedMaxLoan,
    requestedAmount,
    annualRatePct,
    termMonths,
    estimatedMonthlyPayment: estimatedMonthlyPayment === null ? null : Math.ceil(estimatedMonthlyPayment),
    estimatedTotalRepayment,
    estimatedFinanceCost: estimatedTotalRepayment === null
      ? null
      : Math.max(0, estimatedTotalRepayment - requestedAmount),
    cashflowStatus,
  };
}

// Statement rows -> the shape app.js keeps in localStorage ({id, description, amount, category, type, date}).
// Only real income and real spending are exported; loans, savings moves and reversals would distort totals.
function toDashboardTransactions(txs) {
  return txs
    .filter((t) => (t.direction === 'in' && t.category === 'Income') || (t.direction === 'out' && !NON_SPENDING.has(t.category)))
    .map((t) => ({
      id: `mpesa-${t.id}`, description: t.details, amount: t.amount,
      category: t.category, type: t.direction === 'in' ? 'income' : 'expense', date: t.date,
    }));
}

module.exports = {
  groupByMonth,
  monthlySummary,
  budgetView,
  insights,
  currentMonth,
  loanAssessment,
  toDashboardTransactions,
};
