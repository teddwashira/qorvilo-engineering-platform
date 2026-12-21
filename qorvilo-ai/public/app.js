
// =====================================
// QORVILO AI — DASHBOARD ENGINE
// Version 0.1.0
// =====================================

// 1. GET IMPORTANT HTML ELEMENTS

const themeButton = document.getElementById("theme-toggle");
const addTransactionButton = document.getElementById("add-transaction");

const balanceElement = document.getElementById("total-balance");
const incomeElement = document.getElementById("total-income");
const expensesElement = document.getElementById("total-expenses");
const savingsElement = document.getElementById("savings-rate");

const transactionList = document.getElementById("transaction-list");

// 2. LOAD SAVED TRANSACTIONS

let transactions = JSON.parse(
  localStorage.getItem("qorvilo-transactions") || "[]"
);
let selectedForecastAlgorithm = "SMA";
let knownAnomalyIds = new Set();
let dismissedAnomalyIds = new Set(
  JSON.parse(
    localStorage.getItem("qorvilo-dismissed-anomalies") || "[]"
  )
);
// Store user feedback about detected anomalies
let anomalyFeedback = JSON.parse(
  localStorage.getItem("qorvilo-anomaly-feedback") || "{}"
);

// =====================================
// SHARED FINANCIAL DATA FOR QORVILO AI
// =====================================

function getFinancialData() {
  const validTransactions = transactions
    .filter(item => {
      if (!item || typeof item !== "object") return false;

      const amount = Number(item.amount);

      return (
        ["income", "expense"].includes(item.type) &&
        Number.isFinite(amount) &&
        amount >= 0
      );
    })
    .map(item => ({
      description: String(item.description || "Unspecified transaction"),
      category: String(item.category || "Uncategorized"),
      type: item.type,
      amount: Number(item.amount),
      date: String(item.date || "")
    }));

  const income = validTransactions
    .filter(item => item.type === "income")
    .reduce((total, item) => total + item.amount, 0);

  const expenses = validTransactions
    .filter(item => item.type === "expense")
    .reduce((total, item) => total + item.amount, 0);

  const savings = income - expenses;

  const savingsRate = income > 0
    ? (savings / income) * 100
    : 0;

  return {
    currency: "KES",
    totalIncome: income,
    totalExpenses: expenses,
    netBalance: savings,
    savings: savings,
    savingsRate: Number(savingsRate.toFixed(2)),
    transactionCount: validTransactions.length,
    excludedTransactionCount: transactions.length - validTransactions.length,
    transactions: validTransactions
  };
}

// Smaller payload for the AI chat: full totals, month and category summaries, and only the latest
// 150 transactions (statement imports can add thousands). getFinancialData() itself is unchanged.
function compactFinancialData(data) {
  const months = {};
  const expenseByCategory = {};

  data.transactions.forEach(item => {
    const key = item.date.slice(0, 7);
    const month = (months[key] = months[key] || { income: 0, expenses: 0 });

    if (item.type === "income") {
      month.income += item.amount;
    } else {
      month.expenses += item.amount;
      expenseByCategory[item.category] =
        (expenseByCategory[item.category] || 0) + item.amount;
    }
  });

  const latest = data.transactions
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-150);

  return {
    ...data,
    monthlySummary: Object.entries(months)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, totals]) => ({ month, ...totals })),
    expenseByCategory,
    transactions: latest,
    transactionsIncluded: latest.length
  };
}

// Rest of your QORVILO JavaScript follows...
// 3. FORMAT MONEY IN KENYAN SHILLINGS

function formatMoney(amount) {
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    maximumFractionDigits: 0
  }).format(amount);
}

// 4. SAVE TRANSACTIONS

function saveTransactions() {
  localStorage.setItem(
    "qorvilo-transactions",
    JSON.stringify(transactions)
  );

  const anomalies = analyzeFinancialAnomalies();

  const newHighPriority = anomalies.filter(item =>
    item.severity === "high" &&
    !knownAnomalyIds.has(item.id)
  );

  newHighPriority.forEach(showAnomalyToast);

  knownAnomalyIds = new Set(
    anomalies.map(item => item.id)
  );

  renderAnomalies();
}

// 5. CALCULATE FINANCIAL TOTALS

function updateDashboard() {
  const income = transactions
    .filter(item => item.type === "income")
    .reduce((total, item) => total + item.amount, 0);

  const expenses = transactions
    .filter(item => item.type === "expense")
    .reduce((total, item) => total + item.amount, 0);

  const balance = income - expenses;

  const savingsRate = income > 0
    ? ((balance / income) * 100)
    : 0;

  balanceElement.textContent = formatMoney(balance);
  incomeElement.textContent = formatMoney(income);
  expensesElement.textContent = formatMoney(expenses);
  savingsElement.textContent = savingsRate.toFixed(1) + "%";

  renderTransactions();
  renderChart();
  renderInsights();
}

/* =====================================
   QORVILO AI CHAT ENGINE
   Version 0.1.0
===================================== */

const assistantNav = document.getElementById("assistant-nav");
const assistantView = document.getElementById("assistant");
const chatForm = document.getElementById("chat-form");
const chatInput = document.getElementById("chat-input");
const chatMessages = document.getElementById("chat-messages");
// QORVILO CONVERSATION MEMORY
const chatHistory = [];

// OPEN AI ASSISTANT
if (assistantNav && assistantView) {
  assistantNav.addEventListener("click", (event) => {
    event.preventDefault();

    assistantView.classList.add("active");

    document.querySelectorAll(".nav-link").forEach(link => {
      link.classList.remove("active");
    });

    assistantNav.classList.add("active");

    assistantView.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  });
}

// DISPLAY CHAT MESSAGE
function addChatMessage(message, sender) {
  const messageContainer = document.createElement("div");
  messageContainer.className =
    sender === "user"
      ? "chat-message user-message"
      : "chat-message assistant-message";

  const bubble = document.createElement("div");
  bubble.className = "chat-bubble";

  const name = document.createElement("strong");
  name.textContent = sender === "user" ? "YOU" : "QORVILO AI";

  const text = document.createElement("p");
  text.textContent = message;

  bubble.append(name, text);

  if (sender === "assistant") {
    const avatar = document.createElement("div");
    avatar.className = "chat-avatar";
    avatar.textContent = "Q";
    messageContainer.appendChild(avatar);
  }

  messageContainer.appendChild(bubble);
  chatMessages.appendChild(messageContainer);

  chatMessages.scrollTop = chatMessages.scrollHeight;
  return messageContainer;
}

/* =====================================
   QORVILO GEMINI CHAT CONNECTION
===================================== */

if (chatForm && chatInput && chatMessages) {
  chatForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const question = chatInput.value.trim();

    if (!question) return;

    addChatMessage(question, "user");

// Save the user's message in conversation memory
chatHistory.push({
  role: "user",
  text: question
});

chatInput.value = "";

    const loadingMessage = addChatMessage(
      "Thinking... Please wait.",
      "assistant"
    );

    // Validate and prepare transactions before sending them to Gemini
const validTransactions = transactions
  .filter(item => {
    if (!item || typeof item !== "object") return false;

    const amount = Number(item.amount);

    return (
      ["income", "expense"].includes(item.type) &&
      Number.isFinite(amount) &&
      amount >= 0
    );
  })
  .map(item => ({
    description: String(item.description || "Unspecified transaction"),
    category: String(item.category || "Uncategorized"),
    type: item.type,
    amount: Number(item.amount),
    date: String(item.date || "")
  }));


// Calculate totals using validated transactions
const income = validTransactions
  .filter(item => item.type === "income")
  .reduce((total, item) => total + item.amount, 0);

const expenses = validTransactions
  .filter(item => item.type === "expense")
  .reduce((total, item) => total + item.amount, 0);

// Calculate savings rate deterministically
const savings = income - expenses;

const savingsRate = income > 0
  ? (savings / income) * 100
  : 0;

// Get shared financial information for QORVILO AI
const financialData = getFinancialData();

    const sendButton = chatForm.querySelector("button");
    sendButton.disabled = true;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
  message: question,
  financialData: compactFinancialData(financialData),
history: chatHistory.slice(-10, -1)
})
      });

      const result = await response.json();

      loadingMessage.remove();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "AI request failed.");
      }

      addChatMessage(result.reply, "assistant");
      // Save QORVILO's response in conversation memory
chatHistory.push({
  role: "assistant",
  text: result.reply
});

    } catch (error) {
      loadingMessage.remove();

      console.error("QORVILO chat error:", error);

      addChatMessage(
        "I'm having trouble connecting to Gemini right now. Please check your server and try again.",
        "assistant"
      );
    } finally {
      sendButton.disabled = false;
      chatInput.focus();
    }
  });
}

console.log("QORVILO Gemini connection loaded.");

// 6. DISPLAY TRANSACTIONS


function renderTransactions() {
  transactionList.innerHTML = "";

  if (transactions.length === 0) {
    transactionList.innerHTML = `
      <div class="empty-state">
        <span>◈</span>
        <h4>No transactions yet</h4>
        <p>Add your first transaction to get started.</p>
      </div>
    `;
    return;
  }

  transactions.slice().reverse().forEach(transaction => {
    const item = document.createElement("div");

    item.style.display = "flex";
    item.style.justifyContent = "space-between";
    item.style.alignItems = "center";
    item.style.gap = "12px";
    item.style.padding = "15px 5px";
    item.style.borderBottom = "1px solid var(--border)";

    const details = document.createElement("div");

    const description = document.createElement("strong");
    description.textContent = transaction.description;
    description.style.display = "block";

    const category = document.createElement("small");
    category.textContent =
      `${transaction.category || "Other"} · ${transaction.date}`;
    category.style.color = "var(--muted)";

    details.append(description, category);

    const rightSide = document.createElement("div");
    rightSide.style.display = "flex";
    rightSide.style.alignItems = "center";
    rightSide.style.gap = "12px";

    const amount = document.createElement("strong");
    amount.textContent =
      `${transaction.type === "income" ? "+" : "-"}${formatMoney(transaction.amount)}`;

    amount.style.color =
      transaction.type === "income"
        ? "var(--green)"
        : "var(--red)";

    
const editButton = document.createElement("button");
editButton.textContent = "Edit";
editButton.dataset.id = transaction.id;
editButton.className = "edit-transaction";
editButton.style.cssText =
  "border:1px solid var(--border);background:var(--surface);color:var(--accent);padding:7px 10px;border-radius:8px;cursor:pointer;";

const deleteButton = document.createElement("button");
deleteButton.textContent = "Delete";
deleteButton.dataset.id = transaction.id;
deleteButton.className = "delete-transaction";
deleteButton.style.cssText =
  "border:1px solid var(--border);background:var(--surface);color:var(--red);padding:7px 10px;border-radius:8px;cursor:pointer;";
rightSide.append(amount, editButton, deleteButton);
    item.append(details, rightSide);
    transactionList.appendChild(item);
  });
}

// EDIT TRANSACTIONS

transactionList.addEventListener("click", (event) => {
  const button = event.target.closest(".edit-transaction");

  if (!button) return;

  const transactionId = button.dataset.id;

  const transaction = transactions.find(
    item => item.id === transactionId
  );

  if (!transaction) return;

  // Fill the existing transaction form
  document.getElementById("transaction-description").value =
    transaction.description;

  document.getElementById("transaction-amount").value =
    transaction.amount;

  document.getElementById("transaction-category").value =
    transaction.category || "Other";

  document.getElementById("transaction-date").value =
    transaction.date;

  transactionForm.querySelector(
    `input[name="type"][value="${transaction.type}"]`
  ).checked = true;

  // Remember which transaction is being edited
  transactionForm.dataset.editingId = transactionId;

  // Open the modal
  transactionModal.classList.add("active");
});

// DELETE TRANSACTIONS

transactionList.addEventListener("click", (event) => {
  const button = event.target.closest(".delete-transaction");

  if (!button) return;

  const transactionId = button.dataset.id;

  const confirmed = confirm(
    "Are you sure you want to delete this transaction?"
  );

  if (!confirmed) return;

  transactions = transactions.filter(
    transaction => transaction.id !== transactionId
  );

  saveTransactions();
  
const toggleTransactionsBtn = document.getElementById("toggle-transactions");
const transactionCollapseEl = document.getElementById("transaction-list-collapse");
const txCountBadge = document.getElementById("tx-count-badge");
const txCollapseHint = document.getElementById("tx-collapse-hint");
let isTransactionsExpanded = false;

function setTransactionsExpanded(expanded) {
  isTransactionsExpanded = Boolean(expanded);
  if (transactionCollapseEl) {
    transactionCollapseEl.classList.toggle("is-collapsed", !isTransactionsExpanded);
  }
  if (toggleTransactionsBtn) {
    toggleTransactionsBtn.setAttribute("aria-expanded", String(isTransactionsExpanded));
    toggleTransactionsBtn.textContent = isTransactionsExpanded ? "Hide transactions ▴" : "Show transactions ▾";
  }
  if (txCollapseHint) {
    txCollapseHint.textContent = isTransactionsExpanded ? "Showing your latest financial activity" : "Collapsed by default — click to expand your latest activity";
  }
}

function updateTransactionToggleUI() {
  if (txCountBadge) txCountBadge.textContent = String(transactions.length);
  setTransactionsExpanded(isTransactionsExpanded);
}

toggleTransactionsBtn?.addEventListener("click", () => {
  setTransactionsExpanded(!isTransactionsExpanded);
});

const tabButtons = Array.from(document.querySelectorAll(".feature-tab"));
const tabPanels = Array.from(document.querySelectorAll("[data-tab-panel]"));
const overviewOnlySections = [
  document.querySelector(".stats-grid:not(.budget-summary-grid)"),
  document.querySelector(".dashboard-grid"),
  document.getElementById("recent-transactions-panel")
].filter(Boolean);

function activateFeatureTab(tabName) {
  const targetTab = tabName || "overview";
  tabButtons.forEach(btn => {
    const active = btn.dataset.tab === targetTab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  overviewOnlySections.forEach(sec => {
    sec.hidden = targetTab !== "overview";
  });
  tabPanels.forEach(panel => {
    const matches = panel.dataset.tabPanel === targetTab;
    panel.hidden = !matches;
    panel.classList.toggle("active", matches);
  });
  const legacyMap = {
    forecasting: "forecast",
    recommendations: "recommendations",
    assistant: "assistant",
    anomalies: "anomalies"
  };
  Object.entries(legacyMap).forEach(([key, sectionId]) => {
    const el = document.getElementById(sectionId);
    if (!el) return;
    const shouldShow = targetTab === key;
    el.hidden = !shouldShow;
    el.classList.toggle("active", shouldShow);
  });
  if (targetTab === "budgeting") renderBudgetAndMyMoney();
}

tabButtons.forEach(btn => {
  btn.addEventListener("click", () => activateFeatureTab(btn.dataset.tab));
});

document.getElementById("forecast-nav")?.addEventListener("click", e => { e.preventDefault(); activateFeatureTab("forecasting"); });
document.getElementById("recommendations-nav")?.addEventListener("click", e => { e.preventDefault(); activateFeatureTab("recommendations"); });
document.getElementById("assistant-nav")?.addEventListener("click", e => { e.preventDefault(); activateFeatureTab("assistant"); });
document.getElementById("anomaly-nav")?.addEventListener("click", e => { e.preventDefault(); activateFeatureTab("anomalies"); });

const BUDGET_CATEGORIES = ["Food", "Transport", "Shopping", "Bills", "Business", "Other"];
let budgetState = JSON.parse(
  localStorage.getItem("qorvilo-budget-allocation") || "null"
) || {
  categoryBudgets: Object.fromEntries(BUDGET_CATEGORIES.map(c => [c, 0])),
  savingsAllocated: 0
};

function saveBudgetState() {
  localStorage.setItem("qorvilo-budget-allocation", JSON.stringify(budgetState));
}

function getBudgetTotals() {
  const financial = getFinancialData();
  const totalCategoryBudget = BUDGET_CATEGORIES.reduce(
    (sum, cat) => sum + (Number(budgetState.categoryBudgets[cat]) || 0),
    0
  );
  const savingsAllocated = Number(budgetState.savingsAllocated) || 0;
  const totalAllocated = totalCategoryBudget + savingsAllocated;
  const myMoneyAvailable = financial.netBalance - totalAllocated;
  const actualByCategory = {};
  financial.transactions
    .filter(t => t.type === "expense")
    .forEach(t => {
      const cat = BUDGET_CATEGORIES.includes(t.category) ? t.category : "Other";
      actualByCategory[cat] = (actualByCategory[cat] || 0) + t.amount;
    });
  return { financial, totalCategoryBudget, savingsAllocated, totalAllocated, myMoneyAvailable, actualByCategory };
}

function moveMoneyFromMyMoney(destination, amount) {
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    showStatusNotice("Enter a valid amount greater than zero.");
    return false;
  }
  const { myMoneyAvailable } = getBudgetTotals();
  if (numAmount > myMoneyAvailable) {
    showStatusNotice("Insufficient My Money available (" + formatMoney(myMoneyAvailable) + ").");
    return false;
  }
  if (destination === "savings") {
    budgetState.savingsAllocated = Number(budgetState.savingsAllocated || 0) + numAmount;
  } else {
    const cat = BUDGET_CATEGORIES.includes(destination) ? destination : "Other";
    budgetState.categoryBudgets[cat] = Number(budgetState.categoryBudgets[cat] || 0) + numAmount;
  }
  saveBudgetState();
  renderBudgetAndMyMoney();
  showStatusNotice(
    "Moved " + formatMoney(numAmount) + " from My Money to " + (destination === "savings" ? "Savings Reserve" : destination + " Budget") + "."
  );
  return true;
}

function renderBudgetAndMyMoney() {
  const myMoneyEl = document.getElementById("mymoney-available");
  const allocatedEl = document.getElementById("budget-allocated-total");
  const savingsAllocEl = document.getElementById("budget-savings-allocated");
  const actualExpEl = document.getElementById("budget-actual-expenses");
  const cardsContainer = document.getElementById("budget-cards-list");
  if (!myMoneyEl || !allocatedEl || !savingsAllocEl || !actualExpEl || !cardsContainer) return;

  const { financial, totalCategoryBudget, savingsAllocated, myMoneyAvailable, actualByCategory } = getBudgetTotals();
  myMoneyEl.textContent = formatMoney(myMoneyAvailable);
  allocatedEl.textContent = formatMoney(totalCategoryBudget);
  savingsAllocEl.textContent = formatMoney(savingsAllocated);
  actualExpEl.textContent = formatMoney(financial.totalExpenses);
  cardsContainer.innerHTML = "";

  BUDGET_CATEGORIES.forEach(cat => {
    const allocated = Number(budgetState.categoryBudgets[cat]) || 0;
    const spent = actualByCategory[cat] || 0;
    const pct = allocated > 0 ? Math.min(100, (spent / allocated) * 100) : 0;
    const isOver = allocated > 0 && spent > allocated;

    const card = document.createElement("div");
    card.className = "budget-cat-card";
    card.innerHTML =
      '<div class="budget-cat-top"><strong>' + cat + '</strong><span>' + formatMoney(spent) + ' / ' + formatMoney(allocated) + '</span></div>' +
      '<div class="budget-progress-track"><div class="budget-progress-fill ' + (isOver ? "over-budget" : "") + '" style="width: ' + pct + '%"></div></div>' +
      '<div class="budget-quick-row"><input type="number" min="1" step="0.01" placeholder="KES from My Money" aria-label="Move KES from My Money to ' + cat + '"><button type="button" class="secondary-button quick-move-btn" data-cat="' + cat + '">+ Move</button></div>';
    const input = card.querySelector("input");
    card.querySelector(".quick-move-btn").addEventListener("click", () => {
      if (moveMoneyFromMyMoney(cat, input.value)) input.value = "";
    });
    cardsContainer.appendChild(card);
  });
}

document.getElementById("move-money-form")?.addEventListener("submit", event => {
  event.preventDefault();
  const dest = document.getElementById("transfer-destination")?.value || "savings";
  const amountInput = document.getElementById("transfer-amount");
  if (!amountInput) return;
  if (moveMoneyFromMyMoney(dest, amountInput.value)) amountInput.value = "";
});

document.getElementById("reset-allocations-btn")?.addEventListener("click", () => {
  budgetState = {
    categoryBudgets: Object.fromEntries(BUDGET_CATEGORIES.map(c => [c, 0])),
    savingsAllocated: 0
  };
  saveBudgetState();
  renderBudgetAndMyMoney();
  showStatusNotice("Budget & savings allocations reset. Funds returned to My Money.");
});

activateFeatureTab("overview");
setTransactionsExpanded(false);

updateDashboard();
});

// 7. ADD A TRANSACTION


// 7. ADD TRANSACTION MODAL

const transactionModal = document.getElementById("transaction-modal");
const transactionForm = document.getElementById("transaction-form");
const closeModalButton = document.getElementById("close-modal");
const cancelTransactionButton = document.getElementById("cancel-transaction");
const transactionDateInput = document.getElementById("transaction-date");

// Open the modal
function openTransactionModal() {
  transactionModal.classList.add("active");
  transactionDateInput.value = new Date().toISOString().split("T")[0];

  document.getElementById("transaction-description").focus();
}

// Close the modal
function closeTransactionModal() {
  transactionModal.classList.remove("active");
  transactionForm.reset();
  delete transactionForm.dataset.editingId;
}

// Open when Add Transaction is clicked
addTransactionButton.addEventListener("click", openTransactionModal);

// Close buttons
closeModalButton.addEventListener("click", closeTransactionModal);
cancelTransactionButton.addEventListener("click", closeTransactionModal);

// Close when clicking outside the modal
transactionModal.addEventListener("click", (event) => {
  if (event.target === transactionModal) {
    closeTransactionModal();
  }
});

// Close with Escape key
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    transactionModal.classList.contains("active")
  ) {
    closeTransactionModal();
  }
});

