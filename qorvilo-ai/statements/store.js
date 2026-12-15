'use strict';
// SQLite-backed store (with JSON auto-migration and fallback) preserving load(), save(), and DB_PATH.
const fs = require('fs');
const path = require('path');

let DatabaseSync = null;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  // Fallback to JSON file storage when node:sqlite is unavailable
}

const DB_PATH = process.env.QORVILO_DB || path.join(__dirname, '..', 'data', 'db.json');
const SQLITE_PATH = DB_PATH.endsWith('.json')
  ? DB_PATH.replace(/\.json$/i, '.sqlite')
  : `${DB_PATH}.sqlite`;

const empty = () => ({ transactions: [], merchantRules: {}, budgets: {}, savingsTarget: 0 });

function readJsonSeed(filePath) {
  try {
    return { ...empty(), ...JSON.parse(fs.readFileSync(filePath, 'utf8')) };
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

function saveJsonFallback(db) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const tmp = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_PATH);
}

function loadJsonFallback() {
  return readJsonSeed(DB_PATH) || empty();
}

function openSqlite() {
  fs.mkdirSync(path.dirname(SQLITE_PATH), { recursive: true });
  const sqlite = new DatabaseSync(SQLITE_PATH);
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS transactions (
      row_key TEXT PRIMARY KEY,
      id TEXT NOT NULL,
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      datetime TEXT NOT NULL,
      details TEXT NOT NULL,
      amount REAL NOT NULL,
      direction TEXT,
      balance REAL,
      category TEXT NOT NULL,
      confidence TEXT NOT NULL,
      merchant TEXT,
      manual INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS merchant_rules (
      merchant TEXT PRIMARY KEY,
      category TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS budgets (
      category TEXT PRIMARY KEY,
      amount REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const countRow = sqlite.prepare('SELECT COUNT(*) AS cnt FROM transactions').get();
  if (countRow.cnt === 0) {
    const seed = readJsonSeed(DB_PATH);
    if (
      seed &&
      (seed.transactions.length ||
        Object.keys(seed.merchantRules).length ||
        Object.keys(seed.budgets).length ||
        seed.savingsTarget)
    ) {
      writeSqlite(sqlite, seed);
    }
  }
  return sqlite;
}

function writeSqlite(sqlite, db) {
  const safe = { ...empty(), ...db };
  sqlite.exec('BEGIN');
  try {
    sqlite.exec('DELETE FROM transactions; DELETE FROM merchant_rules; DELETE FROM budgets;');
    const insertTx = sqlite.prepare(`
      INSERT OR REPLACE INTO transactions
        (row_key, id, date, time, datetime, details, amount, direction, balance, category, confidence, merchant, manual)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    (safe.transactions || []).forEach((t, idx) => {
      const dt = t.datetime || `${t.date || ''}T${t.time || '00:00:00'}`;
      const rowKey = `${t.id || 'tx'}|${dt}|${Number(t.amount || 0)}|${t.direction || ''}|${idx}`;
      insertTx.run(
        rowKey,
        String(t.id || ''),
        String(t.date || ''),
        String(t.time || '00:00:00'),
        dt,
        String(t.details || ''),
        Number(t.amount || 0),
        t.direction || null,
        t.balance === undefined || t.balance === null ? null : Number(t.balance),
        String(t.category || 'Other'),
        String(t.confidence || 'low'),
        t.merchant ? String(t.merchant) : '',
        t.manual ? 1 : 0
      );
    });

    const insertRule = sqlite.prepare('INSERT OR REPLACE INTO merchant_rules (merchant, category) VALUES (?, ?)');
    for (const [merchant, category] of Object.entries(safe.merchantRules || {})) {
      insertRule.run(String(merchant), String(category));
    }

    const insertBudget = sqlite.prepare('INSERT OR REPLACE INTO budgets (category, amount) VALUES (?, ?)');
    for (const [category, amount] of Object.entries(safe.budgets || {})) {
      insertBudget.run(String(category), Number(amount) || 0);
    }

    sqlite.prepare(`
      INSERT INTO settings (key, value) VALUES ('savingsTarget', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(String(Number(safe.savingsTarget) || 0));

    sqlite.exec('COMMIT');
  } catch (err) {
    sqlite.exec('ROLLBACK');
    throw err;
  }
}

function load() {
  if (!DatabaseSync) return loadJsonFallback();
  const sqlite = openSqlite();
  try {
    const transactions = sqlite.prepare(`
      SELECT id, date, time, datetime, details, amount, direction, balance, category, confidence, merchant, manual
      FROM transactions ORDER BY row_key ASC
    `).all().map((r) => ({
      ...r,
      manual: Boolean(r.manual),
    }));

    const merchantRules = {};
    for (const r of sqlite.prepare('SELECT merchant, category FROM merchant_rules').all()) {
      merchantRules[r.merchant] = r.category;
    }

    const budgets = {};
    for (const r of sqlite.prepare('SELECT category, amount FROM budgets').all()) {
      budgets[r.category] = Number(r.amount);
    }

    const targetRow = sqlite.prepare("SELECT value FROM settings WHERE key = 'savingsTarget'").get();
    const savingsTarget = targetRow ? Number(targetRow.value) || 0 : 0;

    return { transactions, merchantRules, budgets, savingsTarget };
  } finally {
    sqlite.close();
  }
}

function save(db) {
  if (!DatabaseSync) return saveJsonFallback(db);
  const sqlite = openSqlite();
  try {
    writeSqlite(sqlite, db);
  } finally {
    sqlite.close();
  }
}

module.exports = { load, save, DB_PATH, SQLITE_PATH };