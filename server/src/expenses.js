const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { httpError } = require("./inventory");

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

const PAYMENT_METHODS = ["Cash", "Bank", "bKash", "Nagad", "Card", "Other"];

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

function cleanDateYmd(value, fieldName = "Expense date") {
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
    // Make sure all predefined categories exist (preserving any custom ones)
    const lower = new Set(db.expenseCategories.map((c) => String(c || "").trim().toLowerCase()));
    DEFAULT_EXPENSE_CATEGORIES.forEach((name) => {
      if (!lower.has(name.toLowerCase())) {
        db.expenseCategories.push(name);
        lower.add(name.toLowerCase());
        changed = true;
      }
    });
  }
  return changed;
}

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
  return { expenses: list, totalAmount, count: list.length };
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
  const description = cleanText(input.description, 500);

  // Auto-register custom category if not already in the list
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
    description,
    receiptUrl,
    receiptName,
    createdBy: user ? user.id : null,
    createdByName: user ? user.name || user.email || "Admin" : "Admin",
    createdAt: now,
    updatedAt: now,
  };
  db.shopExpenses.unshift(expense);
  return expense;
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
  return expense;
}

function deleteExpense(db, id, uploadsDir) {
  ensureExpenseCollections(db);
  const index = (db.shopExpenses || []).findIndex((e) => e.id === id);
  if (index === -1) throw httpError(404, "Expense not found.");
  const [removed] = db.shopExpenses.splice(index, 1);
  removeReceiptFile(uploadsDir, removed.receiptUrl);
  return removed;
}

/** Build fast lookup maps for fallback unit cost when an older sale/order line lacks cost. */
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

/** ISO week bucket key (Monday of the week, YYYY-MM-DD). */
function weekStartYmd(ymd) {
  const date = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return ymd;
  const day = date.getUTCDay(); // 0 = Sun ... 6 = Sat
  const diff = (day + 6) % 7; // days since Monday
  date.setUTCDate(date.getUTCDate() - diff);
  return date.toISOString().slice(0, 10);
}

function monthKey(ymd) {
  return String(ymd || "").slice(0, 7); // YYYY-MM
}

function bucketFor(ymd, granularity) {
  if (granularity === "monthly") return monthKey(ymd);
  if (granularity === "weekly") return weekStartYmd(ymd);
  return ymd;
}

function defaultRangeForPeriod(period) {
  const today = new Date();
  const end = todayYmd();
  if (period === "daily") {
    return { from: end, to: end, granularity: "daily" };
  }
  if (period === "weekly") {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { from: toYmd(start), to: end, granularity: "daily" };
  }
  if (period === "monthly") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: toYmd(start), to: end, granularity: "daily" };
  }
  // custom / default: last 30 days
  const start = new Date(today);
  start.setDate(start.getDate() - 29);
  return { from: toYmd(start), to: end, granularity: "daily" };
}

/**
 * Profit & Loss Report
 * Strict calculation logic:
 *   - Product purchase cost = sum(unitCost * qtySold) for sold products only.
 *   - Shop operating expenses are stored separately and matched by expenseDate.
 *   - Product purchase cost is NEVER counted again as an operating expense.
 *   - Gross Profit = Total Sales - Sold Products Cost
 *   - Net Profit   = Gross Profit - Total Operating Expenses
 */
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
      : period === "monthly"
        ? "daily"
        : period === "weekly"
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
      // Use product subtotal (or total if subtotal absent) so shipping pass-through doesn't distort product margin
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
  const netProfit = round2(grossProfit - totalOperatingExpenses);
  const grossMarginPct = totalSales > 0 ? round2((grossProfit / totalSales) * 100) : 0;
  const netMarginPct = totalSales > 0 ? round2((netProfit / totalSales) * 100) : 0;

  const timeline = [...timelineMap.values()]
    .map((row) => {
      const gp = round2(row.sales - row.productCost);
      const np = round2(gp - row.operatingExpenses);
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

  return {
    period,
    groupBy,
    channel,
    from,
    to,
    summary: {
      totalSales,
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
    expensesByCategory,
    expensesByPaymentMethod,
    timeline,
    expenses,
  };
}

module.exports = {
  DEFAULT_EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  ensureExpenseCollections,
  listCategories,
  addCategory,
  deleteCategory,
  listExpenses,
  createExpense,
  updateExpense,
  deleteExpense,
  buildProfitLossReport,
};