// Save transaction
transactionForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const description = document
    .getElementById("transaction-description")
    .value.trim();

  const amount = Number(
    document.getElementById("transaction-amount").value
  );

  const category = document.getElementById("transaction-category").value;

  const date = transactionDateInput.value;

  const type = transactionForm.querySelector(
    'input[name="type"]:checked'
  ).value;

  if (!description || !Number.isFinite(amount) || amount <= 0 || !category || !date) {
    alert("Please complete all fields with valid information.");
    return;
  }

 
const editingId = transactionForm.dataset.editingId;

if (editingId) {
  transactions = transactions.map(transaction =>
    transaction.id === editingId
      ? { ...transaction, description, amount, category, type, date }
      : transaction
  );
} else {
  transactions.push({
    id: crypto.randomUUID(),
    description,
    amount,
    category,
    type,
    date
  });
}

  saveTransactions();
  updateDashboard();
  closeTransactionModal();

  alert("Transaction saved successfully!");
});

// =====================================
// QORVILO FINANCIAL CHART ENGINE
// =====================================


function renderChart() {
  const chartBars = document.getElementById("chart-bars");
  const periodSelect = document.getElementById("period-select");
  const emptyState = document.getElementById("chart-empty-state");
  const tooltip = document.getElementById("chart-tooltip");

  if (!chartBars) return;

  if (periodSelect && !periodSelect.dataset.chartListenerAdded) {
    periodSelect.addEventListener("change", renderChart);
    periodSelect.dataset.chartListenerAdded = "true";
  }

  const numberOfMonths = periodSelect
    ? Number(periodSelect.value) || 6
    : 6;

  const today = new Date();
  const monthlyData = [];

  // Create accurate monthly totals
  for (let i = numberOfMonths - 1; i >= 0; i--) {
    const monthDate = new Date(
      today.getFullYear(),
      today.getMonth() - i,
      1
    );

    const year = monthDate.getFullYear();
    const month = String(monthDate.getMonth() + 1).padStart(2, "0");
    const monthKey = `${year}-${month}`;

    let income = 0;
    let expenses = 0;

    transactions.forEach(transaction => {
      if (!transaction.date) return;

      // Use only the transaction's calendar date
      const transactionDate = transaction.date.slice(0, 7);

      if (transactionDate !== monthKey) return;

      const amount = Number(transaction.amount);

      if (!Number.isFinite(amount) || amount <= 0) return;

      if (transaction.type === "income") {
        income += amount;
      }

      if (transaction.type === "expense") {
        expenses += amount;
      }
    });

    monthlyData.push({
      label: monthDate.toLocaleDateString("en-KE", {
        month: "short"
      }),
      income,
      expenses
    });
  }

  // Find the maximum value for chart scaling
  const maximum = Math.max(
    1,
    ...monthlyData.map(item =>
      Math.max(item.income, item.expenses)
    )
  );
  const hasActivity = monthlyData.some(item => item.income > 0 || item.expenses > 0);

  // Remove previously generated bars
  chartBars.innerHTML = "";
  if (emptyState) emptyState.hidden = hasActivity;
  if (tooltip) tooltip.hidden = true;

  // Generate each month independently
  monthlyData.forEach(item => {
    const group = document.createElement("div");
    group.className = "bar-group";
    group.tabIndex = 0;
    group.setAttribute("role", "img");

    const tooltipText =
      `${item.label} — Income ${formatMoney(item.income)} · ` +
      `Expenses ${formatMoney(item.expenses)} · ` +
      `Net ${formatMoney(item.income - item.expenses)}`;
    group.setAttribute("aria-label", tooltipText);
    if (tooltip) group.setAttribute("aria-describedby", tooltip.id);

    const showTooltip = () => {
      if (!tooltip) return;

      tooltip.textContent = tooltipText;
      tooltip.hidden = false;

      const chartBounds = chartBars.parentElement.getBoundingClientRect();
      const groupBounds = group.getBoundingClientRect();
      const center = groupBounds.left - chartBounds.left + groupBounds.width / 2;
      const horizontalPadding = Math.min(115, chartBounds.width / 2);
      tooltip.style.left =
        `${Math.max(horizontalPadding, Math.min(chartBounds.width - horizontalPadding, center))}px`;
    };

    group.addEventListener("pointerenter", showTooltip);
    group.addEventListener("pointerleave", () => {
      if (tooltip && !group.matches(":focus")) tooltip.hidden = true;
    });
    group.addEventListener("focus", showTooltip);
    group.addEventListener("blur", () => {
      if (tooltip && !group.matches(":hover")) tooltip.hidden = true;
    });

    const incomeBar = document.createElement("div");
    incomeBar.className = "bar income-bar";
    incomeBar.style.height =
      item.income > 0
        ? `${(item.income / maximum) * 100}%`
        : "0px";

    const expenseBar = document.createElement("div");
    expenseBar.className = "bar expense-bar";
    expenseBar.style.height =
      item.expenses > 0
        ? `${(item.expenses / maximum) * 100}%`
        : "0px";

    const label = document.createElement("small");
    label.textContent = item.label;

    incomeBar.title = `Income: ${formatMoney(item.income)}`;
    expenseBar.title = `Expenses: ${formatMoney(item.expenses)}`;

    group.append(incomeBar, expenseBar, label);
    chartBars.appendChild(group);
  });

  window.qorviloChartState = {
    data: monthlyData,
    period: numberOfMonths
  };
  window.dispatchEvent(
    new CustomEvent("qorvilo:chart-data", {
      detail: window.qorviloChartState
    })
  );

  if (chartBars.parentElement) {
    chartBars.parentElement.setAttribute(
      "aria-label",
      `Income and expenses for the last ${numberOfMonths} months`
    );
  }

  console.table(monthlyData);
}



// 8. DARK AND LIGHT MODE

function applyTheme(theme) {
  document.documentElement.classList.toggle("dark", theme !== "light");
  document.body.classList.toggle(
    "light-theme",
    theme === "light"
  );

  themeButton.textContent =
    theme === "light" ? "☾" : "☼";

  localStorage.setItem("qorvilo-theme", theme);
}

const savedTheme =
  localStorage.getItem("qorvilo-theme") || "dark";

applyTheme(savedTheme);

themeButton.addEventListener("click", () => {
  const nextTheme =
    document.body.classList.contains("light-theme")
      ? "dark"
      : "light";

  applyTheme(nextTheme);
});

// 9. INITIALISE DASHBOARD

updateDashboard();

console.log("QORVILO dashboard engine loaded successfully.");

// =====================================
// QORVILO FINANCIAL INTELLIGENCE ENGINE
// Version 0.1.0
// =====================================

function renderInsights() {
  const title = document.getElementById("insight-title");
  const description = document.getElementById("insight-description");
  const incomeDisplay = document.getElementById("insight-income");
  const expensesDisplay = document.getElementById("insight-expenses");
  const savingsDisplay = document.getElementById("insight-savings");
  const recommendation = document.getElementById("insight-recommendation");
  const tag = document.getElementById("insight-tag");

  if (
    !title ||
    !description ||
    !incomeDisplay ||
    !expensesDisplay ||
    !savingsDisplay ||
    !recommendation ||
    !tag
  ) return;

  // Calculate financial totals
  const income = transactions
    .filter(item => item.type === "income")
    .reduce((total, item) => total + Number(item.amount || 0), 0);

  const expenses = transactions
    .filter(item => item.type === "expense")
    .reduce((total, item) => total + Number(item.amount || 0), 0);

  const savings = income - expenses;

  // Update financial metrics
  incomeDisplay.textContent = formatMoney(income);
  expensesDisplay.textContent = formatMoney(expenses);
  savingsDisplay.textContent = formatMoney(savings);

  // Analyse transaction categories
  const categoryTotals = {};

  transactions
    .filter(item => item.type === "expense")
    .forEach(item => {
      const category = item.category || "Other";
      categoryTotals[category] =
        (categoryTotals[category] || 0) + Number(item.amount || 0);
    });

  const highestCategory = Object.entries(categoryTotals)
    .sort((a, b) => b[1] - a[1])[0];

  // Generate financial insights
  if (transactions.length === 0) {
    tag.textContent = "AWAITING DATA";
    title.textContent = "Your financial journey starts here";
    description.textContent =
      "Add your income and expenses so QORVILO can begin analysing your financial activity.";

    recommendation.textContent =
      "Your financial insights will appear here once you record your first transaction.";

    return;
  }

  tag.textContent = "LIVE FINANCIAL ANALYSIS";

  if (income === 0 && expenses > 0) {
    title.textContent = "Income data is missing";
    description.textContent =
      `You've recorded ${formatMoney(expenses)} in expenses but no income yet.`;

    recommendation.textContent =
      "Record your income to help QORVILO calculate your savings rate and assess your financial position.";

    return;
  }

  if (expenses > income) {
    title.textContent = "Your expenses exceed your income";
    description.textContent =
      `You have spent ${formatMoney(expenses - income)} more than your recorded income.`;

    recommendation.textContent =
      "Review non-essential spending and check whether all income has been recorded.";

    return;
  }

  if (income === 0 && expenses === 0) {
    title.textContent = "More financial activity needed";
    description.textContent =
      "Your transactions currently have no recorded income or expenses.";

    recommendation.textContent =
      "Add accurate financial records to unlock more useful insights.";

    return;
  }

  const savingsRate = (savings / income) * 100;

  title.textContent = "Your financial overview";

  description.textContent =
    `You've retained ${savingsRate.toFixed(1)}% of your recorded income. ` +
    `Your current net savings are ${formatMoney(savings)}.`;

  if (savingsRate >= 30) {
    recommendation.textContent =
      "Strong savings performance. Consider maintaining this saving habit and setting a clear financial goal.";
  } else if (savingsRate >= 10) {
    recommendation.textContent =
      "You're keeping some of your income. Look for opportunities to reduce unnecessary expenses and increase your savings rate.";
  } else if (savingsRate > 0) {
    recommendation.textContent =
      "Your savings margin is relatively small. Review recurring expenses and identify areas where you could save more.";
  } else {
    recommendation.textContent =
      "Your income and expenses are currently equal. Consider setting aside a small amount before discretionary spending.";
  }

  
  // Highlight the largest expense category
  if (highestCategory && expenses > 0) {
    const categoryShare =
      (highestCategory[1] / expenses) * 100;

    recommendation.textContent +=
      ` Your largest expense category is ${highestCategory[0]}, ` +
      `accounting for ${categoryShare.toFixed(1)}% of your spending ` +
      `(${formatMoney(highestCategory[1])}).`;
  }

  // Compare spending in the latest two recorded months
  const monthlyExpenses = {};

  transactions
    .filter(item => item.type === "expense" && /^\d{4}-\d{2}/.test(item.date))
    .forEach(item => {
      const month = item.date.slice(0, 7);

      monthlyExpenses[month] =
        (monthlyExpenses[month] || 0) + Number(item.amount || 0);
    });

  const recordedMonths = Object.keys(monthlyExpenses).sort();
  const latestMonth = recordedMonths[recordedMonths.length - 1];

  if (latestMonth) {
    const previousDate = new Date(`${latestMonth}-01T12:00:00`);
    previousDate.setMonth(previousDate.getMonth() - 1);

    const previousMonth =
      `${previousDate.getFullYear()}-${String(previousDate.getMonth() + 1).padStart(2, "0")}`;

    const currentSpending = monthlyExpenses[latestMonth];
    const previousSpending = monthlyExpenses[previousMonth];

    if (previousSpending > 0) {
      const difference = currentSpending - previousSpending;
      const changeRate = (difference / previousSpending) * 100;

      recommendation.textContent += difference > 0
        ? ` Monthly spending increased by ${changeRate.toFixed(1)}% compared with the previous month.`
        : difference < 0
          ? ` Monthly spending decreased by ${Math.abs(changeRate).toFixed(1)}% compared with the previous month.`
          : " Monthly spending remained unchanged from the previous month.";
    }
  }


}

/* =====================================
   QORVILO FINANCIAL FORECASTING ENGINE
   Version 0.1.0
===================================== */

const forecastNav = document.getElementById("forecast-nav");
const forecastView = document.getElementById("forecast");
const refreshForecast = document.getElementById("refresh-forecast");
const anomalyNav = document.getElementById("anomaly-nav");
const anomalyView = document.getElementById("anomalies");

function renderForecast() {
  const incomeDisplay = document.getElementById("forecast-income");
  const expensesDisplay = document.getElementById("forecast-expenses");
  const savingsDisplay = document.getElementById("forecast-savings");
  const description = document.getElementById("forecast-description");
  const confidence = document.getElementById("forecast-confidence");

  if (!incomeDisplay || !expensesDisplay ||
      !savingsDisplay || !description || !confidence) return;

  // Create the two most recent completed calendar-month buckets
const now = new Date();
const months = [];

for (let i = 2; i >= 1; i--) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

    months.push({
      key,
      income: 0,
      expenses: 0,
      hasTransactions: false
    });
  }

  // Group recorded transactions by month
  transactions.forEach(item => {
    if (!item.date) return;

    const monthKey = String(item.date).slice(0, 7);
    const month = months.find(entry => entry.key === monthKey);
    const amount = Number(item.amount);

    if (!month || !Number.isFinite(amount) || amount <= 0) return;

    month.hasTransactions = true;

    if (item.type === "income") month.income += amount;
    if (item.type === "expense") month.expenses += amount;
  });

  // Require activity in at least two different months
  const activeMonths = months.filter(month => month.hasTransactions);

  if (activeMonths.length < 2) {
    incomeDisplay.textContent = "Insufficient data";
    expensesDisplay.textContent = "Insufficient data";
    savingsDisplay.textContent = "Insufficient data";

    description.textContent =
      "QORVILO needs transaction records from at least two different months before producing an initial forecast.";

    confidence.textContent =
      "Forecast confidence: Not available yet. Record transactions consistently across multiple months to build a useful financial history.";

    return;
  }
// Use the two most recent completed calendar months
const olderMonth = months[0];
const recentMonth = months[1];
 

