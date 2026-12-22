const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Database = require("better-sqlite3");

const dbFile = process.env.QORVILO_SQLITE || path.join(__dirname, "data", "qorvilo.sqlite");
fs.mkdirSync(path.dirname(dbFile), { recursive: true });

const db = new Database(dbFile);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT DEFAULT '',
    plan TEXT DEFAULT 'Standard',
    status TEXT DEFAULT 'Active',
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS customer_workspaces (
    customer_id TEXT PRIMARY KEY,
    savings_target REAL DEFAULT 0,
    budgets_json TEXT DEFAULT '{}',
    merchant_rules_json TEXT DEFAULT '{}',
    settings_json TEXT DEFAULT '{"currency":"KES","defaultTab":"overview","layout":"vertical"}',
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT NOT NULL,
    customer_id TEXT NOT NULL,
    date TEXT NOT NULL,
    time TEXT DEFAULT '00:00:00',
    datetime TEXT NOT NULL,
    details TEXT NOT NULL,
    amount REAL NOT NULL,
    direction TEXT NOT NULL,
    category TEXT NOT NULL,
    merchant TEXT DEFAULT '',
    confidence TEXT DEFAULT 'medium',
    manual INTEGER DEFAULT 0,
    PRIMARY KEY (customer_id, id),
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS mpesa_imports (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL,
    source TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'extracted',
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    transaction_count INTEGER NOT NULL,
    rejected_count INTEGER NOT NULL DEFAULT 0,
    ignored_count INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS mpesa_imports_customer_expiry_idx
    ON mpesa_imports (customer_id, expires_at);

  CREATE TABLE IF NOT EXISTS mpesa_import_rows (
    import_id TEXT NOT NULL,
    row_index INTEGER NOT NULL,
    transaction_json TEXT NOT NULL,
    PRIMARY KEY (import_id, row_index),
    FOREIGN KEY (import_id) REFERENCES mpesa_imports(id) ON DELETE CASCADE
  );
`);

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, keyHex] = stored.split(":");
  const keyBuf = Buffer.from(keyHex, "hex");
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function nextCustomerId() {
  const rows = db.prepare("SELECT id FROM customers").all();
  const nums = rows
    .map((r) => parseInt(String(r.id || "").replace(/\D+/g, ""), 10))
    .filter((n) => Number.isFinite(n));
  return `CUS-${(nums.length ? Math.max(...nums) : 1000) + 1}`;
}

function getWorkspace(customerId) {
  db.prepare("INSERT OR IGNORE INTO customer_workspaces (customer_id) VALUES (?)").run(customerId);
  const ws = db.prepare("SELECT * FROM customer_workspaces WHERE customer_id = ?").get(customerId);
  const txs = db.prepare("SELECT * FROM transactions WHERE customer_id = ? ORDER BY datetime ASC").all(customerId);
  return {
    transactions: txs.map((t) => ({ ...t, manual: Boolean(t.manual) })),
    budgets: JSON.parse(ws.budgets_json || "{}"),
    merchantRules: JSON.parse(ws.merchant_rules_json || "{}"),
    savingsTarget: Number(ws.savings_target) || 0,
    settings: JSON.parse(ws.settings_json || '{"currency":"KES","defaultTab":"overview","layout":"vertical"}'),
  };
}

module.exports = {
  db,
  hashPassword,
  verifyPassword,
  nextCustomerId,
  getWorkspace,
};