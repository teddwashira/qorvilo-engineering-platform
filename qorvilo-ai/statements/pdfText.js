'use strict';
// Extracts text rows from a (possibly password-protected) PDF using pdfjs-dist v4.
// Safaricom statement PDFs are usually protected; the password is sent by SMS.

function pdfError(error) {
  if (error && error.name === 'PasswordException') {
    const code = error.code === 2 ? 'wrong_password' : 'password_required';
    const result = new Error(code);
    result.status = 401;
    result.code = code;
    return result;
  }

  if (
    error &&
    ['InvalidPDFException', 'MissingPDFException', 'FormatError', 'XRefParseException']
      .includes(error.name)
  ) {
    const result = new Error('invalid_pdf');
    result.status = 422;
    result.code = 'invalid_pdf';
    return result;
  }

  return error;
}

async function extractPdfDocument(buffer, password) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(buffer);
  let doc;
  try {
    doc = await pdfjs.getDocument({
      data, password: password || undefined,
      useSystemFonts: true, isEvalSupported: false, verbosity: 0,
    }).promise;
    const pages = [];

    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      const rows = new Map();
      for (const item of content.items) {
        if (!item.str || !item.str.trim()) continue;
        const y = Math.round(item.transform[5] / 3);
        if (!rows.has(y)) rows.set(y, []);
        rows.get(y).push(item);
      }

      const text = [...rows.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([, items]) => {
          items.sort((a, b) => a.transform[4] - b.transform[4]);
          return items.map((item) => item.str.trim()).join(' ');
        })
        .join('\n');

      pages.push({ pageNumber, text });
    }

    return {
      pages,
      pageCount: doc.numPages,
      hasExtractableText: pages.some((page) => page.text.trim().length > 0),
      text: pages.map((page) => page.text).join('\n'),
    };
  } catch (error) {
    throw pdfError(error);
  } finally {
    try {
      if (doc) await doc.destroy();
    } finally {
      if (data.byteLength) data.fill(0);
    }
  }
}

async function extractPdfText(buffer, password) {
  const document = await extractPdfDocument(buffer, password);
  return document.text;
}

module.exports = { extractPdfText, extractPdfDocument };