if (!olderMonth.hasTransactions || !recentMonth.hasTransactions) {
  incomeDisplay.textContent = "Insufficient data";
  expensesDisplay.textContent = "Insufficient data";
  savingsDisplay.textContent = "Insufficient data";

  description.textContent =
    "QORVILO needs transaction activity in the two most recent calendar months.";

  confidence.textContent =
    "Forecast unavailable: more recent transaction history is required.";

  return;
}

// Choose the forecasting weights
const olderWeight =
  selectedForecastAlgorithm === "WMA" ? 0.30 : 0.50;

const recentWeight =
  selectedForecastAlgorithm === "WMA" ? 0.70 : 0.50;

// Predict income and expenses
const predictedIncome =
  olderMonth.income * olderWeight +
  recentMonth.income * recentWeight;

const predictedExpenses =
  olderMonth.expenses * olderWeight +
  recentMonth.expenses * recentWeight;

const predictedSavings = predictedIncome - predictedExpenses;

  incomeDisplay.textContent = formatMoney(predictedIncome);
  expensesDisplay.textContent = formatMoney(predictedExpenses);
  savingsDisplay.textContent = formatMoney(predictedSavings);

  description.textContent =
   `Based on the two most recent completed calendar months, QORVILO estimates next month's income at ${formatMoney(predictedIncome)}, expenses at ${formatMoney(predictedExpenses)}, and net savings at ${formatMoney(predictedSavings)}.`;
  confidence.textContent =
    "Preliminary estimate: This simple three-month average is not a validated prediction. Results may change significantly with limited or irregular transaction history.";
}

// Open Financial Forecast
if (forecastNav && forecastView) {
  forecastNav.addEventListener("click", event => {
    event.preventDefault();

    forecastView.classList.add("active");

    if (assistantView) {
      assistantView.classList.remove("active");
    }

    document.querySelectorAll(".nav-link").forEach(link => {
      link.classList.remove("active");
    });

    forecastNav.classList.add("active");

    renderForecast();
   renderForecastAccuracy();
renderAlgorithmComparison(); 

    forecastView.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  });
}

// Refresh forecast
if (refreshForecast) {
  refreshForecast.addEventListener("click", renderForecast);
}

// Initial forecast
renderForecast();

console.log("QORVILO Financial Forecasting loaded.");

/* =====================================
   QORVILO FORECAST ACCURACY ENGINE
   Version 0.1.0
===================================== */


function renderForecastAccuracy() {
  const predictedDisplay = document.getElementById("accuracy-predicted");
  const actualDisplay = document.getElementById("accuracy-actual");
  const errorDisplay = document.getElementById("accuracy-error");
  const statusDisplay = document.getElementById("accuracy-status");
  const historyBody = document.getElementById("accuracy-history-body");
  const maeDisplay = document.getElementById("accuracy-mae");
  const mapeDisplay = document.getElementById("accuracy-mape");

  if (!predictedDisplay || !actualDisplay ||
      !errorDisplay || !statusDisplay) return;

  // Identify the months represented in the transaction history
  const validTransactions = transactions.filter(item => {
    return item.date &&
      /^\d{4}-\d{2}/.test(String(item.date)) &&
      Number.isFinite(Number(item.amount)) &&
      Number(item.amount) > 0 &&
      ["income", "expense"].includes(item.type);
  });

  if (validTransactions.length === 0) {
    statusDisplay.textContent = "Add transactions to begin backtesting.";
    return;
  }

  const monthKeys = validTransactions.map(item =>
    String(item.date).slice(0, 7)
  ).sort();

  const firstMonth = monthKeys[0];
  const lastMonth = monthKeys[monthKeys.length - 1];

  const [startYear, startMonth] = firstMonth.split("-").map(Number);
  const [endYear, endMonth] = lastMonth.split("-").map(Number);

  // Build every calendar month in the recorded date range
  const months = [];

  let current = new Date(startYear, startMonth - 1, 1);
  const end = new Date(endYear, endMonth - 1, 1);

  while (current <= end) {
    const key =
      `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, "0")}`;

    months.push({
      key,
      income: 0,
      expenses: 0,
      hasTransactions: false
    });

    current.setMonth(current.getMonth() + 1);
  }

  // Group transactions into calendar months
  validTransactions.forEach(item => {
    const key = String(item.date).slice(0, 7);
    const month = months.find(entry => entry.key === key);

    if (!month) return;

    const amount = Number(item.amount);
    month.hasTransactions = true;

    if (item.type === "income") month.income += amount;
    if (item.type === "expense") month.expenses += amount;
  });

  // Backtest each month using the two months before it
  const results = [];

  for (let i = 2; i < months.length; i++) {
    const firstPrevious = months[i - 2];
    const secondPrevious = months[i - 1];
    const actualMonth = months[i];

    // Only test months with recorded activity in all three months
    if (
      !firstPrevious.hasTransactions ||
      !secondPrevious.hasTransactions ||
      !actualMonth.hasTransactions
    ) {
      continue;
    }

    const firstSavings =
      firstPrevious.income - firstPrevious.expenses;

    const secondSavings =
      secondPrevious.income - secondPrevious.expenses;

    const smaPredicted =
  (firstSavings + secondSavings) / 2;

const wmaPredicted =
  (firstSavings * 0.30) + (secondSavings * 0.70);

    const actualSavings =
      actualMonth.income - actualMonth.expenses;

    const absoluteError =
  Math.abs(smaPredicted - actualSavings);

    const percentageError =
      Math.abs(actualSavings) > 0.01
        ? (absoluteError / Math.abs(actualSavings)) * 100
        : null;

    results.push({
  month: actualMonth.key,
  predicted: smaPredicted,
  smaPredicted,
  wmaPredicted,
  actual: actualSavings,
  absoluteError,
  percentageError
});
  }

  if (results.length === 0) {
    predictedDisplay.textContent = "Insufficient data";
    actualDisplay.textContent = "Insufficient data";
    errorDisplay.textContent = "Not available";

    if (historyBody) {
      historyBody.innerHTML =
        '<tr><td colspan="4">No eligible backtests yet.</td></tr>';
    }

    if (maeDisplay) maeDisplay.textContent = "Not available";
    if (mapeDisplay) mapeDisplay.textContent = "Not available";

    statusDisplay.textContent =
      "QORVILO needs at least three consecutive calendar months with recorded transactions. It uses the previous two months to predict each test month.";

    return;
  }
  renderForecastAccuracyChart(results);

  // Calculate overall error metrics
  const mae =
    results.reduce((sum, result) =>
      sum + result.absoluteError, 0) / results.length;

  const validPercentageErrors =
    results.filter(result => result.percentageError !== null);

  const mape = validPercentageErrors.length > 0
    ? validPercentageErrors.reduce((sum, result) =>
        sum + result.percentageError, 0) / validPercentageErrors.length
    : null;

  // Display the latest backtest in the original summary
  const latest = results[results.length - 1];

  predictedDisplay.textContent = formatMoney(latest.predicted);
  actualDisplay.textContent = formatMoney(latest.actual);

  errorDisplay.textContent =
    latest.percentageError !== null
      ? latest.percentageError.toFixed(1) + "%"
      : formatMoney(latest.absoluteError);

  // Display MAE and MAPE
  if (maeDisplay) {
    maeDisplay.textContent = formatMoney(mae);
  }

  if (mapeDisplay) {
    mapeDisplay.textContent =
      mape !== null ? mape.toFixed(1) + "%" : "Not meaningful";
  }

  // Build the historical results table
  if (historyBody) {
    historyBody.innerHTML = results.map(result => `
      <tr>
        <td>${result.month}</td>
        <td>${formatMoney(result.predicted)}</td>
        <td>${formatMoney(result.actual)}</td>
        <td>
          ${result.percentageError !== null
            ? result.percentageError.toFixed(1) + "%"
            : formatMoney(result.absoluteError)}
        </td>
      </tr>
    `).join("");
  }

  statusDisplay.textContent =
    `QORVILO completed ${results.length} historical backtest(s). ` +
    `Mean Absolute Error: ${formatMoney(mae)}. ` +
    `MAPE: ${mape !== null
      ? mape.toFixed(1) + "%"
      : "not meaningful because all tested actual savings were zero"}. ` +
    "These results measure historical performance, not guaranteed future accuracy.";
}


// Run the accuracy test
renderForecastAccuracy();

console.log("QORVILO Forecast Accuracy Engine loaded.");

/* =====================================
   QORVILO ALGORITHM COMPARISON ENGINE
   Version 0.3.0
===================================== */


function renderAlgorithmComparison() {
  const smaMaeDisplay = document.getElementById("sma-mae");
  const smaMapeDisplay = document.getElementById("sma-mape");
  const wmaMaeDisplay = document.getElementById("wma-mae");
  const wmaMapeDisplay = document.getElementById("wma-mape");
  const winnerDisplay = document.getElementById("algorithm-winner");

  if (
    !smaMaeDisplay || !smaMapeDisplay ||
    !wmaMaeDisplay || !wmaMapeDisplay ||
    !winnerDisplay
  ) return;

  // Keep only valid transactions
  const validTransactions = transactions.filter(item =>
    item.date &&
    /^\d{4}-\d{2}/.test(String(item.date)) &&
    Number.isFinite(Number(item.amount)) &&
    Number(item.amount) > 0 &&
    ["income", "expense"].includes(item.type)
  );

  if (validTransactions.length === 0) {
    winnerDisplay.textContent =
      "Add transactions before comparing forecasting algorithms.";
    return;
  }

  // Determine the transaction date range
  const keys = validTransactions.map(item =>
    String(item.date).slice(0, 7)
  ).sort();

  const [startYear, startMonth] = keys[0].split("-").map(Number);
  const [endYear, endMonth] = keys[keys.length - 1].split("-").map(Number);

  const months = [];
  let date = new Date(startYear, startMonth - 1, 1);
  const lastDate = new Date(endYear, endMonth - 1, 1);

  while (date <= lastDate) {
    const key =
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

    months.push({
      key,
      income: 0,
      expenses: 0,
      hasTransactions: false
    });

    date.setMonth(date.getMonth() + 1);
  }

  // Calculate monthly income and expenses
  validTransactions.forEach(item => {
    const key = String(item.date).slice(0, 7);
    const month = months.find(entry => entry.key === key);

    if (!month) return;

    const amount = Number(item.amount);
    month.hasTransactions = true;

    if (item.type === "income") month.income += amount;
    if (item.type === "expense") month.expenses += amount;
  });

  const smaErrors = [];
  const wmaErrors = [];

  // Test both algorithms on identical months
  for (let i = 2; i < months.length; i++) {
    const older = months[i - 2];
    const recent = months[i - 1];
    const actualMonth = months[i];

    if (
      !older.hasTransactions ||
      !recent.hasTransactions ||
      !actualMonth.hasTransactions
    ) continue;

    const olderSavings = older.income - older.expenses;
    const recentSavings = recent.income - recent.expenses;
    const actualSavings = actualMonth.income - actualMonth.expenses;

    // Algorithm 1: Simple Moving Average
    const smaPrediction = (olderSavings + recentSavings) / 2;

    // Algorithm 2: Weighted Moving Average
    // Recent month receives 70% weight
    const wmaPrediction =
      (olderSavings * 0.30) + (recentSavings * 0.70);

    const smaError = Math.abs(smaPrediction - actualSavings);
    const wmaError = Math.abs(wmaPrediction - actualSavings);

    smaErrors.push({
      absolute: smaError,
      percentage: Math.abs(actualSavings) > 0.01
        ? (smaError / Math.abs(actualSavings)) * 100
        : null
    });

    wmaErrors.push({
      absolute: wmaError,
      percentage: Math.abs(actualSavings) > 0.01
        ? (wmaError / Math.abs(actualSavings)) * 100
        : null
    });
  }

  if (smaErrors.length === 0) {
    smaMaeDisplay.textContent = "Insufficient data";
    smaMapeDisplay.textContent = "Insufficient data";
    wmaMaeDisplay.textContent = "Insufficient data";
    wmaMapeDisplay.textContent = "Insufficient data";

    winnerDisplay.textContent =
      "At least three consecutive months with transaction activity are needed.";

    return;
  }

  // Calculate MAE
  const smaMae = smaErrors.reduce(
    (sum, item) => sum + item.absolute, 0
  ) / smaErrors.length;

  const wmaMae = wmaErrors.reduce(
    (sum, item) => sum + item.absolute, 0
  ) / wmaErrors.length;

  // Calculate MAPE, excluding zero actual values
  const smaValidMape = smaErrors.filter(item => item.percentage !== null);
  const wmaValidMape = wmaErrors.filter(item => item.percentage !== null);

  const smaMape = smaValidMape.length
    ? smaValidMape.reduce((sum, item) => sum + item.percentage, 0)
      / smaValidMape.length
    : null;

  const wmaMape = wmaValidMape.length
    ? wmaValidMape.reduce((sum, item) => sum + item.percentage, 0)
      / wmaValidMape.length
    : null;

  // Display results
  smaMaeDisplay.textContent = formatMoney(smaMae);
  wmaMaeDisplay.textContent = formatMoney(wmaMae);

  smaMapeDisplay.textContent =
    smaMape === null ? "Not meaningful" : smaMape.toFixed(1) + "%";

  wmaMapeDisplay.textContent =
    wmaMape === null ? "Not meaningful" : wmaMape.toFixed(1) + "%";

  // Select the winner using MAE
  // Select the winner using MAE
if (Math.abs(smaMae - wmaMae) < 0.01) {
  selectedForecastAlgorithm = "SMA";

  winnerDisplay.textContent =
    `Both algorithms performed equally across ${smaErrors.length} backtests. SMA will be used as the default.`;

} else if (smaMae < wmaMae) {
  selectedForecastAlgorithm = "SMA";

  winnerDisplay.textContent =
    `Simple Moving Average (SMA) performed better across ${smaErrors.length} backtests.`;

} else {
  selectedForecastAlgorithm = "WMA";

  winnerDisplay.textContent =
    `Weighted Moving Average (WMA) performed better across ${smaErrors.length} backtests.`;
}

// Refresh the forecast using the selected algorithm
renderForecast();
}

// Run algorithm comparison
renderAlgorithmComparison();

