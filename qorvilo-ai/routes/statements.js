'use strict';
// Express router. Mount in server.js:  app.use('/api', require('./routes/statements'));
const express = require('express');
const multer = require('multer');
const path = require('path');
const store = require('../statements/store');
const { categorize, CATEGORIES } = require('../statements/categorize');
const { parseStatementText, parseStatementCsv, txFingerprint } = require('../statements/parseMpesa');
const { extractPdfText } = require('../statements/pdfText');
const analytics = require('../statements/analytics');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthParam = (q) => (MONTH.test(q) ? q : analytics.currentMonth());

router.use(express.json());

// Upload a Safaricom statement (PDF or CSV). Body: multipart file, password (optional)
router.post('/statements/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'no_file' });
    const ext = path.extname(req.file.originalname).toLowerCase();
    let parsed;
    if (ext === '.pdf') {
      parsed = parseStatementText(await extractPdfText(req.file.buffer, req.body.password));
    } else if (ext === '.csv') {
      parsed = parseStatementCsv(req.file.buffer.toString('utf8'));
    } else {
      return res.status(400).json({ error: 'unsupported_type', message: 'Upload the M-PESA statement as PDF or CSV.' });
    }
    if (!parsed.length) {
      return res.status(422).json({ error: 'no_transactions', message: 'No transactions found. Is this an M-PESA statement?' });
    }

    const db = store.load();
    const known = new Set(db.transactions.map((t) => txFingerprint(t)));
    let added = 0;
    for (const t of parsed) {
      const fp = txFingerprint(t);
      if (known.has(fp)) continue;
      known.add(fp);
      const c = categorize(t.details, t.direction, db.merchantRules);
      db.transactions.push({ ...t, category: c.category, confidence: c.confidence, merchant: c.merchant, manual: false });
      added++;
    }
    store.save(db);
    res.json({
      added,
      duplicates: parsed.length - added,
      total: db.transactions.length,
      from: parsed[0].date,
      to: parsed[parsed.length - 1].date,
      needsReview: db.transactions.filter((t) => t.confidence === 'low').length,
    });
  } catch (e) {
    if (e.status === 401) return res.status(401).json({ error: e.code });
    console.error('statement upload failed:', e);
    res.status(500).json({ error: 'parse_failed', message: 'Could not read that file.' });
  }
});

// Clear imported statement transactions (optional ?resetRules=1 to also clear learned merchant rules)
router.delete('/statements', (req, res) => {
  const db = store.load();
  const removed = db.transactions.length;
  db.transactions = [];
  if (req.query.resetRules === '1') {
    db.merchantRules = {};
  }
  store.save(db);
  res.json({ ok: true, removed });
});

router.get('/transactions', (req, res) => {
  const month = monthParam(req.query.month);
  const txs = store.load().transactions
    .filter((t) => t.date.startsWith(month))
    .sort((a, b) => b.datetime.localeCompare(a.datetime));
  res.json({ month, categories: CATEGORIES, transactions: txs });
});

// Export filtered statement transactions as JSON or CSV (?month=YYYY-MM&format=csv|json)
router.get('/transactions/export', (req, res) => {
  const month = req.query.month && MONTH.test(req.query.month) ? req.query.month : null;
  const format = String(req.query.format || 'json').toLowerCase();
  const db = store.load();
  const txs = (month ? db.transactions.filter((t) => t.date.startsWith(month)) : db.transactions)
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
    res.setHeader('Content-Disposition', `attachment; filename="qorvilo-mpesa${month ? `-${month}` : ''}.csv"`);
    return res.send([header, ...rows].join('\n'));
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="qorvilo-mpesa${month ? `-${month}` : ''}.json"`);
  return res.json({ exportedAt: new Date().toISOString(), month: month || 'all', count: txs.length, transactions: txs });
});

// Change a category. Learns the merchant and re-applies it to other non-manual transactions.
router.patch('/transactions/:id', (req, res) => {
  const { category } = req.body || {};
  if (!CATEGORIES.includes(category)) return res.status(400).json({ error: 'bad_category' });
  const db = store.load();
  const tx = db.transactions.find((t) => t.id === req.params.id);
  if (!tx) return res.status(404).json({ error: 'not_found' });

  tx.category = category;
  tx.confidence = 'high';
  tx.manual = true;
  let updatedSimilar = 0;
  if (tx.merchant && tx.merchant.length >= 3) {
    db.merchantRules[tx.merchant] = category;
    for (const t of db.transactions) {
      if (t.merchant === tx.merchant && !t.manual && t.category !== category) {
        t.category = category;
        t.confidence = 'high';
        updatedSimilar++;
      }
    }
  }
  store.save(db);
  res.json({ ok: true, updatedSimilar });
});

router.get('/budget', (req, res) => res.json(analytics.budgetView(store.load(), monthParam(req.query.month))));

router.put('/budget', (req, res) => {
  const { budgets, savingsTarget } = req.body || {};
  const db = store.load();
  if (budgets && typeof budgets === 'object') {
    for (const [cat, v] of Object.entries(budgets)) {
      const n = Number(v);
      if (!CATEGORIES.includes(cat) || !Number.isFinite(n) || n < 0) continue;
      db.budgets[cat] = Math.round(n);
    }
  }
  if (savingsTarget !== undefined) {
    const n = Number(savingsTarget);
    if (Number.isFinite(n) && n >= 0) db.savingsTarget = Math.round(n);
  }
  store.save(db);
  res.json({ ok: true });
});

router.get('/insights', (req, res) => res.json({ insights: analytics.insights(store.load(), monthParam(req.query.month)) }));

// The dashboard (app.js) pulls this to merge statement data into its own transaction list.
router.get('/transactions/dashboard', (req, res) => {
  res.json({ transactions: analytics.toDashboardTransactions(store.load().transactions) });
});

// Plug into getTypicalMonthData: completed months with income and expenses.
router.get('/monthly-summary', (req, res) => res.json(analytics.monthlySummary(store.load().transactions)));

module.exports = router;