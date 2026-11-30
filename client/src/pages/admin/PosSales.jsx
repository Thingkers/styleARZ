import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { useAuth } from "../../context/AuthContext";
import { isSuperAdmin } from "../../roles";
import { money, prettyDateTime } from "../../format";
import { Empty, Loading } from "../../components/ui";
import InvoicePanel from "../../pos/InvoicePanel";
import { variantText } from "./inventoryUtils";

const LIMIT = 500;
const METHODS = ["all", "cash", "card", "mobile", "other"];

function toYmd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function saleLocalYmd(iso) {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return toYmd(dt);
}

function rangeForDatePreset(preset) {
  const now = new Date();
  const today = toYmd(now);
  if (preset === "today") return { from: today, to: today };
  if (preset === "yesterday") {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    const ymd = toYmd(y);
    return { from: ymd, to: ymd };
  }
  if (preset === "last7") {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { from: toYmd(start), to: today };
  }
  if (preset === "month") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: toYmd(start), to: today };
  }
  if (preset === "last30") {
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    return { from: toYmd(start), to: today };
  }
  return { from: "", to: "" };
}

function unitCount(sale) {
  return (sale.items || []).reduce((sum, line) => sum + (Number(line.qty) || 0), 0);
}

export default function PosSales() {
  const { user } = useAuth();
  const owner = isSuperAdmin(user);
  const [sales, setSales] = useState(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [invoiceSale, setInvoiceSale] = useState(null);
  const [deletingId, setDeletingId] = useState("");

  // Filters
  const [datePreset, setDatePreset] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [method, setMethod] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [discountFilter, setDiscountFilter] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [query, setQuery] = useState("");

  const load = useCallback(() => {
    setRefreshing(true);
    api(`/api/pos/sales?limit=${LIMIT}`)
      .then((data) => {
        setSales(data.sales || []);
        setError("");
      })
      .catch((err) => setError(err.message))
      .finally(() => setRefreshing(false));
  }, []);

  async function deleteSale(sale) {
    const label = sale.receiptNo || sale.id;
    const ok = window.confirm(
      `Delete sale ${label}?\n\nStock for its items will be restored. This cannot be undone from the list (offline devices will not recreate it).`
    );
    if (!ok) return;
    setDeletingId(sale.id);
    setError("");
    try {
      await api(`/api/pos/sales/${encodeURIComponent(sale.id)}`, { method: "DELETE" });
      setSales((current) => (current || []).filter((row) => row.id !== sale.id));
      if (invoiceSale?.id === sale.id) setInvoiceSale(null);
    } catch (err) {
      setError(err.message || "Could not delete sale.");
    } finally {
      setDeletingId("");
    }
  }

  useEffect(() => {
    load();
  }, [load]);

  function applyDatePreset(preset) {
    setDatePreset(preset);
    const next = rangeForDatePreset(preset);
    setFromDate(next.from);
    setToDate(next.to);
  }

  function clearAllFilters() {
    setDatePreset("all");
    setFromDate("");
    setToDate("");
    setMethod("all");
    setSourceFilter("all");
    setDiscountFilter("all");
    setSortBy("newest");
    setQuery("");
  }

  const hasActiveFilters = Boolean(
    fromDate || toDate || method !== "all" || sourceFilter !== "all" || discountFilter !== "all" || query.trim()
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = (sales || []).filter((sale) => {
      if (method !== "all" && String(sale.paymentMethod || "").toLowerCase() !== method) return false;

      if (sourceFilter === "offline" && sale.source !== "offline") return false;
      if (sourceFilter === "online" && sale.source === "offline") return false;

      if (discountFilter === "discounted" && !(Number(sale.discount) > 0)) return false;
      if (discountFilter === "none" && Number(sale.discount) > 0) return false;

      if (fromDate || toDate) {
        const ymd = saleLocalYmd(sale.createdAt);
        if (!ymd) return false;
        if (fromDate && ymd < fromDate) return false;
        if (toDate && ymd > toDate) return false;
      }

      if (q) {
        const hay = [
          sale.receiptNo,
          sale.id,
          sale.customerPhone,
          sale.note,
          sale.paymentMethod,
          ...(sale.items || []).map((l) => `${l.name || ""} ${l.sku || ""} ${l.barcode || ""}`),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return filtered.sort((a, b) => {
      const ta = Date.parse(a.createdAt) || 0;
      const tb = Date.parse(b.createdAt) || 0;
      if (sortBy === "oldest") return ta - tb;
      if (sortBy === "highest") return (Number(b.total) || 0) - (Number(a.total) || 0);
      if (sortBy === "lowest") return (Number(a.total) || 0) - (Number(b.total) || 0);
      return tb - ta; // newest first (default)
    });
  }, [sales, method, sourceFilter, discountFilter, fromDate, toDate, query, sortBy]);

  if (!sales) return error ? <p className="error">{error}</p> : <Loading />;

  const today = toYmd(new Date());
  const revenue = shown.reduce((sum, sale) => sum + (Number(sale.total) || 0), 0);
  const todayRevenue = (sales || [])
    .filter((sale) => saleLocalYmd(sale.createdAt) === today)
    .reduce((sum, sale) => sum + (Number(sale.total) || 0), 0);
  const units = shown.reduce((sum, sale) => sum + unitCount(sale), 0);

  return (
    <div>
      {invoiceSale ? (
        <InvoicePanel sale={invoiceSale} onClose={() => setInvoiceSale(null)} compact asModal />
      ) : null}

      <div className="stat-grid">
        <article>
          <p className="kicker">Sales</p>
          <strong>{shown.length}</strong>
        </article>
        <article>
          <p className="kicker">Revenue</p>
          <strong>{money(revenue)}</strong>
        </article>
        <article>
          <p className="kicker">Today</p>
          <strong>{money(todayRevenue)}</strong>
        </article>
        <article>
          <p className="kicker">Items sold</p>
          <strong>{units}</strong>
        </article>
      </div>

      {/* Date Presets + Date Range + Search & Sort Filters */}
      <section className="fin-toolbar pos-sales-filters">
        <div className="fin-presets" role="group" aria-label="Date presets">
          {[
            ["all", "All dates"],
            ["today", "Today"],
            ["yesterday", "Yesterday"],
            ["last7", "Last 7 days"],
            ["month", "This month"],
            ["last30", "Last 30 days"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`chip${datePreset === id ? " is-active" : ""}`}
              onClick={() => applyDatePreset(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="pos-sales-filter-grid">
          <label>
            <span>From date</span>
            <input
              type="date"
              value={fromDate}
              onChange={(event) => {
                setDatePreset("custom");
                setFromDate(event.target.value);
              }}
            />
          </label>
          <label>
            <span>To date</span>
            <input
              type="date"
              value={toDate}
              onChange={(event) => {
                setDatePreset("custom");
                setToDate(event.target.value);
              }}
            />
          </label>
          <label>
            <span>Source</span>
            <select value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)}>
              <option value="all">All sources</option>
              <option value="online">Live counter</option>
              <option value="offline">Offline synced</option>
            </select>
          </label>
          <label>
            <span>Discount</span>
            <select value={discountFilter} onChange={(event) => setDiscountFilter(event.target.value)}>
              <option value="all">All sales</option>
              <option value="discounted">With discount</option>
              <option value="none">No discount</option>
            </select>
          </label>
          <label>
            <span>Sort by</span>
            <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
              <option value="newest">Most recent first</option>
              <option value="oldest">Oldest first</option>
              <option value="highest">Highest amount</option>
              <option value="lowest">Lowest amount</option>
            </select>
          </label>
          <label className="pos-sales-search">
            <span>Search</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Receipt #, phone, product, note…"
            />
          </label>
        </div>
      </section>

      <div className="inv-toolbar">
        <div className="pills" role="group" aria-label="Payment method">
          {METHODS.map((entry) => (
            <button
              key={entry}
              type="button"
              className={method === entry ? "on" : ""}
              aria-pressed={method === entry}
              onClick={() => setMethod(entry)}
            >
              {entry === "all" ? "All payments" : entry[0].toUpperCase() + entry.slice(1)}
            </button>
          ))}
        </div>
        {hasActiveFilters && (
          <button type="button" className="btn line" onClick={clearAllFilters}>
            Clear filters
          </button>
        )}
        <button type="button" className="btn line" onClick={load} disabled={refreshing}>
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
        <Link className="btn solid" to="/pos">
          Open POS
        </Link>
      </div>

      {error && <p className="error">{error}</p>}
      {sales.length >= LIMIT && <p className="muted">Showing the latest {LIMIT} sales.</p>}

      {shown.length === 0 ? (
        <Empty
          title={sales.length ? "No POS sales match your filters" : "No POS sales yet"}
          text={
            sales.length
              ? "Try widening the date range or clearing filters."
              : "Sales rung up at the shop counter appear here, including ones synced after working offline."
          }
        />
      ) : (
        <ul className="sales-list">
          {shown.map((sale) => {
            const count = unitCount(sale);
            return (
              <li key={sale.id}>
                <details>
                  <summary>
                    <span className="sales-ref">
                      <strong>{sale.receiptNo || sale.id}</strong>
                      <small className="muted">{sale.id}</small>
                    </span>
                    <span className="sales-when">{prettyDateTime(sale.createdAt)}</span>
                    <span className="sales-count">
                      {count} {count === 1 ? "item" : "items"}
                    </span>
                    <span className="sales-method">{sale.paymentMethod}</span>
                    <strong className="sales-total">{money(sale.total)}</strong>
                  </summary>
                  <div className="sales-detail">
                    <ul className="mini-lines">
                      {(sale.items || []).map((line, index) => {
                        const variant = variantText(line);
                        return (
                          <li key={`${line.itemId}-${index}`}>
                            <span>
                              {line.qty} × {line.name}
                              {variant && <em className="muted"> · {variant}</em>}
                            </span>
                            <span>{money(line.lineTotal)}</span>
                          </li>
                        );
                      })}
                    </ul>
                    {sale.discount > 0 && (
                      <p className="total-line">
                        <span>Discount</span>
                        <span>−{money(sale.discount)}</span>
                      </p>
                    )}
                    <p className="total-line total">
                      <span>Total</span>
                      <strong>{money(sale.total)}</strong>
                    </p>
                    {sale.source === "offline" && (
                      <p className="muted">Rung up offline · synced {prettyDateTime(sale.syncedAt)}</p>
                    )}
                    {sale.customerPhone && <p className="muted">Phone: {sale.customerPhone}</p>}
                    {sale.note && <p className="muted">Note: {sale.note}</p>}
                    <div className="sales-invoice-actions no-print">
                      <button type="button" className="btn solid" onClick={() => setInvoiceSale(sale)}>
                        Invoice · print / SMS
                      </button>
                      {owner && (
                        <button
                          type="button"
                          className="btn line"
                          disabled={deletingId === sale.id}
                          onClick={() => deleteSale(sale)}
                        >
                          {deletingId === sale.id ? "Deleting…" : "Delete sale"}
                        </button>
                      )}
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
