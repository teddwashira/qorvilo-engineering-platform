'use strict';
// Express router. Mount in server.js:  app.use('/api', require('./routes/statements'));
const express = require('express');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const { db, getWorkspace } = require('../db');
const {
  CATEGORIES,
} = require('../statements/categorize');
const {
  parseAnyStatementText,
  parseAnyStatementCsv,
  isAirtelStatementText,
} = require('../statements/parseStatement');
const { parseStatementPagesDetailed } = require('../statements/parseMpesa');
const { extractPdfDocument } = require('../statements/pdfText');
const analytics = require('../statements/analytics');

const router = express.Router();
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const IMPORT_TTL_MS = 24 * 60 * 60 * 1000;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});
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

function safeError(code, status, message) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  error.publicMessage = message;
  return error;
}

function isValidDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date;
}

function normalizeExtractionRow(transaction, index, source) {
  const amount = Number(transaction.amount);
  const amountMinor = Math.round(amount * 100);
  const date = String(transaction.date || '');
  const originalDescription = String(
    transaction.originalDescription ?? transaction.details ?? ''
  );
  const normalizedDescription = String(
    transaction.normalizedDescription ??
      transaction.details ??
      originalDescription.replace(/\s+/g, ' ').trim()
  );
  const direction = ['in', 'out'].includes(transaction.direction)
    ? transaction.direction
    : null;

  const reference = String(
    transaction.transactionReference ?? transaction.id ?? ''
  ).trim();

  const pageNumber = Number(transaction.pageNumber);

  if (
    !isValidDate(date) ||
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    !originalDescription.trim()
  ) {
    return null;
  }

  const row = {
    rowNumber: index + 1,
    originalDescription,
    normalizedDescription,
    date,
    amount: amountMinor / 100,
    amountMinor,
    direction,
    transactionReference: reference || null,
    statementStatus: transaction.status || null,
    extractionSource: {
      format: source,
      pageNumber: Number.isInteger(pageNumber) && pageNumber > 0
        ? pageNumber
        : null,
    },
  };
  return row;
}

function cleanupExpiredImports(now = Date.now()) {
  db.prepare('DELETE FROM mpesa_imports WHERE expires_at <= ?').run(now);
}

cleanupExpiredImports();
const importCleanupTimer = setInterval(cleanupExpiredImports, 60 * 60 * 1000);
importCleanupTimer.unref();

function stagedStatement(customerId, importId) {
  const imported = db.prepare(`
    SELECT id, source, status, expires_at, transaction_count, rejected_count, ignored_count
    FROM mpesa_imports
    WHERE id = ? AND customer_id = ?
  `).get(importId, customerId);

  if (!imported) return null;

  const now = Date.now();
  if (imported.expires_at <= now) {
    cleanupExpiredImports(now);
    return null;
  }

  const rows = db.prepare(`
    SELECT staged.row_index, staged.transaction_json
    FROM mpesa_import_rows AS staged
    JOIN mpesa_imports AS imported
      ON imported.id = staged.import_id
    WHERE imported.id = ? AND imported.customer_id = ?
    ORDER BY staged.row_index
  `).all(imported.id, customerId);

  const transactions = rows.map((row) => ({
    id: row.row_index,
    ...JSON.parse(row.transaction_json),
  }));

  return {
    importId: imported.id,
    source: imported.source,
    status: imported.status,
    transactionCount: imported.transaction_count,
    rejectedCount: imported.rejected_count,
    ignoredCount: imported.ignored_count,
    expiresAt: new Date(imported.expires_at).toISOString(),
    transactions,
  };
}

