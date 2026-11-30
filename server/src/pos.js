const crypto = require("crypto");
const { createItem, ensureCollections, findByBarcode, findById, httpError } = require("./inventory");
const { commitOfferOnSale, resolveSaleDiscount } = require("./offers");

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const EVENT_TTL_MS = 24 * 60 * 60 * 1000;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MODES = ["dual", "solo"];
const PAYMENT_METHODS = ["cash", "card", "mobile", "other"];
const MAX_SYNC_BATCH = 200;

function nowIso() {
  return new Date().toISOString();
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomBytes(4).toString("hex")}`;
}

function randomCode() {
  const bytes = crypto.randomBytes(6);
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function cleanMode(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const mode = String(value).toLowerCase();
  if (!MODES.includes(mode)) throw httpError(400, "Mode must be dual or solo.");
  return mode;
}

function expireSessions(db) {
  const now = Date.now();
  db.posSessions.forEach((session) => {
    if (session.status === "open" && new Date(session.expiresAt).getTime() <= now) {
      session.status = "closed";
      session.closedAt = nowIso();
      session.closeReason = "expired";
    }
  });
}

function pruneEvents(db) {
  const cutoff = Date.now() - EVENT_TTL_MS;
  db.posScanEvents = db.posScanEvents.filter((event) => new Date(event.createdAt).getTime() > cutoff);
}

function lineFromItem(item, qty) {
  return {
    itemId: item.id,
    sku: item.sku,
    barcode: item.barcode,
    name: item.name,
    color: item.color,
    size: item.size,
    image: item.image || "",
    price: item.price,
    cost: item.cost,
    qty,
    lineTotal: round2(item.price * qty),
  };
}

// Turns client cart/item rows ({ itemId | barcode, qty }) into trusted cart lines using live inventory.
function normalizeCart(db, rows) {
  if (!Array.isArray(rows)) throw httpError(400, "Cart must be a list of items.");
  if (rows.length > 100) throw httpError(400, "Cart is too large.");
  const merged = new Map();
  rows.forEach((row) => {
    if (!row || typeof row !== "object") throw httpError(400, "Each cart row needs an item and quantity.");
    const qty = Number(row.qty === undefined ? 1 : row.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) throw httpError(400, "Quantity must be a whole number from 1 to 999.");
    const item = (row.itemId && findById(db, row.itemId)) || (row.barcode && findByBarcode(db, row.barcode));
    if (!item) throw httpError(404, `Item not found: ${row.barcode || row.itemId || "unknown"}.`);
    merged.set(item.id, (merged.get(item.id) || 0) + qty);
  });
  return Array.from(merged, ([itemId, qty]) => lineFromItem(findById(db, itemId), qty));
}

function createSession(db, input = {}, user) {
  ensureCollections(db);
  expireSessions(db);
  let code;
  do {
    code = randomCode();
  } while (db.posSessions.some((session) => session.status === "open" && session.code === code));
  const now = Date.now();
  const session = {
    id: randomId("ps"),
    code,
    mode: cleanMode(input.mode, "dual"),
    cart: [],
    status: "open",
    createdBy: user ? user.id : null,
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
    closedAt: null,
  };
  if (input.cart !== undefined) session.cart = normalizeCart(db, input.cart);
  db.posSessions.unshift(session);
  if (db.posSessions.length > 300) db.posSessions = db.posSessions.slice(0, 300);
  return session;
}

function findSessionById(db, id) {
  expireSessions(db);
  return db.posSessions.find((session) => session.id === id) || null;
}

function findOpenSessionByCode(db, code) {
  expireSessions(db);
  const wanted = String(code || "").trim().toUpperCase();
  return db.posSessions.find((session) => session.status === "open" && session.code === wanted) || null;
}

function listOpenSessions(db) {
  expireSessions(db);
  return db.posSessions
    .filter((session) => session.status === "open")
    .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime())
    .map((session) => ({
      id: session.id,
      code: session.code,
      mode: session.mode,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      expiresAt: session.expiresAt,
      cartCount: Array.isArray(session.cart) ? session.cart.length : 0,
    }));
}

/** Lookup only — used by USB scanner station and clients before adding to cart. */
function lookupBarcode(db, barcode) {
  const code = String(barcode || "").trim();
  if (!code) throw httpError(400, "Scan a barcode first.");
  const item = findByBarcode(db, code);
  return {
    barcode: code,
    found: Boolean(item),
    item: item ? { ...item } : null,
    message: item ? `${item.name} is in inventory.` : `Barcode ${code} is not in the database.`,
  };
}

function requireOpenSession(db, id) {
  const session = findSessionById(db, id);
  if (!session) throw httpError(404, "Session not found.");
  if (session.status !== "open") throw httpError(409, "This session is closed.");
  return session;
}

function updateSession(db, id, patch = {}) {
  const session = requireOpenSession(db, id);
  if (patch.mode !== undefined) session.mode = cleanMode(patch.mode, session.mode);
  if (patch.cart !== undefined) session.cart = normalizeCart(db, patch.cart);
  session.updatedAt = nowIso();
  return session;
}

function closeSession(db, id, reason) {
  const session = findSessionById(db, id);
  if (!session) throw httpError(404, "Session not found.");
  if (session.status === "open") {
    session.status = "closed";
    session.closedAt = nowIso();
    session.closeReason = reason || "closed";
    session.updatedAt = session.closedAt;
  }
  return session;
}

// Records a scan from the handheld so the register can pull it. Unknown barcodes are recorded too.
function pushScanEvent(db, sessionId, barcode) {
  ensureCollections(db);
  const session = requireOpenSession(db, sessionId);
  const code = String(barcode || "").trim();
  if (!code) throw httpError(400, "Scan a barcode first.");
  pruneEvents(db);
  const item = findByBarcode(db, code);
  const seq = db.posScanEvents.reduce((max, event) => Math.max(max, event.seq || 0), 0) + 1;
  const event = {
    id: randomId("pe"),
    seq,
    sessionId: session.id,
    type: "scan",
    barcode: code,
    found: Boolean(item),
    itemId: item ? item.id : null,
    item: item ? { ...item } : null,
    createdAt: nowIso(),
  };
  db.posScanEvents.push(event);
  session.updatedAt = event.createdAt;
  return event;
}

// `since` is either a numeric event seq or an ISO timestamp.
function pullEvents(db, sessionId, since) {
  ensureCollections(db);
  const session = findSessionById(db, sessionId);
  if (!session) throw httpError(404, "Session not found.");
  let events = db.posScanEvents.filter((event) => event.sessionId === session.id);
  const raw = String(since === undefined ? "" : since).trim();
  if (raw) {
    if (/^\d+$/.test(raw)) {
      events = events.filter((event) => event.seq > Number(raw));
    } else {
      const time = Date.parse(raw);
      if (Number.isNaN(time)) throw httpError(400, "since must be an event number or ISO date.");
      events = events.filter((event) => new Date(event.createdAt).getTime() > time);
    }
  }
  events.sort((a, b) => a.seq - b.seq);
  const cursor = events.length ? events[events.length - 1].seq : raw && /^\d+$/.test(raw) ? Number(raw) : 0;
  return { events, cursor, status: session.status, serverTime: nowIso() };
}

function nextReceiptNo(db) {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const today = db.posSales.filter((sale) => String(sale.receiptNo || "").includes(stamp)).length;
  return `POS-${stamp}-${String(today + 1).padStart(4, "0")}`;
}

function pricing(lines, discountInput) {
  const subtotal = round2(lines.reduce((sum, line) => sum + line.lineTotal, 0));
  const discount = discountInput === undefined || discountInput === "" ? 0 : Number(discountInput);
  if (!Number.isFinite(discount) || discount < 0 || discount > subtotal) throw httpError(400, "Discount must be between zero and the subtotal.");
  return { subtotal, discount: round2(discount), total: round2(subtotal - discount) };
}

function paymentMethod(value) {
  const method = String(value || "cash").toLowerCase();
  if (!PAYMENT_METHODS.includes(method)) throw httpError(400, "Unknown payment method.");
  return method;
}

function applyStock(db, lines, now, clamp) {
  lines.forEach((line) => {
    const item = findById(db, line.itemId);
    if (!item) return;
    item.stock = clamp ? Math.max(0, item.stock - line.qty) : item.stock - line.qty;
    item.updatedAt = now;
    item.version += 1;
  });
}

function stockProblems(db, lines) {
  const need = new Map();
  lines.forEach((line) => need.set(line.itemId, (need.get(line.itemId) || 0) + line.qty));
  const problems = [];
  need.forEach((qty, itemId) => {
    const item = findById(db, itemId);
    if (!item) problems.push({ itemId, reason: "item_not_found" });
    else if (item.stock < qty) {
      problems.push({ itemId, name: item.name, reason: "insufficient_stock", requested: qty, available: item.stock });
    }
  });
  return problems;
}

function validateNewSaleRow(row) {
  const name = String(row.name || "").trim().slice(0, 120);
  if (name.length < 2) throw httpError(400, "Enter a name for the new item.");
  const price = Number(row.price);
  if (!Number.isFinite(price) || price <= 0) throw httpError(400, `Enter a valid price for ${name}.`);
  const qty = Number(row.qty === undefined ? 1 : row.qty);
  if (!Number.isInteger(qty) || qty < 1 || qty > 999) {
    throw httpError(400, "Quantity must be a whole number from 1 to 999.");
  }
  const rawStock = row.initialStock !== undefined && row.initialStock !== "" ? Number(row.initialStock) : qty;
  const initialStock = Number.isFinite(rawStock) && rawStock >= qty ? Math.min(9999, Math.round(rawStock)) : qty;
  return {
    name,
    price: Math.round(price),
    qty,
    initialStock,
    size: String(row.size || "").trim().slice(0, 20),
    color: String(row.color || "").trim().slice(0, 40),
    category: String(row.category || "Shirt").trim().slice(0, 60) || "Shirt",
    audience: String(row.audience || "Unisex").trim().slice(0, 20) || "Unisex",
    barcode: String(row.barcode || "").trim().slice(0, 40),
    listed: row.listed === true,
  };
}

// Sells from a session cart (input.sessionId) or from input.items. Decrements stock and closes the session.
// Items flagged { isNew: true, name, price, qty, ... } are created in inventory right as the sale completes.
function finalizeSale(db, input = {}, user) {
  ensureCollections(db);
  const clientId = input.clientId ? String(input.clientId).slice(0, 64) : null;
  if (clientId) {
    if (isSaleTombstoned(db, { clientId })) {
      throw httpError(409, "This sale was deleted and cannot be recreated.");
    }
    const existing = db.posSales.find((sale) => sale.clientId === clientId);
    if (existing) return { sale: existing, duplicate: true };
  }

  let session = null;
  let existingLines = [];
  const pendingNewRows = [];
  if (Array.isArray(input.items) && input.items.length) {
    const existingInputs = [];
    input.items.forEach((row) => {
      if (row && row.isNew) pendingNewRows.push(validateNewSaleRow(row));
      else existingInputs.push(row);
    });
    if (input.sessionId) session = requireOpenSession(db, input.sessionId);
    if (existingInputs.length) existingLines = normalizeCart(db, existingInputs);
  } else if (input.sessionId) {
    session = requireOpenSession(db, input.sessionId);
    existingLines = session.cart.map((line) => {
      const item = findById(db, line.itemId);
      if (!item) throw httpError(409, `${line.name} is no longer in inventory.`);
      return lineFromItem(item, line.qty);
    });
  } else {
    existingLines = normalizeCart(db, input.items);
  }
  if (!existingLines.length && !pendingNewRows.length) {
    throw httpError(400, "Add at least one item to the sale.");
  }

  // Validate stock on existing inventory items BEFORE creating any new inventory items.
  const problems = stockProblems(db, existingLines);
  if (problems.length) throw httpError(409, "Not enough stock for this sale.", { problems });

  // Create new items in inventory now that the sale is guaranteed to succeed.
  const createdItems = [];
  const newLines = pendingNewRows.map((entry) => {
    const item = createItem(db, {
      name: entry.name,
      price: entry.price,
      stock: entry.initialStock,
      size: entry.size,
      color: entry.color,
      category: entry.category,
      audience: entry.audience,
      barcode: entry.barcode || undefined,
      listed: entry.listed,
      notes: "Added via POS sale.",
    });
    createdItems.push(item);
    return lineFromItem(item, entry.qty);
  });

  const lines = [...existingLines, ...newLines];

  const customerPhone = normalizeCustomerPhone(input.customerPhone);
  const customerName = String(input.customerName || "").trim().slice(0, 80);
  const subtotalBefore = round2(lines.reduce((sum, line) => sum + line.lineTotal, 0));
  const resolved = resolveSaleDiscount(db, {
    phone: customerPhone,
    subtotal: subtotalBefore,
    discountInput: input.discount,
    discountPercent: input.discountPercent,
  });
  const totals = pricing(lines, resolved.discount);
  const now = nowIso();
  applyStock(db, lines, now, false);
  const sale = {
    id: randomId("sale"),
    receiptNo: nextReceiptNo(db),
    clientId,
    sessionId: session ? session.id : null,
    items: lines,
    createdInventoryCount: createdItems.length,
    ...totals,
    paymentMethod: paymentMethod(input.paymentMethod),
    note: String(input.note || "").trim().slice(0, 300),
    customerPhone,
    customerName,
    discountPercent: resolved.discountPercent == null ? null : Number(resolved.discountPercent),
    discountSource: resolved.discountSource,
    cashierId: user ? user.id : null,
    source: "online",
    createdAt: now,
    syncedAt: now,
  };
  commitOfferOnSale(db, sale);
  db.posSales.unshift(sale);
  if (session) closeSession(db, session.id, "sold");
  return { sale, duplicate: false, createdItems };
}

function normalizeCustomerPhone(raw) {
  const digits = String(raw || "").replace(/[^\d+]/g, "").trim();
  if (!digits) return "";
  let phone = digits;
  if (phone.startsWith("+880")) phone = `0${phone.slice(4)}`;
  else if (phone.startsWith("880")) phone = `0${phone.slice(3)}`;
  phone = phone.replace(/\D/g, "");
  if (/^01\d{9}$/.test(phone)) return phone;
  if (/^1\d{9}$/.test(phone)) return `0${phone}`;
  // Keep a trimmed raw value if it is not BD-shaped yet — UI can still show it.
  return String(raw || "").trim().slice(0, 20);
}

function findSaleById(db, id) {
  ensureCollections(db);
  return db.posSales.find((sale) => sale.id === id) || null;
}

function isSaleTombstoned(db, { id, clientId } = {}) {
  ensureCollections(db);
  return (db.posSalesDeleted || []).some(
    (entry) => (id && entry.id === id) || (clientId && entry.clientId && entry.clientId === clientId)
  );
}

function deleteSale(db, id, options = {}) {
  ensureCollections(db);
  const index = db.posSales.findIndex((sale) => sale.id === id);
  if (index < 0) throw httpError(404, "Sale not found.");
  const [sale] = db.posSales.splice(index, 1);
  const now = nowIso();
  const restoreStock = options.restoreStock !== false;
  if (restoreStock) {
    (sale.items || []).forEach((line) => {
      const item = findById(db, line.itemId);
      if (!item) return;
      item.stock = Number(item.stock || 0) + Number(line.qty || 0);
      item.updatedAt = now;
      item.version = Number(item.version || 1) + 1;
    });
  }
  db.posSalesDeleted = db.posSalesDeleted || [];
  db.posSalesDeleted = db.posSalesDeleted.filter(
    (entry) => entry.id !== sale.id && !(sale.clientId && entry.clientId === sale.clientId)
  );
  db.posSalesDeleted.unshift({
    id: sale.id,
    clientId: sale.clientId || null,
    receiptNo: sale.receiptNo || null,
    deletedAt: now,
  });
  // Keep tombstones bounded.
  if (db.posSalesDeleted.length > 2000) db.posSalesDeleted.length = 2000;
  return { sale };
}

function listSales(db, options = {}) {
  ensureCollections(db);
  let sales = db.posSales.slice();
  if (options.since) {
    const time = Date.parse(options.since);
    if (Number.isNaN(time)) throw httpError(400, "since must be an ISO date.");
    sales = sales.filter((sale) => new Date(sale.createdAt).getTime() > time);
  }
  if (options.from) {
    const fromTime = Date.parse(`${String(options.from).slice(0, 10)}T00:00:00.000Z`);
    if (!Number.isNaN(fromTime)) {
      sales = sales.filter((sale) => {
        const t = Date.parse(sale.createdAt);
        return !Number.isNaN(t) && t >= fromTime;
      });
    }
  }
  if (options.to) {
    const toTime = Date.parse(`${String(options.to).slice(0, 10)}T23:59:59.999Z`);
    if (!Number.isNaN(toTime)) {
      sales = sales.filter((sale) => {
        const t = Date.parse(sale.createdAt);
        return !Number.isNaN(t) && t <= toTime;
      });
    }
  }
  if (options.paymentMethod && options.paymentMethod !== "all") {
    const pm = String(options.paymentMethod).toLowerCase();
    sales = sales.filter((sale) => String(sale.paymentMethod || "").toLowerCase() === pm);
  }
  if (options.source && options.source !== "all") {
    const src = String(options.source).toLowerCase();
    sales = sales.filter((sale) => (sale.source || "online").toLowerCase() === src);
  }
  if (options.sessionId) sales = sales.filter((sale) => sale.sessionId === options.sessionId);

  // Always sort most recent sale first
  sales.sort((a, b) => {
    const ta = Date.parse(a.createdAt) || 0;
    const tb = Date.parse(b.createdAt) || 0;
    if (tb !== ta) return tb - ta;
    return String(b.id || "").localeCompare(String(a.id || ""));
  });

  const limit = Math.min(1000, Math.max(1, Number(options.limit) || 200));
  return sales.slice(0, limit);
}

// Applies offline sales. Each sale is all-or-nothing; sales that clash with live inventory are returned
// as conflicts and left unapplied unless `force` is set (then stock is clamped at zero).
function syncSales(db, sales, user, options = {}) {
  ensureCollections(db);
  if (!Array.isArray(sales)) throw httpError(400, "sales must be a list.");
  if (sales.length > MAX_SYNC_BATCH) throw httpError(400, `Send at most ${MAX_SYNC_BATCH} sales at a time.`);
  const accepted = [];
  const conflicts = [];

  sales.forEach((incoming) => {
    const clientId = incoming && incoming.clientId ? String(incoming.clientId).slice(0, 64) : "";
    if (!clientId) {
      conflicts.push({ clientId: null, reason: "missing_client_id", details: [] });
      return;
    }
    if (isSaleTombstoned(db, { clientId })) {
      accepted.push({ clientId, saleId: null, receiptNo: null, duplicate: true, deleted: true, warnings: [] });
      return;
    }
    const existing = db.posSales.find((sale) => sale.clientId === clientId);
    if (existing) {
      accepted.push({ clientId, saleId: existing.id, receiptNo: existing.receiptNo, duplicate: true, warnings: [] });
      return;
    }

    const details = [];
    const warnings = [];
    const lines = [];
    const rows = Array.isArray(incoming.items) ? incoming.items : [];
    if (!rows.length) details.push({ reason: "empty_sale" });
    rows.forEach((row) => {
      const qty = Number(row && row.qty);
      const item = row && ((row.itemId && findById(db, row.itemId)) || (row.barcode && findByBarcode(db, row.barcode)));
      if (!Number.isInteger(qty) || qty < 1 || qty > 999) {
        details.push({ itemId: row && row.itemId, reason: "invalid_quantity" });
        return;
      }
      if (!item) {
        const deleted = db.inventoryDeleted.some((entry) => entry.id === (row && row.itemId));
        details.push({ itemId: row.itemId, barcode: row.barcode, reason: deleted ? "item_deleted" : "item_not_found" });
        return;
      }
      const soldPrice = row.price === undefined ? item.price : Number(row.price);
      if (!Number.isFinite(soldPrice) || soldPrice < 0) {
        details.push({ itemId: item.id, reason: "invalid_price" });
        return;
      }
      if (soldPrice !== item.price) {
        warnings.push({ itemId: item.id, reason: "price_changed", soldPrice, currentPrice: item.price });
      }
      const line = lineFromItem(item, qty);
      line.price = round2(soldPrice);
      line.lineTotal = round2(soldPrice * qty);
      lines.push(line);
    });

    if (!details.length) {
      stockProblems(db, lines).forEach((problem) => details.push(problem));
    }
    const blocking = details.filter((detail) => !(options.force && detail.reason === "insufficient_stock"));
    if (blocking.length) {
      conflicts.push({
        clientId,
        reason: blocking[0].reason,
        details,
        items: details.map((detail) => findById(db, detail.itemId)).filter(Boolean),
      });
      return;
    }

    const customerPhone = normalizeCustomerPhone(incoming.customerPhone);
    const subtotalBefore = round2(lines.reduce((sum, line) => sum + line.lineTotal, 0));
    const resolved = resolveSaleDiscount(db, {
      phone: customerPhone,
      subtotal: subtotalBefore,
      discountInput: incoming.discount,
      discountPercent: incoming.discountPercent,
    });
    let totals;
    try {
      totals = pricing(lines, resolved.discount);
    } catch (error) {
      conflicts.push({ clientId, reason: "invalid_discount", details: [{ reason: "invalid_discount" }] });
      return;
    }
    let method;
    try {
      method = paymentMethod(incoming.paymentMethod);
    } catch (error) {
      method = "other";
      warnings.push({ reason: "payment_method_unknown" });
    }

    const now = nowIso();
    const soldAt = Date.parse(incoming.createdAt);
    applyStock(db, lines, now, true);
    const sale = {
      id: randomId("sale"),
      receiptNo: nextReceiptNo(db),
      clientId,
      sessionId: incoming.sessionId ? String(incoming.sessionId).slice(0, 64) : null,
      items: lines,
      ...totals,
      paymentMethod: method,
      note: String(incoming.note || "").trim().slice(0, 300),
      customerPhone,
      customerName: String(incoming.customerName || "").trim().slice(0, 80),
      discountPercent: resolved.discountPercent == null ? null : Number(resolved.discountPercent),
      discountSource: resolved.discountSource,
      cashierId: user ? user.id : null,
      source: "offline",
      createdAt: Number.isNaN(soldAt) || soldAt > Date.now() ? now : new Date(soldAt).toISOString(),
      syncedAt: now,
    };
    commitOfferOnSale(db, sale);
    if (details.length) sale.forced = details;
    db.posSales.unshift(sale);
    accepted.push({ clientId, saleId: sale.id, receiptNo: sale.receiptNo, duplicate: false, warnings });
  });

  return { accepted, conflicts };
}

// Items changed after `since`, plus ids deleted since then, for offline catalog refresh.
function catalogSince(db, since) {
  ensureCollections(db);
  let time = 0;
  if (since) {
    time = Date.parse(since);
    if (Number.isNaN(time)) throw httpError(400, "since must be an ISO date.");
  }
  const items = db.inventoryItems.filter((item) => new Date(item.updatedAt).getTime() > time);
  const deleted = db.inventoryDeleted.filter((entry) => new Date(entry.deletedAt).getTime() > time);
  return { items, deleted, serverTime: nowIso() };
}

module.exports = {
  MODES,
  createSession,
  findSessionById,
  findOpenSessionByCode,
  listOpenSessions,
  lookupBarcode,
  updateSession,
  closeSession,
  pushScanEvent,
  pullEvents,
  finalizeSale,
  findSaleById,
  deleteSale,
  listSales,
  syncSales,
  catalogSince,
  normalizeCustomerPhone,
};