function renderForecastAccuracyChart(results) {
  const canvas = document.getElementById("forecast-accuracy-chart");

  if (!canvas || !results || results.length === 0) return;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const width = canvas.clientWidth;
  const height = canvas.clientHeight;

  if (!width || !height) return;

  const pixelRatio = window.devicePixelRatio || 1;

  canvas.width = width * pixelRatio;
  canvas.height = height * pixelRatio;

  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  canvas.style.cursor = "crosshair";

const tooltip = document.getElementById("forecast-chart-tooltip");

  const padding = { top: 20, right: 20, bottom: 45, left: 75 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;

  const values = results.flatMap(item => [
    item.actual,
    item.smaPredicted,
    item.wmaPredicted
  ]);

  let minValue = Math.min(0, ...values);
  let maxValue = Math.max(0, ...values);

  if (minValue === maxValue) {
    minValue -= 100;
    maxValue += 100;
  }

  const range = maxValue - minValue;
  minValue -= range * 0.10;
  maxValue += range * 0.10;

  const x = index =>
    padding.left +
    (results.length === 1
      ? chartWidth / 2
      : index * chartWidth / (results.length - 1));

  const y = value =>
    padding.top +
    ((maxValue - value) / (maxValue - minValue)) * chartHeight;

  const textColor =
    getComputedStyle(document.body)
      .getPropertyValue("--muted").trim() || "#999999";

  const gridColor =
    getComputedStyle(document.body)
      .getPropertyValue("--border").trim() || "#444444";

  ctx.font = "11px Arial";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  // Draw horizontal grid lines and value labels
  for (let i = 0; i <= 4; i++) {
    const value = minValue + (maxValue - minValue) * i / 4;
    const position = y(value);

    ctx.beginPath();
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.moveTo(padding.left, position);
    ctx.lineTo(width - padding.right, position);
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.fillText(
" KES " + Math.round(value).toLocaleString("en-KE"),
      padding.left - 10,
      position
    );
  }

  // Draw each data series
  function drawLine(property, color) {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    results.forEach((item, index) => {
      const pointX = x(index);
      const pointY = y(item[property]);

      if (index === 0) {
        ctx.moveTo(pointX, pointY);
      } else {
        ctx.lineTo(pointX, pointY);
      }
    });

    ctx.stroke();

    // Draw data points
    results.forEach((item, index) => {
      ctx.beginPath();
      ctx.fillStyle = color;
      ctx.arc(x(index), y(item[property]), 4, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  drawLine("actual", "#43c9a5");
  drawLine("smaPredicted", "#e7c783");
  drawLine("wmaPredicted", "#829cff");

  // Draw month labels
  ctx.fillStyle = textColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  results.forEach((item, index) => {
    const [year, month] = item.month.split("-");

const monthLabel = new Date(
  Number(year),
  Number(month) - 1,
  1
).toLocaleDateString("en-KE", {
  month: "short",
  year: "numeric"
});

    ctx.fillText(
      monthLabel,
      x(index),
      height - padding.bottom + 12
    );
  });

canvas.onmousemove = event => {
  if (!tooltip) return;

  const rect = canvas.getBoundingClientRect();
  const mouseX = event.clientX - rect.left;
  const mouseY = event.clientY - rect.top;

  let nearestIndex = 0;
  let smallestXDistance = Infinity;

  results.forEach((item, index) => {
    const distance = Math.abs(mouseX - x(index));

    if (distance < smallestXDistance) {
      smallestXDistance = distance;
      nearestIndex = index;
    }
  });

  const item = results[nearestIndex];

  const series = [
    { name: "Actual Savings", value: item.actual },
    { name: "SMA Prediction", value: item.smaPredicted },
    { name: "WMA Prediction", value: item.wmaPredicted }
  ];

  let closestSeries = series[0];
  let smallestYDistance = Infinity;

  series.forEach(entry => {
    const distance = Math.abs(mouseY - y(entry.value));

    if (distance < smallestYDistance) {
      smallestYDistance = distance;
      closestSeries = entry;
    }
  });

  tooltip.innerHTML = `
    <strong>${item.month}</strong><br>
    ${closestSeries.name}: KES ${closestSeries.value.toLocaleString("en-KE", {
      maximumFractionDigits: 0
    })}
  `;

  tooltip.style.display = "block";

  const parentRect = canvas.parentElement.getBoundingClientRect();

  tooltip.style.left = `${Math.max(
    8,
    Math.min(
      event.clientX - parentRect.left + 12,
      parentRect.width - tooltip.offsetWidth - 8
    )
  )}px`;

  tooltip.style.top = `${Math.max(
    8,
    event.clientY - parentRect.top - tooltip.offsetHeight - 12
  )}px`;
};

canvas.onmouseleave = () => {
  if (tooltip) tooltip.style.display = "none";
};

}

function analyzeFinancialAnomalies(transactionData = transactions) {
  const anomalies = [];

  const validTransactions = transactionData
    .filter(item =>
      item.date &&
      /^\d{4}-\d{2}-\d{2}$/.test(String(item.date)) &&
      Number.isFinite(Number(item.amount)) &&
      Number(item.amount) > 0 &&
      ["income", "expense"].includes(item.type)
    )
    .sort((a, b) =>
      String(a.date).localeCompare(String(b.date))
    );

  const expenses = validTransactions.filter(
    item => item.type === "expense"
  );

  // Efficient median tracking using two heaps.
  // Lower half: max heap. Upper half: min heap.

  function pushMaxHeap(heap, value) {
    heap.push(value);
    let index = heap.length - 1;

    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);

      if (heap[parent] >= heap[index]) break;

      [heap[parent], heap[index]] =
        [heap[index], heap[parent]];

      index = parent;
    }
  }

  function pushMinHeap(heap, value) {
    heap.push(value);
    let index = heap.length - 1;

    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);

      if (heap[parent] <= heap[index]) break;

      [heap[parent], heap[index]] =
        [heap[index], heap[parent]];

      index = parent;
    }
  }

  function popMaxHeap(heap) {
    const root = heap[0];
    const last = heap.pop();

    if (heap.length > 0) {
      heap[0] = last;
      let index = 0;

      while (true) {
        const left = index * 2 + 1;
        const right = index * 2 + 2;
        let largest = index;

        if (
          left < heap.length &&
          heap[left] > heap[largest]
        ) {
          largest = left;
        }

        if (
          right < heap.length &&
          heap[right] > heap[largest]
        ) {
          largest = right;
        }

        if (largest === index) break;

        [heap[index], heap[largest]] =
          [heap[largest], heap[index]];

        index = largest;
      }
    }

    return root;
  }

  function popMinHeap(heap) {
    const root = heap[0];
    const last = heap.pop();

    if (heap.length > 0) {
      heap[0] = last;
      let index = 0;

      while (true) {
        const left = index * 2 + 1;
        const right = index * 2 + 2;
        let smallest = index;

        if (
          left < heap.length &&
          heap[left] < heap[smallest]
        ) {
          smallest = left;
        }

        if (
          right < heap.length &&
          heap[right] < heap[smallest]
        ) {
          smallest = right;
        }

        if (smallest === index) break;

        [heap[index], heap[smallest]] =
          [heap[smallest], heap[index]];

        index = smallest;
      }
    }

    return root;
  }

  function addToMedianState(state, value) {
    if (
      state.lower.length === 0 ||
      value <= state.lower[0]
    ) {
      pushMaxHeap(state.lower, value);
    } else {
      pushMinHeap(state.upper, value);
    }

    if (
      state.lower.length > state.upper.length + 1
    ) {
      pushMinHeap(
        state.upper,
        popMaxHeap(state.lower)
      );
    } else if (
      state.upper.length > state.lower.length
    ) {
      pushMaxHeap(
        state.lower,
        popMinHeap(state.upper)
      );
    }
  }

  function getMedian(state) {
    if (
      state.lower.length === state.upper.length
    ) {
      return (
        state.lower[0] + state.upper[0]
      ) / 2;
    }

    return state.lower[0];
  }

  // RULE 1: Unusually large expenses.
  // Group expenses by category and date once.

  const categoryExpenseGroups = new Map();

  expenses.forEach(item => {
    if (!categoryExpenseGroups.has(item.category)) {
      categoryExpenseGroups.set(item.category, []);
    }

    categoryExpenseGroups.get(item.category).push(item);
  });

  const largeAnomalies = new Map();

  categoryExpenseGroups.forEach(categoryExpenses => {
    const dateGroups = new Map();

    categoryExpenses.forEach(item => {
      if (!dateGroups.has(item.date)) {
        dateGroups.set(item.date, []);
      }

      dateGroups.get(item.date).push(item);
    });

    const history = {
      lower: [],
      upper: []
    };

    const dates = [...dateGroups.keys()].sort();

    dates.forEach(date => {
      const currentDayExpenses = dateGroups.get(date);

      // All transactions on the same date use
      // history from strictly earlier dates.

      currentDayExpenses.forEach(item => {
        const historyCount =
          history.lower.length + history.upper.length;

        if (historyCount < 3) return;

        const median = getMedian(history);
        const amount = Number(item.amount);

        if (
          amount >= Math.max(
            median * 2.5,
            median + 1000
          )
        ) {
          largeAnomalies.set(item, {
            id: `large-${item.id}`,
            transactionId: item.id,
            type: "Large Expense",
            severity: "high",
            title: "Unusually large expense",
            description:
              `${item.description} is significantly higher than previous ` +
              `${item.category} expenses. The historical median is ` +
              `${formatMoney(median)}.`,
            amount,
            riskScore: Math.min(
              100,
              Math.max(
                30,
                Math.round((amount / median) * 28)
              )
            ),
            date: item.date
          });
        }
      });

      // Add the current date's expenses only after
      // checking all transactions on that date.

      currentDayExpenses.forEach(item => {
        addToMedianState(
          history,
          Number(item.amount)
        );
      });
    });
  });

  // Preserve the original chronological alert order.

  expenses.forEach(item => {
    if (largeAnomalies.has(item)) {
      anomalies.push(largeAnomalies.get(item));
    }
  });

  // RULE 2: Category spending spikes.
  // Build category/month totals in a single pass.

  const monthlyTotals = new Map();

  expenses.forEach(item => {
    const category = item.category || "Other";
    const month = String(item.date).slice(0, 7);

    if (!monthlyTotals.has(category)) {
      monthlyTotals.set(category, new Map());
    }

    const categoryMonths = monthlyTotals.get(category);

    categoryMonths.set(
      month,
      (categoryMonths.get(month) || 0) +
        Number(item.amount)
    );
  });

  monthlyTotals.forEach((categoryMonths, category) => {
    const months = [...categoryMonths.keys()].sort();

    months.forEach((month, index) => {
      if (index < 2) return;

      const previousMonths = months.slice(
        Math.max(0, index - 3),
        index
      );

      const average = previousMonths.reduce(
        (sum, previousMonth) =>
          sum + categoryMonths.get(previousMonth),
        0
      ) / previousMonths.length;

      const currentTotal = categoryMonths.get(month);

      if (
        average > 0 &&
        currentTotal >= average * 1.8 &&
        currentTotal - average >= 1000
      ) {
        anomalies.push({
          id: `spike-${category}-${month}`,
          type: "Category Spending Spike",
          severity: "medium",
          title: `${category} spending increased`,
          description:
            `${category} spending in ${month} is significantly above ` +
            `the average of the preceding recorded months.`,
          amount: currentTotal,
          riskScore: Math.min(
            100,
            Math.max(
              30,
              Math.round((currentTotal / average) * 35)
            )
          ),
          date: month
        });
      }
    });
  });

  // RULE 3: Possible duplicate transactions.
  // Preserve constant-time Map lookups.

  const seenTransactions = new Map();

  expenses.forEach(item => {
    const key = [
      String(item.description || "").trim().toLowerCase(),
      Number(item.amount),
      String(item.category || "Other").toLowerCase(),
      item.date
    ].join("|");

    if (seenTransactions.has(key)) {
      anomalies.push({
        id: `duplicate-${item.id}`,
        transactionId: item.id,
        type: "Possible Duplicate",
        severity: "high",
        riskScore: 85,
        title: "Possible duplicate transaction",
        description:
          "Another expense has the same description, amount, category and date.",
        amount: Number(item.amount),
        date: item.date
      });
    } else {
      seenTransactions.set(key, item.id);
    }
  });

  return anomalies.map(item => {
    const fb = anomalyFeedback[item.id];

    if (fb === "expected") {
      const adjustedScore = Math.max(10, item.riskScore - 25);
      return {
        ...item,
        riskScore: adjustedScore,
        severity: adjustedScore >= 70 ? "high" : "medium",
        description: `${item.description} (Previously marked as expected activity.)`
      };
    }

    if (fb === "suspicious") {
      return {
        ...item,
        riskScore: Math.min(100, item.riskScore + 15),
        severity: "high"
      };
    }

    return item;
  });
}


// Register existing anomalies without sending notifications
knownAnomalyIds = new Set(
  analyzeFinancialAnomalies().map(item => item.id)
);


function renderAnomalies() {
  const allAnomalies = analyzeFinancialAnomalies();

  // Hide alerts that the user has dismissed
  const anomalies = allAnomalies.filter(
    item => !dismissedAnomalyIds.has(item.id)
  );

  const totalDisplay = document.getElementById("anomaly-total");
  const highDisplay = document.getElementById("anomaly-high");
  const mediumDisplay = document.getElementById("anomaly-medium");
  const statusDisplay = document.getElementById("anomaly-status");
  const anomalyList = document.getElementById("anomaly-list");

  if (!totalDisplay || !highDisplay ||
      !mediumDisplay || !statusDisplay || !anomalyList) {
    return;
  }

  const highCount = anomalies.filter(
    item => item.severity === "high"
  ).length;

  const mediumCount = anomalies.filter(
    item => item.severity === "medium"
  ).length;

  totalDisplay.textContent = anomalies.length;
  highDisplay.textContent = highCount;
  mediumDisplay.textContent = mediumCount;
  statusDisplay.textContent = "Active";

  anomalyList.replaceChildren();
  // Render dismissed anomaly history
const historyList = document.getElementById(
  "anomaly-history-list"
);

if (historyList) {
  historyList.replaceChildren();

  const dismissedAnomalies = allAnomalies.filter(
    item => dismissedAnomalyIds.has(item.id)
  );

  if (dismissedAnomalies.length === 0) {
    const emptyHistory = document.createElement("p");
    emptyHistory.textContent = "No dismissed anomalies yet.";
    historyList.appendChild(emptyHistory);
  } else {
    dismissedAnomalies.forEach(item => {
      const historyCard = document.createElement("div");
      historyCard.className = `anomaly-card ${item.severity}`;

      const heading = document.createElement("h4");
      heading.textContent = item.title;

      const details = document.createElement("p");
      details.textContent =
        `${item.date} • ${formatMoney(item.amount)}`;

      const status = document.createElement("span");
      status.className = "anomaly-priority medium";
      status.textContent = "DISMISSED";
      const restoreButton = document.createElement("button");
restoreButton.textContent = "Restore";
restoreButton.className = "restore-anomaly";

restoreButton.addEventListener("click", () => {
  dismissedAnomalyIds.delete(item.id);

  localStorage.setItem(
    "qorvilo-dismissed-anomalies",
    JSON.stringify([...dismissedAnomalyIds])
  );

  renderAnomalies();
});

     historyCard.append(
  heading,
  details,
  status,
  restoreButton
);
      historyList.appendChild(historyCard);
    });
  }
}

  if (anomalies.length === 0) {
    const emptyMessage = document.createElement("p");
    emptyMessage.textContent =
      "No active anomalies. QORVILO is monitoring your transactions.";
    anomalyList.appendChild(emptyMessage);
    return;
  }

  anomalies.forEach(item => {
    const card = document.createElement("div");
    card.className = `anomaly-card ${item.severity}`;

    const heading = document.createElement("h4");
    heading.textContent = item.title;

    const description = document.createElement("p");
    description.textContent = item.description;

    const details = document.createElement("div");
    details.className = "anomaly-details";
    details.textContent =
      `${item.date} • ${formatMoney(item.amount)}`;
      const riskScore = document.createElement("div");
riskScore.className = "anomaly-risk-score " +
  (item.riskScore >= 70
    ? "high"
    : item.riskScore >= 30
      ? "medium"
      : "low");

const riskLabel = item.riskScore >= 70
  ? "HIGH RISK"
  : item.riskScore >= 30
    ? "MEDIUM RISK"
    : "LOW RISK";

riskScore.textContent =
  `Risk Score: ${item.riskScore}/100 · ${riskLabel}`;

    const priority = document.createElement("span");
    priority.className = `anomaly-priority ${item.severity}`;
    priority.textContent =
      item.severity === "high" ? "HIGH PRIORITY" : "MEDIUM PRIORITY";

    const dismissButton = document.createElement("button");
    dismissButton.textContent = "Dismiss";
    dismissButton.className = "dismiss-anomaly";

    dismissButton.addEventListener("click", () => {
      dismissedAnomalyIds.add(item.id);

      localStorage.setItem(
        "qorvilo-dismissed-anomalies",
        JSON.stringify([...dismissedAnomalyIds])
      );

      renderAnomalies();
    });

    // User feedback controls
const feedbackLabel = document.createElement("p");
feedbackLabel.textContent = "Was this alert useful?";
feedbackLabel.className = "anomaly-feedback-label";

const feedbackStatus = document.createElement("p");
feedbackStatus.className = "anomaly-feedback-status";

const currentFeedback = anomalyFeedback[item.id];

if (currentFeedback) {
  feedbackStatus.textContent =
    currentFeedback === "expected"
      ? "Marked as expected activity"
      : "Marked as suspicious activity";
}

const expectedButton = document.createElement("button");
expectedButton.textContent = "Expected activity";
expectedButton.className = "dismiss-anomaly";

const suspiciousButton = document.createElement("button");
suspiciousButton.textContent = "Suspicious activity";
suspiciousButton.className = "dismiss-anomaly";

expectedButton.addEventListener("click", () => {
  anomalyFeedback[item.id] = "expected";

  localStorage.setItem(
    "qorvilo-anomaly-feedback",
    JSON.stringify(anomalyFeedback)
  );

  renderAnomalies();
});

suspiciousButton.addEventListener("click", () => {
  anomalyFeedback[item.id] = "suspicious";

  localStorage.setItem(
    "qorvilo-anomaly-feedback",
    JSON.stringify(anomalyFeedback)
  );

  renderAnomalies();
});

card.append(
  heading,
  description,
  details,
  riskScore,
  priority,
  feedbackLabel,
  feedbackStatus,
  expectedButton,
  suspiciousButton,
  dismissButton
);

    anomalyList.appendChild(card);
  });
}


  function showAnomalyToast(anomaly) {
  const container = document.getElementById(
    "anomaly-toast-container"
  );

  if (!container) return;

  const toast = document.createElement("div");
  toast.className = "anomaly-toast";

  const heading = document.createElement("strong");
  heading.textContent = "⚠ QORVILO Security Alert";

  const message = document.createElement("p");
  message.textContent = anomaly.description;

  toast.append(heading, message);
  container.appendChild(toast);

  // Remove notification after 6 seconds
  setTimeout(() => {
    toast.remove();
  }, 6000);
}
if (anomalyNav && anomalyView) {
  anomalyNav.addEventListener("click", event => {
    event.preventDefault();

    // Show Anomaly Detection
    anomalyView.classList.add("active");

    // Hide other dedicated views
    if (forecastView) {
      forecastView.classList.remove("active");
    }

    const assistantView = document.getElementById("assistant");

    if (assistantView) {
      assistantView.classList.remove("active");
    }

    // Update active sidebar link
    document.querySelectorAll(".nav-link").forEach(link => {
      link.classList.remove("active");
    });

    anomalyNav.classList.add("active");
    renderAnomalies();

    // Position the page in view
    anomalyView.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  });
}
// Export actual QORVILO anomaly feedback
const exportFeedbackButton = document.getElementById(
  "export-anomaly-feedback"
);

if (exportFeedbackButton) {
  exportFeedbackButton.addEventListener("click", () => {
    const feedbackRecords = Object.entries(anomalyFeedback).map(
      ([anomalyId, assessment]) => ({
        anomalyId,
        assessment:
          typeof assessment === "string"
            ? assessment
            : assessment.assessment
      })
    );

    const file = new Blob(
      [JSON.stringify(feedbackRecords, null, 2)],
      { type: "application/json" }
    );

    const downloadUrl = URL.createObjectURL(file);
    const link = document.createElement("a");

    link.href = downloadUrl;
    link.download = "feedback-v1.0.json";
    link.click();

    URL.revokeObjectURL(downloadUrl);
  });
}

// =====================================
// QORVILO LIFESTYLE RECOMMENDATIONS
// =====================================

const lifestyleRecommendationsNav =
  document.getElementById("recommendations-nav");

const lifestyleRecommendationsView =
  document.getElementById("recommendations");

const lifestyleRecommendationsForm =
  document.getElementById("recommendations-form");

const lifestyleRecommendationsStatus =
  document.getElementById("recommendations-status");

const lifestyleRecommendationsSummary =
  document.getElementById("recommendations-summary");

const lifestyleRecommendationsResults =
  document.getElementById("recommendations-results");


// Open the recommendations page
if (lifestyleRecommendationsNav && lifestyleRecommendationsView) {
  lifestyleRecommendationsNav.addEventListener("click", event => {
    event.preventDefault();

    [
      "assistant",
      "forecast",
      "anomalies"
    ].forEach(id => {
      const section = document.getElementById(id);
      if (section) section.classList.remove("active");
    });

    lifestyleRecommendationsView.classList.add("active");

    document.querySelectorAll(".nav-link").forEach(link => {
      link.classList.remove("active");
    });

    lifestyleRecommendationsNav.classList.add("active");

    lifestyleRecommendationsView.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  });

  // Hide recommendations when another navigation item is selected
  document.querySelectorAll(".nav-link").forEach(link => {
    if (link !== lifestyleRecommendationsNav) {
      link.addEventListener("click", () => {
        lifestyleRecommendationsView.classList.remove("active");
      });
    }
  });
}


// Safely create text elements
function createRecommendationText(tag, text, className = "") {
  const element = document.createElement(tag);
  element.textContent = text;

  if (className) {
    element.className = className;
  }

  return element;
}


// Display recommendations

function displayLifestyleRecommendations(data) {
  lifestyleRecommendationsResults.replaceChildren();
  lifestyleRecommendationsSummary.replaceChildren();

  const recommendations = data.recommendations || [];
  updateRecommendationsMap(data, recommendations);

  const categoryDetails = {
    restaurants: { icon: "🍽️", label: "Restaurant" },
    groceries: { icon: "🛒", label: "Grocery Store" },
    hotels: { icon: "🏨", label: "Hotel" },
    schools: { icon: "🎓", label: "School" }
  };

  const category = categoryDetails[data.category] || {
    icon: "📍",
    label: "Place"
  };

   if (data.monthsUsed === 0) {
    lifestyleRecommendationsSummary.appendChild(
      createRecommendationText(
        "p",
        "Not enough history to suggest a budget. Record income and expenses for a completed month."
      )
    );
  } else if (data.categoryBudget) {
    const budget = Number(data.categoryBudget.budgetAmount || 0);

    const budgetCard = document.createElement("div");
    budgetCard.className = "recommendation-budget-card";

    budgetCard.appendChild(
      createRecommendationText(
        "span",
        data.categoryBudget.source === "user_defined"
          ? "Your monthly budget"
          : "Suggested monthly budget"
      )
    );

    budgetCard.appendChild(
      createRecommendationText(
        "strong",
        `KES ${budget.toLocaleString("en-KE")}`
      )
    );

    lifestyleRecommendationsSummary.appendChild(budgetCard);
     if (budget > Number(data.availableMonthlyAmount)) {
      lifestyleRecommendationsSummary.appendChild(
        createRecommendationText(
          "p",
          "Warning: this budget is more than you have available in a typical month."
        )
      );
    }
  }

  if (recommendations.length === 0) {
    lifestyleRecommendationsResults.appendChild(
      createRecommendationText(
        "p",
        "No places were found. Try another location or category."
      )
    );
    return;
  }

  recommendations.forEach(place => {
    const card = document.createElement("article");
    card.className = "recommendation-card";
    card.dataset.latitude = place.latitude;
card.dataset.longitude = place.longitude;
card.style.cursor = "pointer";

    // Card header
    const header = document.createElement("div");
    header.className = "recommendation-card-header";

    const icon = createRecommendationText(
      "span",
      category.icon,
      "recommendation-category-icon"
    );

    const badge = createRecommendationText(
      "span",
      category.label,
      "recommendation-category-badge"
    );

    header.append(icon, badge);
    card.appendChild(header);

    // Place name
    card.appendChild(
      createRecommendationText(
        "h3",
        place.name || "Unnamed place"
      )
    );

// Google Places enrichment
const google = place.googlePlaces;

if (google) {
  const googleDetails = document.createElement("div");
  googleDetails.className = "recommendation-google-details";

  // Rating and review count
  if (Number.isFinite(google.rating)) {
    const ratingText = `⭐ ${google.rating.toFixed(1)} / 5`;

    const reviewsText = Number.isFinite(google.ratingCount)
      ? ` (${google.ratingCount.toLocaleString()} reviews)`
      : "";

    googleDetails.appendChild(
      createRecommendationText(
        "div",
        ratingText + reviewsText,
        "recommendation-google-rating"
      )
    );
  }

  // Google price level (not an exact meal price)
  const priceLabels = {
    PRICE_LEVEL_FREE: "Free",
    PRICE_LEVEL_INEXPENSIVE: "Budget-friendly",
    PRICE_LEVEL_MODERATE: "Moderate",
    PRICE_LEVEL_EXPENSIVE: "Expensive",
    PRICE_LEVEL_VERY_EXPENSIVE: "Very expensive"
  };

  if (google.priceLevel && priceLabels[google.priceLevel]) {
    googleDetails.appendChild(
      createRecommendationText(
        "div",
        `Price level: ${priceLabels[google.priceLevel]}`,
        "recommendation-google-price"
      )
    );
  }

  // Current opening status
  if (typeof google.openingHours?.openNow === "boolean") {
    googleDetails.appendChild(
      createRecommendationText(
        "div",
        google.openingHours.openNow ? "● Open now" : "● Closed now",
        google.openingHours.openNow
          ? "recommendation-open-status"
          : "recommendation-closed-status"
      )
    );
  }

  // Weekly opening hours
  const weekdayDescriptions =
    google.openingHours?.weekdayDescriptions;

  if (Array.isArray(weekdayDescriptions) && weekdayDescriptions.length) {
    const hours = document.createElement("details");
    hours.className = "recommendation-google-hours";

    const summary = document.createElement("summary");
    summary.textContent = "View weekly opening hours";

    hours.appendChild(summary);

    weekdayDescriptions.forEach(day => {
      hours.appendChild(
        createRecommendationText("div", day)
      );
    });

    googleDetails.appendChild(hours);
  }

  // Google Maps attribution
  googleDetails.appendChild(
    createRecommendationText(
      "small",
      "Business information provided by Google Maps",
      "recommendation-google-attribution"
    )
  );

  card.appendChild(googleDetails);
}


    // Address
    if (place.address) {
      const address = document.createElement("div");
      address.className = "recommendation-detail";

      address.appendChild(
        createRecommendationText("span", "📍")
      );

      address.appendChild(
        createRecommendationText("span", place.address)
      );

      card.appendChild(address);
    }

    // Distance
    if (
      place.distance !== null &&
      place.distance !== undefined &&
      Number.isFinite(Number(place.distance))
    ) {
      const distance = Number(place.distance);

      const distanceText = distance >= 1000
        ? `${(distance / 1000).toFixed(1)} km away`
        : `${Math.round(distance)} m away`;

      const distanceElement = document.createElement("div");
      distanceElement.className = "recommendation-detail";

      distanceElement.appendChild(
        createRecommendationText("span", "🚶")
      );

      distanceElement.appendChild(
        createRecommendationText("span", distanceText)
      );

      card.appendChild(distanceElement);
    }

    // Opening hours, when available
    if (typeof place.openingHours === "string" && place.openingHours.trim()) {
      card.appendChild(
        createRecommendationText(
          "p",
          `Opening hours: ${place.openingHours}`,
          "recommendation-opening-hours"
        )
      );
    }

       // Pricing transparency
    const pricing = document.createElement("div");
    pricing.className = "recommendation-price-status";

    let pricingMessage = "Affordability not checked: price unknown";

    if (place.affordabilityVerified === true) {
      pricingMessage = place.affordability?.fitsCategoryBudget
        ? "One visit fits your category budget"
        : "One visit exceeds your category budget";
    }
    const estimate = place.priceEstimate;

    if (place.affordabilityVerified !== true && estimate) {
      const fitText = {
        likely_fits: "one visit likely fits your budget",
        may_fit: "one visit may fit your budget",
        likely_exceeds: "one visit likely exceeds your budget"
      }[estimate.fit] || "not enough history to compare";

      pricingMessage =
        `Estimate only: KES ${estimate.low.toLocaleString("en-KE")}–` +
        `${estimate.high.toLocaleString("en-KE")} per person, ${fitText}`;
    }
    pricing.appendChild(
      createRecommendationText("span", "KES")
    );

    pricing.appendChild(
      createRecommendationText("span", pricingMessage)
    );

    card.appendChild(pricing);
    // Action links
    const actions = document.createElement("div");
    actions.className = "recommendation-card-actions";

    // Website
    const websiteUrl = google?.website || place.website;

    if (websiteUrl) {
      try {
        const website = new URL(websiteUrl);

        if (["http:", "https:"].includes(website.protocol)) {
          const link = document.createElement("a");
          link.href = website.href;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Visit website";
          actions.appendChild(link);
        }
      } catch (error) {
        // Ignore invalid website addresses
      }
    }

    // Phone
const phoneNumber = google?.phone || place.phone;

if (phoneNumber) {
  const phone = String(phoneNumber).trim();

      if (/^[+\d\s().-]+$/.test(phone)) {
        const link = document.createElement("a");
        link.href = `tel:${phone.replace(/[^\d+]/g, "")}`;
        link.textContent = "Call place";
        actions.appendChild(link);
      }
    }

    // Map location
    if (
      place.latitude !== null &&
      place.latitude !== undefined &&
      place.longitude !== null &&
      place.longitude !== undefined &&
      Number.isFinite(Number(place.latitude)) &&
      Number.isFinite(Number(place.longitude))
    ) {
      const mapLink = document.createElement("a");
      mapLink.href = google?.googleMapsUrl ||
  `https://www.google.com/maps?q=${encodeURIComponent(
    `${place.latitude},${place.longitude}`
  )}`;
      mapLink.target = "_blank";
      mapLink.rel = "noopener noreferrer";
      mapLink.textContent = "View location";
      actions.appendChild(mapLink);
    }

    if (actions.children.length > 0) {
      card.appendChild(actions);
    }

// Connect recommendation card to its map marker
card.addEventListener("click", (event) => {

  // Don't trigger map selection when clicking action links
  if (event.target.closest("a")) {
    return;
  }

  if (!qorviloRecommendationsMap) {
    return;
  }

  const latitude = Number(place.latitude);
  const longitude = Number(place.longitude);

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return;
  }
// Highlight selected recommendation card
document.querySelectorAll(".recommendation-card").forEach(card => {
  card.classList.remove("is-map-selected");
});

card.classList.add("is-map-selected");
  // Find the corresponding marker
  const marker = qorviloRecommendationMarkers.find(item => {
    const position = item.getLatLng();

    return (
      Math.abs(position.lat - latitude) < 0.000001 &&
      Math.abs(position.lng - longitude) < 0.000001
    );
  });

  if (!marker) {
    return;
  }

  // Reset all markers
  qorviloRecommendationMarkers.forEach(item => {
    item.setStyle({
      radius: 9,
      fillColor: "#7967f5",
      color: "#ffffff",
      weight: 2
    });
  });

  // Highlight selected marker
  marker.setStyle({
    radius: 12,
    fillColor: "#00d4ff",
    color: "#ffffff",
    weight: 2
  });

  // Move map to selected restaurant
  qorviloRecommendationsMap.setView(
    [latitude, longitude],
    16,
    { animate: true }
  );

  // Open restaurant popup
  marker.openPopup();

});


    lifestyleRecommendationsResults.appendChild(card);
  });
}



