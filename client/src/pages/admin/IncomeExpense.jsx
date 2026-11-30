import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import { money } from "../../format";
import { Loading, Modal } from "../../components/ui";
import { printPnlReport } from "./printPnlReport";

const DEFAULT_METHODS = ["Cash", "Bank", "bKash", "Nagad", "Card", "Other"];

function todayYmd() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function rangeForPreset(preset) {
  const today = new Date();
  const end = todayYmd();
  const toYmd = (dt) => {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  };
  if (preset === "daily") {
    return { from: end, to: end, groupBy: "daily" };
  }
  if (preset === "weekly") {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { from: toYmd(start), to: end, groupBy: "daily" };
  }
  if (preset === "monthly") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: toYmd(start), to: end, groupBy: "daily" };
  }
  if (preset === "last30") {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return { from: toYmd(start), to: end, groupBy: "daily" };
  }
  if (preset === "year") {
    const start = new Date(today.getFullYear(), 0, 1);
    return { from: toYmd(start), to: end, groupBy: "monthly" };
  }
  return { from: end, to: end, groupBy: "daily" };
}

function emptyExpenseForm(defaultCategory = "Shop Rent") {
  return {
    title: "",
    category: defaultCategory,
    amount: "",
    expenseDate: todayYmd(),
    paymentMethod: "Cash",
    description: "",
    receiptDataUrl: "",
    receiptName: "",
    existingReceiptUrl: "",
    existingReceiptName: "",
    removeReceipt: false,
  };
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read receipt file."));
    reader.readAsDataURL(file);
  });
}

