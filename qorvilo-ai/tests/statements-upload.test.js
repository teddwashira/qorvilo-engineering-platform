'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qorvilo-statement-test-'));
process.env.QORVILO_SQLITE = path.join(tempDir, 'test.sqlite');

const express = require('express');
const { db } = require('../db');

for (const id of ['CUS-TEST-1', 'CUS-TEST-2']) {
  db.prepare(`
    INSERT INTO customers (id, full_name, email, password_hash, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, 'Synthetic Customer', `${id}@example.test`, 'not-used', new Date().toISOString());
}

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  const customerId = req.get('x-test-customer');
  if (customerId) req.qorviloCustomer = { id: customerId };
  next();
});
app.use('/api', require('../routes/statements'));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  return res.status(500).json({ error: 'internal_error' });
});

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${process.env.QORVILO_SQLITE}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
  fs.rmdirSync(tempDir);
});

function escapePdfText(text) {
  return text.replace(/[\\()]/g, '\\$&');
}

function createPdf(pages, encrypted = false) {
  const pageIds = pages.map((_, index) => 3 + index * 2);
  const fontId = 3 + pages.length * 2;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
  ];

  pages.forEach((lines, index) => {
    const pageId = pageIds[index];
    const contentId = pageId + 1;
    const text = lines.length
      ? [
          'BT',
          '/F1 10 Tf',
          '40 750 Td',
          `(${escapePdfText(lines[0])}) Tj`,
          ...lines.slice(1).map((line) => `0 -12 Td (${escapePdfText(line)}) Tj`),
          'ET',
        ].join('\n')
      : '';
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    objects.push(
      `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`
    );
  });
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  let encryptId = null;
  if (encrypted) {
    encryptId = fontId + 1;
    objects.push(
      '<< /Filter /Standard /V 1 /R 2 /O <0000000000000000000000000000000000000000000000000000000000000000> /U <0000000000000000000000000000000000000000000000000000000000000000> /P -4 >>'
    );
  }

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = [
    `/Size ${objects.length + 1}`,
    '/Root 1 0 R',
    encrypted ? `/Encrypt ${encryptId} 0 R` : '',
    encrypted ? '/ID [<0123456789ABCDEF0123456789ABCDEF><0123456789ABCDEF0123456789ABCDEF>]' : '',
  ].filter(Boolean).join(' ');
  pdf += `trailer\n<< ${trailer} >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'ascii');
}

function samplePages() {
  return [
    [
      'AB12345678 2026-02-01 09:00:00 Customer Transfer to - 2547****123',
      'JANE WANJIKU Completed 0.00 1,000.00 9,000.00',
    ],
    [
      'CD12345678 2026-02-02 10:00:00 Funds received from - 2547000000 BOB Completed 5,000.00 0.00 14,000.00',
    ],
  ];
}

async function upload(
  fileName,
  mimeType,
  contents,
  customerId = 'CUS-TEST-1',
  password = ''
) {
  const form = new FormData();
  form.append('file', new Blob([contents], { type: mimeType }), fileName);
  form.append('password', password);
  const headers = {};
  if (customerId) headers['x-test-customer'] = customerId;
  const response = await fetch(`${baseUrl}/api/statements/upload`, {
    method: 'POST',
    headers,
    body: form,
  });
  return { response, body: await response.json() };
}

function transactionCount(customerId) {
  return db.prepare('SELECT COUNT(*) AS count FROM transactions WHERE customer_id = ?')
    .get(customerId).count;
}

test('rejects unauthenticated statement uploads', async () => {
  const result = await upload(
    'statement.pdf',
    'application/pdf',
    createPdf(samplePages()),
    null
  );
  assert.equal(result.response.status, 401);
});

test('validates PDF extension, MIME type, and signature', async () => {
  const pdf = createPdf(samplePages());

  const badSignature = await upload('statement.pdf', 'application/pdf', Buffer.from('not a PDF'));
  assert.equal(badSignature.response.status, 415);
  assert.equal(badSignature.body.error, 'invalid_file_signature');

  const badMime = await upload('statement.pdf', 'text/plain', pdf);
  assert.equal(badMime.response.status, 415);
  assert.equal(badMime.body.error, 'unsupported_media_type');

  const badExtension = await upload('statement.txt', 'application/pdf', pdf);
  assert.equal(badExtension.response.status, 415);
  assert.equal(badExtension.body.error, 'unsupported_media_type');

  const malformedPdf = await upload('broken.pdf', 'application/pdf', Buffer.from('%PDF-not-valid'));
  assert.equal(malformedPdf.response.status, 422);
  assert.equal(malformedPdf.body.error, 'invalid_pdf');
});

test('rejects uploads exceeding the existing 15 MB limit', async () => {
  const contents = Buffer.alloc(15 * 1024 * 1024 + 1, 0x41);
  const result = await upload('large.pdf', 'application/pdf', contents);
  assert.equal(result.response.status, 413);
  assert.equal(result.body.error, 'file_too_large');
});

