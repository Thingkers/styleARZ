import { money } from "../../format";

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildPnlHtml(report) {
  const s = report?.summary || {};
  const sb = report?.salesBreakdown || { pos: {}, online: {} };
  const bs = report?.balanceSheet || { accounts: [], inventoryValuation: {} };
  const cats = Array.isArray(report?.expensesByCategory) ? report.expensesByCategory : [];
  const timeline = Array.isArray(report?.timeline) ? report.timeline : [];
  const expenses = Array.isArray(report?.expenses) ? report.expenses : [];
  const generated = new Date().toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const channelLabel =
    report?.channel === "pos"
      ? "POS Sales Only"
      : report?.channel === "online"
        ? "Online Sales Only"
        : "All Sales (POS + Online)";

  const catRows = cats.length
    ? cats
        .map(
          (c) => `
          <tr>
            <td class="indent">${esc(c.category)} (${c.count})</td>
            <td class="num">−${esc(money(c.amount))}</td>
            <td class="num muted">${c.sharePct}%</td>
          </tr>`
        )
        .join("")
    : `<tr><td class="indent muted" colspan="3">No operating expenses recorded in this period.</td></tr>`;

  const accountRows = (bs.accounts || [])
    .map(
      (acc) => `
      <tr>
        <td>${esc(acc.name)}</td>
        <td class="num">${esc(money(acc.openingBalance || 0))}</td>
        <td class="num">${esc(money((acc.inflows || 0) + (acc.transfersIn || 0)))}</td>
        <td class="num">${esc(money((acc.outflows || 0) + (acc.transfersOut || 0)))}</td>
        <td class="num"><strong>${esc(money(acc.currentBalance || 0))}</strong></td>
      </tr>`
    )
    .join("");

  const timelineRows = timeline.length
    ? timeline
        .map(
          (row) => `
          <tr>
            <td>${esc(row.period)}</td>
            <td class="num">${esc(money(row.sales))}</td>
            <td class="num">${esc(money(row.productCost))}</td>
            <td class="num">${esc(money(row.grossProfit))}</td>
            <td class="num">${esc(money(row.otherIncome || 0))}</td>
            <td class="num">${esc(money(row.operatingExpenses))}</td>
            <td class="num ${row.netProfit < 0 ? "neg" : "pos"}">${esc(money(row.netProfit))}</td>
          </tr>`
        )
        .join("")
    : `<tr><td colspan="7" class="muted">No activity in this date range.</td></tr>`;

  const expenseRows = expenses.length
    ? expenses
        .map(
          (exp) => `
          <tr>
            <td>${esc(exp.expenseDate)}</td>
            <td><strong>${esc(exp.title)}</strong>${exp.description ? `<br/><span class="muted">${esc(exp.description)}</span>` : ""}</td>
            <td>${esc(exp.category)}</td>
            <td>${esc(exp.paymentMethod || "Cash")}</td>
            <td class="num">${esc(money(exp.amount))}</td>
          </tr>`
        )
        .join("")
    : `<tr><td colspan="5" class="muted">No operating expenses recorded in this period.</td></tr>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>StyleARZ — Accounting & Profit/Loss Report (${esc(report?.from)} to ${esc(report?.to)})</title>
<style>
  @page { size: A4 portrait; margin: 13mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #141414;
    font-size: 11.5px;
    line-height: 1.42;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    border-bottom: 2px solid #141414;
    padding-bottom: 10px;
    margin-bottom: 14px;
  }
  .brand { font-size: 20px; font-weight: 900; letter-spacing: 0.08em; }
  .brand span { color: #ff6600; }
  .meta { text-align: right; font-size: 11px; color: #555; }
  .meta strong { color: #141414; font-size: 13px; display: block; }
  .kpis {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 8px;
    margin-bottom: 16px;
  }
  .kpi {
    border: 1px solid #ddd;
    border-radius: 6px;
    padding: 8px 9px;
    background: #fafafa;
  }
  .kpi.net { border-color: #141414; background: #fff7f1; }
  .kpi label { display: block; font-size: 9px; text-transform: uppercase; letter-spacing: 0.06em; color: #666; }
  .kpi strong { display: block; font-size: 13.5px; margin-top: 3px; }
  .kpi small { display: block; font-size: 9.5px; color: #666; margin-top: 2px; }
  h2 {
    font-size: 12.5px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    border-bottom: 1px solid #ddd;
    padding-bottom: 4px;
    margin: 16px 0 8px;
  }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  th, td { padding: 5.5px 7px; border-bottom: 1px solid #eaeaea; text-align: left; vertical-align: top; }
  th { background: #f5f4f0; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #444; }
  .num { text-align: right; white-space: nowrap; }
  .indent { padding-left: 20px; }
  .muted { color: #666; font-size: 10.5px; }
  .subtotal td { font-weight: 700; background: #faf9f6; border-top: 1px solid #ccc; }
  .grand td { font-weight: 800; font-size: 12.5px; background: #fff4ec; border-top: 2px solid #141414; border-bottom: 2px solid #141414; }
  .pos { color: #1b6b3a; font-weight: 700; }
  .neg { color: #b42318; font-weight: 700; }
  .foot { margin-top: 18px; padding-top: 8px; border-top: 1px solid #ddd; font-size: 9.5px; color: #777; display: flex; justify-content: space-between; }
</style>
</head>
<body>
  <div class="head">
    <div>
      <div class="brand">STYLE<span>ARZ</span></div>
      <div class="muted">Income Statement, Accounts &amp; Profit / Loss Report</div>
    </div>
    <div class="meta">
      <strong>${esc(report?.from)} to ${esc(report?.to)}</strong>
      <div>${esc(channelLabel)} · Grouped ${esc(report?.groupBy || "daily")}</div>
      <div>Generated ${esc(generated)}</div>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi">
      <label>Total Sales</label>
      <strong>${esc(money(s.totalSales || 0))}</strong>
      <small>${s.totalSaleCount || 0} sales · ${s.totalUnitsSold || 0} pcs</small>
    </div>
    <div class="kpi">
      <label>Product Cost</label>
      <strong>${esc(money(s.totalProductCost || 0))}</strong>
      <small>Sold qty cost</small>
    </div>
    <div class="kpi">
      <label>Gross Profit</label>
      <strong>${esc(money(s.grossProfit || 0))}</strong>
      <small>${s.grossMarginPct || 0}% margin</small>
    </div>
    <div class="kpi">
      <label>Operating Expenses</label>
      <strong>${esc(money(s.totalOperatingExpenses || 0))}</strong>
      <small>${s.expenseCount || 0} entries</small>
    </div>
    <div class="kpi net">
      <label>Net Profit</label>
      <strong class="${(s.netProfit || 0) < 0 ? "neg" : "pos"}">${esc(money(s.netProfit || 0))}</strong>
      <small>${s.netMarginPct || 0}% net margin</small>
    </div>
  </div>

  <h2>Income Statement (Profit &amp; Loss)</h2>
  <table>
    <thead>
      <tr>
        <th>Line Item</th>
        <th class="num">Amount</th>
        <th class="num">Share / Note</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>POS Sales (${sb.pos?.count || 0} receipts · ${sb.pos?.unitsSold || 0} pcs)</td>
        <td class="num">${esc(money(sb.pos?.totalSales || 0))}</td>
        <td class="num muted">Cost: ${esc(money(sb.pos?.productCost || 0))}</td>
      </tr>
      <tr>
        <td>Online Sales (${sb.online?.count || 0} orders · ${sb.online?.unitsSold || 0} pcs)</td>
        <td class="num">${esc(money(sb.online?.totalSales || 0))}</td>
        <td class="num muted">Cost: ${esc(money(sb.online?.productCost || 0))}</td>
      </tr>
      <tr class="subtotal">
        <td>Total Sales</td>
        <td class="num">${esc(money(s.totalSales || 0))}</td>
        <td class="num muted">100%</td>
      </tr>
      <tr>
        <td>Less: Sold Products Cost (Purchase Cost × Qty Sold)</td>
        <td class="num">−${esc(money(s.totalProductCost || 0))}</td>
        <td class="num muted">${s.totalUnitsSold || 0} pcs sold</td>
      </tr>
      <tr class="subtotal">
        <td>Gross Profit (Total Sales − Sold Products Cost)</td>
        <td class="num">${esc(money(s.grossProfit || 0))}</td>
        <td class="num muted">${s.grossMarginPct || 0}% margin</td>
      </tr>
      ${
        s.otherOperatingIncome > 0
          ? `<tr>
              <td>Add: Other Operating Income</td>
              <td class="num">+${esc(money(s.otherOperatingIncome))}</td>
              <td class="num muted">Non-sales income</td>
            </tr>`
          : ""
      }
      <tr>
        <td colspan="3"><strong>Less: Shop Operating Expenses</strong></td>
      </tr>
      ${catRows}
      <tr class="subtotal">
        <td>Total Operating Expenses</td>
        <td class="num">−${esc(money(s.totalOperatingExpenses || 0))}</td>
        <td class="num muted">${s.expenseCount || 0} records</td>
      </tr>
      <tr class="grand">
        <td>Net Profit</td>
        <td class="num ${(s.netProfit || 0) < 0 ? "neg" : "pos"}">${esc(money(s.netProfit || 0))}</td>
        <td class="num">${s.netMarginPct || 0}% net</td>
      </tr>
    </tbody>
  </table>

  <h2>Accounts &amp; Balance Snapshot (Live)</h2>
  <table>
    <thead>
      <tr>
        <th>Account</th>
        <th class="num">Opening</th>
        <th class="num">Money In</th>
        <th class="num">Money Out</th>
        <th class="num">Current Balance</th>
      </tr>
    </thead>
    <tbody>
      ${accountRows}
      <tr class="subtotal">
        <td colspan="4">Total Cash &amp; Bank Balances</td>
        <td class="num">${esc(money(bs.totalCashAndBank || 0))}</td>
      </tr>
      <tr>
        <td colspan="4">Inventory Stock on Hand (at Purchase Cost · ${bs.inventoryValuation?.units || 0} pcs)</td>
        <td class="num">${esc(money(bs.inventoryValuation?.costValue || 0))}</td>
      </tr>
      <tr class="grand">
        <td colspan="4">Total Current Assets (Cash &amp; Bank + Inventory at Cost)</td>
        <td class="num">${esc(money(bs.totalAssets || 0))}</td>
      </tr>
    </tbody>
  </table>

  <h2>Period Breakdown (${esc(report?.groupBy || "daily")})</h2>
  <table>
    <thead>
      <tr>
        <th>Period</th>
        <th class="num">Sales</th>
        <th class="num">Product Cost</th>
        <th class="num">Gross Profit</th>
        <th class="num">Other Inc.</th>
        <th class="num">Operating Exp.</th>
        <th class="num">Net Profit</th>
      </tr>
    </thead>
    <tbody>
      ${timelineRows}
    </tbody>
  </table>

  <h2>Operating Expenses Detail</h2>
  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Title &amp; Notes</th>
        <th>Category</th>
        <th>Payment</th>
        <th class="num">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${expenseRows}
    </tbody>
  </table>

  <div class="foot">
    <span>StyleARZ · Complete Shop Accounting Report</span>
    <span>Product purchase costs are counted in COGS only, never duplicated in Operating Expenses.</span>
  </div>
</body>
</html>`;
}

export function printPnlReport(report) {
  const html = buildPnlHtml(report);
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.position = "fixed";
  frame.style.right = "0";
  frame.style.bottom = "0";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  document.body.appendChild(frame);

  const doc = frame.contentDocument || frame.contentWindow?.document;
  if (!doc) {
    frame.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  window.setTimeout(() => {
    try {
      const win = frame.contentWindow;
      win.focus();
      win.print();
    } finally {
      window.setTimeout(() => frame.remove(), 1200);
    }
  }, 150);
}