// Average the last 3 completed months that have income and expenses
function getTypicalMonthData() {
  const all = getFinancialData().transactions;
  const now = new Date();
  const months = [];

  for (let i = 1; i <= 3; i++) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const items = all.filter(item => item.date.startsWith(key));

    const sum = type => items
      .filter(item => item.type === type)
      .reduce((total, item) => total + item.amount, 0);

    const income = sum("income");
    const expenses = sum("expense");

    if (income > 0 && expenses > 0) {
      months.push({ income, expenses });
    }
  }

  const average = field => months.length
    ? months.reduce((total, month) => total + month[field], 0) / months.length
    : 0;

  return {
    currency: "KES",
    totalIncome: average("income"),
    totalExpenses: average("expenses"),
    monthsUsed: months.length
  };
}
// Optional monthly budget for the selected category
const budgetInput = document.createElement("input");
budgetInput.type = "number";
budgetInput.min = "0";
budgetInput.step = "100";
budgetInput.placeholder = "Monthly budget (KES, optional)";
budgetInput.setAttribute("aria-label", "Monthly budget in KES");

const searchButton = document.getElementById("generate-recommendations");
if (searchButton) searchButton.before(budgetInput);
// Monthly savings to protect before budgets are calculated
const savingsInput = document.createElement("input");
savingsInput.type = "number";
savingsInput.min = "0";
savingsInput.step = "500";
savingsInput.placeholder = "Monthly savings target (KES, optional)";
savingsInput.setAttribute("aria-label", "Monthly savings target in KES");

if (searchButton) searchButton.before(savingsInput);
// Submit the recommendation search
if (lifestyleRecommendationsForm) {
  lifestyleRecommendationsForm.addEventListener("submit", async event => {
    event.preventDefault();

    const location = document
      .getElementById("recommendation-location")
      .value.trim();

    const category = document
      .getElementById("recommendation-category")
      .value;

    if (!location) return;

    const submitButton = document.getElementById(
      "generate-recommendations"
    );

    submitButton.disabled = true;
    submitButton.textContent = "Searching...";

    lifestyleRecommendationsStatus.textContent =
      "QORVILO is discovering places for you...";

    lifestyleRecommendationsSummary.replaceChildren();

    try {
       const typicalMonth = getTypicalMonthData();
      const response = await fetch("/api/recommendations/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          location,
          category,
          limit: 10,
          financialData: typicalMonth,          
                   savingsTarget: Number(savingsInput.value || 0),
          customBudgets: budgetInput.value === ""
            ? {}
            : { [category]: Number(budgetInput.value) }
        })
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || data.error || "Unable to generate recommendations."
        );
      }

      data.monthsUsed = typicalMonth.monthsUsed;
      displayLifestyleRecommendations(data);

      lifestyleRecommendationsStatus.textContent =
        `Found ${data.recommendationCount || 0} recommendations near ${data.searchLocation || location}.`;

    } catch (error) {
      lifestyleRecommendationsStatus.textContent =
        error.message || "Something went wrong. Please try again.";

      lifestyleRecommendationsResults.replaceChildren();
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = "Find Recommendations";
    }
  });
}

// =====================================
// QORVILO INTERACTIVE DISCOVERY MAP
// =====================================

let qorviloRecommendationsMap = null;
let qorviloRecommendationMarkers = [];


