'use strict';
// Run: node statements/test-statements.js   (uses synthetic data, no real statement needed)
process.env.QORVILO_DB = require('path').join(require('os').tmpdir(), `qorvilo-test-${Date.now()}.json`);
const assert = require('assert');
const { parseStatementText, parseStatementCsv, txFingerprint } = require('./parseMpesa');
const { parseAirtelStatementText } = require('./parseStatement');
const { categorize, merchantKey } = require('./categorize');
const analytics = require('./analytics');

let n = 0;
const row = (d, details, inn, out, bal, status = 'Completed') =>
  `QA${String(++n).padStart(8, '0')} ${d} ${details} ${status} ${inn} ${out} ${bal}`;

// 4 months of fake data: Aug-Oct complete, Nov "current"
const text = [
  row('2026-08-01 09:00:00', 'Business Payment from 123456 - ACME LTD Salary', '60,000.00', '0.00', '61,000.00'),
  row('2026-08-02 10:00:00', 'Pay Bill to 888880 - KPLC PREPAID Acc. 123', '0.00', '2,000.00', '59,000.00'),
  row('2026-08-03 12:10:00', 'Merchant Payment to 5012345 - NAIVAS WESTLANDS', '0.00', '4,500.00', '54,500.00'),
  row('2026-08-04 13:00:00', 'Customer Transfer to - 2547****123 JANE WANJIKU', '0.00', '15,000.00', '39,500.00'),
  row('2026-08-04 13:00:00', 'Customer Transfer Fee', '0.00', '33.00', '39,467.00'),
  row('2026-09-01 09:00:00', 'Business Payment from 123456 - ACME LTD Salary', '60,000.00', '0.00', '99,467.00'),
  row('2026-09-03 12:10:00', 'Merchant Payment to 5012345 - NAIVAS WESTLANDS', '0.00', '5,500.00', '93,967.00'),
  row('2026-09-04 13:00:00', 'Customer Transfer to - 2547****123 JANE WANJIKU', '0.00', '15,000.00', '78,967.00'),
  row('2026-09-10 19:00:00', 'Merchant Payment to 777111 - JAVA HOUSE', '0.00', '1,200.00', '77,767.00'),
  row('2026-10-01 09:00:00', 'Business Payment from 123456 - ACME LTD Salary', '60,000.00', '0.00', '137,767.00'),
  row('2026-10-03 12:10:00', 'Merchant Payment to 5012345 - NAIVAS WESTLANDS', '0.00', '6,500.00', '131,267.00'),
  row('2026-10-04 13:00:00', 'Customer Transfer to - 2547****123 JANE WANJIKU', '0.00', '15,000.00', '116,267.00'),
  row('2026-10-12 19:00:00', 'Merchant Payment to 777111 - JAVA HOUSE', '0.00', '1,800.00', '114,467.00'),
  row('2026-10-15 08:00:00', 'OverDraft of Credit Party', '500.00', '0.00', '114,967.00'),
  row('2026-10-16 08:00:00', 'Airtime Purchase', '0.00', '100.00', '114,867.00'),
  row('2026-10-17 08:00:00', 'Customer Withdrawal At Agent Till 123456 - JOHN KAMAU', '0.00', '3,000.00', '111,867.00'),
  row('2026-10-20 08:00:00', 'Merchant Payment to 999 - MYSTERY SHOP XYZ', '0.00', '700.00', '111,167.00', 'Failed'),
  row('2026-10-21 08:00:00', 'Merchant Payment to 888 - ZZZ ENTERPRISES', '0.00', '650.00', '110,517.00'),
  row('2026-11-02 08:00:00', 'Merchant Payment to 777111 - JAVA HOUSE', '0.00', '900.00', '109,617.00'),
].join('\n');

// 1. parsing
const txs = parseStatementText(text);
assert.strictEqual(txs.length, 18, 'failed rows are skipped (19 rows - 1 failed)');
assert.strictEqual(txs[0].direction, 'in');
assert.strictEqual(txs[1].amount, 2000);
assert.deepStrictEqual(parseStatementText(text + '\n' + text).length, 18, 'duplicates removed');