function createExtraction(customerId, source, parsed, report = {}) {
  const rejectedCount = Math.max(0, Number(report.rejectedRecords) || 0);
  const ignoredCount = Math.max(0, Number(report.ignoredRecords) || 0);
  const transactions = [];
  let invalidNormalizedRows = 0;

  parsed.forEach((transaction, index) => {
    const row = normalizeExtractionRow(transaction, index, source);
    if (row) transactions.push(row);
    else invalidNormalizedRows++;
  });

  const totalRejected = rejectedCount + invalidNormalizedRows;
  const duplicateCount = Math.max(0, Number(report.duplicateRecords) || 0);
  const warnings = [];
  if (totalRejected) {
    warnings.push({ code: 'malformed_records', count: totalRejected });
  }
  if (ignoredCount) {
    warnings.push({ code: 'non_completed_records', count: ignoredCount });
  }
  if (duplicateCount) {
    warnings.push({ code: 'duplicate_rows_in_statement', count: duplicateCount });
  }

  let status = 'extracted';
  if (!transactions.length) {
    status = totalRejected
      ? 'malformed_records'
      : ignoredCount
        ? 'no_completed_transactions'
        : 'empty_statement';
  }

  if (!transactions.length) {
    return {
      importId: null,
      status,
      source,
      transactionCount: 0,
      totalMoneyIn: 0,
      totalMoneyOut: 0,
      rejectedCount: totalRejected,
      ignoredCount,
      duplicateCount,
      warnings,
      transactions,
      expiresAt: null,
    };
  }

  const now = Date.now();
  const importId = crypto.randomBytes(16).toString('hex');
  const expiresAt = now + IMPORT_TTL_MS;
  const insertImport = db.prepare(`
    INSERT INTO mpesa_imports
      (id, customer_id, source, status, created_at, expires_at, transaction_count, rejected_count, ignored_count)
    VALUES (?, ?, ?, 'extracted', ?, ?, ?, ?, ?)
  `);
  const insertRow = db.prepare(`
    INSERT INTO mpesa_import_rows
      (import_id, row_index, transaction_json)
    VALUES (?, ?, ?)
  `);

  const saveExtraction = db.transaction(() => {
    cleanupExpiredImports(now);
    insertImport.run(
      importId,
      customerId,
      source,
      now,
      expiresAt,
      transactions.length,
      totalRejected,
      ignoredCount
    );
    transactions.forEach((transaction, index) => {
      insertRow.run(
        importId,
        index,
        JSON.stringify(transaction)
      );
    });
  });
  saveExtraction();

  const totalMoneyIn = transactions.reduce(
    (total, transaction) =>
      total + (transaction.direction === 'in' ? transaction.amount : 0),
    0
  );
  const totalMoneyOut = transactions.reduce(
    (total, transaction) =>
      total + (transaction.direction === 'out' ? transaction.amount : 0),
    0
  );

  return {
    importId,
    status: 'extracted',
    source,
    transactionCount: transactions.length,
    totalMoneyIn,
    totalMoneyOut,
    rejectedCount: totalRejected,
    ignoredCount,
    duplicateCount,
    warnings,
    transactions,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

function receiveStatementUpload(req, res, next) {
  upload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      return res.status(tooLarge ? 413 : 400).json({
        error: tooLarge ? 'file_too_large' : 'invalid_upload',
        message: tooLarge
          ? 'The file exceeds the 15 MB upload limit.'
          : 'Upload one statement file at a time.',
      });
    }
    return next(error);
  });
}

function validatePdfUpload(file) {
  const extension = path.extname(String(file.originalname || '')).toLowerCase();
  const mimeType = String(file.mimetype || '').toLowerCase();
  if (
    extension !== '.pdf' ||
    !['application/pdf', 'application/x-pdf'].includes(mimeType)
  ) {
    throw safeError(
      'unsupported_media_type',
      415,
      'The selected file must be a PDF with a PDF media type.'
    );
  }

  if (!Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw safeError('invalid_pdf', 422, 'The PDF is empty or malformed.');
  }

  const signature = Buffer.from('%PDF-');
  const header = file.buffer.subarray(0, Math.min(file.buffer.length, 1024));
  if (!header.includes(signature)) {
    throw safeError(
      'invalid_file_signature',
      415,
      'The file contents do not have a valid PDF signature.'
    );
  }
}