function updateRecommendationsMap(data, recommendations) {
  const mapElement = document.getElementById("recommendations-map");

  if (!mapElement || typeof L === "undefined") {
    return;
  }

  const validPlaces = recommendations.filter(place => {
    const lat = Number(place.latitude);
    const lon = Number(place.longitude);

    return (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 && lat <= 90 &&
      lon >= -180 && lon <= 180
    );
  });

  const centerLatitude = Number(
    data.coordinates?.latitude ?? validPlaces[0]?.latitude
  );

  const centerLongitude = Number(
    data.coordinates?.longitude ?? validPlaces[0]?.longitude
  );

  if (
    !Number.isFinite(centerLatitude) ||
    !Number.isFinite(centerLongitude)
  ) {
    mapElement.textContent = "Map coordinates are unavailable.";
    return;
  }

  // Create map only once
  if (!qorviloRecommendationsMap) {
    qorviloRecommendationsMap = L.map(mapElement).setView(
      [centerLatitude, centerLongitude],
      14
    );

    L.tileLayer("/api/map-tiles/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.geoapify.com/">Geoapify</a> | &copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(qorviloRecommendationsMap);

  } else {
    qorviloRecommendationsMap.setView(
      [centerLatitude, centerLongitude],
      14
    );
  }

  // Remove markers from previous search
  qorviloRecommendationMarkers.forEach(marker => marker.remove());
  qorviloRecommendationMarkers = [];

  // Add interactive markers
  validPlaces.forEach(place => {
    const marker = L.circleMarker(
      [Number(place.latitude), Number(place.longitude)],
      {
        radius: 9,
        color: "#ffffff",
        weight: 2,
        fillColor: "#7967f5",
        fillOpacity: 0.95
      }
    ).addTo(qorviloRecommendationsMap);

    // Build popup safely
    const popup = document.createElement("div");

    popup.style.minWidth = "180px";
    popup.style.color = "#222";

    const name = document.createElement("strong");
    name.textContent = place.name || "Unnamed place";
    name.style.fontSize = "15px";

    popup.appendChild(name);

    if (place.address) {
      const address = document.createElement("p");
      address.textContent = place.address;
      popup.appendChild(address);
    }

       const popupRating =
      place.googlePlaces?.rating ?? place.rating;

    if (Number.isFinite(popupRating)) {
      const rating = document.createElement("p");
      const popupReviews = place.googlePlaces?.ratingCount;

      rating.textContent =
        `⭐ Rating: ${popupRating.toFixed(1)}` +
        (Number.isFinite(popupReviews)
          ? ` (${popupReviews.toLocaleString("en-KE")} reviews)`
          : "");

      popup.appendChild(rating);
    }

    if (place.price_range || place.price) {
      const price = document.createElement("p");
      price.textContent = `💰 Price: ${
        place.price_range || place.price
      }`;
      popup.appendChild(price);
    }

    if (place.description) {
      const description = document.createElement("p");
      description.textContent = place.description;
      popup.appendChild(description);
    }

    marker.bindPopup(popup);

    // Highlight marker when clicked
    
marker.on("click", () => {

  // Reset all markers
  qorviloRecommendationMarkers.forEach(item => {
    item.setStyle({
      radius: 9,
      fillColor: "#7967f5",
      color: "#ffffff",
      weight: 2
    });
  });

  // Highlight selected marker
  marker.setStyle({
    radius: 12,
    fillColor: "#00d4ff",
    color: "#ffffff",
    weight: 2
  });

  // Find matching recommendation card
  const matchingCard = Array.from(
    document.querySelectorAll(".recommendation-card")
  ).find(card => {

    return (
      Math.abs(
        Number(card.dataset.latitude) - Number(place.latitude)
      ) < 0.000001 &&
      Math.abs(
        Number(card.dataset.longitude) - Number(place.longitude)
      ) < 0.000001
    );

  });

  // Remove previous card selection
  document.querySelectorAll(".recommendation-card").forEach(card => {
    card.classList.remove("is-map-selected");
  });

  // Highlight and scroll to matching card
  if (matchingCard) {
    matchingCard.classList.add("is-map-selected");

    matchingCard.scrollIntoView({
      behavior: "smooth",
      block: "nearest"
    });
  }

});


    marker.on("popupclose", () => {
      marker.setStyle({
        radius: 9,
        fillColor: "#7967f5",
        color: "#ffffff"
      });
    });

    qorviloRecommendationMarkers.push(marker);
  });

  // Frame all discovered places
  if (qorviloRecommendationMarkers.length > 1) {
    const bounds = L.featureGroup(
      qorviloRecommendationMarkers
    ).getBounds();

    qorviloRecommendationsMap.fitBounds(bounds, {
      padding: [35, 35],
      maxZoom: 15
    });

  } else if (qorviloRecommendationMarkers.length === 1) {
    qorviloRecommendationsMap.setView(
      [
        Number(validPlaces[0].latitude),
        Number(validPlaces[0].longitude)
      ],
      15
    );
  }

  qorviloRecommendationsMap.invalidateSize();
}




(function qorviloSyncFix() {
  const STORAGE_KEY = "qorvilo_budget_state_v1";
  const CATEGORIES = ["Food", "Transport", "Shopping", "Bills", "Business", "Other"];

  function parseNum(v) {
    const n = parseFloat(String(v || "").replace(/[^0-9.-]+/g, ""));
    return Number.isFinite(n) ? n : 0;
  }

  function getTxArray() {
    if (Array.isArray(window.transactions)) return window.transactions;
    try {
      if (typeof transactions !== "undefined" && Array.isArray(transactions)) return transactions;
    } catch (_) {}
    for (const k of Object.keys(localStorage)) {
      if (/tx|transaction/i.test(k)) {
        try {
          const p = JSON.parse(localStorage.getItem(k));
          if (Array.isArray(p)) return p;
          if (p && Array.isArray(p.transactions)) return p.transactions;
        } catch (_) {}
      }
    }
    return [];
  }

  function fmtMoney(n) {
    const num = Number(n) || 0;
    if (typeof window.formatMoney === "function") {
      try { return window.formatMoney(num); } catch (_) {}
    }
    return "KES " + num.toLocaleString("en-KE", { maximumFractionDigits: 2 });
  }

  function notify(msg) {
    if (typeof window.showStatusNotice === "function") {
      try { window.showStatusNotice(msg); return; } catch (_) {}
    }
    console.log("[QORVILO]", msg);
  }

  const toggleBtn = document.getElementById("toggle-transactions");
  const collapseBox = document.getElementById("transaction-list-collapse");
  const txList = document.getElementById("transaction-list");
  const txBadge = document.getElementById("tx-count-badge");
  const txHint = document.getElementById("tx-collapse-hint");
  let isOpen = false;

  function ensureTxItemsVisible() {
    const items = getTxArray();
    if (txBadge) txBadge.textContent = String(items.length);
    if (!txList) return;
    txList.hidden = false;
    txList.style.display = "block";
    txList.querySelectorAll("*").forEach((el) => {
      el.hidden = false;
      if (el.style && el.style.display === "none") el.style.display = "";
    });
    const hasEmpty = txList.querySelector(".empty-state") !== null;
    if (items.length > 0 && (txList.children.length === 0 || hasEmpty)) {
      txList.innerHTML = items.slice(0, 30).map((t) => {
        const title = t.title || t.description || t.note || t.category || "Transaction";
        const cat = t.category || "General";
        const type = (t.type || "expense").toLowerCase();
        const sign = type === "income" ? "+" : "-";
        const amt = fmtMoney(Math.abs(Number(t.amount) || 0));
        return '<div class="transaction-item" style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-bottom:1px solid var(--border);gap:10px;"><div><strong>' + String(title).replace(/</g, "&lt;") + '</strong><div style="font-size:12px;color:var(--muted);">' + String(cat).replace(/</g, "&lt;") + '</div></div><strong>' + sign + amt + '</strong></div>';
      }).join("");
    }
  }

  function setTxOpen(open) {
    isOpen = Boolean(open);
    if (isOpen) ensureTxItemsVisible();
    if (collapseBox) {
      collapseBox.classList.toggle("is-collapsed", !isOpen);
      collapseBox.hidden = !isOpen;
      collapseBox.style.display = isOpen ? "block" : "none";
    }
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", String(isOpen));
      toggleBtn.textContent = isOpen ? "Hide transactions ▴" : "Show transactions ▾";
    }
    if (txHint) {
      txHint.textContent = isOpen ? "Showing your latest transactions" : "Collapsed by default — click to expand";
    }
  }

  if (toggleBtn) {
    const cleanBtn = toggleBtn.cloneNode(true);
    toggleBtn.parentNode.replaceChild(cleanBtn, toggleBtn);
    cleanBtn.addEventListener("click", (e) => {
      e.preventDefault();
      setTxOpen(!isOpen);
    });
  }

  const panels = Array.from(document.querySelectorAll("[data-tab-panel], #forecast, #recommendations, #assistant, #anomalies"));
  const overviewSections = Array.from(document.querySelectorAll(".stats-grid:not(.budget-summary-grid), .dashboard-grid, #recent-transactions-panel"));

  function selectTab(tab) {
    const active = tab || "overview";
    document.querySelectorAll(".feature-tab").forEach((b) => {
      const match = b.dataset.tab === active;
      b.classList.toggle("active", match);
      b.setAttribute("aria-selected", String(match));
    });
    overviewSections.forEach((el) => {
      el.hidden = active !== "overview";
      el.style.display = active === "overview" ? "" : "none";
    });
    panels.forEach((p) => {
      p.hidden = true;
      p.classList.remove("active");
      p.style.display = "none";
    });
    const map = {
      forecasting: ["forecast", '[data-tab-panel="forecasting"]'],
      budgeting: ["tab-budgeting", '[data-tab-panel="budgeting"]'],
      recommendations: ["recommendations", '[data-tab-panel="recommendations"]'],
      assistant: ["assistant", '[data-tab-panel="assistant"]'],
      anomalies: ["anomalies", '[data-tab-panel="anomalies"]']
    };
    if (active !== "overview" && map[active]) {
      map[active].forEach((sel) => {
        const el = sel.startsWith("[") ? document.querySelector(sel) : document.getElementById(sel);
        if (el) {
          el.hidden = false;
          el.classList.add("active");
          el.style.display = "";
        }
      });
    }
    if (active === "budgeting") renderBudget();
  }

  document.querySelectorAll(".feature-tab").forEach((b) => {
    b.addEventListener("click", (e) => {
      e.preventDefault();
      selectTab(b.dataset.tab);
    });
  });

  let budgetData = (() => {
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (s) return { savings: Number(s.savings) || 0, categories: Object.assign(Object.fromEntries(CATEGORIES.map((c) => [c, 0])), s.categories || {}) };
    } catch (_) {}
    return { savings: 0, categories: Object.fromEntries(CATEGORIES.map((c) => [c, 0])) };
  })();

  function saveBudget() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(budgetData)); } catch (_) {}
  }

  function getTotals() {
    let netBalance = 0;
    let totalExpenses = 0;
    const spentByCat = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));

    if (typeof window.getFinancialData === "function") {
      try {
        const fd = window.getFinancialData();
        if (fd) {
          netBalance = Number(fd.netBalance ?? fd.balance ?? 0) || 0;
          totalExpenses = Number(fd.totalExpenses ?? fd.expenses ?? 0) || 0;
          if (Array.isArray(fd.transactions)) {
            fd.transactions.forEach((t) => {
              if ((t.type || "").toLowerCase() === "expense") {
                const c = CATEGORIES.includes(t.category) ? t.category : "Other";
                spentByCat[c] += Math.abs(Number(t.amount) || 0);
              }
            });
          }
        }
      } catch (_) {}
    }

    const tx = getTxArray();
    if (!netBalance && !totalExpenses && tx.length > 0) {
      let inc = 0, exp = 0;
      tx.forEach((t) => {
        const a = Math.abs(Number(t.amount) || 0);
        if ((t.type || "").toLowerCase() === "income") inc += a;
        else { exp += a; const c = CATEGORIES.includes(t.category) ? t.category : "Other"; spentByCat[c] += a; }
      });
      totalExpenses = exp;
      netBalance = inc - exp;
    }

    if (!netBalance) {
      const balEl = Array.from(document.querySelectorAll(".stat-card h3, .stat-card .stat-value")).find((el) => !el.id || !el.id.includes("mymoney"));
      if (balEl) netBalance = parseNum(balEl.textContent);
    }
    if (!totalExpenses) {
      const expEl = Array.from(document.querySelectorAll(".stat-card h3, .stat-card .stat-value")).find((el) => !el.id || !el.id.includes("budget-actual"));
      if (expEl) totalExpenses = parseNum(expEl.textContent);
    }

    const catTotal = CATEGORIES.reduce((s, c) => s + (Number(budgetData.categories[c]) || 0), 0);
    const savTotal = Number(budgetData.savings) || 0;
    const myMoney = netBalance - catTotal - savTotal;
    return { netBalance, totalExpenses, catTotal, savTotal, myMoney, spentByCat };
  }

  function doTransfer(dest, rawAmt) {
    const amt = Number(rawAmt);
    if (!Number.isFinite(amt) || amt <= 0) { notify("Enter an amount greater than 0."); return false; }
    const t = getTotals();
    if (amt > t.myMoney) { notify("Not enough in My Money (" + fmtMoney(t.myMoney) + ")."); return false; }
    if (dest === "savings") budgetData.savings = (Number(budgetData.savings) || 0) + amt;
    else {
      const c = CATEGORIES.includes(dest) ? dest : "Other";
      budgetData.categories[c] = (Number(budgetData.categories[c]) || 0) + amt;
    }
    saveBudget();
    renderBudget();
    notify("Moved " + fmtMoney(amt) + " from My Money to " + (dest === "savings" ? "Savings Reserve" : dest + " Budget") + ".");
    return true;
  }

  function renderBudget() {
    const t = getTotals();
    const myMoneyEl = document.getElementById("mymoney-available");
    const catAllocEl = document.getElementById("budget-allocated-total");
    const savAllocEl = document.getElementById("budget-savings-allocated");
    const actExpEl = document.getElementById("budget-actual-expenses");
    const grid = document.getElementById("budget-cards-list");

    if (myMoneyEl) myMoneyEl.textContent = fmtMoney(t.myMoney);
    if (catAllocEl) catAllocEl.textContent = fmtMoney(t.catTotal);
    if (savAllocEl) savAllocEl.textContent = fmtMoney(t.savTotal);
    if (actExpEl) actExpEl.textContent = fmtMoney(t.totalExpenses);

    if (grid) {
      grid.innerHTML = CATEGORIES.map((cat) => {
        const alloc = Number(budgetData.categories[cat]) || 0;
        const spent = Number(t.spentByCat[cat]) || 0;
        const pct = alloc > 0 ? Math.min(100, (spent / alloc) * 100) : 0;
        const over = alloc > 0 && spent > alloc;
        return '<div class="budget-cat-card"><div class="budget-cat-top"><strong>' + cat + '</strong><span>' + fmtMoney(spent) + ' / ' + fmtMoney(alloc) + '</span></div><div class="budget-progress-track"><div class="budget-progress-fill ' + (over ? "over-budget" : "") + '" style="width:' + pct + '%"></div></div><div class="budget-quick-row"><input type="number" min="1" step="0.01" placeholder="KES from My Money" data-q-in="' + cat + '"><button type="button" class="secondary-button" data-q-btn="' + cat + '">+ Move</button></div></div>';
      }).join("");

      grid.querySelectorAll("[data-q-btn]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const cat = btn.getAttribute("data-q-btn");
          const inp = grid.querySelector('[data-q-in="' + cat + '"]');
          if (inp && doTransfer(cat, inp.value)) inp.value = "";
        });
      });
    }
  }

  const form = document.getElementById("move-money-form");
  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const dest = document.getElementById("transfer-destination");
      const amt = document.getElementById("transfer-amount");
      if (amt && doTransfer(dest ? dest.value : "savings", amt.value)) amt.value = "";
    });
  }

  const resetBtn = document.getElementById("reset-allocations-btn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      budgetData = { savings: 0, categories: Object.fromEntries(CATEGORIES.map((c) => [c, 0])) };
      saveBudget();
      renderBudget();
      notify("Allocations reset.");
    });
  }

  selectTab("overview");
  setTxOpen(false);
  renderBudget();
})();


/* === VERTICAL & HORIZONTAL LAYOUT CONTROLLER === */
(function qorviloLayoutModeController() {
  const MODE_KEY = "qorvilo_display_layout_mode";
  const tabList = document.getElementById("feature-tabs") || document.querySelector(".feature-tabs");
  if (!tabList) return;

  let toggleBtn = document.getElementById("layout-orientation-toggle");
  if (!toggleBtn) {
    const bar = document.createElement("div");
    bar.className = "tab-bar-controls";
    toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.id = "layout-orientation-toggle";
    toggleBtn.className = "layout-mode-btn";
    bar.appendChild(toggleBtn);
    tabList.parentNode.insertBefore(bar, tabList);
  }

  function applyLayoutMode(mode) {
    const normalized = mode === "horizontal" ? "horizontal" : "vertical";
    try { localStorage.setItem(MODE_KEY, normalized); } catch (_) {}

    tabList.classList.toggle("is-vertical", normalized === "vertical");
    tabList.classList.toggle("is-horizontal", normalized === "horizontal");
    tabList.dataset.orientation = normalized;

    document.body.classList.toggle("layout-vertical", normalized === "vertical");
    document.body.classList.toggle("layout-horizontal", normalized === "horizontal");

    toggleBtn.setAttribute("aria-pressed", String(normalized === "horizontal"));
    toggleBtn.textContent = normalized === "vertical"
      ? "Display: Vertical (Switch to Horizontal)"
      : "Display: Horizontal (Switch to Vertical)";
  }

  toggleBtn.addEventListener("click", () => {
    const current = tabList.dataset.orientation === "horizontal" ? "horizontal" : "vertical";
    applyLayoutMode(current === "vertical" ? "horizontal" : "vertical");
  });

  let savedMode = "horizontal";
  try {
    const m = localStorage.getItem(MODE_KEY);
    if (m === "horizontal" || m === "vertical") savedMode = m;
  } catch (_) {}

  applyLayoutMode(savedMode);
})();

(function removeLegacyWorkspaceNav() {
  document.querySelectorAll("aside, nav, div").forEach((el) => {
    if (el.id === "feature-tabs" || el.closest("#feature-tabs") || el.closest(".tab-bar-controls")) return;
    const txt = (el.innerText || "").trim();
    if (txt.includes("QORVILO") && txt.includes("WORKSPACE") && txt.includes("Dashboard") && txt.includes("Budgets")) {
      el.remove();
    }
  });
})();