export default function IncomeExpense() {
  const initialRange = useMemo(() => rangeForPreset("monthly"), []);
  const [tab, setTab] = useState("pnl"); // "pnl" | "history" | "categories"

  // Shared P&L period & filters
  const [preset, setPreset] = useState("monthly");
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [groupBy, setGroupBy] = useState(initialRange.groupBy);
  const [channel, setChannel] = useState("all");

  // Expense History filters
  const [histFrom, setHistFrom] = useState(initialRange.from);
  const [histTo, setHistTo] = useState(initialRange.to);
  const [histCategory, setHistCategory] = useState("all");
  const [histMethod, setHistMethod] = useState("all");
  const [histQuery, setHistQuery] = useState("");

  // Data
  const [report, setReport] = useState(null);
  const [expensesData, setExpensesData] = useState({ expenses: [], totalAmount: 0, count: 0 });
  const [categories, setCategories] = useState([]);
  const [paymentMethods, setPaymentMethods] = useState(DEFAULT_METHODS);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Add / Edit Expense Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(() => emptyExpenseForm());
  const [addingInlineCat, setAddingInlineCat] = useState(false);
  const [inlineCatName, setInlineCatName] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");

  const loadPnl = useCallback(async () => {
    const qs = new URLSearchParams({
      period: preset === "daily" || preset === "weekly" || preset === "monthly" ? preset : "custom",
      from,
      to,
      groupBy,
      channel,
    });
    const data = await api(`/api/admin/finance/pnl?${qs.toString()}`);
    setReport(data);
  }, [preset, from, to, groupBy, channel]);

  const loadExpenses = useCallback(async () => {
    const qs = new URLSearchParams();
    if (histFrom) qs.set("from", histFrom);
    if (histTo) qs.set("to", histTo);
    if (histCategory && histCategory !== "all") qs.set("category", histCategory);
    if (histMethod && histMethod !== "all") qs.set("paymentMethod", histMethod);
    if (histQuery.trim()) qs.set("q", histQuery.trim());
    const data = await api(`/api/admin/expenses?${qs.toString()}`);
    setExpensesData({
      expenses: data.expenses || [],
      totalAmount: data.totalAmount || 0,
      count: data.count || 0,
    });
    if (Array.isArray(data.categories)) setCategories(data.categories);
    if (Array.isArray(data.paymentMethods) && data.paymentMethods.length) {
      setPaymentMethods(data.paymentMethods);
    }
  }, [histFrom, histTo, histCategory, histMethod, histQuery]);

  const refreshAll = useCallback(async () => {
    setError("");
    try {
      await Promise.all([loadPnl(), loadExpenses()]);
    } catch (err) {
      setError(err.message || "Could not load financial data.");
    } finally {
      setLoading(false);
    }
  }, [loadPnl, loadExpenses]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  function selectPreset(nextPreset) {
    setPreset(nextPreset);
    const next = rangeForPreset(nextPreset);
    setFrom(next.from);
    setTo(next.to);
    setGroupBy(next.groupBy);
    setHistFrom(next.from);
    setHistTo(next.to);
  }

  function openNewExpense() {
    setEditingId(null);
    setForm(emptyExpenseForm(categories[0]?.name || "Shop Rent"));
    setAddingInlineCat(false);
    setInlineCatName("");
    setError("");
    setModalOpen(true);
  }

  function openEditExpense(exp) {
    setEditingId(exp.id);
    setForm({
      title: exp.title || "",
      category: exp.category || "Other Expenses",
      amount: String(exp.amount ?? ""),
      expenseDate: exp.expenseDate || todayYmd(),
      paymentMethod: exp.paymentMethod || "Cash",
      description: exp.description || "",
      receiptDataUrl: "",
      receiptName: "",
      existingReceiptUrl: exp.receiptUrl || "",
      existingReceiptName: exp.receiptName || "",
      removeReceipt: false,
    });
    setAddingInlineCat(false);
    setInlineCatName("");
    setError("");
    setModalOpen(true);
  }

  async function handleReceiptFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("Receipt file must be under 5 MB.");
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setForm((current) => ({
        ...current,
        receiptDataUrl: dataUrl,
        receiptName: file.name,
        removeReceipt: false,
      }));
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  async function addCustomCategory(nameToAdd, selectInForm = false) {
    const clean = String(nameToAdd || "").trim();
    if (clean.length < 2) {
      setError("Enter a category name (at least 2 characters).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await api("/api/admin/expenses/categories", {
        method: "POST",
        body: { name: clean },
      });
      if (Array.isArray(data.categories)) setCategories(data.categories);
      if (selectInForm) {
        setForm((current) => ({ ...current, category: data.category || clean }));
        setAddingInlineCat(false);
        setInlineCatName("");
      } else {
        setNewCategoryName("");
      }
      setNotice(`Category "${data.category || clean}" ready.`);
    } catch (err) {
      setError(err.message || "Could not add category.");
    } finally {
      setBusy(false);
    }
  }

  async function removeCustomCategory(name) {
    if (!window.confirm(`Delete custom category "${name}"?`)) return;
    setBusy(true);
    setError("");
    try {
      const data = await api("/api/admin/expenses/categories", {
        method: "DELETE",
        body: { name },
      });
      if (Array.isArray(data.categories)) setCategories(data.categories);
      setNotice(`Deleted category "${name}".`);
    } catch (err) {
      setError(err.message || "Could not delete category.");
    } finally {
      setBusy(false);
    }
  }

  async function submitExpense(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        title: form.title.trim(),
        category: form.category,
        amount: Number(form.amount),
        expenseDate: form.expenseDate,
        paymentMethod: form.paymentMethod,
        description: form.description.trim(),
      };
      if (form.receiptDataUrl) {
        payload.receiptDataUrl = form.receiptDataUrl;
        payload.receiptName = form.receiptName;
      } else if (form.removeReceipt) {
        payload.removeReceipt = true;
      }

      if (editingId) {
        await api(`/api/admin/expenses/${encodeURIComponent(editingId)}`, {
          method: "PATCH",
          body: payload,
        });
        setNotice(`Updated expense "${payload.title}".`);
      } else {
        await api("/api/admin/expenses", {
          method: "POST",
          body: payload,
        });
        setNotice(`Recorded expense "${payload.title}" (${money(payload.amount)}).`);
      }
      setModalOpen(false);
      setEditingId(null);
      await refreshAll();
    } catch (err) {
      setError(err.message || "Could not save expense.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteExpense(exp) {
    if (!window.confirm(`Delete expense "${exp.title}" (${money(exp.amount)})?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/expenses/${encodeURIComponent(exp.id)}`, { method: "DELETE" });
      setNotice(`Deleted "${exp.title}".`);
      await refreshAll();
    } catch (err) {
      setError(err.message || "Could not delete expense.");
    } finally {
      setBusy(false);
    }
  }

  if (loading && !report) return <Loading />;

  const summary = report?.summary || {
    totalSales: 0,
    totalProductCost: 0,
    grossProfit: 0,
    grossMarginPct: 0,
    totalOperatingExpenses: 0,
    netProfit: 0,
    netMarginPct: 0,
    totalSaleCount: 0,
    totalUnitsSold: 0,
    expenseCount: 0,
  };
  const salesBreakdown = report?.salesBreakdown || { pos: {}, online: {} };
  const byCategory = report?.expensesByCategory || [];
  const byMethod = report?.expensesByPaymentMethod || [];
  const timeline = report?.timeline || [];

  return (
    <div className="fin-page">
      <div className="fin-head">
        <div>
          <h2>Income, Expenses &amp; Profit / Loss</h2>
          <p className="muted">
            Track shop operating expenses separately from sold product costs and view real net profit.
          </p>
        </div>
        <div className="fin-head-actions">
          <button
            type="button"
            className="btn line"
            disabled={!report}
            onClick={() => report && printPnlReport(report)}
          >
            Export PDF Report
          </button>
          <button type="button" className="btn solid" onClick={openNewExpense}>
            + Record Expense
          </button>
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      {/* Period & Date Range Filter Bar */}
      <section className="fin-toolbar">
        <div className="fin-presets" role="group" aria-label="Report period">
          {[
            ["daily", "Daily (Today)"],
            ["weekly", "Weekly (7d)"],
            ["monthly", "Monthly"],
            ["last30", "Last 30d"],
            ["year", "This Year"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`chip${preset === id ? " is-active" : ""}`}
              onClick={() => selectPreset(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="fin-dates">
          <label>
            <span>From</span>
            <input
              type="date"
              value={from}
              onChange={(event) => {
                setPreset("custom");
                setFrom(event.target.value);
              }}
            />
          </label>
          <label>
            <span>To</span>
            <input
              type="date"
              value={to}
              onChange={(event) => {
                setPreset("custom");
                setTo(event.target.value);
              }}
            />
          </label>
          <label>
            <span>Group by</span>
            <select value={groupBy} onChange={(event) => setGroupBy(event.target.value)}>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </label>
          <label>
            <span>Sales channel</span>
            <select value={channel} onChange={(event) => setChannel(event.target.value)}>
              <option value="all">All (POS + Online)</option>
              <option value="pos">POS Only</option>
              <option value="online">Online Only</option>
            </select>
          </label>
        </div>
      </section>

      {/* Step 4: Income & Expense Dashboard Summary Cards */}
      <div className="fin-kpi-grid">
        <article className="fin-kpi">
          <p className="kicker">Total Sales</p>
          <strong>{money(summary.totalSales)}</strong>
          <small>
            {summary.totalSaleCount} sales · {summary.totalUnitsSold} pcs sold
          </small>
        </article>
        <article className="fin-kpi">
          <p className="kicker">Total Product Cost</p>
          <strong>{money(summary.totalProductCost)}</strong>
          <small>Purchase cost × qty sold</small>
        </article>
        <article className="fin-kpi">
          <p className="kicker">Gross Profit</p>
          <strong>{money(summary.grossProfit)}</strong>
          <small>{summary.grossMarginPct}% gross margin</small>
        </article>
        <article className="fin-kpi is-expense">
          <p className="kicker">Total Operating Expenses</p>
          <strong>{money(summary.totalOperatingExpenses)}</strong>
          <small>{summary.expenseCount} expense record{summary.expenseCount === 1 ? "" : "s"}</small>
        </article>
        <article className={`fin-kpi is-net ${summary.netProfit < 0 ? "is-loss" : "is-profit"}`}>
          <p className="kicker">Net Profit</p>
          <strong>{money(summary.netProfit)}</strong>
          <small>{summary.netMarginPct}% net margin</small>
        </article>
      </div>

      {/* Section Tabs */}
      <nav className="fin-tabs" role="tablist" aria-label="Income and expense views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "pnl"}
          className={tab === "pnl" ? "is-active" : ""}
          onClick={() => setTab("pnl")}
        >
          Profit &amp; Loss Report
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "history"}
          className={tab === "history" ? "is-active" : ""}
          onClick={() => setTab("history")}
        >
          Expense History ({expensesData.count})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "categories"}
          className={tab === "categories" ? "is-active" : ""}
          onClick={() => setTab("categories")}
        >
          Expense Categories ({categories.length})
        </button>
      </nav>

      {/* TAB 1: PROFIT & LOSS REPORT */}
      {tab === "pnl" && (
        <div className="fin-pnl-layout">
          <section className="admin-panel fin-statement">
            <div className="section-head">
              <h3>Profit &amp; Loss Statement</h3>
              <span className="muted">
                {report?.from} → {report?.to}
              </span>
            </div>
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Line item</th>
                  <th className="num">Amount</th>
                  <th className="num">Detail</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>POS Sales</td>
                  <td className="num">{money(salesBreakdown.pos?.totalSales || 0)}</td>
                  <td className="num muted">
                    {salesBreakdown.pos?.count || 0} receipts · {salesBreakdown.pos?.unitsSold || 0} pcs
                  </td>
                </tr>
                <tr>
                  <td>Online Sales</td>
                  <td className="num">{money(salesBreakdown.online?.totalSales || 0)}</td>
                  <td className="num muted">
                    {salesBreakdown.online?.count || 0} orders · {salesBreakdown.online?.unitsSold || 0} pcs
                  </td>
                </tr>
                <tr className="fin-row-subtotal">
                  <td>Total Sales</td>
                  <td className="num">{money(summary.totalSales)}</td>
                  <td className="num muted">100%</td>
                </tr>
                <tr>
                  <td>Less: Sold Products Cost</td>
                  <td className="num">−{money(summary.totalProductCost)}</td>
                  <td className="num muted">{summary.totalUnitsSold} pcs cost</td>
                </tr>
                <tr className="fin-row-subtotal">
                  <td>Gross Profit</td>
                  <td className="num">{money(summary.grossProfit)}</td>
                  <td className="num muted">{summary.grossMarginPct}% margin</td>
                </tr>
                <tr className="fin-row-group">
                  <td colSpan={3}>Less: Shop Operating Expenses</td>
                </tr>
                {byCategory.length ? (
                  byCategory.map((item) => (
                    <tr key={item.category}>
                      <td className="fin-indent">{item.category}</td>
                      <td className="num">−{money(item.amount)}</td>
                      <td className="num muted">
                        {item.count} {item.count === 1 ? "entry" : "entries"} · {item.sharePct}%
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="fin-indent muted" colSpan={3}>
                      No operating expenses in this period.
                    </td>
                  </tr>
                )}
                <tr className="fin-row-subtotal">
                  <td>Total Operating Expenses</td>
                  <td className="num">−{money(summary.totalOperatingExpenses)}</td>
                  <td className="num muted">{summary.expenseCount} entries</td>
                </tr>
                <tr className={`fin-row-grand ${summary.netProfit < 0 ? "is-loss" : "is-profit"}`}>
                  <td>Net Profit</td>
                  <td className="num">{money(summary.netProfit)}</td>
                  <td className="num">{summary.netMarginPct}% net</td>
                </tr>
              </tbody>
            </table>
          </section>

          <aside className="fin-side-col">
            <section className="admin-panel">
              <h3>Expenses by Category</h3>
              {byCategory.length ? (
                <ul className="fin-bars">
                  {byCategory.map((item) => (
                    <li key={item.category}>
                      <div className="fin-bar-row">
                        <span>{item.category}</span>
                        <strong>{money(item.amount)}</strong>
                      </div>
                      <div className="fin-bar-track">
                        <div className="fin-bar-fill" style={{ width: `${Math.max(4, item.sharePct)}%` }} />
                      </div>
                      <small className="muted">
                        {item.sharePct}% · {item.count} {item.count === 1 ? "record" : "records"}
                      </small>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">No expenses recorded in this date range.</p>
              )}
            </section>

            <section className="admin-panel">
              <h3>Expenses by Payment Method</h3>
              {byMethod.length ? (
                <ul className="fin-pay-list">
                  {byMethod.map((entry) => (
                    <li key={entry.paymentMethod}>
                      <span>
                        {entry.paymentMethod} <small className="muted">({entry.count})</small>
                      </span>
                      <strong>{money(entry.amount)}</strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">No expense payments in this date range.</p>
              )}
            </section>
          </aside>

          <section className="admin-panel fin-span-2">
            <div className="section-head">
              <h3>Period Breakdown ({groupBy})</h3>
              <span className="muted">{timeline.length} period{timeline.length === 1 ? "" : "s"}</span>
            </div>
            <div className="fin-table-wrap">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Period</th>
                    <th className="num">Sales</th>
                    <th className="num">Product Cost</th>
                    <th className="num">Gross Profit</th>
                    <th className="num">Operating Expenses</th>
                    <th className="num">Net Profit</th>
                  </tr>
                </thead>
                <tbody>
                  {timeline.length ? (
                    timeline.map((row) => (
                      <tr key={row.period}>
                        <td>
                          <strong>{row.period}</strong>
                          <small className="muted fin-cell-sub">
                            {row.saleCount} sales · {row.expenseCount} exp
                          </small>
                        </td>
                        <td className="num">{money(row.sales)}</td>
                        <td className="num">{money(row.productCost)}</td>
                        <td className="num">{money(row.grossProfit)}</td>
                        <td className="num">{money(row.operatingExpenses)}</td>
                        <td className={`num ${row.netProfit < 0 ? "fin-loss" : "fin-profit"}`}>
                          {money(row.netProfit)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="muted">
                        No sales or expenses recorded in this date range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: EXPENSE HISTORY (Step 3) */}
      {tab === "history" && (
        <section className="admin-panel">
          <div className="fin-history-filters">
            <label>
              <span>From</span>
              <input type="date" value={histFrom} onChange={(event) => setHistFrom(event.target.value)} />
            </label>
            <label>
              <span>To</span>
              <input type="date" value={histTo} onChange={(event) => setHistTo(event.target.value)} />
            </label>
            <label>
              <span>Category</span>
              <select value={histCategory} onChange={(event) => setHistCategory(event.target.value)}>
                <option value="all">All categories</option>
                {categories.map((cat) => (
                  <option key={cat.name} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Payment</span>
              <select value={histMethod} onChange={(event) => setHistMethod(event.target.value)}>
                <option value="all">All methods</option>
                {paymentMethods.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>
            </label>
            <label className="fin-search-field">
              <span>Search</span>
              <input
                type="search"
                value={histQuery}
                onChange={(event) => setHistQuery(event.target.value)}
                placeholder="Title, description…"
              />
            </label>
            <button
              type="button"
              className="btn line small"
              onClick={() => {
                setHistFrom("");
                setHistTo("");
                setHistCategory("all");
                setHistMethod("all");
                setHistQuery("");
              }}
            >
              Clear filters
            </button>
          </div>

          <div className="fin-table-wrap">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Expense Title</th>
                  <th>Category</th>
                  <th>Payment Method</th>
                  <th className="num">Amount</th>
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {expensesData.expenses.length ? (
                  expensesData.expenses.map((exp) => (
                    <tr key={exp.id}>
                      <td className="fin-nowrap">{exp.expenseDate}</td>
                      <td>
                        <strong>{exp.title}</strong>
                        {exp.description ? <p className="muted fin-desc">{exp.description}</p> : null}
                        {exp.receiptUrl ? (
                          <a
                            href={exp.receiptUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="fin-receipt-link"
                          >
                            View receipt ↗
                          </a>
                        ) : null}
                      </td>
                      <td>
                        <span className="fin-cat-pill">{exp.category}</span>
                      </td>
                      <td>{exp.paymentMethod || "Cash"}</td>
                      <td className="num">
                        <strong>{money(exp.amount)}</strong>
                      </td>
                      <td className="num fin-nowrap">
                        <div className="fin-row-actions">
                          <button
                            type="button"
                            className="btn line small"
                            disabled={busy}
                            onClick={() => openEditExpense(exp)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn line small fin-danger"
                            disabled={busy}
                            onClick={() => handleDeleteExpense(exp)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="muted">
                      No expenses match the current filters. Click <strong>+ Record Expense</strong> to add one.
                    </td>
                  </tr>
                )}
              </tbody>
              {expensesData.expenses.length > 0 && (
                <tfoot>
                  <tr className="fin-row-subtotal">
                    <td colSpan={4}>
                      Total ({expensesData.count} expense{expensesData.count === 1 ? "" : "s"})
                    </td>
                    <td className="num">{money(expensesData.totalAmount)}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: EXPENSE CATEGORIES (Step 2) */}
      {tab === "categories" && (
        <section className="admin-panel">
          <div className="section-head">
            <h3>Expense Categories</h3>
            <span className="muted">Predefined shop categories + your custom categories</span>
          </div>

          <form
            className="fin-add-cat-form"
            onSubmit={(event) => {
              event.preventDefault();
              addCustomCategory(newCategoryName, false);
            }}
          >
            <input
              type="text"
              value={newCategoryName}
              onChange={(event) => setNewCategoryName(event.target.value)}
              placeholder="Add custom category (e.g. Packaging, Generator Fuel, Security)…"
              maxLength={60}
            />
            <button type="submit" className="btn solid" disabled={busy || newCategoryName.trim().length < 2}>
              + Add category
            </button>
          </form>

          <div className="fin-table-wrap">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Type</th>
                  <th className="num">Expenses</th>
                  <th className="num">All-time Total</th>
                  <th className="num">Action</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((cat) => (
                  <tr key={cat.name}>
                    <td>
                      <strong>{cat.name}</strong>
                    </td>
                    <td>
                      <span className={`fin-cat-pill${cat.isDefault ? "" : " is-custom"}`}>
                        {cat.isDefault ? "Predefined" : "Custom"}
                      </span>
                    </td>
                    <td className="num">{cat.count}</td>
                    <td className="num">{money(cat.total)}</td>
                    <td className="num">
                      {!cat.isDefault ? (
                        <button
                          type="button"
                          className="btn line small fin-danger"
                          disabled={busy || cat.count > 0}
                          title={cat.count > 0 ? "Cannot delete while expenses use this category" : "Delete category"}
                          onClick={() => removeCustomCategory(cat.name)}
                        >
                          Delete
                        </button>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Step 1: Add / Edit Expense Modal */}
      {modalOpen && (
        <Modal
          title={editingId ? "Edit Expense" : "Record Shop Expense"}
          onClose={() => !busy && setModalOpen(false)}
        >
          <form className="fin-modal-form" onSubmit={submitExpense}>
            <label>
              Expense Title
              <input
                required
                maxLength={120}
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                placeholder="e.g. November Shop Rent, DESCO Electricity Bill"
                autoFocus
              />
            </label>

            <div className="fin-modal-cat-row">
              <label>
                Expense Category
                <select
                  required
                  value={form.category}
                  onChange={(event) => setForm({ ...form, category: event.target.value })}
                >
                  {categories.map((cat) => (
                    <option key={cat.name} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn line small"
                onClick={() => setAddingInlineCat((v) => !v)}
              >
                {addingInlineCat ? "Cancel" : "+ Custom"}
              </button>
            </div>

            {addingInlineCat && (
              <div className="fin-inline-cat">
                <input
                  type="text"
                  maxLength={60}
                  value={inlineCatName}
                  onChange={(event) => setInlineCatName(event.target.value)}
                  placeholder="New category name…"
                />
                <button
                  type="button"
                  className="btn solid small"
                  disabled={busy || inlineCatName.trim().length < 2}
                  onClick={() => addCustomCategory(inlineCatName, true)}
                >
                  Add
                </button>
              </div>
            )}

            <div className="fin-modal-grid">
              <label>
                Amount (৳)
                <input
                  required
                  type="number"
                  min="1"
                  step="0.01"
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(event) => setForm({ ...form, amount: event.target.value })}
                  placeholder="0"
                />
              </label>

              <label>
                Expense Date
                <input
                  required
                  type="date"
                  value={form.expenseDate}
                  onChange={(event) => setForm({ ...form, expenseDate: event.target.value })}
                />
              </label>
            </div>

            <label>
              Payment Method
              <select
                value={form.paymentMethod}
                onChange={(event) => setForm({ ...form, paymentMethod: event.target.value })}
              >
                {paymentMethods.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Description <em className="muted">(optional)</em>
              <textarea
                rows={3}
                maxLength={500}
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
                placeholder="Bill reference, staff name, invoice number…"
              />
            </label>

            <div className="fin-receipt-box">
              <label>
                Receipt Attachment <em className="muted">(optional · JPG, PNG, WebP, or PDF up to 5 MB)</em>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleReceiptFile}
                />
              </label>
              {form.receiptDataUrl ? (
                <div className="fin-receipt-preview">
                  {form.receiptDataUrl.startsWith("data:image/") ? (
                    <img src={form.receiptDataUrl} alt="Receipt preview" />
                  ) : (
                    <span>PDF attached: {form.receiptName}</span>
                  )}
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setForm((c) => ({ ...c, receiptDataUrl: "", receiptName: "" }))}
                  >
                    Remove
                  </button>
                </div>
              ) : form.existingReceiptUrl && !form.removeReceipt ? (
                <div className="fin-receipt-preview">
                  <a href={form.existingReceiptUrl} target="_blank" rel="noreferrer">
                    Current receipt ({form.existingReceiptName || "file"}) ↗
                  </a>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setForm((c) => ({ ...c, removeReceipt: true }))}
                  >
                    Remove
                  </button>
                </div>
              ) : null}
            </div>

            <div className="ql-form-actions">
              <button type="button" className="btn line" disabled={busy} onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn solid" disabled={busy}>
                {busy ? "Saving…" : editingId ? "Save changes" : "Record expense"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