function validateCsvUpload(file) {
  const extension = path.extname(String(file.originalname || '')).toLowerCase();
  const mimeType = String(file.mimetype || '').toLowerCase();
  if (
    extension !== '.csv' ||
    !['text/csv', 'application/csv', 'application/vnd.ms-excel'].includes(mimeType)
  ) {
    throw safeError(
      'unsupported_media_type',
      415,
      'Upload a CSV file with a CSV media type.'
    );
  }
}

function publicUploadError(error) {
  if (error && error.code === 'password_required') {
    return {
      status: 401,
      error: 'password_required',
      message: 'This PDF is password protected. Enter its password and retry.',
    };
  }
  if (error && error.code === 'wrong_password') {
    return {
      status: 401,
      error: 'wrong_password',
      message: 'The PDF password is incorrect.',
    };
  }
  if (error && error.code === 'invalid_pdf') {
    return {
      status: 422,
      error: 'invalid_pdf',
      message: 'The PDF is malformed or cannot be read.',
    };
  }
  if (error && error.code && error.publicMessage) {
    return {
      status: error.status,
      error: error.code,
      message: error.publicMessage,
    };
  }
  return {
    status: 500,
    error: 'extraction_failed',
    message: 'The statement could not be processed.',
  };
}

function sendSafeUploadError(res, error) {
  const result = publicUploadError(error);
  return res.status(result.status).json({
    error: result.error,
    message: result.message,
  });
}

function stageForCustomer(customerId, parsed, source, report) {
  return createExtraction(customerId, source, parsed, report);
}

// Extract and stage statement rows only; transaction records remain unchanged.
router.post('/statements/upload', receiveStatementUpload, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'no_file' });
    const ext = path.extname(req.file.originalname).toLowerCase();
    let parsed;
    let source;
    let report;

    if (ext === '.pdf') {
      validatePdfUpload(req.file);
      const document = await extractPdfDocument(req.file.buffer, req.body.password);
      if (!document.pageCount) {
        return res.status(422).json({
          error: 'empty_pdf',
          message: 'The PDF contains no pages.',
        });
      }
      if (!document.hasExtractableText) {
        return res.status(422).json({
          error: 'scanned_pdf_unsupported',
          message: 'No selectable text was found. Scanned or image-only PDFs are not supported yet.',
        });
      }

      if (isAirtelStatementText(document.text)) {
        parsed = parseAnyStatementText(document.text);
        report = { recordsFound: parsed.length };
      } else {
        const result = parseStatementPagesDetailed(document.pages);
        parsed = result.transactions;
        report = result;
      }
      source = 'pdf-text';
    } else if (ext === '.csv') {
      validateCsvUpload(req.file);
      parsed = parseAnyStatementCsv(req.file.buffer.toString('utf8'));
      report = { recordsFound: parsed.length };
      source = 'csv-text';
    } else {
      throw safeError(
        'unsupported_media_type',
        415,
        'Upload an M-PESA or Airtel Money statement as a PDF or CSV.'
      );
    }

    if (!Array.isArray(parsed)) {
      parsed = [];
    }
    return res.json(stageForCustomer(
      req.qorviloCustomer.id,
      parsed,
      source,
      report
    ));
  } catch (error) {
    return sendSafeUploadError(res, error);
  } finally {
    if (req.file && Buffer.isBuffer(req.file.buffer)) {
      req.file.buffer.fill(0);
    }
    if (req.body) req.body.password = '';
  }
});

router.post('/import/mpesa', (req, res) => {
  const csvText = req.body && req.body.csvText;
  if (typeof csvText !== 'string' || !csvText.trim()) {
    return res.status(400).json({
      error: 'invalid_csv',
      message: 'Provide statement CSV text to extract.',
    });
  }

  const parsed = parseAnyStatementCsv(csvText);
  const extraction = stageForCustomer(
    req.qorviloCustomer.id,
    parsed,
    'csv-text',
    { recordsFound: parsed.length }
  );
  return res.json(extraction);
});

router.get('/mpesa/import/:id', (req, res) => {
  const statement = stagedStatement(req.qorviloCustomer.id, req.params.id);
  if (!statement) {
    return res.status(404).json({
      error: 'import_not_found',
      message: 'This statement extraction was not found.',
    });
  }
  return res.json(statement);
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
