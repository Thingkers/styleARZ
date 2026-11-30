/*
 * One-time copy of existing accounting data from the live StyleARZ database into the
 * accounting database, plus receipt files.
 *
 *   node scripts/migrate-from-main.js            # refuses if accounting data already exists
 *   node scripts/migrate-from-main.js --force    # overwrite existing accounting data
 *
 * Env: MAIN_MYSQL_* (read-only user is enough), ACCT_MYSQL_*, optional MAIN_UPLOADS_DIR.
 */
const fs = require("fs");
const path = require("path");
const { mainDb, acctDb } = require("../server/db");
const { ACCT_KEYS, ensureAcctSchema, loadAcct, saveAcct } = require("../server/acctStore");
const { UPLOADS_DIR } = require("../server/routes");

const force = process.argv.includes("--force");
const MAIN_UPLOADS_DIR = process.env.MAIN_UPLOADS_DIR || "/home/stylvrey/stylearz/server/uploads";

function parse(value) {
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  return value;
}

async function main() {
  await ensureAcctSchema();

  const existing = await loadAcct();
  if (ACCT_KEYS.some((key) => Array.isArray(existing[key]) && existing[key].length) && !force) {
    console.error("Accounting database already has data. Re-run with --force to overwrite.");
    process.exit(1);
  }

  const [rows] = await mainDb().query(
    "SELECT meta_key, meta_value FROM app_meta WHERE meta_key IN (?)",
    [ACCT_KEYS]
  );
  const state = {};
  rows.forEach((row) => {
    const value = parse(row.meta_value);
    if (Array.isArray(value)) state[row.meta_key] = value;
  });
  ACCT_KEYS.forEach((key) => {
    console.log(`${key}: ${Array.isArray(state[key]) ? state[key].length : 0} record(s)`);
  });

  await saveAcct(state);

  const sourceDir = path.join(MAIN_UPLOADS_DIR, "expenses");
  if (fs.existsSync(sourceDir)) {
    const targetDir = path.join(UPLOADS_DIR, "expenses");
    fs.mkdirSync(targetDir, { recursive: true });
    const files = fs.readdirSync(sourceDir);
    files.forEach((file) => fs.copyFileSync(path.join(sourceDir, file), path.join(targetDir, file)));
    console.log(`Copied ${files.length} receipt file(s).`);
  } else {
    console.log(`No receipt folder found at ${sourceDir} (skipped).`);
  }

  console.log("Migration complete. The live StyleARZ database was only read, never written.");
  await mainDb().end();
  await acctDb().end();
}

main().catch(async (error) => {
  console.error("Migration failed:", error.message);
  process.exit(1);
});
