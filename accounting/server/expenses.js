const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { httpError } = require("./httpError");

const DEFAULT_EXPENSE_CATEGORIES = [
  "Shop Rent",
  "Electricity Bill",
  "Water Bill",
  "Internet Bill",
  "Employee Salary",
  "Transportation",
  "Shop Maintenance",
  "Marketing",
  "Other Expenses",
];

const DEFAULT_INCOME_CATEGORIES = [
  "Alteration & Tailoring",
  "Delivery Fee Income",
  "Supplier Rebate",
  "Gift Wrapping",
  "Owner Capital Deposit",
  "Other Income",
];

const PAYMENT_METHODS = ["Cash", "Bank", "bKash", "Nagad", "Card", "Other"];

const DEFAULT_ACCOUNTS = [
  { id: "acc_cash", name: "Cash Register", type: "cash", paymentMethod: "Cash", openingBalance: 0, isDefault: true },
  { id: "acc_bank", name: "Bank Account", type: "bank", paymentMethod: "Bank", openingBalance: 0, isDefault: true },
  { id: "acc_bkash", name: "bKash", type: "mobile", paymentMethod: "bKash", openingBalance: 0, isDefault: true },
  { id: "acc_nagad", name: "Nagad", type: "mobile", paymentMethod: "Nagad", openingBalance: 0, isDefault: true },
  { id: "acc_card", name: "Card / POS Terminal", type: "card", paymentMethod: "Card", openingBalance: 0, isDefault: true },
];

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const ALLOWED_RECEIPT_MIME = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};

function nowIso() {
  return new Date().toISOString();
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomBytes(4).toString("hex")}`;
}

function cleanText(value, max = 160) {
  return String(value === undefined || value === null ? "" : value).trim().slice(0, max);
}

function cleanDateYmd(value, fieldName = "Date") {
  const str = String(value || "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    throw httpError(400, `${fieldName} must be in YYYY-MM-DD format.`);
  }
  const parsed = new Date(`${str}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw httpError(400, `Invalid ${fieldName.toLowerCase()}.`);
  }
  return str;
}

function todayYmd() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function toYmd(isoOrDate) {
  if (!isoOrDate) return "";
  const str = String(isoOrDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return "";
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, "0");
  const d = String(parsed.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function ensureExpenseCollections(db) {
  let changed = false;
  if (!Array.isArray(db.shopExpenses)) {
    db.shopExpenses = [];
    changed = true;
  }
  if (!Array.isArray(db.expenseCategories) || db.expenseCategories.length === 0) {
    db.expenseCategories = DEFAULT_EXPENSE_CATEGORIES.slice();
    changed = true;
  } else {
    const lower = new Set(db.expenseCategories.map((c) => String(c || "").trim().toLowerCase()));
    DEFAULT_EXPENSE_CATEGORIES.forEach((name) => {
      if (!lower.has(name.toLowerCase())) {
        db.expenseCategories.push(name);
        lower.add(name.toLowerCase());
        changed = true;
      }
    });
  }
  if (!Array.isArray(db.accountingAccounts) || db.accountingAccounts.length === 0) {
    db.accountingAccounts = DEFAULT_ACCOUNTS.map((acc) => ({ ...acc, createdAt: nowIso() }));
    changed = true;
  } else {
    const ids = new Set(db.accountingAccounts.map((a) => a.id));
    DEFAULT_ACCOUNTS.forEach((acc) => {
      if (!ids.has(acc.id)) {
        db.accountingAccounts.push({ ...acc, createdAt: nowIso() });
        changed = true;
      }
    });
  }
  if (!Array.isArray(db.otherIncomes)) {
    db.otherIncomes = [];
    changed = true;
  }
  if (!Array.isArray(db.accountTransfers)) {
    db.accountTransfers = [];
    changed = true;
  }
  return changed;
}

/** Map a payment method label (cash/card/mobile/cod/bank/bkash/nagad) to an account ID. */
function accountIdForPaymentMethod(db, paymentMethod, explicitAccountId = "") {
  ensureExpenseCollections(db);
  if (explicitAccountId && db.accountingAccounts.some((a) => a.id === explicitAccountId)) {
    return explicitAccountId;
  }
  const raw = String(paymentMethod || "").trim().toLowerCase();
  if (!raw || raw === "cash" || raw === "cod") return "acc_cash";
  if (raw === "bank" || raw === "bank transfer") return "acc_bank";
  if (raw === "bkash" || raw === "mobile") return "acc_bkash";
  if (raw === "nagad") return "acc_nagad";
  if (raw === "card") return "acc_card";
  const byName = db.accountingAccounts.find(
    (a) => String(a.paymentMethod || "").toLowerCase() === raw || String(a.name || "").toLowerCase() === raw
  );
  return byName ? byName.id : "acc_cash";
}

function accountNameById(db, id) {
  const found = (db.accountingAccounts || []).find((a) => a.id === id);
  return found ? found.name : "Cash Register";
}

/* ---- Categories ---- */
function listCategories(db) {
  ensureExpenseCollections(db);
  const counts = new Map();
  const totals = new Map();
  (db.shopExpenses || []).forEach((exp) => {
    const key = String(exp.category || "").toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
    totals.set(key, round2((totals.get(key) || 0) + (Number(exp.amount) || 0)));
  });
  const defaultLower = new Set(DEFAULT_EXPENSE_CATEGORIES.map((c) => c.toLowerCase()));
  return db.expenseCategories.map((name) => {
    const key = String(name).toLowerCase();
    return {
      name,
      isDefault: defaultLower.has(key),
      count: counts.get(key) || 0,
      total: totals.get(key) || 0,
    };
  });
}

function addCategory(db, rawName) {
  ensureExpenseCollections(db);
  const name = cleanText(rawName, 60);
  if (name.length < 2) throw httpError(400, "Enter a category name (at least 2 characters).");
  const existing = db.expenseCategories.find((c) => c.toLowerCase() === name.toLowerCase());
  if (existing) {
    return { category: existing, categories: listCategories(db), created: false };
  }
  db.expenseCategories.push(name);
  return { category: name, categories: listCategories(db), created: true };
}

function deleteCategory(db, rawName) {
  ensureExpenseCollections(db);
  const name = cleanText(rawName, 60);
  if (!name) throw httpError(400, "Category name is required.");
  const isDefault = DEFAULT_EXPENSE_CATEGORIES.some((c) => c.toLowerCase() === name.toLowerCase());
  if (isDefault) throw httpError(400, "Predefined expense categories cannot be deleted.");
  const inUse = (db.shopExpenses || []).some((exp) => String(exp.category || "").toLowerCase() === name.toLowerCase());
  if (inUse) throw httpError(409, `Cannot delete "${name}" while expenses use this category.`);
  const before = db.expenseCategories.length;
  db.expenseCategories = db.expenseCategories.filter((c) => c.toLowerCase() !== name.toLowerCase());
  if (db.expenseCategories.length === before) throw httpError(404, "Category not found.");
  return { removed: name, categories: listCategories(db) };
}

/* ---- Receipts ---- */
function saveReceiptAttachment(uploadsDir, expenseId, dataUrl, originalName = "") {
  if (!dataUrl || typeof dataUrl !== "string") return { url: "", name: "" };
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) throw httpError(400, "Receipt attachment must be a valid image (JPG, PNG, WebP) or PDF.");
  const mime = match[1].toLowerCase();
  const ext = ALLOWED_RECEIPT_MIME[mime];
  if (!ext) throw httpError(400, "Receipt must be JPG, PNG, WebP, or PDF.");
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > MAX_RECEIPT_BYTES) {
    throw httpError(400, "Receipt attachment must be under 5 MB.");
  }
  const dir = path.join(uploadsDir, "expenses");
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `${expenseId}-${Date.now()}${ext}`;
  fs.writeFileSync(path.join(dir, fileName), buffer);
  return {
    url: `/uploads/expenses/${fileName}`,
    name: cleanText(originalName, 120) || fileName,
  };
}

