'use strict';
// Express router. Mount in server.js:  app.use('/api', require('./routes/statements'));
const express = require('express');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const { db, getWorkspace } = require('../db');
const { categorize, CATEGORIES } = require('../statements/categorize');
const {
  parseAnyStatementText,
  parseAnyStatementCsv,
  txFingerprint,
} = require('../statements/parseStatement');
const { extractPdfText } = require('../statements/pdfText');
const analytics = require('../statements/analytics');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthParam = (q) => (MONTH.test(q) ? q : analytics.currentMonth());

router.use(express.json());
router.use((req, res, next) => {
  if (!req.qorviloCustomer) {
    return res.status(401).json({ error: 'Sign in to access your financial data.' });
  }
  next();
});

function saveWorkspace(customerId, workspace) {
  const save = db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO customer_workspaces (customer_id) VALUES (?)').run(customerId);
    db.prepare(`
      UPDATE customer_workspaces
      SET budgets_json = ?, merchant_rules_json = ?, savings_target = ?
      WHERE customer_id = ?
    `).run(
      JSON.stringify(workspace.budgets || {}),
      JSON.stringify(workspace.merchantRules || {}),
      Math.max(0, Number(workspace.savingsTarget) || 0),
      customerId
    );
    db.prepare('DELETE FROM transactions WHERE customer_id = ?').run(customerId);
    const insert = db.prepare(`
      INSERT INTO transactions
        (id, customer_id, date, time, datetime, details, amount, direction, category, merchant, confidence, manual)
      VALUES
        (@id, @customer_id, @date, @time, @datetime, @details, @amount, @direction, @category, @merchant, @confidence, @manual)
    `);
    for (const transaction of workspace.transactions || []) {
      insert.run({
        id: String(transaction.id),
        customer_id: customerId,
        date: String(transaction.date),
        time: String(transaction.time || '00:00:00'),
        datetime: String(transaction.datetime || `${transaction.date}T${transaction.time || '00:00:00'}`),
        details: String(transaction.details || ''),
        amount: Number(transaction.amount),
        direction: String(transaction.direction || ''),
        category: String(transaction.category || 'Other'),
        merchant: String(transaction.merchant || ''),
        confidence: String(transaction.confidence || 'low'),
        manual: transaction.manual ? 1 : 0,
      });
    }
  });
  save();
}

function customerWorkspace(req) {
  return getWorkspace(req.qorviloCustomer.id);
}

// Upload an M-PESA or Airtel Money statement (PDF or CSV). Body: multipart file, password (optional)
router.post('/statements/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'no_file' });
    const ext = path.extname(req.file.originalname).toLowerCase();
    let parsed;

    if (ext === '.pdf') {
      const pdfText = await extractPdfText(req.file.buffer, req.body.password);
      parsed = parseAnyStatementText(pdfText);
    } else if (ext === '.csv') {
      parsed = parseAnyStatementCsv(req.file.buffer.toString('utf8'));
    } else {
      return res.status(400).json({
        error: 'unsupported_type',
        message: 'Upload your M-PESA or Airtel Money statement as PDF or CSV.',
      });
    }

    if (!Array.isArray(parsed) || !parsed.length) {
      return res.status(422).json({
        error: 'no_transactions',
        message: 'No transactions found. Is this a supported M-PESA or Airtel Money statement?',
      });
    }

    const workspace = customerWorkspace(req);
    const known = new Set(workspace.transactions.map((t) => txFingerprint(t)));
    const usedIds = new Set(workspace.transactions.map((t) => String(t.id)));
    let added = 0;

    for (const t of parsed) {
      const fp = txFingerprint(t);
      if (known.has(fp)) continue;
      known.add(fp);
      let id = String(t.id);
      if (usedIds.has(id)) {
        const suffix = crypto.createHash('sha256').update(fp).digest('hex').slice(0, 12);
        id = `${id}~qorvilo-${suffix}`;
        let collision = 1;
        while (usedIds.has(id)) {
          id = `${String(t.id)}~qorvilo-${suffix}-${collision++}`;
        }
      }
      usedIds.add(id);
      const c = categorize(t.details, t.direction, workspace.merchantRules);
      workspace.transactions.push({
        ...t,
        id,
        category: c.category,
        confidence: c.confidence,
        merchant: c.merchant,
        manual: false,
      });
      added++;
    }

    saveWorkspace(req.qorviloCustomer.id, workspace);
    res.json({
      added,
      duplicates: parsed.length - added,
      total: workspace.transactions.length,
      from: parsed[0].date,
      to: parsed[parsed.length - 1].date,
      needsReview: workspace.transactions.filter((t) => t.confidence === 'low').length,
    });
  } catch (e) {
    if (e.status === 401) return res.status(401).json({ error: e.code });
    console.error('statement upload failed:', e);
    res.status(500).json({ error: 'parse_failed', message: 'Could not read that file.' });
  }
});

// Clear imported statement transactions (optional ?resetRules=1 to also clear learned merchant rules)
router.delete('/statements', (req, res) => {
  const workspace = customerWorkspace(req);
  const removed = workspace.transactions.length;
  workspace.transactions = [];
  if (req.query.resetRules === '1') {
    workspace.merchantRules = {};
  }
  saveWorkspace(req.qorviloCustomer.id, workspace);
  res.json({ ok: true, removed });
});