test('extracts multi-page and wrapped records without committing transactions', async () => {
  const before = transactionCount('CUS-TEST-1');
  const result = await upload('statement.pdf', 'application/pdf', createPdf(samplePages()));

  assert.equal(result.response.status, 200);
  assert.equal(result.body.status, 'extracted');
  assert.equal(result.body.transactionCount, 2);
  assert.equal(result.body.transactions[0].originalDescription, 'Customer Transfer to - 2547****123\nJANE WANJIKU');
  assert.equal(result.body.transactions[0].normalizedDescription, 'Customer Transfer to - 2547****123 JANE WANJIKU');
  assert.equal(result.body.transactions[0].pageNumber, undefined);
  assert.equal(result.body.transactions[0].extractionSource.pageNumber, 1);
  assert.equal(result.body.transactions[1].extractionSource.pageNumber, 2);
  assert.equal(result.body.transactions[0].direction, 'out');
  assert.equal(result.body.transactions[0].amountMinor, 100000);
  assert.equal(transactionCount('CUS-TEST-1'), before);

  const staged = await fetch(`${baseUrl}/api/mpesa/import/${result.body.importId}`, {
    headers: { 'x-test-customer': 'CUS-TEST-1' },
  });
  assert.equal(staged.status, 200);
  assert.equal((await staged.json()).transactionCount, 2);
});

test('keeps extracted sessions scoped to their authenticated customer', async () => {
  const result = await upload('statement.pdf', 'application/pdf', createPdf(samplePages()));
  assert.equal(result.response.status, 200);

  const otherCustomer = await fetch(`${baseUrl}/api/mpesa/import/${result.body.importId}`, {
    headers: { 'x-test-customer': 'CUS-TEST-2' },
  });
  assert.equal(otherCustomer.status, 404);
  assert.equal((await otherCustomer.json()).error, 'import_not_found');
});

test('reports empty statements, scanned PDFs, and malformed records explicitly', async () => {
  const empty = await upload(
    'empty.pdf',
    'application/pdf',
    createPdf([['M-PESA STATEMENT']])
  );
  assert.equal(empty.response.status, 200);
  assert.equal(empty.body.status, 'empty_statement');
  assert.equal(empty.body.transactionCount, 0);

  const scanned = await upload('scanned.pdf', 'application/pdf', createPdf([[]]));
  assert.equal(scanned.response.status, 422);
  assert.equal(scanned.body.error, 'scanned_pdf_unsupported');

  const malformed = await upload(
    'malformed.pdf',
    'application/pdf',
    createPdf([['EF12345678 2026-02-03 11:00:00 Merchant Payment to Naivas Completed unknown']])
  );
  assert.equal(malformed.response.status, 200);
  assert.equal(malformed.body.status, 'malformed_records');
  assert.equal(malformed.body.rejectedCount, 1);
});

test('reports password-protected PDFs without exposing document data', async () => {
  const contents = createPdf(samplePages(), true);
  const encrypted = await upload('encrypted.pdf', 'application/pdf', contents);
  assert.equal(encrypted.response.status, 401);
  assert.equal(encrypted.body.error, 'password_required');
  assert.equal(encrypted.body.message.includes('AB12345678'), false);

  const wrongPassword = await upload(
    'encrypted.pdf',
    'application/pdf',
    contents,
    'CUS-TEST-1',
    'incorrect-password'
  );
  assert.equal(wrongPassword.response.status, 401);
  assert.equal(wrongPassword.body.error, 'wrong_password');
});

test('clears uploaded PDF bytes from the in-memory file buffer', async () => {
  const originalFill = Buffer.prototype.fill;
  const clearedBuffers = [];
  Buffer.prototype.fill = function fillAndRecord(...args) {
    if (this.subarray(0, 5).toString('ascii') === '%PDF-') {
      clearedBuffers.push(this);
    }
    return originalFill.apply(this, args);
  };

  try {
    const result = await upload(
      'statement.pdf',
      'application/pdf',
      createPdf(samplePages())
    );
    assert.equal(result.response.status, 200);
  } finally {
    Buffer.prototype.fill = originalFill;
  }

  assert.equal(clearedBuffers.length, 1);
  assert.ok(clearedBuffers[0].every((byte) => byte === 0));
});

test('legacy CSV endpoint stages extraction only and stores no uploaded file', async () => {
  const before = transactionCount('CUS-TEST-1');
  const csvText = [
    'Receipt No,Completion Time,Details,Transaction Status,Paid In,Withdrawn,Balance',
    'CSV0000001,2026-02-01 09:00:00,"Funds received from Synthetic Sender",Completed,"1,000.00","0.00","1,000.00"',
  ].join('\n');
  const response = await fetch(`${baseUrl}/api/import/mpesa`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-test-customer': 'CUS-TEST-1',
    },
    body: JSON.stringify({ csvText }),
  });
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.status, 'extracted');
  assert.equal(transactionCount('CUS-TEST-1'), before);
  assert.deepEqual(
    fs.readdirSync(tempDir).filter((name) => /upload|statement/i.test(name)),
    []
  );
  const storedRows = db.prepare(`
    SELECT transaction_json FROM mpesa_import_rows
    WHERE import_id = ?
  `).all(result.importId);
  assert.equal(storedRows.some((row) => row.transaction_json.includes('%PDF-')), false);
});