/* === QORVILO RELIABLE ENSEMBLE FORECASTING ENGINE === */
(function qorviloReliableForecasting() {
  const NON_SPENDING = new Set(["Income", "Reversal", "Savings & Loans"]);

  function fmt(n) {
    const val = Number(n) || 0;
    if (typeof window.formatMoney === "function") {
      try { return window.formatMoney(val); } catch (_) {}
    }
    return "KES " + Math.round(val).toLocaleString("en-KE");
  }

  function loadTransactions() {
    if (Array.isArray(window.transactions) && window.transactions.length) return window.transactions;
    try {
      if (typeof transactions !== "undefined" && Array.isArray(transactions) && transactions.length) return transactions;
    } catch (_) {}
    for (const key of Object.keys(localStorage)) {
      if (/tx|transaction|mpesa|qorvilo/i.test(key)) {
        try {
          const parsed = JSON.parse(localStorage.getItem(key));
          if (Array.isArray(parsed) && parsed.length && typeof parsed[0] === "object") return parsed;
          if (parsed && Array.isArray(parsed.transactions) && parsed.transactions.length) return parsed.transactions;
        } catch (_) {}
      }
    }
    return [];
  }

  function normalizeTxs(raw) {
    return raw.map((t) => {
      const amt = Math.abs(Number(t.amount) || 0);
      const dateStr = String(t.date || t.datetime || "").slice(0, 10);
      const month = dateStr.slice(0, 7);
      const cat = t.category || "Other";
      const type = String(t.type || "").toLowerCase();
      const dir = t.direction || (type === "income" || type === "credit" ? "in" : "out");
      const desc = String(t.description || t.details || cat).trim();
      const key = desc.toUpperCase().replace(/[^A-Z ]+/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 3).join(" ");
      return { date: dateStr, month, amount: amt, category: cat, direction: dir, desc, key };
    }).filter((t) => t.amount > 0 && /^\d{4}-\d{2}$/.test(t.month));
  }

  function detectRecurring(txs) {
    const groups = {};
    txs.forEach((t) => {
      if (!t.key) return;
      const gKey = t.direction + "|" + t.key;
      (groups[gKey] ||= []).push(t);
    });
    const recurring = [];
    Object.values(groups).forEach((list) => {
      const distinctMonths = new Set(list.map((x) => x.month));
      if (distinctMonths.size >= 3) {
        const amounts = list.map((x) => x.amount).sort((a, b) => a - b);
        const median = amounts[Math.floor(amounts.length / 2)];
        const mad = amounts.reduce((s, v) => s + Math.abs(v - median), 0) / amounts.length;
        // Stable recurring commitment if dispersion <= 25% of median
        if (median > 0 && mad / median <= 0.25) {
          recurring.push({
            key: list[0].key,
            direction: list[0].direction,
            category: list[0].category,
            monthlyExpected: median,
            monthsSeen: distinctMonths.size
          });
        }
      }
    });
    return recurring;
  }

  function winsorize(values) {
    if (values.length < 4) return values.slice();
    const sorted = values.slice().sort((a, b) => a - b);
    const q1 = sorted[Math.floor(sorted.length * 0.25)];
    const q3 = sorted[Math.floor(sorted.length * 0.75)];
    const iqr = Math.max(1, q3 - q1);
    const upper = q3 + 1.5 * iqr;
    const lower = Math.max(0, q1 - 1.5 * iqr);
    return values.map((v) => Math.min(upper, Math.max(lower, v)));
  }

  // Model A: Recency-Weighted Moving Average (RWMA)
  function predictRWMA(series) {
    if (!series.length) return 0;
    const clean = winsorize(series);
    let weightedSum = 0;
    let weightTotal = 0;
    clean.forEach((val, i) => {
      const w = i + 1;
      weightedSum += val * w;
      weightTotal += w;
    });
    return weightedSum / weightTotal;
  }

  // Model B: Holt's Double Exponential Smoothing (level + trend)
  function predictHolt(series, alpha = 0.55, beta = 0.25) {
    if (!series.length) return 0;
    if (series.length === 1) return series[0];
    const clean = winsorize(series);
    let level = clean[0];
    let trend = clean[1] - clean[0];
    for (let i = 1; i < clean.length; i++) {
      const prevLevel = level;
      level = alpha * clean[i] + (1 - alpha) * (level + trend);
      trend = beta * (level - prevLevel) + (1 - beta) * trend;
    }
    return Math.max(0, level + trend * 0.65);
  }

  // Model C: Median Baseline (outlier-immune)
  function predictMedian(series) {
    if (!series.length) return 0;
    const s = series.slice().sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  function backtestModels(series) {
    if (series.length < 3) {
      return { winner: "Recency-Weighted Baseline", mape: null, weights: { rwma: 0.5, holt: 0.3, median: 0.2 } };
    }
    const errs = { rwma: [], holt: [], median: [] };
    for (let t = 2; t < series.length; t++) {
      const hist = series.slice(0, t);
      const actual = series[t];
      if (actual <= 0) continue;
      errs.rwma.push(Math.abs(predictRWMA(hist) - actual) / actual);
      errs.holt.push(Math.abs(predictHolt(hist) - actual) / actual);
      errs.median.push(Math.abs(predictMedian(hist) - actual) / actual);
    }
    const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0.25);
    const mRwma = avg(errs.rwma);
    const mHolt = avg(errs.holt);
    const mMed  = avg(errs.median);

    const invR = 1 / Math.max(0.02, mRwma);
    const invH = 1 / Math.max(0.02, mHolt);
    const invM = 1 / Math.max(0.02, mMed);
    const sumInv = invR + invH + invM;

    const bestErr = Math.min(mRwma, mHolt, mMed);
    const winner = bestErr === mHolt
      ? "Holt Trend-Adjusted Ensemble"
      : bestErr === mMed
        ? "Outlier-Resistant Median Ensemble"
        : "Recency-Weighted Ensemble";

    return {
      winner,
      mape: Math.round(bestErr * 1000) / 10,
      weights: { rwma: invR / sumInv, holt: invH / sumInv, median: invM / sumInv }
    };
  }

  function runForecastEngine(horizonMonths = 1) {
    const txs = normalizeTxs(loadTransactions());
    if (!txs.length) return null;

    const byMonth = {};
    txs.forEach((t) => {
      const m = (byMonth[t.month] ||= { income: 0, expense: 0, byCat: {} });
      if (t.direction === "in" && (t.category === "Income" || !NON_SPENDING.has(t.category))) {
        m.income += t.amount;
      } else if (t.direction === "out" && !NON_SPENDING.has(t.category)) {
        m.expense += t.amount;
        m.byCat[t.category] = (m.byCat[t.category] || 0) + t.amount;
      }
    });

    const allMonths = Object.keys(byMonth).sort();
    // Exclude partial trailing month only if it has fewer than 3 transactions and >= 3 earlier months exist
    const lastM = allMonths[allMonths.length - 1];
    const lastCount = txs.filter((t) => t.month === lastM).length;
    const completedMonths = (allMonths.length >= 4 && lastCount < 3) ? allMonths.slice(0, -1) : allMonths;

    const incSeries = completedMonths.map((m) => byMonth[m].income);
    const expSeries = completedMonths.map((m) => byMonth[m].expense);

    const incBt = backtestModels(incSeries);
    const expBt = backtestModels(expSeries);

    const recurring = detectRecurring(txs);
    const recurringIn = recurring.filter((r) => r.direction === "in").reduce((s, r) => s + r.monthlyExpected, 0);
    const recurringOut = recurring.filter((r) => r.direction === "out").reduce((s, r) => s + r.monthlyExpected, 0);

    const ensembleInc1 = incBt.weights.rwma * predictRWMA(incSeries) + incBt.weights.holt * predictHolt(incSeries) + incBt.weights.median * predictMedian(incSeries);
    const ensembleExp1 = expBt.weights.rwma * predictRWMA(expSeries) + expBt.weights.holt * predictHolt(expSeries) + expBt.weights.median * predictMedian(expSeries);

    // Blend locked recurring baseline with statistical ensemble so known recurring bills are never under-predicted
    const nextMonthlyIncome = Math.max(recurringIn, ensembleInc1);
    const nextMonthlyExpense = Math.max(recurringOut, ensembleExp1);

    // Standard deviation of residuals for realistic +/- confidence band
    const expMean = expSeries.reduce((a, b) => a + b, 0) / Math.max(1, expSeries.length);
    const expStd = Math.sqrt(expSeries.reduce((s, v) => s + Math.pow(v - expMean, 2), 0) / Math.max(1, expSeries.length));
    const bandRadius = Math.round(expStd * 0.85 * Math.sqrt(horizonMonths));

    const projectedIncome = nextMonthlyIncome * horizonMonths;
    const projectedExpense = nextMonthlyExpense * horizonMonths;
    const projectedNet = projectedIncome - projectedExpense;

    // Category-level forecast
    const cats = new Set();
    completedMonths.forEach((m) => Object.keys(byMonth[m].byCat).forEach((c) => cats.add(c)));
    const categoryForecasts = [...cats].map((cat) => {
      const s = completedMonths.map((m) => byMonth[m].byCat[cat] || 0);
      const val = (0.5 * predictRWMA(s) + 0.3 * predictHolt(s) + 0.2 * predictMedian(s)) * horizonMonths;
      return { category: cat, projected: val };
    }).sort((a, b) => b.projected - a.projected);

    const confidenceScore = expBt.mape === null
      ? (completedMonths.length >= 2 ? 74 : 58)
      : Math.max(55, Math.min(96, Math.round(100 - expBt.mape)));

    return {
      monthsUsed: completedMonths.length,
      horizonMonths,
      projectedIncome,
      projectedExpense,
      projectedNet,
      netLow: projectedNet - bandRadius,
      netHigh: projectedNet + bandRadius,
      recurringIn,
      recurringOut,
      recurringCount: recurring.length,
      winner: expBt.winner,
      mape: expBt.mape,
      confidenceScore,
      categoryForecasts
    };
  }

  function renderForecastPanel(horizonMonths = 1) {
    const section = document.getElementById("forecast");
    if (!section) return;

    const res = runForecastEngine(horizonMonths);
    const confEl = document.getElementById("forecast-confidence");
    const accEl = document.getElementById("accuracy-status");
    const winEl = document.getElementById("algorithm-winner");

    if (!res) {
      if (confEl) confEl.textContent = "Load M-Pesa transactions or CSV statements to generate a multi-month forecast.";
      return;
    }

    if (confEl) {
      confEl.innerHTML =
        "<strong>Confidence Score: " + res.confidenceScore + "%</strong> (based on " + res.monthsUsed + " completed month" + (res.monthsUsed === 1 ? "" : "s") + ") · " +
        "Expected Net Range: <strong>" + fmt(res.netLow) + "</strong> to <strong>" + fmt(res.netHigh) + "</strong>";
    }
    if (accEl) {
      accEl.innerHTML = res.mape !== null
        ? "Backtest Error (MAPE): <strong>" + res.mape + "%</strong> across historical holdout months · Locked Recurring Commitments: <strong>" + res.recurringCount + "</strong> (" + fmt(res.recurringOut) + "/mo out)"
        : "Walk-forward backtesting activates automatically once 3+ completed months are loaded.";
    }
    if (winEl) {
      winEl.innerHTML =
        "Active Forecaster: <strong>" + res.winner + "</strong> · " +
        "Projected " + horizonMonths + "-Mo Inflow: <strong>" + fmt(res.projectedIncome) + "</strong> | " +
        "Outflow: <strong>" + fmt(res.projectedExpense) + "</strong> | " +
        "Net: <strong>" + fmt(res.projectedNet) + "</strong>";
    }

    let box = document.getElementById("qorvilo-forecast-breakdown");
    if (!box) {
      box = document.createElement("div");
      box.id = "qorvilo-forecast-breakdown";
      box.style.cssText = "margin-top:16px;padding:16px;border-radius:14px;border:1px solid var(--border);background:var(--surface-strong,var(--surface));";
      section.appendChild(box);
    }

    const catRows = res.categoryForecasts.slice(0, 6).map((c) => {
      const share = res.projectedExpense > 0 ? Math.round((c.projected / res.projectedExpense) * 100) : 0;
      return '<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);">' +
        '<span><strong>' + c.category + '</strong> <span style="opacity:0.7;font-size:12px;">(' + share + '%)</span></span>' +
        '<strong>' + fmt(c.projected) + '</strong></div>';
    }).join("");

    box.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">' +
        '<strong>Category-Level Projection (' + horizonMonths + ' Month' + (horizonMonths > 1 ? 's' : '') + ')</strong>' +
        '<div style="display:flex;gap:6px;">' +
          [1, 3, 6].map((h) =>
            '<button type="button" data-f-horizon="' + h + '" class="' + (h === horizonMonths ? 'primary-button' : 'secondary-button') + '" style="padding:5px 10px;font-size:12px;">' + h + 'M</button>'
          ).join("") +
        '</div>' +
      '</div>' +
      (catRows || '<div style="opacity:0.75;">No expense categories found yet.</div>');

    box.querySelectorAll("[data-f-horizon]").forEach((btn) => {
      btn.addEventListener("click", () => renderForecastPanel(Number(btn.getAttribute("data-f-horizon")) || 1));
    });
  }

  window.qorviloRunForecast = renderForecastPanel;

  document.addEventListener("click", (e) => {
    const tab = e.target.closest('.feature-tab[data-tab="forecasting"]');
    if (tab) setTimeout(() => renderForecastPanel(1), 40);
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => renderForecastPanel(1));
  } else {
    renderForecastPanel(1);
  }
})();



/* === QORVILO CUSTOMER LOGIN & ACCOUNTS ENGINE === */
(function qorviloCustomerLoginEngine() {
  const CUSTOMERS_KEY = "qorvilo_customers_v1";
  const ACTIVE_CUST_KEY = "qorvilo_active_customer_id";
  const LOGGED_IN_KEY = "qorvilo_customer_logged_in";

  const seedCustomers = [
    {
      id: "CUS-1001",
      name: "Jeff Mwangi",
      email: "jeff@qorvilo.app",
      phone: "+254712000101",
      pin: "",
      plan: "Pro / Business",
      status: "Active",
      createdAt: "2026-01-10"
    },
    {
      id: "CUS-1002",
      name: "Wanjiku Kamau",
      email: "wanjiku.kamau@example.co.ke",
      phone: "+254722000102",
      pin: "",
      plan: "Standard",
      status: "Active",
      createdAt: "2026-02-18"
    }
  ];

  function esc(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function ensureAccountsTabVisible() {
    const nav = document.getElementById("feature-tabs") || document.querySelector(".feature-tabs");
    if (!nav) return;
    let btn = nav.querySelector('.feature-tab[data-tab="accounts"]');
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "feature-tab";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", "false");
      btn.dataset.tab = "accounts";
      btn.textContent = "Accounts";
      const budgetBtn = nav.querySelector('.feature-tab[data-tab="budgeting"]');
      if (budgetBtn && budgetBtn.nextSibling) {
        nav.insertBefore(btn, budgetBtn.nextSibling);
      } else {
        nav.appendChild(btn);
      }
    }
    btn.style.display = "";
    btn.hidden = false;
  }

  function loadCustomers() {
    try {
      const raw = JSON.parse(localStorage.getItem(CUSTOMERS_KEY) || "null");
      if (Array.isArray(raw) && raw.length > 0) return raw;
    } catch (_) {}
    return seedCustomers.slice();
  }

  function saveCustomers(list) {
    try { localStorage.setItem(CUSTOMERS_KEY, JSON.stringify(list)); } catch (_) {}
  }

  let customers = loadCustomers();
  let isLoggedIn = (() => {
    try { return localStorage.getItem(LOGGED_IN_KEY) !== "false"; } catch (_) { return true; }
  })();
  let activeCustomerId = (() => {
    try {
      const saved = localStorage.getItem(ACTIVE_CUST_KEY);
      if (saved && customers.some((c) => c.id === saved)) return saved;
    } catch (_) {}
    return customers[0] ? customers[0].id : null;
  })();

  function getActiveCustomer() {
    if (!isLoggedIn || !activeCustomerId) return null;
    return customers.find((c) => c.id === activeCustomerId) || null;
  }

  function syncCustomerWorkspace(cust) {
    if (!cust) return;
    const scopeKey = "qorvilo_customer_state_" + cust.id;
    try {
      const existing = JSON.parse(localStorage.getItem(scopeKey) || "null");
      if (existing && existing.settings) {
        localStorage.setItem("qorvilo_settings_v1", JSON.stringify(existing.settings));
      } else {
        const curSettings = JSON.parse(localStorage.getItem("qorvilo_settings_v1") || "{}");
        localStorage.setItem(scopeKey, JSON.stringify({
          customerId: cust.id,
          settings: curSettings
        }));
      }
    } catch (_) {}
  }

  function signInCustomer(cust, pinAttempt) {
    if (!cust) return { ok: false, message: "No matching customer account found." };
    if (cust.status === "Suspended") {
      return { ok: false, message: "This customer account (" + cust.id + ") is currently Suspended." };
    }
    if (cust.pin && String(cust.pin).trim() !== "" && String(pinAttempt || "").trim() !== String(cust.pin).trim()) {
      return { ok: false, message: "Incorrect passcode/PIN for " + cust.email + "." };
    }
    activeCustomerId = cust.id;
    isLoggedIn = true;
    try {
      localStorage.setItem(ACTIVE_CUST_KEY, cust.id);
      localStorage.setItem(LOGGED_IN_KEY, "true");
    } catch (_) {}
    syncCustomerWorkspace(cust);
    renderCustomerPortal();
    return { ok: true, message: "Signed in as " + cust.name + " (" + cust.id + ")." };
  }

  function signOutCustomer() {
    isLoggedIn = false;
    try { localStorage.setItem(LOGGED_IN_KEY, "false"); } catch (_) {}
    renderCustomerPortal();
  }

  function nextCustomerId() {
    const nums = customers
      .map((c) => parseInt(String(c.id || "").replace(/\D+/g, ""), 10))
      .filter((n) => Number.isFinite(n));
    return "CUS-" + ((nums.length ? Math.max(...nums) : 1000) + 1);
  }

  function resetCustomerForm() {
    const editId = document.getElementById("qorvilo-cust-edit-id");
    const titleEl = document.getElementById("qorvilo-cust-form-title");
    const nameEl = document.getElementById("qorvilo-cust-name");
    const emailEl = document.getElementById("qorvilo-cust-email");
    const phoneEl = document.getElementById("qorvilo-cust-phone");
    const pinEl = document.getElementById("qorvilo-cust-pin");
    const planEl = document.getElementById("qorvilo-cust-plan");
    const statusEl = document.getElementById("qorvilo-cust-status");
    const submitBtn = document.getElementById("qorvilo-cust-submit-btn");
    const cancelBtn = document.getElementById("qorvilo-cust-cancel-btn");

    if (editId) editId.value = "";
    if (titleEl) titleEl.textContent = "Create Customer Account";
    if (nameEl) nameEl.value = "";
    if (emailEl) emailEl.value = "";
    if (phoneEl) phoneEl.value = "";
    if (pinEl) pinEl.value = "";
    if (planEl) planEl.value = "Standard";
    if (statusEl) statusEl.value = "Active";
    if (submitBtn) submitBtn.textContent = "Create & Sign In";
    if (cancelBtn) cancelBtn.style.display = "none";
  }

  function startEditCustomer(id) {
    const c = customers.find((item) => item.id === id);
    if (!c) return;
    const editId = document.getElementById("qorvilo-cust-edit-id");
    const titleEl = document.getElementById("qorvilo-cust-form-title");
    const nameEl = document.getElementById("qorvilo-cust-name");
    const emailEl = document.getElementById("qorvilo-cust-email");
    const phoneEl = document.getElementById("qorvilo-cust-phone");
    const pinEl = document.getElementById("qorvilo-cust-pin");
    const planEl = document.getElementById("qorvilo-cust-plan");
    const statusEl = document.getElementById("qorvilo-cust-status");
    const submitBtn = document.getElementById("qorvilo-cust-submit-btn");
    const cancelBtn = document.getElementById("qorvilo-cust-cancel-btn");

    if (editId) editId.value = c.id;
    if (titleEl) titleEl.textContent = "Edit Customer (" + c.id + ")";
    if (nameEl) nameEl.value = c.name || "";
    if (emailEl) emailEl.value = c.email || "";
    if (phoneEl) phoneEl.value = c.phone || "";
    if (pinEl) pinEl.value = c.pin || "";
    if (planEl) planEl.value = c.plan || "Standard";
    if (statusEl) statusEl.value = c.status || "Active";
    if (submitBtn) submitBtn.textContent = "Save Changes";
    if (cancelBtn) cancelBtn.style.display = "inline-flex";
  }

  function renderCustomerPortal() {
    ensureAccountsTabVisible();
    const banner = document.getElementById("qorvilo-auth-banner");
    const listEl = document.getElementById("qorvilo-customers-list");
    const searchVal = (document.getElementById("qorvilo-cust-search")?.value || "").trim().toLowerCase();
    const statusFilter = document.getElementById("qorvilo-cust-filter-status")?.value || "all";

    const active = getActiveCustomer();
    const activeCount = customers.filter((c) => c.status === "Active").length;

    if (banner) {
      if (active) {
        banner.innerHTML =
          '<div><strong>Signed In: ' + esc(active.name) + '</strong> <span class="qorvilo-cust-badge">' + esc(active.id) + '</span>' +
          '<div class="muted" style="font-size:12px;">' + esc(active.email) + (active.phone ? ' · ' + esc(active.phone) : '') + ' · Plan: ' + esc(active.plan) + ' · Status: ' + esc(active.status) + '</div></div>' +
          '<div class="muted" style="font-size:12px;">Accounts: <strong>' + customers.length + '</strong> · Active: <strong>' + activeCount + '</strong></div>';
      } else {
        banner.innerHTML =
          '<div><strong>Signed Out</strong><div class="muted" style="font-size:12px;">Sign in using Email or Customer ID, click "Sign In" on a customer card, or create a new account.</div></div>' +
          '<div class="muted" style="font-size:12px;">Accounts: <strong>' + customers.length + '</strong></div>';
      }
    }

    if (!listEl) return;
    const filtered = customers.filter((c) => {
      const statusOk = statusFilter === "all" || c.status === statusFilter;
      if (!statusOk) return false;
      if (!searchVal) return true;
      return [c.id, c.name, c.email, c.phone, c.plan, c.status].join(" ").toLowerCase().includes(searchVal);
    });

    if (!filtered.length) {
      listEl.innerHTML = '<div class="muted">No matching customer accounts found.</div>';
      return;
    }

    listEl.innerHTML = filtered.map((c) => {
      const isCurrent = active && c.id === active.id;
      return (
        '<div class="qorvilo-cust-card ' + (isCurrent ? "is-active-customer" : "") + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '<strong>' + esc(c.name) + '</strong>' +
            '<span class="qorvilo-cust-badge">' + esc(c.status) + '</span>' +
          '</div>' +
          '<div class="muted" style="font-size:12px;">' + esc(c.id) + ' · ' + esc(c.plan) + (c.pin ? ' · PIN Protected' : '') + '</div>' +
          '<div style="font-size:12.5px;">' + esc(c.email) + '</div>' +
          (c.phone ? '<div class="muted" style="font-size:12px;">' + esc(c.phone) + '</div>' : '') +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">' +
            (isCurrent
              ? '<span style="font-size:12px;font-weight:700;">Current Session</span>'
              : '<button type="button" class="secondary-button" style="padding:5px 10px;font-size:12px;" data-cust-login="' + esc(c.id) + '">Sign In</button>') +
            '<button type="button" class="secondary-button" style="padding:5px 10px;font-size:12px;" data-cust-edit="' + esc(c.id) + '">Edit</button>' +
            (customers.length > 1
              ? '<button type="button" class="secondary-button" style="padding:5px 10px;font-size:12px;" data-cust-del="' + esc(c.id) + '">Delete</button>'
              : '') +
          '</div>' +
        '</div>'
      );
    }).join("");

    listEl.querySelectorAll("[data-cust-login]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = customers.find((x) => x.id === btn.getAttribute("data-cust-login"));
        const fb = document.getElementById("qorvilo-login-feedback");
        const res = signInCustomer(target, "");
        if (fb) fb.textContent = res.message;
      });
    });

    listEl.querySelectorAll("[data-cust-edit]").forEach((btn) => {
      btn.addEventListener("click", () => startEditCustomer(btn.getAttribute("data-cust-edit")));
    });

    listEl.querySelectorAll("[data-cust-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const delId = btn.getAttribute("data-cust-del");
        customers = customers.filter((x) => x.id !== delId);
        if (!customers.length) customers = seedCustomers.slice();
        saveCustomers(customers);
        if (activeCustomerId === delId) activeCustomerId = customers[0].id;
        renderCustomerPortal();
      });
    });
  }

  const loginForm = document.getElementById("qorvilo-login-form");
  if (loginForm) {
    loginForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const ident = (document.getElementById("qorvilo-login-identifier")?.value || "").trim().toLowerCase();
      const pin = document.getElementById("qorvilo-login-pin")?.value || "";
      const fb = document.getElementById("qorvilo-login-feedback");
      const found = customers.find((c) =>
        String(c.id || "").toLowerCase() === ident || String(c.email || "").toLowerCase() === ident
      );
      const res = signInCustomer(found, pin);
      if (fb) fb.textContent = res.message;
      if (res.ok) {
        const pinInp = document.getElementById("qorvilo-login-pin");
        if (pinInp) pinInp.value = "";
      }
    });
  }

  const custForm = document.getElementById("qorvilo-customer-form");
  if (custForm) {
    custForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const editId = (document.getElementById("qorvilo-cust-edit-id")?.value || "").trim();
      const name = (document.getElementById("qorvilo-cust-name")?.value || "").trim();
      const email = (document.getElementById("qorvilo-cust-email")?.value || "").trim();
      const phone = (document.getElementById("qorvilo-cust-phone")?.value || "").trim();
      const pin = (document.getElementById("qorvilo-cust-pin")?.value || "").trim();
      const plan = document.getElementById("qorvilo-cust-plan")?.value || "Standard";
      const status = document.getElementById("qorvilo-cust-status")?.value || "Active";
      if (!name || !email) return;

      if (editId) {
        customers = customers.map((item) => item.id === editId
          ? Object.assign({}, item, { name, email, phone, pin, plan, status })
          : item
        );
        saveCustomers(customers);
        resetCustomerForm();
        renderCustomerPortal();
      } else {
        const created = {
          id: nextCustomerId(),
          name,
          email,
          phone,
          pin,
          plan,
          status,
          createdAt: new Date().toISOString().slice(0, 10)
        };
        customers.push(created);
        saveCustomers(customers);
        resetCustomerForm();
        signInCustomer(created, pin);
      }
    });
  }

  document.getElementById("qorvilo-logout-btn")?.addEventListener("click", signOutCustomer);
  document.getElementById("qorvilo-cust-cancel-btn")?.addEventListener("click", resetCustomerForm);
  document.getElementById("qorvilo-cust-search")?.addEventListener("input", renderCustomerPortal);
  document.getElementById("qorvilo-cust-filter-status")?.addEventListener("change", renderCustomerPortal);

  document.addEventListener("click", (e) => {
    const t = e.target.closest('.feature-tab[data-tab="accounts"]');
    if (t) setTimeout(renderCustomerPortal, 25);
  });

  saveCustomers(customers);
  ensureAccountsTabVisible();
  renderCustomerPortal();
})();

