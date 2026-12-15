'use strict';
// Extracts text rows from a (possibly password-protected) PDF using pdfjs-dist v4.
// Safaricom statement PDFs are usually protected; the password is sent by SMS.

async function extractPdfText(buffer, password) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  let doc;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(buffer), password: password || undefined,
      useSystemFonts: true, isEvalSupported: false, verbosity: 0,
    }).promise;
  } catch (e) {
    if (e && e.name === 'PasswordException') {
      const err = new Error(e.code === 2 ? 'wrong_password' : 'password_required');
      err.status = 401; err.code = err.message;
      throw err;
    }
    throw e;
  }

  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const rows = new Map();
    for (const it of content.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = Math.round(it.transform[5] / 3); // group items on the same visual row
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push(it);
    }
    [...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([, items]) => {
      items.sort((a, b) => a.transform[4] - b.transform[4]);
      lines.push(items.map((i) => i.str.trim()).join(' '));
    });
  }
  return lines.join('\n');
}

module.exports = { extractPdfText };