function removeReceiptFile(uploadsDir, receiptUrl) {
  if (!uploadsDir || !receiptUrl || !String(receiptUrl).startsWith("/uploads/expenses/")) return;
  const base = path.basename(String(receiptUrl));
  const full = path.join(uploadsDir, "expenses", base);
  try {
    if (fs.existsSync(full)) fs.unlinkSync(full);
  } catch {
    // ignore cleanup failure
  }
}

function normalizePaymentMethod(raw) {
  const clean = cleanText(raw, 40);
  if (!clean) return "Cash";
  const match = PAYMENT_METHODS.find((m) => m.toLowerCase() === clean.toLowerCase());
  return match || clean;
}

/* ---- Accounts & Balances ---- */
function listAccountsWithBalances(db) {
  ensureExpenseCollections(db);
  const stats = new Map();
  db.accountingAccounts.forEach((acc) => {
    stats.set(acc.id, {
      ...acc,
      openingBalance: round2(acc.openingBalance || 0),
      inflows: 0,
      outflows: 0,
      transfersIn: 0,
      transfersOut: 0,
      currentBalance: round2(acc.openingBalance || 0),
    });
  });

  const addIn = (accId, amount) => {
    const entry = stats.get(accId) || stats.get("acc_cash");
    if (!entry) return;
    entry.inflows = round2(entry.inflows + amount);
  };
  const addOut = (accId, amount) => {
    const entry = stats.get(accId) || stats.get("acc_cash");
    if (!entry) return;
    entry.outflows = round2(entry.outflows + amount);
  };

  (db.posSales || []).forEach((sale) => {
    const amt = round2(Number(sale.total) || 0);
    if (amt <= 0) return;
    addIn(accountIdForPaymentMethod(db, sale.paymentMethod), amt);
  });

  (db.orders || []).forEach((order) => {
    if (order.status === "cancelled") return;
    const amt = round2(Number(order.total ?? order.subtotal) || 0);
    if (amt <= 0) return;
    addIn(accountIdForPaymentMethod(db, order.paymentMethod), amt);
  });

  (db.otherIncomes || []).forEach((inc) => {
    const amt = round2(Number(inc.amount) || 0);
    if (amt <= 0) return;
    addIn(accountIdForPaymentMethod(db, inc.paymentMethod, inc.accountId), amt);
  });

  (db.shopExpenses || []).forEach((exp) => {
    const amt = round2(Number(exp.amount) || 0);
    if (amt <= 0) return;
    addOut(accountIdForPaymentMethod(db, exp.paymentMethod, exp.accountId), amt);
  });

  (db.accountTransfers || []).forEach((tr) => {
    const amt = round2(Number(tr.amount) || 0);
    if (amt <= 0) return;
    const fromEntry = stats.get(tr.fromAccountId);
    const toEntry = stats.get(tr.toAccountId);
    if (fromEntry) fromEntry.transfersOut = round2(fromEntry.transfersOut + amt);
    if (toEntry) toEntry.transfersIn = round2(toEntry.transfersIn + amt);
  });

  const accounts = [...stats.values()].map((entry) => ({
    ...entry,
    currentBalance: round2(
      entry.openingBalance + entry.inflows + entry.transfersIn - entry.outflows - entry.transfersOut
    ),
  }));
  const totalCashAndBank = round2(accounts.reduce((sum, a) => sum + a.currentBalance, 0));

  // Inventory asset valuation at purchase cost (unsold stock on hand)
  let inventoryUnits = 0;
  let inventoryCostValue = 0;
  let inventoryRetailValue = 0;
  (db.inventoryItems || []).forEach((item) => {
    const stock = Math.max(0, Number(item.stock) || 0);
    if (!stock) return;
    inventoryUnits += stock;
    inventoryCostValue = round2(inventoryCostValue + stock * (Number(item.cost) || 0));
    inventoryRetailValue = round2(inventoryRetailValue + stock * (Number(item.price) || 0));
  });

  return {
    accounts,
    totalCashAndBank,
    inventoryValuation: {
      units: inventoryUnits,
      costValue: inventoryCostValue,
      retailValue: inventoryRetailValue,
    },
    totalAssets: round2(totalCashAndBank + inventoryCostValue),
  };
}

