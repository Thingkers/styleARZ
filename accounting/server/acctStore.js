const { acctDb } = require("./db");

// Accounting collections stored in the accounting database (never in the live StyleARZ database).
const ACCT_KEYS = ["shopExpenses", "expenseCategories", "accountingAccounts", "otherIncomes", "accountTransfers"];

async function ensureAcctSchema() {
  await acctDb().query(`
    CREATE TABLE IF NOT EXISTS acct_meta (
      meta_key VARCHAR(64) NOT NULL PRIMARY KEY,
      meta_value JSON NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

async function loadAcct() {
  const [rows] = await acctDb().query("SELECT meta_key, meta_value FROM acct_meta");
  const out = {};
  rows.forEach((row) => {
    if (!ACCT_KEYS.includes(row.meta_key)) return;
    let value = row.meta_value;
    if (typeof value === "string") {
      try {
        value = JSON.parse(value);
      } catch {
        value = undefined;
      }
    }
    if (Array.isArray(value)) out[row.meta_key] = value;
  });
  return out;
}

async function saveAcct(state) {
  const connection = await acctDb().getConnection();
  try {
    await connection.beginTransaction();
    for (const key of ACCT_KEYS) {
      const value = Array.isArray(state[key]) ? state[key] : [];
      await connection.query(
        "INSERT INTO acct_meta (meta_key, meta_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
        [key, JSON.stringify(value)]
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { ACCT_KEYS, ensureAcctSchema, loadAcct, saveAcct };
