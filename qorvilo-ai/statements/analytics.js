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

module.exports = { groupByMonth, monthlySummary, budgetView, insights, currentMonth, toDashboardTransactions };