function createAccount(db, input = {}) {
  ensureExpenseCollections(db);
  const name = cleanText(input.name, 60);
  if (name.length < 2) throw httpError(400, "Enter an account name.");
  if (db.accountingAccounts.some((a) => a.name.toLowerCase() === name.toLowerCase())) {
    throw httpError(409, `Account "${name}" already exists.`);
  }
  const type = ["cash", "bank", "mobile", "card", "other"].includes(String(input.type || "").toLowerCase())
    ? String(input.type).toLowerCase()
    : "bank";
  const openingBalance = round2(Number(input.openingBalance) || 0);
  const account = {
    id: randomId("acc"),
    name,
    type,
    paymentMethod: cleanText(input.paymentMethod, 40) || name,
    openingBalance,
    isDefault: false,
    createdAt: nowIso(),
  };
  db.accountingAccounts.push(account);
  return account;
}

function updateAccount(db, id, patch = {}) {
  ensureExpenseCollections(db);
  const acc = db.accountingAccounts.find((a) => a.id === id);
  if (!acc) throw httpError(404, "Account not found.");
  if (patch.name !== undefined && !acc.isDefault) {
    const name = cleanText(patch.name, 60);
    if (name.length < 2) throw httpError(400, "Enter an account name.");
    acc.name = name;
  }
  if (patch.openingBalance !== undefined) {
    const bal = round2(Number(patch.openingBalance));
    if (!Number.isFinite(bal)) throw httpError(400, "Opening balance must be a number.");
    acc.openingBalance = bal;
  }
  acc.updatedAt = nowIso();
  return acc;
}

function deleteAccount(db, id) {
  ensureExpenseCollections(db);
  const acc = db.accountingAccounts.find((a) => a.id === id);
  if (!acc) throw httpError(404, "Account not found.");
  if (acc.isDefault) throw httpError(400, "Default accounts cannot be deleted.");
  const used =
    (db.shopExpenses || []).some((e) => e.accountId === id) ||
    (db.otherIncomes || []).some((i) => i.accountId === id) ||
    (db.accountTransfers || []).some((t) => t.fromAccountId === id || t.toAccountId === id);
  if (used) throw httpError(409, "Cannot delete an account that has transactions.");
  db.accountingAccounts = db.accountingAccounts.filter((a) => a.id !== id);
  return acc;
}

/* ---- Account Transfers ---- */
function listTransfers(db, filters = {}) {
  ensureExpenseCollections(db);
  const from = filters.from ? cleanDateYmd(filters.from, "From date") : "";
  const to = filters.to ? cleanDateYmd(filters.to, "To date") : "";
  let list = (db.accountTransfers || []).slice();
  if (from) list = list.filter((t) => t.transferDate >= from);
  if (to) list = list.filter((t) => t.transferDate <= to);
  list.sort((a, b) => {
    if (a.transferDate !== b.transferDate) return String(b.transferDate).localeCompare(String(a.transferDate));
    return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  });
  return list.map((t) => ({
    ...t,
    fromAccountName: accountNameById(db, t.fromAccountId),
    toAccountName: accountNameById(db, t.toAccountId),
  }));
}

function createTransfer(db, input = {}, user) {
  ensureExpenseCollections(db);
  const fromAccountId = cleanText(input.fromAccountId, 40);
  const toAccountId = cleanText(input.toAccountId, 40);
  if (!db.accountingAccounts.some((a) => a.id === fromAccountId)) {
    throw httpError(400, "Select a valid source account.");
  }
  if (!db.accountingAccounts.some((a) => a.id === toAccountId)) {
    throw httpError(400, "Select a valid destination account.");
  }
  if (fromAccountId === toAccountId) {
    throw httpError(400, "Source and destination accounts must be different.");
  }
  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw httpError(400, "Transfer amount must be greater than 0.");
  const transferDate = cleanDateYmd(input.transferDate || todayYmd(), "Transfer date");
  const transfer = {
    id: randomId("trf"),
    fromAccountId,
    toAccountId,
    amount,
    transferDate,
    note: cleanText(input.note, 300),
    reference: cleanText(input.reference, 80),
    createdBy: user ? user.id : null,
    createdAt: nowIso(),
  };
  db.accountTransfers.unshift(transfer);
  return {
    ...transfer,
    fromAccountName: accountNameById(db, fromAccountId),
    toAccountName: accountNameById(db, toAccountId),
  };
}

function deleteTransfer(db, id) {
  ensureExpenseCollections(db);
  const idx = (db.accountTransfers || []).findIndex((t) => t.id === id);
  if (idx === -1) throw httpError(404, "Transfer not found.");
  const [removed] = db.accountTransfers.splice(idx, 1);
  return removed;
}

