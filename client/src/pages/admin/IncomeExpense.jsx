import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../api";
import { money } from "../../format";
import { Loading, Modal } from "../../components/ui";
import { printPnlReport } from "./printPnlReport";

const DEFAULT_METHODS = ["Cash", "Bank", "bKash", "Nagad", "Card", "Other"];
const DEFAULT_INCOME_CATS = [
  "Alteration & Tailoring",
  "Delivery Fee Income",
  "Supplier Rebate",
  "Gift Wrapping",
  "Owner Capital Deposit",
  "Other Income",
];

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
  if (preset === "daily") return { from: end, to: end, groupBy: "daily" };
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
    accountId: "acc_cash",
    description: "",
    receiptDataUrl: "",
    receiptName: "",
    existingReceiptUrl: "",
    existingReceiptName: "",
    removeReceipt: false,
  };
}

function emptyIncomeForm() {
  return {
    title: "",
    category: "Alteration & Tailoring",
    amount: "",
    incomeDate: todayYmd(),
    paymentMethod: "Cash",
    accountId: "acc_cash",
    isCapital: false,
    reference: "",
    description: "",
  };
}

function emptyTransferForm() {
  return {
    fromAccountId: "acc_cash",
    toAccountId: "acc_bank",
    amount: "",
    transferDate: todayYmd(),
    reference: "",
    note: "",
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

function exportLedgerCsv(entries, filename) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const header = ["Date", "Type", "Title", "Category", "Account", "Reference", "Money In (Credit)", "Money Out (Debit)", "Running Balance", "Details"];
  const rows = entries.map((e) => [
    e.date,
    e.typeLabel,
    e.title,
    e.category,
    e.accountName,
    e.reference,
    e.credit || 0,
    e.debit || 0,
    e.runningBalance ?? "",
    e.detail || "",
  ]);
  const csv = [header, ...rows].map((row) => row.map(esc).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const VALID_TABS = new Set(["pnl", "accounts", "ledger", "expenses", "income", "categories"]);

export default function IncomeExpense() {
  const initialRange = useMemo(() => rangeForPreset("monthly"), []);
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = searchParams.get("tab");
  const tab = VALID_TABS.has(urlTab) ? urlTab : "pnl";
  const setTab = useCallback(
    (nextTab) => {
      const normalized = VALID_TABS.has(nextTab) ? nextTab : "pnl";
      setSearchParams(normalized === "pnl" ? {} : { tab: normalized }, { replace: true });
    },
    [setSearchParams]
  );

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

  // General Ledger filters
  const [ledFrom, setLedFrom] = useState(initialRange.from);
  const [ledTo, setLedTo] = useState(initialRange.to);
  const [ledAccount, setLedAccount] = useState("all");
  const [ledType, setLedType] = useState("all");
  const [ledQuery, setLedQuery] = useState("");

  // Data
  const [report, setReport] = useState(null);
  const [accountsData, setAccountsData] = useState({
    accounts: [],
    totalCashAndBank: 0,
    inventoryValuation: { units: 0, costValue: 0, retailValue: 0 },
    totalAssets: 0,
    transfers: [],
  });
  const [ledgerData, setLedgerData] = useState({ entries: [], totalCredit: 0, totalDebit: 0, netFlow: 0, count: 0 });
  const [expensesData, setExpensesData] = useState({ expenses: [], totalAmount: 0, count: 0 });
  const [incomesData, setIncomesData] = useState({ incomes: [], totalAmount: 0, count: 0, categories: DEFAULT_INCOME_CATS });
  const [categories, setCategories] = useState([]);
  const [paymentMethods, setPaymentMethods] = useState(DEFAULT_METHODS);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Expense Modal
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState(null);
  const [expenseForm, setExpenseForm] = useState(() => emptyExpenseForm());
  const [addingInlineCat, setAddingInlineCat] = useState(false);
  const [inlineCatName, setInlineCatName] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");

  // Other Income Modal
  const [incomeModalOpen, setIncomeModalOpen] = useState(false);
  const [editingIncomeId, setEditingIncomeId] = useState(null);
  const [incomeForm, setIncomeForm] = useState(() => emptyIncomeForm());

  // Transfer Modal
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferForm, setTransferForm] = useState(() => emptyTransferForm());

  // New Account / Opening Balance
  const [newAccountForm, setNewAccountForm] = useState({ name: "", type: "bank", openingBalance: "" });
  const [editingOpeningId, setEditingOpeningId] = useState(null);
  const [openingDraft, setOpeningDraft] = useState("");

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

  const loadAccounts = useCallback(async () => {
    const data = await api("/api/admin/finance/accounts");
    setAccountsData(data);
  }, []);

  const loadLedger = useCallback(async () => {
    const qs = new URLSearchParams();
    if (ledFrom) qs.set("from", ledFrom);
    if (ledTo) qs.set("to", ledTo);
    if (ledAccount && ledAccount !== "all") qs.set("accountId", ledAccount);
    if (ledType && ledType !== "all") qs.set("type", ledType);
    if (ledQuery.trim()) qs.set("q", ledQuery.trim());
    const data = await api(`/api/admin/finance/ledger?${qs.toString()}`);
    setLedgerData(data);
  }, [ledFrom, ledTo, ledAccount, ledType, ledQuery]);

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

  const loadIncomes = useCallback(async () => {
    const data = await api("/api/admin/finance/incomes");
    setIncomesData(data);
  }, []);

  const refreshAll = useCallback(async () => {
    setError("");
    try {
      await Promise.all([loadPnl(), loadAccounts(), loadLedger(), loadExpenses(), loadIncomes()]);
    } catch (err) {
      setError(err.message || "Could not load accounting data.");
    } finally {
      setLoading(false);
    }
  }, [loadPnl, loadAccounts, loadLedger, loadExpenses, loadIncomes]);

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
    setLedFrom(next.from);
    setLedTo(next.to);
  }

  /* ---- Expense Actions ---- */
  function openNewExpense() {
    setEditingExpenseId(null);
    setExpenseForm(emptyExpenseForm(categories[0]?.name || "Shop Rent"));
    setAddingInlineCat(false);
    setInlineCatName("");
    setError("");
    setExpenseModalOpen(true);
  }

  function openEditExpense(exp) {
    setEditingExpenseId(exp.id);
    setExpenseForm({
      title: exp.title || "",
      category: exp.category || "Other Expenses",
      amount: String(exp.amount ?? ""),
      expenseDate: exp.expenseDate || todayYmd(),
      paymentMethod: exp.paymentMethod || "Cash",
      accountId: exp.accountId || "acc_cash",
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
    setExpenseModalOpen(true);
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
      setExpenseForm((current) => ({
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
        setExpenseForm((current) => ({ ...current, category: data.category || clean }));
        setAddingInlineCat(false);
        setInlineCatName("");
      } else {
        setNewCategoryName("");
      }
      setNotice(`Category "${data.category || clean}" added.`);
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
        title: expenseForm.title.trim(),
        category: expenseForm.category,
        amount: Number(expenseForm.amount),
        expenseDate: expenseForm.expenseDate,
        paymentMethod: expenseForm.paymentMethod,
        accountId: expenseForm.accountId,
        description: expenseForm.description.trim(),
      };
      if (expenseForm.receiptDataUrl) {
        payload.receiptDataUrl = expenseForm.receiptDataUrl;
        payload.receiptName = expenseForm.receiptName;
      } else if (expenseForm.removeReceipt) {
        payload.removeReceipt = true;
      }

      if (editingExpenseId) {
        await api(`/api/admin/expenses/${encodeURIComponent(editingExpenseId)}`, { method: "PATCH", body: payload });
        setNotice(`Updated expense "${payload.title}".`);
      } else {
        await api("/api/admin/expenses", { method: "POST", body: payload });
        setNotice(`Recorded expense "${payload.title}" (${money(payload.amount)}).`);
      }
      setExpenseModalOpen(false);
      setEditingExpenseId(null);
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

  /* ---- Other Income Actions ---- */
  function openNewIncome() {
    setEditingIncomeId(null);
    setIncomeForm(emptyIncomeForm());
    setError("");
    setIncomeModalOpen(true);
  }

  function openEditIncome(inc) {
    setEditingIncomeId(inc.id);
    setIncomeForm({
      title: inc.title || "",
      category: inc.category || "Other Income",
      amount: String(inc.amount ?? ""),
      incomeDate: inc.incomeDate || todayYmd(),
      paymentMethod: inc.paymentMethod || "Cash",
      accountId: inc.accountId || "acc_cash",
      isCapital: Boolean(inc.isCapital),
      reference: inc.reference || "",
      description: inc.description || "",
    });
    setError("");
    setIncomeModalOpen(true);
  }

  async function submitIncome(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        title: incomeForm.title.trim(),
        category: incomeForm.category,
        amount: Number(incomeForm.amount),
        incomeDate: incomeForm.incomeDate,
        paymentMethod: incomeForm.paymentMethod,
        accountId: incomeForm.accountId,
        isCapital: Boolean(incomeForm.isCapital),
        reference: incomeForm.reference.trim(),
        description: incomeForm.description.trim(),
      };
      if (editingIncomeId) {
        await api(`/api/admin/finance/incomes/${encodeURIComponent(editingIncomeId)}`, { method: "PATCH", body: payload });
        setNotice(`Updated income "${payload.title}".`);
      } else {
        await api("/api/admin/finance/incomes", { method: "POST", body: payload });
        setNotice(`Recorded income "${payload.title}" (${money(payload.amount)}).`);
      }
      setIncomeModalOpen(false);
      setEditingIncomeId(null);
      await refreshAll();
    } catch (err) {
      setError(err.message || "Could not save income.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteIncome(inc) {
    if (!window.confirm(`Delete income "${inc.title}" (${money(inc.amount)})?`)) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/admin/finance/incomes/${encodeURIComponent(inc.id)}`, { method: "DELETE" });
      setNotice(`Deleted "${inc.title}".`);
      await refreshAll();
    } catch (err) {
      setError(err.message || "Could not delete income.");
    } finally {
      setBusy(false);
    }
  }

  /* ---- Account & Transfer Actions ---- */
  async function saveOpeningBalance(accId) {
    setBusy(true);
    setError("");
    try {
      await api(`/api/admin/finance/accounts/${encodeURIComponent(accId)}`, {
        method: "PATCH",
        body: { openingBalance: Number(openingDraft) || 0 },
      });
      setEditingOpeningId(null);
      setNotice("Opening balance updated.");
      await refreshAll();
    } catch (err) {
      setError(err.message || "Could not update opening balance.");
    } finally {
      setBusy(false);
    }
  }

  async function submitNewAccount(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/admin/finance/accounts", {
        method: "POST",
        body: {
          name: newAccountForm.name.trim(),
          type: newAccountForm.type,
          openingBalance: Number(newAccountForm.openingBalance) || 0,
        },
      });
      setNewAccountForm({ name: "", type: "bank", openingBalance: "" });
      setNotice("Account added.");
      await refreshAll();
    } catch (err) {
      setError(err.message || "Could not add account.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAccount(acc) {
    if (!window.confirm(`Delete account "${acc.name}"?`)) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/admin/finance/accounts/${encodeURIComponent(acc.id)}`, { method: "DELETE" });
      setNotice(`Deleted account "${acc.name}".`);
      await refreshAll();
    } catch (err) {
      setError(err.message || "Could not delete account.");
    } finally {
      setBusy(false);
    }
  }

  async function submitTransfer(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/admin/finance/transfers", {
        method: "POST",
        body: {
          fromAccountId: transferForm.fromAccountId,
          toAccountId: transferForm.toAccountId,
          amount: Number(transferForm.amount),
          transferDate: transferForm.transferDate,
          reference: transferForm.reference.trim(),
          note: transferForm.note.trim(),
        },
      });
      setTransferModalOpen(false);
      setTransferForm(emptyTransferForm());
      setNotice("Account transfer recorded.");
      await refreshAll();
    } catch (err) {
      setError(err.message || "Could not record transfer.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTransfer(tr) {
    if (!window.confirm(`Delete transfer of ${money(tr.amount)} (${tr.fromAccountName} → ${tr.toAccountName})?`)) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/admin/finance/transfers/${encodeURIComponent(tr.id)}`, { method: "DELETE" });
      setNotice("Transfer deleted.");
      await refreshAll();
    } catch (err) {
      setError(err.message || "Could not delete transfer.");
    } finally {
      setBusy(false);
    }
  }

  if (loading && !report) return <Loading />;

  const summary = report?.summary || {
    totalSales: 0,
    otherOperatingIncome: 0,
    capitalDeposits: 0,
    totalRevenue: 0,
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
  const accounts = accountsData.accounts || [];

  return (
    <div className="fin-page">
      <div className="fin-head">
        <div>
          <h2>Shop Accounting — Income, Expenses &amp; P&amp;L</h2>
          <p className="muted">
            Complete cash/bank balances, general ledger, operating expenses, other income, and Profit &amp; Loss statements.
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
          <button type="button" className="btn line" onClick={() => setTransferModalOpen(true)}>
            ⇄ Transfer
          </button>
          <button type="button" className="btn line" onClick={openNewIncome}>
            + Record Income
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

      {/* Summary KPI Cards */}
      <div className="fin-kpi-grid fin-kpi-6">
        <article className="fin-kpi">
          <p className="kicker">Total Sales</p>
          <strong>{money(summary.totalSales)}</strong>
          <small>
            {summary.totalSaleCount} sales · {summary.totalUnitsSold} pcs
          </small>
        </article>
        <article className="fin-kpi">
          <p className="kicker">Sold Product Cost</p>
          <strong>{money(summary.totalProductCost)}</strong>
          <small>COGS (cost × qty sold)</small>
        </article>
        <article className="fin-kpi">
          <p className="kicker">Gross Profit</p>
          <strong>{money(summary.grossProfit)}</strong>
          <small>{summary.grossMarginPct}% margin</small>
        </article>
        <article className="fin-kpi is-expense">
          <p className="kicker">Operating Expenses</p>
          <strong>{money(summary.totalOperatingExpenses)}</strong>
          <small>{summary.expenseCount} record{summary.expenseCount === 1 ? "" : "s"}</small>
        </article>
        <article className={`fin-kpi is-net ${summary.netProfit < 0 ? "is-loss" : "is-profit"}`}>
          <p className="kicker">Net Profit</p>
          <strong>{money(summary.netProfit)}</strong>
          <small>{summary.netMarginPct}% net margin</small>
        </article>
        <article className="fin-kpi is-cash">
          <p className="kicker">Cash &amp; Bank Balance</p>
          <strong>{money(accountsData.totalCashAndBank || 0)}</strong>
          <small>Stock at cost: {money(accountsData.inventoryValuation?.costValue || 0)}</small>
        </article>
      </div>

      {/* Accounting Tabs */}
      <nav className="fin-tabs" role="tablist" aria-label="Accounting sections">
        {[
          ["pnl", "Profit & Loss"],
          ["accounts", `Accounts & Balances (${accounts.length})`],
          ["ledger", `General Ledger (${ledgerData.count})`],
          ["expenses", `Expenses (${expensesData.count})`],
          ["income", `Other Income (${incomesData.count})`],
          ["categories", `Categories (${categories.length})`],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "is-active" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* TAB 1: PROFIT & LOSS STATEMENT */}
      {tab === "pnl" && (
        <div className="fin-pnl-layout">
          <section className="admin-panel fin-statement">
            <div className="section-head">
              <h3>Income Statement (Profit &amp; Loss)</h3>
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
                  <td>Less: Sold Products Cost (COGS)</td>
                  <td className="num">−{money(summary.totalProductCost)}</td>
                  <td className="num muted">{summary.totalUnitsSold} pcs cost</td>
                </tr>
                <tr className="fin-row-subtotal">
                  <td>Gross Profit</td>
                  <td className="num">{money(summary.grossProfit)}</td>
                  <td className="num muted">{summary.grossMarginPct}% margin</td>
                </tr>
                {summary.otherOperatingIncome > 0 && (
                  <tr>
                    <td>Add: Other Operating Income</td>
                    <td className="num fin-profit">+{money(summary.otherOperatingIncome)}</td>
                    <td className="num muted">Non-sales income</td>
                  </tr>
                )}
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
            {summary.capitalDeposits > 0 && (
              <p className="muted fin-cap-note">
                Owner Capital Deposits in this period ({money(summary.capitalDeposits)}) are tracked in Accounts &amp; Equity, not counted as operating profit.
              </p>
            )}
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
                    <th className="num">Other Income</th>
                    <th className="num">Operating Exp.</th>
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
                        <td className="num">{money(row.otherIncome || 0)}</td>
                        <td className="num">{money(row.operatingExpenses)}</td>
                        <td className={`num ${row.netProfit < 0 ? "fin-loss" : "fin-profit"}`}>
                          {money(row.netProfit)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={7} className="muted">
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

      {/* TAB 2: ACCOUNTS, BALANCES & ASSETS */}
      {tab === "accounts" && (
        <div className="fin-accounts-wrap">
          <div className="fin-asset-cards">
            <article className="fin-kpi">
              <p className="kicker">Total Cash &amp; Bank</p>
              <strong>{money(accountsData.totalCashAndBank || 0)}</strong>
              <small>Across {accounts.length} accounts</small>
            </article>
            <article className="fin-kpi">
              <p className="kicker">Inventory Stock (At Cost)</p>
              <strong>{money(accountsData.inventoryValuation?.costValue || 0)}</strong>
              <small>
                {accountsData.inventoryValuation?.units || 0} pcs · Retail value{" "}
                {money(accountsData.inventoryValuation?.retailValue || 0)}
              </small>
            </article>
            <article className="fin-kpi is-net is-profit">
              <p className="kicker">Total Current Assets</p>
              <strong>{money(accountsData.totalAssets || 0)}</strong>
              <small>Cash &amp; Bank + Inventory at Cost</small>
            </article>
          </div>

          <section className="admin-panel">
            <div className="section-head">
              <h3>Cash, Bank &amp; Mobile Accounts</h3>
              <button type="button" className="btn solid small" onClick={() => setTransferModalOpen(true)}>
                ⇄ Transfer between accounts
              </button>
            </div>
            <div className="fin-table-wrap">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Type</th>
                    <th className="num">Opening Balance</th>
                    <th className="num">Money In</th>
                    <th className="num">Money Out</th>
                    <th className="num">Current Balance</th>
                    <th className="num">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((acc) => (
                    <tr key={acc.id}>
                      <td>
                        <strong>{acc.name}</strong>
                      </td>
                      <td>
                        <span className="fin-cat-pill">{acc.type}</span>
                      </td>
                      <td className="num">
                        {editingOpeningId === acc.id ? (
                          <span className="fin-inline-edit">
                            <input
                              type="number"
                              step="0.01"
                              value={openingDraft}
                              onChange={(event) => setOpeningDraft(event.target.value)}
                            />
                            <button
                              type="button"
                              className="btn solid small"
                              disabled={busy}
                              onClick={() => saveOpeningBalance(acc.id)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="btn line small"
                              onClick={() => setEditingOpeningId(null)}
                            >
                              ×
                            </button>
                          </span>
                        ) : (
                          money(acc.openingBalance || 0)
                        )}
                      </td>
                      <td className="num fin-profit">
                        +{money((acc.inflows || 0) + (acc.transfersIn || 0))}
                      </td>
                      <td className="num fin-loss">
                        −{money((acc.outflows || 0) + (acc.transfersOut || 0))}
                      </td>
                      <td className={`num ${(acc.currentBalance || 0) < 0 ? "fin-loss" : "fin-profit"}`}>
                        <strong>{money(acc.currentBalance || 0)}</strong>
                      </td>
                      <td className="num fin-nowrap">
                        <div className="fin-row-actions">
                          <button
                            type="button"
                            className="btn line small"
                            onClick={() => {
                              setEditingOpeningId(acc.id);
                              setOpeningDraft(String(acc.openingBalance || 0));
                            }}
                          >
                            Set opening
                          </button>
                          <button
                            type="button"
                            className="btn line small"
                            onClick={() => {
                              setLedAccount(acc.id);
                              setTab("ledger");
                            }}
                          >
                            Ledger
                          </button>
                          {!acc.isDefault && (
                            <button
                              type="button"
                              className="btn line small fin-danger"
                              disabled={busy}
                              onClick={() => handleDeleteAccount(acc)}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form className="fin-add-acc-form" onSubmit={submitNewAccount}>
              <input
                type="text"
                required
                maxLength={60}
                value={newAccountForm.name}
                onChange={(event) => setNewAccountForm({ ...newAccountForm, name: event.target.value })}
                placeholder="Add account (e.g. Dutch-Bangla Bank, Petty Cash)…"
              />
              <select
                value={newAccountForm.type}
                onChange={(event) => setNewAccountForm({ ...newAccountForm, type: event.target.value })}
              >
                <option value="bank">Bank</option>
                <option value="cash">Cash</option>
                <option value="mobile">Mobile Wallet</option>
                <option value="card">Card / POS</option>
              </select>
              <input
                type="number"
                step="0.01"
                value={newAccountForm.openingBalance}
                onChange={(event) => setNewAccountForm({ ...newAccountForm, openingBalance: event.target.value })}
                placeholder="Opening balance (৳)"
              />
              <button type="submit" className="btn solid" disabled={busy || newAccountForm.name.trim().length < 2}>
                + Add account
              </button>
            </form>
          </section>

          <section className="admin-panel">
            <div className="section-head">
              <h3>Account Transfers</h3>
              <span className="muted">
                Internal transfers move money between accounts without affecting Profit &amp; Loss
              </span>
            </div>
            <div className="fin-table-wrap">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>From → To</th>
                    <th>Reference / Note</th>
                    <th className="num">Amount</th>
                    <th className="num">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(accountsData.transfers || []).length ? (
                    accountsData.transfers.map((tr) => (
                      <tr key={tr.id}>
                        <td className="fin-nowrap">{tr.transferDate}</td>
                        <td>
                          <strong>{tr.fromAccountName}</strong> → <strong>{tr.toAccountName}</strong>
                        </td>
                        <td className="muted">{[tr.reference, tr.note].filter(Boolean).join(" · ") || "—"}</td>
                        <td className="num">
                          <strong>{money(tr.amount)}</strong>
                        </td>
                        <td className="num">
                          <button
                            type="button"
                            className="btn line small fin-danger"
                            disabled={busy}
                            onClick={() => handleDeleteTransfer(tr)}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="muted">
                        No transfers yet. Use <strong>⇄ Transfer</strong> when depositing cash to the bank or moving bKash funds.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: GENERAL LEDGER */}
      {tab === "ledger" && (
        <section className="admin-panel">
          <div className="fin-history-filters">
            <label>
              <span>From</span>
              <input type="date" value={ledFrom} onChange={(event) => setLedFrom(event.target.value)} />
            </label>
            <label>
              <span>To</span>
              <input type="date" value={ledTo} onChange={(event) => setLedTo(event.target.value)} />
            </label>
            <label>
              <span>Account</span>
              <select value={ledAccount} onChange={(event) => setLedAccount(event.target.value)}>
                <option value="all">All accounts</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Type</span>
              <select value={ledType} onChange={(event) => setLedType(event.target.value)}>
                <option value="all">All transactions</option>
                <option value="pos_sale">POS Sales</option>
                <option value="online_sale">Online Orders</option>
                <option value="other_income">Other Income</option>
                <option value="capital">Capital Deposits</option>
                <option value="expense">Expenses</option>
                <option value="transfer">Transfers</option>
              </select>
            </label>
            <label className="fin-search-field">
              <span>Search</span>
              <input
                type="search"
                value={ledQuery}
                onChange={(event) => setLedQuery(event.target.value)}
                placeholder="Receipt, title, category…"
              />
            </label>
            <button
              type="button"
              className="btn line small"
              disabled={!ledgerData.entries.length}
              onClick={() =>
                exportLedgerCsv(
                  ledgerData.entries,
                  `stylearz-ledger-${ledFrom || "all"}-to-${ledTo || "all"}.csv`
                )
              }
            >
              Export CSV
            </button>
          </div>

          <div className="fin-ledger-summary">
            <span>
              Money In: <strong className="fin-profit">+{money(ledgerData.totalCredit)}</strong>
            </span>
            <span>
              Money Out: <strong className="fin-loss">−{money(ledgerData.totalDebit)}</strong>
            </span>
            <span>
              Net Cash Flow:{" "}
              <strong className={ledgerData.netFlow < 0 ? "fin-loss" : "fin-profit"}>
                {money(ledgerData.netFlow)}
              </strong>
            </span>
          </div>

          <div className="fin-table-wrap">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Description</th>
                  <th>Account</th>
                  <th className="num">Money In</th>
                  <th className="num">Money Out</th>
                  <th className="num">Balance</th>
                </tr>
              </thead>
              <tbody>
                {ledgerData.entries.length ? (
                  ledgerData.entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="fin-nowrap">{entry.date}</td>
                      <td>
                        <span className={`fin-cat-pill fin-type-${entry.type}`}>{entry.typeLabel}</span>
                      </td>
                      <td>
                        <strong>{entry.title}</strong>
                        <small className="muted fin-cell-sub">
                          {[entry.category, entry.detail].filter(Boolean).join(" · ")}
                        </small>
                      </td>
                      <td>{entry.accountName}</td>
                      <td className="num fin-profit">{entry.credit > 0 ? `+${money(entry.credit)}` : "—"}</td>
                      <td className="num fin-loss">{entry.debit > 0 ? `−${money(entry.debit)}` : "—"}</td>
                      <td className="num">{money(entry.runningBalance)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="muted">
                      No ledger entries match the current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 4: EXPENSE HISTORY */}
      {tab === "expenses" && (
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
                  <th>Payment / Account</th>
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
                          <a href={exp.receiptUrl} target="_blank" rel="noreferrer" className="fin-receipt-link">
                            View receipt ↗
                          </a>
                        ) : null}
                      </td>
                      <td>
                        <span className="fin-cat-pill">{exp.category}</span>
                      </td>
                      <td>
                        {exp.paymentMethod || "Cash"}
                        {exp.accountName ? <small className="muted fin-cell-sub">{exp.accountName}</small> : null}
                      </td>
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

      {/* TAB 5: OTHER INCOME */}
      {tab === "income" && (
        <section className="admin-panel">
          <div className="section-head">
            <h3>Other Income &amp; Capital Deposits</h3>
            <button type="button" className="btn solid small" onClick={openNewIncome}>
              + Record Income
            </button>
          </div>
          <div className="fin-table-wrap">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Account</th>
                  <th className="num">Amount</th>
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {incomesData.incomes.length ? (
                  incomesData.incomes.map((inc) => (
                    <tr key={inc.id}>
                      <td className="fin-nowrap">{inc.incomeDate}</td>
                      <td>
                        <strong>{inc.title}</strong>
                        {inc.isCapital && <span className="fin-cat-pill is-custom">Capital / Equity</span>}
                        {inc.description ? <p className="muted fin-desc">{inc.description}</p> : null}
                      </td>
                      <td>
                        <span className="fin-cat-pill">{inc.category}</span>
                      </td>
                      <td>{inc.accountName || inc.paymentMethod}</td>
                      <td className="num fin-profit">
                        <strong>+{money(inc.amount)}</strong>
                      </td>
                      <td className="num fin-nowrap">
                        <div className="fin-row-actions">
                          <button
                            type="button"
                            className="btn line small"
                            disabled={busy}
                            onClick={() => openEditIncome(inc)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn line small fin-danger"
                            disabled={busy}
                            onClick={() => handleDeleteIncome(inc)}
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
                      No non-sales income recorded yet (e.g. tailoring/alterations, delivery fees, supplier rebates, or owner capital deposits).
                    </td>
                  </tr>
                )}
              </tbody>
              {incomesData.incomes.length > 0 && (
                <tfoot>
                  <tr className="fin-row-subtotal">
                    <td colSpan={4}>Total ({incomesData.count})</td>
                    <td className="num fin-profit">+{money(incomesData.totalAmount)}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      )}

      {/* TAB 6: EXPENSE CATEGORIES */}
      {tab === "categories" && (
        <section className="admin-panel">
          <div className="section-head">
            <h3>Expense Categories</h3>
            <span className="muted">Predefined shop categories + custom categories</span>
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

      {/* MODAL 1: ADD / EDIT EXPENSE */}
      {expenseModalOpen && (
        <Modal
          title={editingExpenseId ? "Edit Expense" : "Record Shop Expense"}
          onClose={() => !busy && setExpenseModalOpen(false)}
        >
          <form className="fin-modal-form" onSubmit={submitExpense}>
            <label>
              Expense Title
              <input
                required
                maxLength={120}
                value={expenseForm.title}
                onChange={(event) => setExpenseForm({ ...expenseForm, title: event.target.value })}
                placeholder="e.g. November Shop Rent, DESCO Electricity Bill"
                autoFocus
              />
            </label>

            <div className="fin-modal-cat-row">
              <label>
                Expense Category
                <select
                  required
                  value={expenseForm.category}
                  onChange={(event) => setExpenseForm({ ...expenseForm, category: event.target.value })}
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
                  value={expenseForm.amount}
                  onChange={(event) => setExpenseForm({ ...expenseForm, amount: event.target.value })}
                  placeholder="0"
                />
              </label>
              <label>
                Expense Date
                <input
                  required
                  type="date"
                  value={expenseForm.expenseDate}
                  onChange={(event) => setExpenseForm({ ...expenseForm, expenseDate: event.target.value })}
                />
              </label>
            </div>

            <div className="fin-modal-grid">
              <label>
                Payment Method
                <select
                  value={expenseForm.paymentMethod}
                  onChange={(event) => {
                    const pm = event.target.value;
                    const matchAcc = accounts.find(
                      (a) => String(a.paymentMethod || "").toLowerCase() === pm.toLowerCase()
                    );
                    setExpenseForm({
                      ...expenseForm,
                      paymentMethod: pm,
                      accountId: matchAcc ? matchAcc.id : expenseForm.accountId,
                    });
                  }}
                >
                  {paymentMethods.map((method) => (
                    <option key={method} value={method}>
                      {method}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Paid From Account
                <select
                  value={expenseForm.accountId}
                  onChange={(event) => setExpenseForm({ ...expenseForm, accountId: event.target.value })}
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label>
              Description <em className="muted">(optional)</em>
              <textarea
                rows={2}
                maxLength={500}
                value={expenseForm.description}
                onChange={(event) => setExpenseForm({ ...expenseForm, description: event.target.value })}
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
              {expenseForm.receiptDataUrl ? (
                <div className="fin-receipt-preview">
                  {expenseForm.receiptDataUrl.startsWith("data:image/") ? (
                    <img src={expenseForm.receiptDataUrl} alt="Receipt preview" />
                  ) : (
                    <span>PDF attached: {expenseForm.receiptName}</span>
                  )}
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setExpenseForm((c) => ({ ...c, receiptDataUrl: "", receiptName: "" }))}
                  >
                    Remove
                  </button>
                </div>
              ) : expenseForm.existingReceiptUrl && !expenseForm.removeReceipt ? (
                <div className="fin-receipt-preview">
                  <a href={expenseForm.existingReceiptUrl} target="_blank" rel="noreferrer">
                    Current receipt ({expenseForm.existingReceiptName || "file"}) ↗
                  </a>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setExpenseForm((c) => ({ ...c, removeReceipt: true }))}
                  >
                    Remove
                  </button>
                </div>
              ) : null}
            </div>

            <div className="ql-form-actions">
              <button type="button" className="btn line" disabled={busy} onClick={() => setExpenseModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn solid" disabled={busy}>
                {busy ? "Saving…" : editingExpenseId ? "Save changes" : "Record expense"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 2: ADD / EDIT OTHER INCOME */}
      {incomeModalOpen && (
        <Modal
          title={editingIncomeId ? "Edit Income Record" : "Record Other Income / Capital"}
          onClose={() => !busy && setIncomeModalOpen(false)}
        >
          <form className="fin-modal-form" onSubmit={submitIncome}>
            <label>
              Income Title
              <input
                required
                maxLength={120}
                value={incomeForm.title}
                onChange={(event) => setIncomeForm({ ...incomeForm, title: event.target.value })}
                placeholder="e.g. Tailoring Fee, Owner Cash Injection, Supplier Rebate"
                autoFocus
              />
            </label>

            <div className="fin-modal-grid">
              <label>
                Category
                <select
                  value={incomeForm.category}
                  onChange={(event) => {
                    const cat = event.target.value;
                    setIncomeForm({
                      ...incomeForm,
                      category: cat,
                      isCapital: cat.toLowerCase().includes("capital"),
                    });
                  }}
                >
                  {(incomesData.categories || DEFAULT_INCOME_CATS).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Date
                <input
                  required
                  type="date"
                  value={incomeForm.incomeDate}
                  onChange={(event) => setIncomeForm({ ...incomeForm, incomeDate: event.target.value })}
                />
              </label>
            </div>

            <div className="fin-modal-grid">
              <label>
                Amount (৳)
                <input
                  required
                  type="number"
                  min="1"
                  step="0.01"
                  value={incomeForm.amount}
                  onChange={(event) => setIncomeForm({ ...incomeForm, amount: event.target.value })}
                  placeholder="0"
                />
              </label>
              <label>
                Deposit Into Account
                <select
                  value={incomeForm.accountId}
                  onChange={(event) => {
                    const accId = event.target.value;
                    const acc = accounts.find((a) => a.id === accId);
                    setIncomeForm({
                      ...incomeForm,
                      accountId: accId,
                      paymentMethod: acc?.paymentMethod || "Cash",
                    });
                  }}
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="fin-check-row">
              <input
                type="checkbox"
                checked={incomeForm.isCapital}
                onChange={(event) => setIncomeForm({ ...incomeForm, isCapital: event.target.checked })}
              />
              <span>Owner capital / equity deposit (increases account balance without inflating Profit &amp; Loss)</span>
            </label>

            <label>
              Reference / Notes <em className="muted">(optional)</em>
              <input
                maxLength={300}
                value={incomeForm.description}
                onChange={(event) => setIncomeForm({ ...incomeForm, description: event.target.value })}
                placeholder="Receipt #, payer, notes…"
              />
            </label>

            <div className="ql-form-actions">
              <button type="button" className="btn line" disabled={busy} onClick={() => setIncomeModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn solid" disabled={busy}>
                {busy ? "Saving…" : editingIncomeId ? "Save changes" : "Record income"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 3: ACCOUNT TRANSFER */}
      {transferModalOpen && (
        <Modal title="Transfer Between Accounts" onClose={() => !busy && setTransferModalOpen(false)}>
          <form className="fin-modal-form" onSubmit={submitTransfer}>
            <div className="fin-modal-grid">
              <label>
                From Account
                <select
                  value={transferForm.fromAccountId}
                  onChange={(event) => setTransferForm({ ...transferForm, fromAccountId: event.target.value })}
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({money(acc.currentBalance || 0)})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                To Account
                <select
                  value={transferForm.toAccountId}
                  onChange={(event) => setTransferForm({ ...transferForm, toAccountId: event.target.value })}
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({money(acc.currentBalance || 0)})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="fin-modal-grid">
              <label>
                Amount (৳)
                <input
                  required
                  type="number"
                  min="1"
                  step="0.01"
                  value={transferForm.amount}
                  onChange={(event) => setTransferForm({ ...transferForm, amount: event.target.value })}
                  placeholder="0"
                />
              </label>
              <label>
                Transfer Date
                <input
                  required
                  type="date"
                  value={transferForm.transferDate}
                  onChange={(event) => setTransferForm({ ...transferForm, transferDate: event.target.value })}
                />
              </label>
            </div>

            <label>
              Note / Reference <em className="muted">(optional)</em>
              <input
                maxLength={240}
                value={transferForm.note}
                onChange={(event) => setTransferForm({ ...transferForm, note: event.target.value })}
                placeholder="e.g. Daily cash deposit to bank, bKash settlement"
              />
            </label>

            <div className="ql-form-actions">
              <button type="button" className="btn line" disabled={busy} onClick={() => setTransferModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn solid" disabled={busy}>
                {busy ? "Saving…" : "Record transfer"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
