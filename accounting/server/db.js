const mysql = require("mysql2/promise");

/*
 * Two connections:
 *  - MAIN_MYSQL_*  -> the live StyleARZ database. Used READ-ONLY (the MySQL user only has SELECT).
 *  - ACCT_MYSQL_*  -> the accounting database. Holds all accounting writes.
 */
function createPool(prefix) {
  return mysql.createPool({
    host: process.env[`${prefix}_HOST`] || "localhost",
    port: Number(process.env[`${prefix}_PORT`] || 3306),
    user: process.env[`${prefix}_USER`] || "",
    password: process.env[`${prefix}_PASSWORD`] || "",
    database: process.env[`${prefix}_DATABASE`] || "",
    waitForConnections: true,
    connectionLimit: Number(process.env.MYSQL_POOL || 5),
    timezone: "Z",
    charset: "utf8mb4",
  });
}

let mainPool;
let acctPool;

function mainDb() {
  if (!mainPool) mainPool = createPool("MAIN_MYSQL");
  return mainPool;
}

function acctDb() {
  if (!acctPool) acctPool = createPool("ACCT_MYSQL");
  return acctPool;
}

module.exports = { mainDb, acctDb };