/* ---- Other Income ---- */
function listOtherIncomes(db, filters = {}) {
  ensureExpenseCollections(db);
  const from = filters.from ? cleanDateYmd(filters.from, "From date") : "";
  const to = filters.to ? cleanDateYmd(filters.to, "To date") : "";
  const category = cleanText(filters.category, 60).toLowerCase();
  const q = cleanText(filters.q, 100).toLowerCase();
  let list = (db.otherIncomes || []).slice();
  if (from) list = list.filter((i) => i.incomeDate >= from);
  if (to) list = list.filter((i) => i.incomeDate <= to);
  if (category && category !== "all") {
    list = list.filter((i) => String(i.category || "").toLowerCase() === category);
  }
  if (q) {
    list = list.filter(
      (i) =>
        String(i.title || "").toLowerCase().includes(q) ||
        String(i.category || "").toLowerCase().includes(q) ||
        String(i.description || "").toLowerCase().includes(q)
    );
  }
  list.sort((a, b) => {
    if (a.incomeDate !== b.incomeDate) return String(b.incomeDate).localeCompare(String(a.incomeDate));
    return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  });
  const totalAmount = round2(list.reduce((sum, i) => sum + (Number(i.amount) || 0), 0));
  return {
    incomes: list.map((i) => ({
      ...i,
      accountName: accountNameById(db, accountIdForPaymentMethod(db, i.paymentMethod, i.accountId)),
    })),
    totalAmount,
    count: list.length,
    categories: DEFAULT_INCOME_CATEGORIES,
  };
}

function createOtherIncome(db, input = {}, user) {
  ensureExpenseCollections(db);
  const title = cleanText(input.title, 120);
  if (title.length < 2) throw httpError(400, "Enter an income title.");
  const category = cleanText(input.category, 60) || "Other Income";
  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw httpError(400, "Amount must be greater than 0.");
  const incomeDate = cleanDateYmd(input.incomeDate || todayYmd(), "Income date");
  const paymentMethod = normalizePaymentMethod(input.paymentMethod);
  const accountId = accountIdForPaymentMethod(db, paymentMethod, input.accountId);
  const isCapital =
    Boolean(input.isCapital) || category.toLowerCase().includes("capital");
  const now = nowIso();
  const entry = {
    id: randomId("inc"),
    title,
    category,
    amount,
    incomeDate,
    paymentMethod,
    accountId,
    isCapital,
    description: cleanText(input.description, 500),
    reference: cleanText(input.reference, 80),
    createdBy: user ? user.id : null,
    createdAt: now,
    updatedAt: now,
  };
  db.otherIncomes.unshift(entry);
  return { ...entry, accountName: accountNameById(db, accountId) };
}