// 2. 2-number rows resolve direction from the balance movement
const two = parseStatementText('QX00000001 2026-08-01 09:00:00 Funds received from - 2547****9 BOB Completed 1,000.00 5,000.00 QX00000002 2026-08-02 09:00:00 Pay Bill to 1 - FOO Completed 200.00 4,800.00');
assert.deepStrictEqual(two.map((t) => t.direction), ['in', 'out']);
const signedDebit = parseStatementText('QX00000003 2026-08-03 09:00:00 Transaction Completed -7,800.00 3,016.56');
assert.strictEqual(signedDebit[0].direction, 'out', 'explicitly negative amount is a debit');
assert.strictEqual(signedDebit[0].amount, 7800);
assert.strictEqual(
  txFingerprint({ ...signedDebit[0], id: `${signedDebit[0].id}~qorvilo-abcdef123456` }),
  txFingerprint(signedDebit[0]),
  'generated storage ID suffixes preserve duplicate detection'
);

// 3. CSV
const csv = parseStatementCsv('Receipt No,Completion Time,Details,Transaction Status,Paid In,Withdrawn,Balance\nCSV0000001,2026-08-01 09:00:00,"Merchant Payment to 5 - NAIVAS, WESTLANDS",Completed,0.00,"1,500.00","8,500.00"');
assert.strictEqual(csv[0].amount, 1500);

// 3b. Airtel PDF text
const airtel = parseAirtelStatementText([
  'AIRTEL MONEY STATEMENT',
  'H3UBPXWE16R 02-12-26 05:08 PM Bundle purchase for self via Airtel Transaction Successful 20.00 17,341.00',
  'Money Bundle',
  '23UOG9K95PB 11-12-26 11:11 PM Received From 000006938 Google Transaction Successful 10.00 16,278.00',
  'Via D-Local',
].join('\n'));
assert.strictEqual(airtel.length, 2);
assert.strictEqual(airtel[0].amount, 20);
assert.strictEqual(airtel[0].direction, 'out');
assert.strictEqual(airtel[0].balance, 17341);
assert.strictEqual(airtel[1].amount, 10);
assert.strictEqual(airtel[1].direction, 'in');
assert.strictEqual(airtel[1].balance, 16278);

// 4. categorising
const cat = (d, dir = 'out', l = {}) => categorize(d, dir, l).category;
assert.strictEqual(cat('Pay Bill to 888880 - KPLC PREPAID Acc. 123'), 'Utilities');
assert.strictEqual(cat('Merchant Payment to 5 - NAIVAS WESTLANDS'), 'Groceries');
assert.strictEqual(cat('Merchant Payment to 5 - JAVA HOUSE'), 'Restaurants');
assert.strictEqual(cat('Customer Transfer Fee'), 'Fees & Charges');
assert.strictEqual(cat('Airtime Purchase'), 'Airtime & Data');
assert.strictEqual(cat('Customer Withdrawal At Agent Till 1 - JOHN'), 'Cash Withdrawal');
assert.strictEqual(cat('Customer Transfer to - 2547****123 JANE'), 'Transfers');
assert.strictEqual(cat('Pay Bill to 1 - Greenfield School Fees'), 'Education');
assert.strictEqual(cat('Merchant Payment to 9 - ZZZ ENTERPRISES'), 'Other');
assert.strictEqual(cat('OverDraft of Credit Party', 'in'), 'Savings & Loans');
assert.strictEqual(cat('Business Payment from 1 - ACME Salary', 'in'), 'Income');
assert.strictEqual(merchantKey('Customer Transfer to - 2547****123 JANE WANJIKU'), 'JANE WANJIKU');
assert.strictEqual(merchantKey('Pay Bill to 888880 - KPLC PREPAID Acc. 123'), 'KPLC PREPAID');
// learned rule beats keywords
assert.strictEqual(cat('Customer Transfer to - 2547****123 JANE WANJIKU', 'out', { 'JANE WANJIKU': 'Rent' }), 'Rent');

