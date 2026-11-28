import { money, prettyDateTime } from "../../format";

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

/** Opens an isolated print frame for a clean delivery / packing slip (A5/A4 friendly). */
export function printPackingSlip(order) {
  if (!order) return;
  const existing = document.getElementById("sa-slip-print-frame");
  if (existing) existing.remove();

  const frame = document.createElement("iframe");
  frame.id = "sa-slip-print-frame";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:-9999px;top:0;width:800px;height:600px;border:0;opacity:0;pointer-events:none;";
  document.body.appendChild(frame);

  const isCod = order.paymentMethod === "cod" || (!order.paymentLast4 && order.paymentMethod !== "card" && order.paymentMethod !== "mobile");
  const payText =
    order.paymentMethod === "mobile"
      ? `Mobile banking${order.paymentRef ? ` (${order.paymentRef})` : ""}`
      : isCod
        ? `Cash on delivery — Collect ${money(order.total)}`
        : `Card ···· ${order.paymentLast4 || "····"} (Paid)`;

  const fullAddress = [order.address, order.city, order.country].filter(Boolean).join(", ");
  const itemsHtml = (order.items || [])
    .map(
      (item) => `
      <tr>
        <td><strong>${esc(item.name)}</strong><br><small>${esc([item.color, item.size ? `Size ${item.size}` : ""].filter(Boolean).join(" · "))}</small></td>
        <td class="r">${esc(item.qty)}</td>
        <td class="r">${esc(money(item.price))}</td>
        <td class="r">${esc(money(Number(item.price || 0) * Number(item.qty || 1)))}</td>
      </tr>`
    )
    .join("");

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Packing Slip ${esc(order.id)}</title>
  <style>
    @page { size: A5; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #000; font-size: 12px; line-height: 1.4; }
    header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 12px; }
    h1 { margin: 0; font-size: 20px; letter-spacing: 0.08em; }
    .box { border: 1px solid #000; border-radius: 6px; padding: 10px 12px; margin-bottom: 12px; }
    .box h2 { margin: 0 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; }
    .big { font-size: 15px; font-weight: 700; margin: 0 0 4px; }
    .cod { display: inline-block; margin-top: 6px; padding: 4px 8px; border: 1.5px solid #000; font-weight: 800; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { padding: 6px 4px; border-bottom: 1px dashed #666; text-align: left; vertical-align: top; }
    th.r, td.r { text-align: right; white-space: nowrap; }
    .totals { margin-top: 10px; display: grid; gap: 3px; }
    .totals p { margin: 0; display: flex; justify-content: space-between; }
    .totals .grand { font-size: 15px; font-weight: 800; border-top: 1.5px solid #000; padding-top: 6px; margin-top: 4px; }
    .foot { margin-top: 14px; font-size: 11px; text-align: center; color: #333; }
  </style></head><body>
    <header>
      <div><h1>STYLEARZ</h1><div>Delivery &amp; Packing Slip</div></div>
      <div style="text-align:right"><strong>${esc(order.id)}</strong><br>${esc(prettyDateTime(order.createdAt))}</div>
    </header>
    <div class="box">
      <h2>Deliver to</h2>
      <p class="big">${esc(order.name)}</p>
      <p style="margin:0 0 4px"><strong>Phone:</strong> ${esc(order.phone || "—")}${order.email ? ` · ${esc(order.email)}` : ""}</p>
      <p style="margin:0"><strong>Address:</strong> ${esc(fullAddress)}</p>
      ${order.notes ? `<p style="margin:6px 0 0"><strong>Customer note:</strong> ${esc(order.notes)}</p>` : ""}
      ${order.courier || order.trackingNo ? `<p style="margin:6px 0 0"><strong>Courier:</strong> ${esc([order.courier, order.trackingNo].filter(Boolean).join(" · "))}</p>` : ""}
      <div class="cod">${esc(payText)}</div>
    </div>
    <table>
      <thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Total</th></tr></thead>
      <tbody>${itemsHtml}</tbody>
    </table>
    <div class="totals">
      <p><span>Subtotal</span><strong>${esc(money(order.subtotal ?? order.total))}</strong></p>
      <p><span>Shipping</span><strong>${esc(Number(order.shipping || 0) === 0 ? "Free" : money(order.shipping))}</strong></p>
      <p class="grand"><span>Total</span><span>${esc(money(order.total))}</span></p>
    </div>
    <p class="foot">Thank you for shopping with StyleARZ · stylearz.com</p>
  </body></html>`;

  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!doc || !win) {
    frame.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  window.setTimeout(() => {
    try {
      win.focus();
      win.print();
    } finally {
      window.setTimeout(() => frame.remove(), 1000);
    }
  }, 80);
}