function updateOtherIncome(db, id, patch = {}, user) {
  ensureExpenseCollections(db);
  const entry = (db.otherIncomes || []).find((i) => i.id === id);
  if (!entry) throw httpError(404, "Income record not found.");
  if (patch.title !== undefined) {
    const title = cleanText(patch.title, 120);
    if (title.length < 2) throw httpError(400, "Enter an income title.");
    entry.title = title;
  }
  if (patch.category !== undefined) {
    entry.category = cleanText(patch.category, 60) || "Other Income";
  }
  if (patch.amount !== undefined) {
    const amount = round2(Number(patch.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw httpError(400, "Amount must be greater than 0.");
    entry.amount = amount;
  }
  if (patch.incomeDate !== undefined) {
    entry.incomeDate = cleanDateYmd(patch.incomeDate, "Income date");
  }
  if (patch.paymentMethod !== undefined) {
    entry.paymentMethod = normalizePaymentMethod(patch.paymentMethod);
  }
  if (patch.accountId !== undefined || patch.paymentMethod !== undefined) {
    entry.accountId = accountIdForPaymentMethod(db, entry.paymentMethod, patch.accountId || "");
  }
  if (patch.isCapital !== undefined) {
    entry.isCapital = Boolean(patch.isCapital);
  } else if (patch.category !== undefined) {
    entry.isCapital = entry.category.toLowerCase().includes("capital");
  }
  if (patch.description !== undefined) entry.description = cleanText(patch.description, 500);
  if (patch.reference !== undefined) entry.reference = cleanText(patch.reference, 80);
  entry.updatedAt = nowIso();
  if (user) entry.updatedBy = user.id;
  return { ...entry, accountName: accountNameById(db, entry.accountId) };
}

function deleteOtherIncome(db, id) {
  ensureExpenseCollections(db);
  const idx = (db.otherIncomes || []).findIndex((i) => i.id === id);
  if (idx === -1) throw httpError(404, "Income record not found.");
  const [removed] = db.otherIncomes.splice(idx, 1);
  return removed;
}

/* ---- Expenses CRUD ---- */
function listExpenses(db, filters = {}) {
  ensureExpenseCollections(db);
  const from = filters.from ? cleanDateYmd(filters.from, "From date") : "";
  const to = filters.to ? cleanDateYmd(filters.to, "To date") : "";
  const category = cleanText(filters.category, 60).toLowerCase();
  const method = cleanText(filters.paymentMethod, 40).toLowerCase();
  const q = cleanText(filters.q, 100).toLowerCase();

  let list = (db.shopExpenses || []).slice();
  if (from) list = list.filter((e) => e.expenseDate >= from);
  if (to) list = list.filter((e) => e.expenseDate <= to);
  if (category && category !== "all") {
    list = list.filter((e) => String(e.category || "").toLowerCase() === category);
  }
  if (method && method !== "all") {
    list = list.filter((e) => String(e.paymentMethod || "").toLowerCase() === method);
  }
  if (q) {
    list = list.filter(
      (e) =>
        String(e.title || "").toLowerCase().includes(q) ||
        String(e.category || "").toLowerCase().includes(q) ||
        String(e.description || "").toLowerCase().includes(q) ||
        String(e.paymentMethod || "").toLowerCase().includes(q)
    );
  }
  list.sort((a, b) => {
    if (a.expenseDate !== b.expenseDate) return String(b.expenseDate).localeCompare(String(a.expenseDate));
    return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  });
  const totalAmount = round2(list.reduce((sum, e) => sum + (Number(e.amount) || 0), 0));
  return {
    expenses: list.map((e) => ({
      ...e,
      accountName: accountNameById(db, accountIdForPaymentMethod(db, e.paymentMethod, e.accountId)),
    })),
    totalAmount,
    count: list.length,
  };
}

function createExpense(db, input = {}, user, uploadsDir) {
  ensureExpenseCollections(db);
  const title = cleanText(input.title, 120);
  if (title.length < 2) throw httpError(400, "Enter an expense title.");
  const category = cleanText(input.category, 60);
  if (!category) throw httpError(400, "Select or enter an expense category.");
  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw httpError(400, "Amount must be greater than 0.");
  const expenseDate = cleanDateYmd(input.expenseDate || todayYmd(), "Expense date");
  const paymentMethod = normalizePaymentMethod(input.paymentMethod);
  const accountId = accountIdForPaymentMethod(db, paymentMethod, input.accountId);
  const description = cleanText(input.description, 500);

  if (!db.expenseCategories.some((c) => c.toLowerCase() === category.toLowerCase())) {
    db.expenseCategories.push(category);
  }

  const id = randomId("exp");
  let receiptUrl = "";
  let receiptName = "";
  if (input.receiptDataUrl) {
    const saved = saveReceiptAttachment(uploadsDir, id, input.receiptDataUrl, input.receiptName);
    receiptUrl = saved.url;
    receiptName = saved.name;
  }

  const now = nowIso();
  const expense = {
    id,
    title,
    category,
    amount,
    expenseDate,
    paymentMethod,
    accountId,
    description,
    receiptUrl,
    receiptName,
    createdBy: user ? user.id : null,
    createdByName: user ? user.name || user.email || "Admin" : "Admin",
    createdAt: now,
    updatedAt: now,
  };
  db.shopExpenses.unshift(expense);
  return { ...expense, accountName: accountNameById(db, accountId) };
}

function updateExpense(db, id, patch = {}, user, uploadsDir) {
  ensureExpenseCollections(db);
  const expense = (db.shopExpenses || []).find((e) => e.id === id);
  if (!expense) throw httpError(404, "Expense not found.");

  if (patch.title !== undefined) {
    const title = cleanText(patch.title, 120);
    if (title.length < 2) throw httpError(400, "Enter an expense title.");
    expense.title = title;
  }
  if (patch.category !== undefined) {
    const category = cleanText(patch.category, 60);
    if (!category) throw httpError(400, "Select an expense category.");
    expense.category = category;
    if (!db.expenseCategories.some((c) => c.toLowerCase() === category.toLowerCase())) {
      db.expenseCategories.push(category);
    }
  }
  if (patch.amount !== undefined) {
    const amount = round2(Number(patch.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw httpError(400, "Amount must be greater than 0.");
    expense.amount = amount;
  }
  if (patch.expenseDate !== undefined) {
    expense.expenseDate = cleanDateYmd(patch.expenseDate, "Expense date");
  }
  if (patch.paymentMethod !== undefined) {
    expense.paymentMethod = normalizePaymentMethod(patch.paymentMethod);
  }
  if (patch.accountId !== undefined || patch.paymentMethod !== undefined) {
    expense.accountId = accountIdForPaymentMethod(db, expense.paymentMethod, patch.accountId || "");
  }
  if (patch.description !== undefined) {
    expense.description = cleanText(patch.description, 500);
  }
  if (patch.removeReceipt) {
    removeReceiptFile(uploadsDir, expense.receiptUrl);
    expense.receiptUrl = "";
    expense.receiptName = "";
  }
  if (patch.receiptDataUrl) {
    const previous = expense.receiptUrl;
    const saved = saveReceiptAttachment(uploadsDir, expense.id, patch.receiptDataUrl, patch.receiptName);
    expense.receiptUrl = saved.url;
    expense.receiptName = saved.name;
    if (previous && previous !== saved.url) removeReceiptFile(uploadsDir, previous);
  }

  expense.updatedAt = nowIso();
  if (user) expense.updatedBy = user.id;
  return { ...expense, accountName: accountNameById(db, expense.accountId) };
}

function deleteExpense(db, id, uploadsDir) {
  ensureExpenseCollections(db);
  const index = (db.shopExpenses || []).findIndex((e) => e.id === id);
  if (index === -1) throw httpError(404, "Expense not found.");
  const [removed] = db.shopExpenses.splice(index, 1);
  removeReceiptFile(uploadsDir, removed.receiptUrl);
  return removed;
}

/* ---- Unified General Ledger (Money In / Money Out / Running Balance) ---- */
function buildLedger(db, filters = {}) {
  ensureExpenseCollections(db);
  const from = filters.from ? cleanDateYmd(filters.from, "From date") : "";
  const to = filters.to ? cleanDateYmd(filters.to, "To date") : "";
  const accountId = cleanText(filters.accountId, 40);
  const type = cleanText(filters.type, 30).toLowerCase();
  const q = cleanText(filters.q, 100).toLowerCase();

  const entries = [];

  (db.posSales || []).forEach((sale) => {
    const date = toYmd(sale.createdAt);
    const accId = accountIdForPaymentMethod(db, sale.paymentMethod);
    const qty = (sale.items || []).reduce((s, l) => s + (Number(l.qty) || 0), 0);
    entries.push({
      id: `led_pos_${sale.id}`,
      date,
      createdAt: sale.createdAt || "",
      type: "pos_sale",
      typeLabel: "POS Sale",
      title: `POS Receipt ${sale.receiptNo || sale.id}`,
      category: "Product Sales",
      detail: `${qty} pc${qty === 1 ? "" : "s"}${sale.customerPhone ? ` · ${sale.customerPhone}` : ""}`,
      accountId: accId,
      accountName: accountNameById(db, accId),
      credit: round2(Number(sale.total) || 0),
      debit: 0,
      reference: sale.receiptNo || sale.id,
    });
  });

  (db.orders || []).forEach((order) => {
    if (order.status === "cancelled") return;
    const date = toYmd(order.createdAt);
    const accId = accountIdForPaymentMethod(db, order.paymentMethod);
    const qty = (order.items || []).reduce((s, l) => s + (Number(l.qty) || 0), 0);
    entries.push({
      id: `led_ord_${order.id}`,
      date,
      createdAt: order.createdAt || "",
      type: "online_sale",
      typeLabel: "Online Order",
      title: `Order ${order.id}`,
      category: "Online Sales",
      detail: `${qty} pc${qty === 1 ? "" : "s"} · ${order.name || order.email || ""}`,
      accountId: accId,
      accountName: accountNameById(db, accId),
      credit: round2(Number(order.total ?? order.subtotal) || 0),
      debit: 0,
      reference: order.id,
    });
  });

  (db.otherIncomes || []).forEach((inc) => {
    const accId = accountIdForPaymentMethod(db, inc.paymentMethod, inc.accountId);
    entries.push({
      id: `led_inc_${inc.id}`,
      date: inc.incomeDate,
      createdAt: inc.createdAt || "",
      type: inc.isCapital ? "capital" : "other_income",
      typeLabel: inc.isCapital ? "Capital Deposit" : "Other Income",
      title: inc.title,
      category: inc.category || "Other Income",
      detail: inc.description || "",
      accountId: accId,
      accountName: accountNameById(db, accId),
      credit: round2(Number(inc.amount) || 0),
      debit: 0,
      reference: inc.reference || inc.id,
    });
  });

  (db.shopExpenses || []).forEach((exp) => {
    const accId = accountIdForPaymentMethod(db, exp.paymentMethod, exp.accountId);
    entries.push({
      id: `led_exp_${exp.id}`,
      date: exp.expenseDate,
      createdAt: exp.createdAt || "",
      type: "expense",
      typeLabel: "Expense",
      title: exp.title,
      category: exp.category || "Other Expenses",
      detail: exp.description || "",
      accountId: accId,
      accountName: accountNameById(db, accId),
      credit: 0,
      debit: round2(Number(exp.amount) || 0),
      reference: exp.id,
      receiptUrl: exp.receiptUrl || "",
    });
  });

  (db.accountTransfers || []).forEach((tr) => {
    const fromName = accountNameById(db, tr.fromAccountId);
    const toName = accountNameById(db, tr.toAccountId);
    if (!accountId || accountId === "all" || accountId === tr.fromAccountId) {
      entries.push({
        id: `led_trf_out_${tr.id}`,
        date: tr.transferDate,
        createdAt: tr.createdAt || "",
        type: "transfer",
        typeLabel: "Transfer Out",
        title: `Transfer → ${toName}`,
        category: "Account Transfer",
        detail: tr.note || "",
        accountId: tr.fromAccountId,
        accountName: fromName,
        credit: 0,
        debit: round2(Number(tr.amount) || 0),
        reference: tr.reference || tr.id,
      });
    }
    if (!accountId || accountId === "all" || accountId === tr.toAccountId) {
      entries.push({
        id: `led_trf_in_${tr.id}`,
        date: tr.transferDate,
        createdAt: tr.createdAt || "",
        type: "transfer",
        typeLabel: "Transfer In",
        title: `Transfer ← ${fromName}`,
        category: "Account Transfer",
        detail: tr.note || "",
        accountId: tr.toAccountId,
        accountName: toName,
        credit: round2(Number(tr.amount) || 0),
        debit: 0,
        reference: tr.reference || tr.id,
      });
    }
  });

  // Sort ascending first to compute accurate running balance
  entries.sort((a, b) => {
    if (a.date !== b.date) return String(a.date).localeCompare(String(b.date));
    return String(a.createdAt).localeCompare(String(b.createdAt));
  });

  let filtered = entries;
  if (accountId && accountId !== "all") {
    filtered = filtered.filter((e) => e.accountId === accountId);
  }
  if (type && type !== "all") {
    filtered = filtered.filter((e) => e.type === type);
  }
  if (from) filtered = filtered.filter((e) => e.date >= from);
  if (to) filtered = filtered.filter((e) => e.date <= to);
  if (q) {
    filtered = filtered.filter(
      (e) =>
        String(e.title || "").toLowerCase().includes(q) ||
        String(e.category || "").toLowerCase().includes(q) ||
        String(e.detail || "").toLowerCase().includes(q) ||
        String(e.accountName || "").toLowerCase().includes(q) ||
        String(e.reference || "").toLowerCase().includes(q)
    );
  }

  let running = 0;
  if (accountId && accountId !== "all") {
    const acc = (db.accountingAccounts || []).find((a) => a.id === accountId);
    running = round2(acc?.openingBalance || 0);
  }
  let totalCredit = 0;
  let totalDebit = 0;
  const withBalance = filtered.map((e) => {
    totalCredit = round2(totalCredit + e.credit);
    totalDebit = round2(totalDebit + e.debit);
    running = round2(running + e.credit - e.debit);
    return { ...e, runningBalance: running };
  });

  return {
    entries: withBalance.reverse(), // newest first for display
    totalCredit,
    totalDebit,
    netFlow: round2(totalCredit - totalDebit),
    count: withBalance.length,
  };
}

/* ---- Profit & Loss Report ---- */
function buildInventoryCostLookup(db) {
  const byId = new Map();
  const byStyle = new Map();
  (db.inventoryItems || []).forEach((item) => {
    const cost = Number(item.cost);
    if (!Number.isFinite(cost) || cost < 0) return;
    byId.set(item.id, cost);
    if (item.styleId && !byStyle.has(item.styleId)) byStyle.set(item.styleId, cost);
    if (item.sourceProductId && !byStyle.has(item.sourceProductId)) byStyle.set(item.sourceProductId, cost);
  });
  return { byId, byStyle };
}

function resolveLineUnitCost(line, costLookup) {
  if (line && line.cost !== undefined && line.cost !== null && Number.isFinite(Number(line.cost))) {
    return Math.max(0, Number(line.cost));
  }
  if (line && line.itemId && costLookup.byId.has(line.itemId)) {
    return costLookup.byId.get(line.itemId);
  }
  if (line && line.productId) {
    if (costLookup.byId.has(line.productId)) return costLookup.byId.get(line.productId);
    if (costLookup.byStyle.has(line.productId)) return costLookup.byStyle.get(line.productId);
  }
  return 0;
}

function weekStartYmd(ymd) {
  const date = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return ymd;
  const day = date.getUTCDay();
  const diff = (day + 6) % 7;
  date.setUTCDate(date.getUTCDate() - diff);
  return date.toISOString().slice(0, 10);
}

function monthKey(ymd) {
  return String(ymd || "").slice(0, 7);
}

function bucketFor(ymd, granularity) {
  if (granularity === "monthly") return monthKey(ymd);
  if (granularity === "weekly") return weekStartYmd(ymd);
  return ymd;
}

function defaultRangeForPeriod(period) {
  const today = new Date();
  const end = todayYmd();
  if (period === "daily") return { from: end, to: end, granularity: "daily" };
  if (period === "weekly") {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { from: toYmd(start), to: end, granularity: "daily" };
  }
  if (period === "monthly") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: toYmd(start), to: end, granularity: "daily" };
  }
  const start = new Date(today);
  start.setDate(start.getDate() - 29);
  return { from: toYmd(start), to: end, granularity: "daily" };
}

function buildProfitLossReport(db, query = {}) {
  ensureExpenseCollections(db);
  const period = ["daily", "weekly", "monthly", "custom"].includes(String(query.period || "").toLowerCase())
    ? String(query.period).toLowerCase()
    : "monthly";
  const channel = ["all", "pos", "online"].includes(String(query.channel || "").toLowerCase())
    ? String(query.channel).toLowerCase()
    : "all";

  const defaults = defaultRangeForPeriod(period);
  const from = query.from ? cleanDateYmd(query.from, "From date") : defaults.from;
  const to = query.to ? cleanDateYmd(query.to, "To date") : defaults.to;
  if (from > to) throw httpError(400, "From date cannot be after To date.");

  const groupBy = ["daily", "weekly", "monthly"].includes(String(query.groupBy || "").toLowerCase())
    ? String(query.groupBy).toLowerCase()
    : from === to
      ? "daily"
      : (new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000 > 90
        ? "monthly"
        : "daily";

  const costLookup = buildInventoryCostLookup(db);
  const timelineMap = new Map();
  const ensureBucket = (key) => {
    if (!timelineMap.has(key)) {
      timelineMap.set(key, {
        period: key,
        sales: 0,
        otherIncome: 0,
        productCost: 0,
        grossProfit: 0,
        operatingExpenses: 0,
        netProfit: 0,
        saleCount: 0,
        unitsSold: 0,
        expenseCount: 0,
      });
    }
    return timelineMap.get(key);
  };

  let posSalesCount = 0;
  let posSalesTotal = 0;
  let posProductCost = 0;
  let posUnitsSold = 0;

  let onlineSalesCount = 0;
  let onlineSalesTotal = 0;
  let onlineProductCost = 0;
  let onlineUnitsSold = 0;

  if (channel === "all" || channel === "pos") {
    (db.posSales || []).forEach((sale) => {
      const ymd = toYmd(sale.createdAt);
      if (!ymd || ymd < from || ymd > to) return;
      const saleTotal = round2(Number(sale.total) || 0);
      let saleCost = 0;
      let saleUnits = 0;
      (sale.items || []).forEach((line) => {
        const qty = Number(line.qty) || 0;
        const unitCost = resolveLineUnitCost(line, costLookup);
        saleCost += unitCost * qty;
        saleUnits += qty;
      });
      saleCost = round2(saleCost);

      posSalesCount += 1;
      posSalesTotal = round2(posSalesTotal + saleTotal);
      posProductCost = round2(posProductCost + saleCost);
      posUnitsSold += saleUnits;

      const row = ensureBucket(bucketFor(ymd, groupBy));
      row.sales = round2(row.sales + saleTotal);
      row.productCost = round2(row.productCost + saleCost);
      row.saleCount += 1;
      row.unitsSold += saleUnits;
    });
  }

  if (channel === "all" || channel === "online") {
    (db.orders || []).forEach((order) => {
      if (order.status === "cancelled") return;
      const ymd = toYmd(order.createdAt);
      if (!ymd || ymd < from || ymd > to) return;
      const orderSales = round2(Number(order.subtotal ?? order.total) || 0);
      let orderCost = 0;
      let orderUnits = 0;
      (order.items || []).forEach((line) => {
        const qty = Number(line.qty) || 0;
        const unitCost = resolveLineUnitCost(line, costLookup);
        orderCost += unitCost * qty;
        orderUnits += qty;
      });
      orderCost = round2(orderCost);

      onlineSalesCount += 1;
      onlineSalesTotal = round2(onlineSalesTotal + orderSales);
      onlineProductCost = round2(onlineProductCost + orderCost);
      onlineUnitsSold += orderUnits;

      const row = ensureBucket(bucketFor(ymd, groupBy));
      row.sales = round2(row.sales + orderSales);
      row.productCost = round2(row.productCost + orderCost);
      row.saleCount += 1;
      row.unitsSold += orderUnits;
    });
  }

  // Other operating income (excludes Owner Capital Deposits, which are equity, not profit)
  let otherOperatingIncome = 0;
  let capitalDeposits = 0;
  const otherIncomesInRange = (db.otherIncomes || []).filter((i) => i.incomeDate >= from && i.incomeDate <= to);
  otherIncomesInRange.forEach((inc) => {
    const amt = round2(Number(inc.amount) || 0);
    if (inc.isCapital) {
      capitalDeposits = round2(capitalDeposits + amt);
    } else {
      otherOperatingIncome = round2(otherOperatingIncome + amt);
      const row = ensureBucket(bucketFor(inc.incomeDate, groupBy));
      row.otherIncome = round2(row.otherIncome + amt);
    }
  });

  // Operating expenses in [from, to] by expenseDate
  const expenses = (db.shopExpenses || [])
    .filter((e) => e.expenseDate >= from && e.expenseDate <= to)
    .sort((a, b) => {
      if (a.expenseDate !== b.expenseDate) return String(b.expenseDate).localeCompare(String(a.expenseDate));
      return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });

  const catMap = new Map();
  const payMap = new Map();
  let totalOperatingExpenses = 0;

  expenses.forEach((exp) => {
    const amount = round2(Number(exp.amount) || 0);
    totalOperatingExpenses = round2(totalOperatingExpenses + amount);

    const cat = exp.category || "Other Expenses";
    const cEntry = catMap.get(cat) || { category: cat, amount: 0, count: 0 };
    cEntry.amount = round2(cEntry.amount + amount);
    cEntry.count += 1;
    catMap.set(cat, cEntry);

    const pm = exp.paymentMethod || "Cash";
    const pEntry = payMap.get(pm) || { paymentMethod: pm, amount: 0, count: 0 };
    pEntry.amount = round2(pEntry.amount + amount);
    pEntry.count += 1;
    payMap.set(pm, pEntry);

    const row = ensureBucket(bucketFor(exp.expenseDate, groupBy));
    row.operatingExpenses = round2(row.operatingExpenses + amount);
    row.expenseCount += 1;
  });

  const totalSales = round2(posSalesTotal + onlineSalesTotal);
  const totalProductCost = round2(posProductCost + onlineProductCost);
  const grossProfit = round2(totalSales - totalProductCost);
  const totalIncome = round2(grossProfit + otherOperatingIncome);
  const netProfit = round2(totalIncome - totalOperatingExpenses);
  const grossMarginPct = totalSales > 0 ? round2((grossProfit / totalSales) * 100) : 0;
  const totalRevenue = round2(totalSales + otherOperatingIncome);
  const netMarginPct = totalRevenue > 0 ? round2((netProfit / totalRevenue) * 100) : 0;

  const timeline = [...timelineMap.values()]
    .map((row) => {
      const gp = round2(row.sales - row.productCost);
      const np = round2(gp + row.otherIncome - row.operatingExpenses);
      return { ...row, grossProfit: gp, netProfit: np };
    })
    .sort((a, b) => String(a.period).localeCompare(String(b.period)));

  const expensesByCategory = [...catMap.values()]
    .map((entry) => ({
      ...entry,
      sharePct: totalOperatingExpenses > 0 ? round2((entry.amount / totalOperatingExpenses) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const expensesByPaymentMethod = [...payMap.values()].sort((a, b) => b.amount - a.amount);
  const balanceSheet = listAccountsWithBalances(db);

  return {
    period,
    groupBy,
    channel,
    from,
    to,
    summary: {
      totalSales,
      otherOperatingIncome,
      capitalDeposits,
      totalRevenue,
      totalProductCost,
      grossProfit,
      grossMarginPct,
      totalOperatingExpenses,
      netProfit,
      netMarginPct,
      totalSaleCount: posSalesCount + onlineSalesCount,
      totalUnitsSold: posUnitsSold + onlineUnitsSold,
      expenseCount: expenses.length,
    },
    salesBreakdown: {
      pos: {
        count: posSalesCount,
        totalSales: posSalesTotal,
        productCost: posProductCost,
        grossProfit: round2(posSalesTotal - posProductCost),
        unitsSold: posUnitsSold,
      },
      online: {
        count: onlineSalesCount,
        totalSales: onlineSalesTotal,
        productCost: onlineProductCost,
        grossProfit: round2(onlineSalesTotal - onlineProductCost),
        unitsSold: onlineUnitsSold,
      },
    },
    balanceSheet,
    expensesByCategory,
    expensesByPaymentMethod,
    timeline,
    expenses,
  };
}

module.exports = {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  PAYMENT_METHODS,
  DEFAULT_ACCOUNTS,
  ensureExpenseCollections,
  listCategories,
  addCategory,
  deleteCategory,
  listAccountsWithBalances,
  createAccount,
  updateAccount,
  deleteAccount,
  listTransfers,
  createTransfer,
  deleteTransfer,
  listOtherIncomes,
  createOtherIncome,
  updateOtherIncome,
  deleteOtherIncome,
  listExpenses,
  createExpense,
  updateExpense,
  deleteExpense,
  buildLedger,
  buildProfitLossReport,
};