// 5. analytics on a fake DB
const db = { transactions: [], merchantRules: {}, budgets: {}, savingsTarget: 5000 };
for (const t of txs) {
  const c = categorize(t.details, t.direction, db.merchantRules);
  db.transactions.push({ ...t, category: c.category, confidence: c.confidence, merchant: c.merchant, manual: false });
}
const now = new Date('2026-11-10T10:00:00Z');
const loanEstimate = analytics.loanAssessment(db.transactions, {
  purpose: 'education', requestedAmount: 100000, annualRatePct: 18, termMonths: 12,
}, now);
assert.strictEqual(loanEstimate.historyMonths, 3);
assert.strictEqual(loanEstimate.monthlyIncome, 60000);
assert.strictEqual(loanEstimate.cashflowStatus, 'within_limit');
assert.strictEqual(loanEstimate.recommendedType, 'Education loan or institution payment plan');
assert.strictEqual(loanEstimate.dataConfidence, 'better');
assert.strictEqual(analytics.loanAssessment(db.transactions, {
  monthlyIncome: 60000, monthlyOutflow: loanEstimate.averageMonthlyOutflow,
}, now).dataConfidence, 'better');
const manualLoanEstimate = analytics.loanAssessment([], {
  monthlyIncome: 100000, monthlyOutflow: 50000, requestedAmount: 100000,
  annualRatePct: 18, termMonths: 12,
}, now);
assert.strictEqual(manualLoanEstimate.dataConfidence, 'self_reported');
assert.strictEqual(manualLoanEstimate.maxMonthlyPayment, 15000);
assert.strictEqual(manualLoanEstimate.cashflowStatus, 'within_limit');
assert.strictEqual(analytics.loanAssessment([], {}, now).cashflowStatus, 'limited_data');
const summary = analytics.monthlySummary(db.transactions, now);
assert.deepStrictEqual(summary.map((s) => s.month), ['2026-08', '2026-09', '2026-10']);
assert.strictEqual(summary[0].income, 60000);
assert.strictEqual(summary[0].expenses, 2000 + 4500 + 15000 + 33);

const view = analytics.budgetView(db, '2026-11', now);
assert.strictEqual(view.income, 60000);
assert.ok(view.incomeIsEstimate, 'no Nov salary yet -> typical month income');
assert.strictEqual(view.available, 55000);
const groceries = view.rows.find((r) => r.category === 'Groceries');
assert.strictEqual(groceries.suggested, 5500, 'avg of 4500, 5500, 6500');
db.budgets.Restaurants = 800;
const v2 = analytics.budgetView(db, '2026-11', now);
const rest = v2.rows.find((r) => r.category === 'Restaurants');
assert.strictEqual(rest.source, 'custom');
assert.strictEqual(rest.spent, 900);
assert.ok(rest.pct > 100);

const tips = analytics.insights(db, '2026-11', now).map((i) => i.type);
assert.ok(tips.includes('over'), 'over-budget insight');
const tipsOct = analytics.insights(db, '2026-10', now).map((i) => i.type);
assert.ok(tipsOct.includes('review') && tipsOct.includes('fuliza') && tipsOct.includes('recurring'));
assert.ok(view.rows.every((r) => !['Income', 'Savings & Loans', 'Reversal'].includes(r.category)));

// 6. dashboard export: only real income and real spending, in app.js's shape
const exp = analytics.toDashboardTransactions(db.transactions);
assert.ok(exp.every((t) => t.id.startsWith('mpesa-') && ['income', 'expense'].includes(t.type) && /^\d{4}-\d{2}-\d{2}$/.test(t.date)));
assert.ok(!exp.some((t) => ['Savings & Loans', 'Reversal'].includes(t.category)), 'loans/reversals excluded');
assert.strictEqual(exp.filter((t) => t.type === 'income').length, 3);
assert.strictEqual(exp.length, db.transactions.length - 1 /* Fuliza inflow */, 'only the Fuliza inflow is dropped');

// 7. chat data: summaries are validated and totals rebuilt from the full history
const { withFullHistory } = require('./chatData');
const safe = { currency: 'KES', totalIncome: 1, totalExpenses: 1, transactions: [{ amount: 5 }, { amount: 6 }], transactionCount: 2 };
const rebuilt = withFullHistory(safe, {
  transactionCount: 900,
  monthlySummary: [
    { month: '2026-09', income: 60000, expenses: 20000 }, { month: '2026-10', income: 60000, expenses: 30000 },
    { month: '2026-13', income: 1, expenses: 1 }, { month: '2026-11', income: -5, expenses: 1 }, { month: '2026-12', income: 'x', expenses: 1 }, null,
  ],
  expenseByCategory: { Groceries: 12000, ['A'.repeat(300)]: 5, Bad: -1, Nan: 'abc' },
});
assert.strictEqual(rebuilt.totalIncome, 120000);
assert.strictEqual(rebuilt.totalExpenses, 50000);
assert.strictEqual(rebuilt.savingsRate, 58.33);
assert.strictEqual(rebuilt.monthlySummary.length, 2, 'invalid months dropped');
assert.strictEqual(rebuilt.transactionCount, 900);
assert.strictEqual(rebuilt.transactionsIncluded, 2);
assert.deepStrictEqual(Object.keys(rebuilt.expenseByCategory).map((k) => k.length), [9, 100], 'bad values dropped, long keys cut');
assert.strictEqual(withFullHistory(safe, {}), safe, 'old clients unchanged');

console.log('All statement tests passed (', txs.length, 'transactions parsed )');
