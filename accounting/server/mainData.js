const { mainDb } = require("./db");

function parseDoc(row) {
  if (!row || row.doc == null) return null;
  if (typeof row.doc === "object") return row.doc;
  try {
    return JSON.parse(row.doc);
  } catch {
    return null;
  }
}

/** Read-only: SELECT the JSON documents of one live table. */
async function loadDocs(table) {
  const [rows] = await mainDb().query(`SELECT id, doc FROM \`${table}\``);
  return rows.map(parseDoc).filter(Boolean);
}

/** Live sales, orders, inventory and users. Nothing is cached, so every request is current. */
async function loadMainData() {
  const [users, inventoryItems, orders, posSales] = await Promise.all([
    loadDocs("users"),
    loadDocs("inventory_items"),
    loadDocs("orders"),
    loadDocs("pos_sales"),
  ]);
  return { users, inventoryItems, orders, posSales };
}

async function loadMainUsers() {
  return loadDocs("users");
}

module.exports = { loadMainData, loadMainUsers };
