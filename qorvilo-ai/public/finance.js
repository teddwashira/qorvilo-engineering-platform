// Qorvilo finance panel: statement upload, budget tab, expandable transactions.
// Usage: add <section id="finance-root"></section> to index.html, then
// <link rel="stylesheet" href="finance.css"> and <script src="finance.js"></script>
(function () {
  'use strict';
  const root = document.getElementById('finance-root');
  if (!root) return;

  const state = {
    tab: 'budget',
    month: new Date().toISOString().slice(0, 7),
    categories: [],
    loanInputs: {
      purpose: 'personal',
      requestedAmount: '',
      annualRatePct: '18',
      termMonths: '12',
      monthlyIncome: null,
      monthlyOutflow: null,
    },
  };
  const kes = (n) => 'KES ' + Math.round(n).toLocaleString('en-KE');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const api = async (url, opts) => {
    const r = await fetch(url, opts);
    const body = await r.json().catch(() => ({}));
    if (!r.ok) {
      throw Object.assign(new Error(body.message || body.error || 'Request failed'), {
        status: r.status,
        code: body.error,
      });
    }
    return body;
  };
  const jsonOpts = (method, data) => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

  async function syncToDashboard() {
    if (typeof transactions === 'undefined' || typeof updateDashboard !== 'function') return;
    try {
      const { transactions: imported } = await api('/api/transactions/dashboard');
      const manual = transactions.filter((t) => !String(t.id).startsWith('mpesa-'));
      transactions = manual.concat(imported);
      localStorage.setItem('qorvilo-transactions', JSON.stringify(transactions));

      const select = document.getElementById('transaction-category');
      if (select) {
        for (const c of new Set(imported.map((t) => t.category))) {
          if (![...select.options].some((o) => o.value === c)) select.add(new Option(c, c));
        }
      }
      if (typeof analyzeFinancialAnomalies === 'function') {
        knownAnomalyIds = new Set(analyzeFinancialAnomalies().map((a) => a.id));
      }

      updateDashboard();
      for (const fn of ['renderAnomalies', 'renderForecast', 'renderForecastAccuracy', 'renderAlgorithmComparison']) {
        if (typeof window[fn] === 'function') window[fn]();
      }
    } catch (e) {
      console.warn('Qorvilo: could not sync statements to the dashboard:', e);
    }
  }

  root.innerHTML = `
    <div class="panel-header">
      <div>
        <span class="insight-tag">QORVILO INTELLIGENCE</span>
        <h2>My Money</h2>
        <p>Import statements, manage budgets and plan borrowing with cash-flow estimates.</p>
      </div>
    </div>
    <div class="fin-tabs" role="tablist">
      <button data-tab="budget" role="tab">Budget</button>
      <button data-tab="transactions" role="tab">Transactions</button>
      <button data-tab="loans" role="tab">Loans</button>
      <input type="month" id="fin-month" aria-label="Month">
    </div>
    <div id="fin-insights"></div>
    <div id="fin-body"></div>`;

  const body = root.querySelector('#fin-body');
  const monthInput = root.querySelector('#fin-month');
  monthInput.value = state.month;
  monthInput.addEventListener('change', () => {
    if (monthInput.value) {
      state.month = monthInput.value;
      render();
    }
  });
  root.querySelectorAll('.fin-tabs button').forEach((b) =>
    b.addEventListener('click', () => {
      state.tab = b.dataset.tab;
      render();
    })
  );

  async function render() {
    root.querySelectorAll('.fin-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
    body.innerHTML = '<p class="fin-muted">Loading…</p>';
    try {
      if (state.tab === 'budget') await renderBudget();
      else if (state.tab === 'loans') await renderLoans();
      else await renderTransactions();
      renderInsights();
    } catch (e) {
      body.innerHTML = `<p class="fin-error">${esc(e.message)}</p>`;
    }
  }

  async function renderInsights() {
    const box = root.querySelector('#fin-insights');
    try {
      const { insights } = await api('/api/insights?month=' + state.month);
      box.innerHTML = insights.length
        ? `<ul class="fin-insights">${insights.map((i) => `<li class="fin-${esc(i.type)}">${esc(i.text)}</li>`).join('')}</ul>`
        : '';
    } catch {
      box.innerHTML = '';
    }
  }

  // ---------- Upload & Statement Actions ----------
  function uploadBox() {
    return `<div class="fin-drop" id="fin-drop" tabindex="0">
      <strong>Upload your M-PESA statement</strong>
      <span>Drop one or more PDF/CSV files here, or click to choose</span>
      <input type="password" id="fin-pass" placeholder="PDF password (usually sent by SMS)" autocomplete="off">
      <input type="file" id="fin-file" accept=".pdf,.csv" multiple hidden>
      <div id="fin-upload-msg" class="fin-muted" role="status"></div>
      <div id="fin-extract-preview" aria-live="polite"></div>
    </div>
    <div class="fin-actions">
      <a class="fin-link-btn" href="/api/transactions/export?month=${encodeURIComponent(state.month)}&format=csv" download>Export CSV (${esc(state.month)})</a>
      <a class="fin-link-btn" href="/api/transactions/export?month=${encodeURIComponent(state.month)}&format=json" download>Export JSON (${esc(state.month)})</a>
      <button type="button" class="fin-danger-btn" id="fin-clear-statements">Clear imported data</button>
    </div>`;
  }

  function wireUpload() {
    const drop = body.querySelector('#fin-drop');
    const file = body.querySelector('#fin-file');
    const pass = body.querySelector('#fin-pass');
    const msg = body.querySelector('#fin-upload-msg');
    const preview = body.querySelector('#fin-extract-preview');
    const clearBtn = body.querySelector('#fin-clear-statements');
    let pending = null;

    function renderExtractionPreview(extraction) {
      preview.replaceChildren();
      const section = document.createElement('section');
      const heading = document.createElement('h3');
      heading.textContent = extraction.importId
        ? `Extracted statement (${extraction.transactionCount} transactions)`
        : 'Statement extraction';
      const instructions = document.createElement('p');
      instructions.className = 'fin-muted';
      instructions.textContent = 'This is a read-only preview. No transactions have been added to your dashboard.';
      section.append(heading, instructions);

      if (extraction.status !== 'extracted' || !Array.isArray(extraction.transactions)) {
        const status = document.createElement('p');
        status.className = 'fin-muted';
        status.textContent = `No transactions extracted (${extraction.status}).`;
        section.appendChild(status);
        preview.appendChild(section);
        return;
      }
      const table = document.createElement('table');
      table.className = 'fin-table';
      const bodyRows = document.createElement('tbody');
      extraction.transactions.forEach((transaction) => {
        const row = document.createElement('tr');
        const description = transaction.originalDescription || transaction.normalizedDescription || '';
        const source = transaction.extractionSource?.pageNumber
          ? `Page ${transaction.extractionSource.pageNumber}`
          : '';
        [
          transaction.date || '',
          description,
          `${transaction.direction || 'Direction not detected'} · KES ${Number(transaction.amount).toLocaleString('en-KE', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}`,
          transaction.transactionReference || '',
          source,
        ].forEach((value) => {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.appendChild(cell);
        });
        bodyRows.appendChild(row);
      });
      table.appendChild(bodyRows);
      section.appendChild(table);
      preview.appendChild(section);
    }

    async function sendOne(f) {
      pending = f;
      msg.className = 'fin-muted';
      msg.textContent = 'Extracting statement text…';
      const fd = new FormData();
      fd.append('file', f);
      fd.append('password', pass.value);
      try {
        const r = await api('/api/statements/upload', { method: 'POST', body: fd });
        msg.className = 'fin-muted';
        if (r.importId) {
          const statement = await api(`/api/mpesa/import/${encodeURIComponent(r.importId)}`);
          msg.textContent = 'Statement extracted. Nothing has been imported.';
          renderExtractionPreview(statement);
        } else {
          msg.textContent = 'Extraction finished. No transactions were imported.';
          renderExtractionPreview(r);
        }
        pending = null;
        return r;
      } catch (e) {
        msg.className = 'fin-error';
        msg.textContent = e.code === 'password_required'
          ? `This PDF (${f.name}) is password protected. Enter the password and retry.`
          : e.code === 'wrong_password'
            ? `Wrong password for ${f.name}. Try again.`
            : e.message;
        if (e.status === 401) pass.focus();
        return null;
      }
    }

    async function sendFiles(fileList) {
      const list = Array.from(fileList || []);
      if (!list.length) return;
      for (const f of list) {
        if (!(await sendOne(f))) break;
      }
    }

    drop.addEventListener('click', (e) => {
      if (e.target !== pass && e.target !== drop.querySelector('input')) file.click();
    });
    drop.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target === drop) file.click();
    });
    ['dragover', 'dragenter'].forEach((ev) =>
      drop.addEventListener(ev, (e) => {
        e.preventDefault();
        drop.classList.add('over');
      })
    );
    ['dragleave', 'drop'].forEach((ev) =>
      drop.addEventListener(ev, () => drop.classList.remove('over'))
    );
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      if (e.dataTransfer.files?.length) sendFiles(e.dataTransfer.files);
    });
    file.addEventListener('change', () => {
      if (file.files?.length) sendFiles(file.files);
      file.value = '';
    });
    pass.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter' && pending) {
        e.preventDefault();
        const ok = await sendOne(pending);
        if (ok) pending = null;
      }
    });

    clearBtn?.addEventListener('click', async () => {
      if (!confirm('Clear all imported M-PESA statement transactions?')) return;
      try {
        await api('/api/statements', { method: 'DELETE' });
        await syncToDashboard();
        render();
      } catch (e) {
        msg.className = 'fin-error';
        msg.textContent = e.message;
      }
    });
  }

  // ---------- Loan planning ----------
  async function renderLoans() {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(state.loanInputs)) {
      if (value !== null && value !== '') params.set(key, value);
    }
    const a = await api('/api/loan-assessment?' + params.toString());
    const incomeValue = state.loanInputs.monthlyIncome === null
      ? a.averageMonthlyIncome ?? ''
      : state.loanInputs.monthlyIncome;
    const outflowValue = state.loanInputs.monthlyOutflow === null
      ? a.averageMonthlyOutflow ?? ''
      : state.loanInputs.monthlyOutflow;
    const status = {
      limited_data: ['More information needed', 'Import completed statements or enter both monthly income and outflows to calculate a cash-flow estimate.'],
      no_income: ['No income entered', 'Enter your average monthly income to estimate a repayment limit.'],
      no_surplus: ['No repayment capacity shown', 'Your recorded outflows meet or exceed income. Review the figures before considering more borrowing.'],
      amount_available: ['Estimate available', 'Enter a loan amount to compare its estimated repayment with your cash-flow limit.'],
      within_limit: ['Within the estimate', 'The estimated payment is within this planner’s limit; this is not lender approval.'],
      above_limit: ['Above the estimate', 'The requested amount’s estimated payment is higher than this planner’s cash-flow limit.'],
    }[a.cashflowStatus];
    const historyNote = a.dataConfidence === 'self_reported'
      ? 'Using figures you entered.'
      : a.historyMonths
        ? `Based on ${a.historyMonths} completed month${a.historyMonths === 1 ? '' : 's'} of categorized statement data.${a.historyMonths < 3 ? ' Limited history; treat estimates cautiously.' : ''}`
        : 'No completed statement history is available yet.';
    const displayAmount = (value) => value === null ? '—' : kes(value);

    body.innerHTML = `${uploadBox()}
      <section class="fin-loan" aria-labelledby="fin-loan-title">
        <div class="fin-loan-heading">
          <div>
            <h3 id="fin-loan-title">Loan planner</h3>
            <p class="fin-muted">${esc(historyNote)} You can edit the monthly figures if your statements are incomplete.</p>
          </div>
        </div>
        <form id="fin-loan-form" class="fin-loan-form">
          <label>What is the loan for?
            <select name="purpose">
              <option value="personal"${a.purpose === 'personal' ? ' selected' : ''}>Personal expense</option>
              <option value="emergency"${a.purpose === 'emergency' ? ' selected' : ''}>Emergency</option>
              <option value="business"${a.purpose === 'business' ? ' selected' : ''}>Business</option>
              <option value="asset"${a.purpose === 'asset' ? ' selected' : ''}>Asset purchase</option>
              <option value="education"${a.purpose === 'education' ? ' selected' : ''}>Education</option>
              <option value="consolidation"${a.purpose === 'consolidation' ? ' selected' : ''}>Debt consolidation</option>
            </select>
          </label>
          <label>Loan amount requested (KES, optional)
            <input name="requestedAmount" type="number" min="0" max="1000000000" step="100" value="${esc(state.loanInputs.requestedAmount)}" placeholder="e.g. 50000">
          </label>
          <label>Average monthly income (KES)
            <input name="monthlyIncome" type="number" min="0" max="1000000000" step="100" value="${esc(incomeValue)}" placeholder="Enter monthly income" required>
          </label>
          <label>Average monthly outflows (KES)
            <input name="monthlyOutflow" type="number" min="0" max="1000000000" step="100" value="${esc(outflowValue)}" placeholder="Enter monthly outflows" required>
          </label>
          <label>Illustrative annual rate (%)
            <input name="annualRatePct" type="number" min="0" max="100" step="0.1" value="${esc(a.annualRatePct)}" required>
          </label>
          <label>Repayment term (months)
            <input name="termMonths" type="number" min="1" max="120" step="1" value="${esc(a.termMonths)}" required>
          </label>
          <button type="submit" class="primary-button">Calculate estimate</button>
        </form>
        <p class="fin-muted">Statement averages use completed months only and count recorded outflows except reversals. Adjust the figures if your statements or transaction categories are incomplete.</p>
        <div class="fin-loan-result" aria-live="polite">
          <h4>${esc(status[0])}</h4>
          <p>${esc(status[1])}</p>
          <div class="fin-loan-cards">
            <div><small>Suggested maximum monthly payment</small><b>${displayAmount(a.maxMonthlyPayment)}</b></div>
            <div><small>Indicative maximum loan</small><b>${a.cashflowStatus === 'limited_data' ? '—' : kes(a.estimatedMaxLoan)}</b></div>
            <div><small>Estimated payment${a.requestedAmount === null ? ' (enter an amount)' : ''}</small><b>${displayAmount(a.estimatedMonthlyPayment)}</b></div>
            <div><small>Estimated total repayment</small><b>${displayAmount(a.estimatedTotalRepayment)}</b></div>
            <div><small>Estimated finance cost</small><b>${displayAmount(a.estimatedFinanceCost)}</b></div>
          </div>
          <h4>Loan type to compare: ${esc(a.recommendedType)}</h4>
          <p>${esc(a.purposeGuidance)}</p>
          <p class="fin-loan-disclaimer">Planning estimate only, not a lender’s eligibility decision or offer. The repayment model assumes a fixed reducing-balance annual rate and excludes fees, insurance, penalties and other lender requirements. The default 18% rate is illustrative, not a market quote; replace it with a lender’s disclosed rate.</p>
          <h4>Before you accept an offer</h4>
          <ul>
            <li>Compare the total amount repayable, all fees, penalties and early-repayment terms.</li>
            <li>Check the lender is licensed and review your credit report and existing obligations.</li>
            <li>Keep the monthly payment within a budget that still covers essentials and savings.</li>
          </ul>
        </div>
      </section>`;
    wireUpload();

    body.querySelector('#fin-loan-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const formData = new FormData(event.currentTarget);
      state.loanInputs = Object.fromEntries(formData.entries());
      renderLoans().catch((e) => {
        body.querySelector('.fin-loan-result').innerHTML = `<p class="fin-error">${esc(e.message)}</p>`;
      });
    });
  }

  // ---------- Transactions (expandable by category) ----------
  async function renderTransactions() {
    const { transactions, categories } = await api('/api/transactions?month=' + state.month);
    state.categories = categories;
    const groups = {};
    for (const t of transactions) (groups[t.category] ||= []).push(t);
    const order = Object.entries(groups).sort((a, b) => sum(b[1]) - sum(a[1]));
    function sum(list) {
      return list.reduce((s, t) => s + (t.direction === 'out' ? t.amount : 0), 0);
    }

    body.innerHTML = uploadBox() + (order.length
      ? `<label class="fin-check"><input type="checkbox" id="fin-review"> Show only transactions that need a check</label>
      <div id="fin-groups">${order.map(([cat, list]) => `
        <details class="fin-group">
          <summary><span>${esc(cat)} <small>(${list.length})</small></span>
            <b>${list[0].direction === 'in' || cat === 'Income' ? '+' : ''}${kes(list.reduce((s, t) => s + t.amount, 0))}</b></summary>
          ${list.map((t) => txRow(t)).join('')}
        </details>`).join('')}</div>`
      : '<p class="fin-muted">No transactions for this month yet. Upload a statement above.</p>');
    wireUpload();

    body.querySelector('#fin-review')?.addEventListener('change', (e) => {
      body.querySelectorAll('.fin-tx').forEach((r) => {
        r.hidden = e.target.checked && r.dataset.review !== '1';
      });
      if (e.target.checked) body.querySelectorAll('.fin-group').forEach((g) => { g.open = true; });
    });
    body.querySelectorAll('.fin-tx select').forEach((sel) =>
      sel.addEventListener('change', async () => {
        sel.disabled = true;
        try {
          const r = await api('/api/transactions/' + encodeURIComponent(sel.dataset.id), jsonOpts('PATCH', { category: sel.value }));
          if (r.updatedSimilar) alert(`Saved. Also updated ${r.updatedSimilar} similar transaction${r.updatedSimilar > 1 ? 's' : ''}.`);
          await syncToDashboard();
          render();
        } catch (e) {
          alert(e.message);
          sel.disabled = false;
        }
      })
    );
  }

  function txRow(t) {
    const review = t.confidence === 'low' && !t.manual;
    return `<div class="fin-tx" data-review="${review ? 1 : 0}">
      <div class="fin-tx-main"><span>${esc(t.details)}</span><small>${esc(t.date)} ${esc(t.time)}${review ? ' · <em>needs a check</em>' : ''}</small></div>
      <div class="fin-tx-amt ${t.direction}">${t.direction === 'in' ? '+' : '−'}${kes(t.amount)}</div>
      <select data-id="${esc(t.id)}" aria-label="Category">${state.categories.map((c) => `<option${c === t.category ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
    </div>`;
  }

  // ---------- Budget ----------
  async function renderBudget() {
    const v = await api('/api/budget?month=' + state.month);
    const head = v.notEnoughHistory
      ? '<p class="fin-muted">Not enough history yet. Upload a statement with at least one salary or income payment.</p>'
      : `<div class="fin-cards">
          <div><small>Income${v.incomeIsEstimate ? ' (typical month)' : ''}</small><b>${kes(v.income)}</b></div>
          <div><small>Savings target</small><b><input type="number" min="0" step="500" id="fin-savings" value="${v.savingsTarget}"></b></div>
          <div><small>Available to budget</small><b>${kes(v.available)}</b></div>
          <div><small>Spent this month</small><b>${kes(v.totalSpent)}</b></div>
          <div class="${v.unassigned < 0 ? 'bad' : ''}"><small>${v.unassigned < 0 ? 'Over-assigned by' : 'Left to assign'}</small><b>${kes(Math.abs(v.unassigned))}</b></div>
        </div>`;
    body.innerHTML = uploadBox() + head + (v.rows.length
      ? `<div class="fin-budget">${v.rows.map((r) => {
          const pct = r.pct ?? 0;
          const cls = pct > 100 ? 'over' : pct >= 80 ? 'warn' : 'ok';
          return `<div class="fin-brow">
            <div class="fin-brow-top"><span>${esc(r.category)}</span>
              <span>${kes(r.spent)} of <input type="number" min="0" step="100" data-cat="${esc(r.category)}" value="${r.budget}" aria-label="${esc(r.category)} budget"></span></div>
            <div class="fin-bar"><i class="${cls}" style="width:${Math.min(pct, 100)}%"></i></div>
            <small class="${r.remaining < 0 ? 'bad' : 'fin-muted'}">${r.remaining < 0 ? kes(-r.remaining) + ' over' : kes(r.remaining) + ' left'}${r.source === 'suggested' ? ' · suggested from your last 3 months' : ''}</small>
          </div>`;
        }).join('')}</div>
      <button id="fin-save" class="primary-button">Save budget</button> <span id="fin-save-msg" class="fin-muted"></span>`
      : '<p class="fin-muted">Budgets appear here once you have spending.</p>');
    wireUpload();

    body.querySelector('#fin-save')?.addEventListener('click', async () => {
      const budgets = {};
      body.querySelectorAll('.fin-brow input').forEach((i) => {
        budgets[i.dataset.cat] = Number(i.value) || 0;
      });
      const savingsTarget = Number(body.querySelector('#fin-savings')?.value) || 0;
      try {
        await api('/api/budget', jsonOpts('PUT', { budgets, savingsTarget }));
        body.querySelector('#fin-save-msg').textContent = 'Saved';
        setTimeout(render, 400);
      } catch (e) {
        body.querySelector('#fin-save-msg').textContent = e.message;
      }
    });
  }

  render();
  syncToDashboard();
})();