router.get('/transactions', (req, res) => {
  const month = monthParam(req.query.month);
  const txs = customerWorkspace(req).transactions
    .filter((t) => t.date.startsWith(month))
    .sort((a, b) => b.datetime.localeCompare(a.datetime));
  res.json({ month, categories: CATEGORIES, transactions: txs });
});

// Export filtered statement transactions as JSON or CSV (?month=YYYY-MM&format=csv|json)
router.get('/transactions/export', (req, res) => {
  const month = req.query.month && MONTH.test(req.query.month) ? req.query.month : null;
  const format = String(req.query.format || 'json').toLowerCase();
  const transactions = customerWorkspace(req).transactions;
  const txs = (month ? transactions.filter((t) => t.date.startsWith(month)) : transactions)
    .slice()
    .sort((a, b) => a.datetime.localeCompare(b.datetime));

  if (format === 'csv') {
    const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['id', 'date', 'time', 'direction', 'amount', 'category', 'confidence', 'merchant', 'details'].join(',');
    const rows = txs.map((t) => [
      csvEscape(t.id),
      csvEscape(t.date),
      csvEscape(t.time),
      csvEscape(t.direction),
      csvEscape(t.amount),
      csvEscape(t.category),
      csvEscape(t.confidence),
      csvEscape(t.merchant),
      csvEscape(t.details),
    ].join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="qorvilo-statements${month ? `-${month}` : ''}.csv"`);
    return res.send([header, ...rows].join('\n'));
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="qorvilo-statements${month ? `-${month}` : ''}.json"`);
  return res.json({ exportedAt: new Date().toISOString(), month: month || 'all', count: txs.length, transactions: txs });
});

// Change a category. Learns the merchant and re-applies it to other non-manual transactions.
router.patch('/transactions/:id', (req, res) => {
  const { category } = req.body || {};
  if (!CATEGORIES.includes(category)) return res.status(400).json({ error: 'bad_category' });
  const workspace = customerWorkspace(req);
  const tx = workspace.transactions.find((t) => t.id === req.params.id);
  if (!tx) return res.status(404).json({ error: 'not_found' });

  tx.category = category;
  tx.confidence = 'high';
  tx.manual = true;
  let updatedSimilar = 0;
  if (tx.merchant && tx.merchant.length >= 3) {
    workspace.merchantRules[tx.merchant] = category;
    for (const t of workspace.transactions) {
      if (t.merchant === tx.merchant && !t.manual && t.category !== category) {
        t.category = category;
        t.confidence = 'high';
        updatedSimilar++;
      }
    }
  }
  saveWorkspace(req.qorviloCustomer.id, workspace);
  res.json({ ok: true, updatedSimilar });
});

router.get('/budget', (req, res) => res.json(analytics.budgetView(customerWorkspace(req), monthParam(req.query.month))));

router.put('/budget', (req, res) => {
  const { budgets, savingsTarget } = req.body || {};
  const workspace = customerWorkspace(req);
  if (budgets && typeof budgets === 'object') {
    for (const [cat, v] of Object.entries(budgets)) {
      const n = Number(v);
      if (!CATEGORIES.includes(cat) || !Number.isFinite(n) || n < 0) continue;
      workspace.budgets[cat] = Math.round(n);
    }
  }
  if (savingsTarget !== undefined) {
    const n = Number(savingsTarget);
    if (Number.isFinite(n) && n >= 0) workspace.savingsTarget = Math.round(n);
  }
  saveWorkspace(req.qorviloCustomer.id, workspace);
  res.json({ ok: true });
});

router.get('/loan-assessment', (req, res) => {
  const purpose = req.query.purpose || 'personal';
  const purposes = ['personal', 'emergency', 'business', 'asset', 'education', 'consolidation'];
  if (typeof purpose !== 'string' || !purposes.includes(purpose)) {
    return res.status(400).json({ error: 'bad_loan_input', message: 'Choose a supported loan purpose.' });
  }

  const specs = {
    requestedAmount: { min: 0, max: 1000000000 },
    annualRatePct: { min: 0, max: 100 },
    termMonths: { min: 1, max: 120, integer: true },
    monthlyIncome: { min: 0, max: 1000000000 },
    monthlyOutflow: { min: 0, max: 1000000000 },
  };
  const options = { purpose };
  for (const [name, spec] of Object.entries(specs)) {
    const raw = req.query[name];
    if (raw === undefined || raw === '') continue;
    const value = Number(raw);
    if (
      !Number.isFinite(value) ||
      value < spec.min ||
      value > spec.max ||
      (spec.integer && !Number.isInteger(value))
    ) {
      return res.status(400).json({ error: 'bad_loan_input', message: `Enter a valid ${name}.` });
    }
    options[name] = value;
  }

  res.json(analytics.loanAssessment(customerWorkspace(req).transactions, options));
});

router.get('/insights', (req, res) => res.json({ insights: analytics.insights(customerWorkspace(req), monthParam(req.query.month)) }));

// The dashboard (app.js) pulls this to merge statement data into its own transaction list.
router.get('/transactions/dashboard', (req, res) => {
  res.json({ transactions: analytics.toDashboardTransactions(customerWorkspace(req).transactions) });
});

// Plug into getTypicalMonthData: completed months with income and expenses.
router.get('/monthly-summary', (req, res) => res.json(analytics.monthlySummary(customerWorkspace(req).transactions)));

module.exports = router;