/* === QORVILO MASTER TAB ROUTER (ALL TABS INCLUDING ACCOUNTS & SETTINGS) === */
(function qorviloMasterTabRouter() {
  const PANEL_MAP = {
    overview: ["stats-overview", "dashboard-overview", "finance-root", "recent-transactions-panel"],
    forecasting: ["forecast"],
    budgeting: ["tab-budgeting"],
    accounts: ["tab-accounts"],
    recommendations: ["recommendations"],
    assistant: ["assistant"],
    anomalies: ["anomalies"],
    settings: ["tab-settings"]
  };

  function ensureOverviewIds() {
    const statsGrid = document.querySelector(".stats-grid:not(.budget-summary-grid)");
    if (statsGrid && !statsGrid.id) statsGrid.id = "stats-overview";
    const dashGrid = document.querySelector(".dashboard-grid");
    if (dashGrid && !dashGrid.id) dashGrid.id = "dashboard-overview";
  }

  function ensureAccountsPanelExists() {
    if (document.getElementById("tab-accounts")) return;
    const sec = document.createElement("section");
    sec.className = "panel tab-panel";
    sec.id = "tab-accounts";
    sec.setAttribute("data-tab-panel", "accounts");
    sec.innerHTML = '<h2>Customer Accounts &amp; Sign In</h2><p class="muted">Customer accounts panel initialized.</p><div id="qorvilo-auth-banner"></div><div id="qorvilo-customers-list"></div>';
    document.body.appendChild(sec);
  }

  function openTab(tabName) {
    ensureOverviewIds();
    ensureAccountsPanelExists();
    const target = PANEL_MAP[tabName] ? tabName : "overview";
    const allIds = Array.from(new Set(Object.values(PANEL_MAP).flat()));

    document.querySelectorAll(".feature-tab").forEach((btn) => {
      const isMatch = btn.dataset.tab === target;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-selected", String(isMatch));
    });

    allIds.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const show = PANEL_MAP[target].includes(id);
      el.hidden = !show;
      el.classList.toggle("active", show);
      if (show) {
        el.style.removeProperty("display");
      } else {
        el.style.setProperty("display", "none", "important");
      }
    });

    if (target === "budgeting" && typeof window.qorviloSyncBudget === "function") {
      try { window.qorviloSyncBudget(); } catch (_) {}
    }
    if (target === "forecasting" && typeof window.qorviloRunForecast === "function") {
      try { window.qorviloRunForecast(1); } catch (_) {}
    }
  }

  window.qorviloOpenTab = openTab;

  // Replace tab buttons cleanly so no stale listeners block clicks
  document.querySelectorAll(".feature-tab").forEach((btn) => {
    const clone = btn.cloneNode(true);
    btn.parentNode.replaceChild(clone, btn);
    clone.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      openTab(clone.dataset.tab);
    });
  });

  // Ensure initial tab doesn't hide #tab-accounts via inline style
  const activeBtn = document.querySelector(".feature-tab.active");
  openTab(activeBtn ? activeBtn.dataset.tab : "overview");
})();

/* === QORVILO BACKEND API & WORKSPACE SYNC === */
(function qorviloBackendSync() {
  const isHttp = /^https?:/i.test(window.location.protocol);

  function esc(v) {
    return String(v || "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, Object.assign({
      credentials: "include",
      headers: Object.assign({ "Content-Type": "application/json" }, opts.headers || {})
    }, opts));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || ("Request failed (" + res.status + ")"));
    }
    return data;
  }

  function applyWorkspaceToUi(customer, workspace, dashboardTransactions) {
    const accountTransactions = Array.isArray(dashboardTransactions)
      ? dashboardTransactions.map((transaction) => {
        const direction = String(transaction.direction || "").toLowerCase();
        return Object.assign({}, transaction, {
          type: transaction.type || (["in", "income", "credit"].includes(direction) ? "income" : "expense"),
          description: transaction.description || transaction.details || transaction.merchant || "Imported transaction",
          date: transaction.date || String(transaction.datetime || "").slice(0, 10)
        });
      })
      : (!customer && isHttp ? [] : null);

    if (accountTransactions) {
      transactions = accountTransactions;
      window.transactions = accountTransactions;
      try {
        localStorage.setItem("qorvilo-transactions", JSON.stringify(accountTransactions));
        localStorage.setItem("qorvilo_transactions_v1", JSON.stringify(accountTransactions));
      } catch (_) {}
      updateDashboard();
    }

    if (workspace && workspace.settings) {
      try {
        localStorage.setItem("qorvilo_settings_v1", JSON.stringify(workspace.settings));
      } catch (_) {}
    }

    if (workspace) {
      try {
        localStorage.setItem("qorvilo_budget_state_v1", JSON.stringify({
          categories: workspace.budgets || {},
          savings: Number(workspace.savingsTarget) || 0
        }));
      } catch (_) {}
    }

    const banner = document.getElementById("qorvilo-api-session-banner");
    if (banner) {
      if (customer) {
        const txCount = Array.isArray(workspace && workspace.transactions) ? workspace.transactions.length : 0;
        banner.innerHTML =
          "<div><strong>Signed In: " + esc(customer.name) + "</strong> <span class='qorvilo-cust-badge'>" + esc(customer.id) + "</span>" +
          "<div class='muted' style='font-size:12px;'>" + esc(customer.email) + " · Plan: " + esc(customer.plan) + " · Status: " + esc(customer.status) + "</div></div>" +
          "<div class='muted' style='font-size:12px;'>Synced Transactions: <strong>" + txCount + "</strong></div>";
      } else if (!isHttp) {
        banner.innerHTML =
          "<div><strong>Local File Mode</strong><div class='muted' style='font-size:12px;'>Start <code>node server.js</code> and open <code>http://localhost:3000</code> to use SQLite customer login &amp; sync.</div></div>";
      } else {
        banner.innerHTML =
          "<div><strong>Not signed in</strong><div class='muted' style='font-size:12px;'>Sign in to access your saved workspace, or create an account to get started.</div></div>";
      }
    }

    document.body.classList.remove("auth-loading");
    document.body.classList.toggle("auth-required", isHttp && !customer);
    const accountsPanel = document.getElementById("tab-accounts");
    if (accountsPanel) {
      accountsPanel.dataset.authenticated = customer ? "true" : "false";
      if (isHttp && !customer) {
        accountsPanel.hidden = false;
        accountsPanel.style.setProperty("display", "block", "important");
      }
    }

    const accountButton = document.getElementById("account-button");
    if (accountButton) {
      accountButton.textContent = customer ? String(customer.name || "Q").trim().charAt(0).toUpperCase() || "Q" : "Q";
      accountButton.setAttribute("aria-label", customer ? "Open account for " + customer.name : "Open account sign in");
      accountButton.title = customer ? customer.name : "Account sign in";
    }

    if (typeof window.qorviloSyncBudget === "function") {
      try { window.qorviloSyncBudget(); } catch (_) {}
    }
    if (typeof window.qorviloRunForecast === "function") {
      try { window.qorviloRunForecast(1); } catch (_) {}
    }
  }

  async function refreshSession() {
    if (!isHttp) {
      applyWorkspaceToUi(null, null, null);
      return;
    }
    try {
      const me = await api("/api/auth/me", { method: "GET" });
      if (me && me.customer) {
        const state = await api("/api/state", { method: "GET" });
        applyWorkspaceToUi(state.customer, state.workspace, state.dashboardTransactions);
      } else {
        applyWorkspaceToUi(null, null, null);
      }
    } catch (error) {
      applyWorkspaceToUi(null, null, null);
      const banner = document.getElementById("qorvilo-api-session-banner");
      if (banner) {
        banner.textContent = "Could not verify your account session. Check your connection and try signing in again.";
      }
      console.error("QORVILO: session check failed:", error);
    }
  }

  // Expose helper to push M-Pesa CSV text to SQLite when signed in
  window.qorviloSyncMpesaCsvToBackend = async function qorviloSyncMpesaCsvToBackend(csvText) {
    if (!isHttp || !csvText) return null;
    const out = await api("/api/import/mpesa", {
      method: "POST",
      body: JSON.stringify({ csvText })
    });
    applyWorkspaceToUi(out.customer || null, out.workspace, out.dashboardTransactions);
    return out;
  };

  // Automatically sync any <input type="file" accept=".csv"> uploads when signed in
  document.addEventListener("change", (e) => {
    const input = e.target;
    if (!input || input.type !== "file" || !input.files || !input.files[0]) return;
    const file = input.files[0];
    if (!/\.csv$/i.test(file.name)) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await window.qorviloSyncMpesaCsvToBackend(String(reader.result || ""));
      } catch (_) {}
    };
    reader.readAsText(file);
  });

  const loginForm = document.getElementById("qorvilo-api-login-form");
  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const msgEl = document.getElementById("qorvilo-api-login-msg");
      const identifier = (document.getElementById("qorvilo-api-login-id")?.value || "").trim();
      const password = document.getElementById("qorvilo-api-login-pass")?.value || "";
      const submitButton = loginForm.querySelector('button[type="submit"]');
      if (msgEl) msgEl.textContent = "Signing in...";
      if (submitButton) submitButton.disabled = true;
      try {
        const res = await api("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ identifier, password })
        });
        applyWorkspaceToUi(res.customer, res.workspace, res.workspace.transactions);
        if (msgEl) msgEl.textContent = "Signed in as " + res.customer.name + " (" + res.customer.id + ").";
        loginForm.reset();
        if (typeof window.qorviloOpenTab === "function") window.qorviloOpenTab("overview");
      } catch (err) {
        if (msgEl) msgEl.textContent = err.message;
      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    });
  }

  const regForm = document.getElementById("qorvilo-api-register-form");
  if (regForm) {
    regForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const msgEl = document.getElementById("qorvilo-api-reg-msg");
      const name = (document.getElementById("qorvilo-api-reg-name")?.value || "").trim();
      const email = (document.getElementById("qorvilo-api-reg-email")?.value || "").trim();
      const phone = (document.getElementById("qorvilo-api-reg-phone")?.value || "").trim();
      const plan = document.getElementById("qorvilo-api-reg-plan")?.value || "Standard";
      const password = document.getElementById("qorvilo-api-reg-pass")?.value || "";
      const confirmation = document.getElementById("qorvilo-api-reg-confirm")?.value || "";
      const submitButton = regForm.querySelector('button[type="submit"]');
      if (password !== confirmation) {
        if (msgEl) msgEl.textContent = "Passwords do not match.";
        return;
      }
      if (msgEl) msgEl.textContent = "Creating customer account...";
      if (submitButton) submitButton.disabled = true;
      try {
        const res = await api("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({ name, email, phone, plan, password })
        });
        applyWorkspaceToUi(res.customer, res.workspace, res.workspace.transactions);
        if (msgEl) msgEl.textContent = "Created & signed in as " + res.customer.name + " (" + res.customer.id + ").";
        regForm.reset();
        if (typeof window.qorviloOpenTab === "function") window.qorviloOpenTab("overview");
      } catch (err) {
        if (msgEl) msgEl.textContent = err.message;
      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    });
  }

  document.getElementById("account-button")?.addEventListener("click", () => {
    if (typeof window.qorviloOpenTab === "function") window.qorviloOpenTab("accounts");
  });

  document.getElementById("qorvilo-api-logout-btn")?.addEventListener("click", async () => {
    try {
      if (isHttp) await api("/api/auth/logout", { method: "POST" });
      applyWorkspaceToUi(null, null, []);
      if (typeof window.qorviloOpenTab === "function") window.qorviloOpenTab("accounts");
    } catch (_) {
      const banner = document.getElementById("qorvilo-api-session-banner");
      if (banner) banner.textContent = "Sign out failed. Please try again.";
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", refreshSession);
  } else {
    refreshSession();
  }
})();