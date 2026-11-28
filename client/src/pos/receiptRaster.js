/**
 * Receipt as a bitmap for ESC/POS thermal printers (Xprinter XP-365B, 56 mm roll).
 *
 * The receipt is drawn on a canvas with the site's fonts (Bangla included), converted to
 * black/white dots, and sent as a raster image. The printer prints the picture exactly, so
 * ৳ signs, Bangla names and the styled layout all work, and no driver rotation applies.
 */
import "@fontsource/noto-sans-bengali/400.css";
import "@fontsource/noto-sans-bengali/700.css";
import { prettyDateTime } from "../format";

const DOTS_PER_MM = 8; // 203 dpi thermal head
const SIDE_MARGIN_MM = 4; // paper edge not printable on the roll
const FAMILY = '"Noto Sans Bengali", Arial, Helvetica, sans-serif';
const PAD = 12; // dots
const ROW_CHUNK = 240; // rows per raster command (keeps buffers small on cheap printers)
const FONT = {
  title: `bold 46px ${FAMILY}`,
  head: `22px ${FAMILY}`,
  body: `24px ${FAMILY}`,
  bold: `bold 24px ${FAMILY}`,
  small: `20px ${FAMILY}`,
  total: `bold 34px ${FAMILY}`,
};
const SIZE = { title: 46, head: 22, body: 24, bold: 24, small: 20, total: 34 };

/** Printable width in dots for a roll (56 mm roll → 384 dots, 48 mm printed). */
export function printDotsForRoll(rollMm) {
  const mm = Math.max(30, Number(rollMm) || 56) - SIDE_MARGIN_MM * 2;
  return Math.floor(mm * DOTS_PER_MM / 8) * 8;
}

/** Makes sure the Bangla font is ready before the canvas draws with it. */
export async function ensureReceiptFonts() {
  if (!document.fonts?.load) return;
  await Promise.all([
    document.fonts.load(`400 24px "Noto Sans Bengali"`),
    document.fonts.load(`700 24px "Noto Sans Bengali"`),
  ]).catch(() => {});
}

function money(value) {
  const amount = new Intl.NumberFormat("en-BD", { maximumFractionDigits: 0 }).format(Number(value) || 0);
  return `৳${amount}`;
}

/** Lays out the receipt as drawing operations. Uses a measuring context, so no layout guesses. */
function layoutReceipt(sale, widthDots, measure) {
  const ops = [];
  const innerW = widthDots - PAD * 2;
  let y = PAD + 6;

  const wrapText = (text, font, maxW) => {
    measure.font = font;
    const words = String(text ?? "").split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure.measureText(candidate).width <= maxW || !line) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  };

  const textLine = (text, { font, align = "left", gap = 4 }) => {
    const size = Number(font.match(/(\d+)px/)?.[1]) || 24;
    ops.push({ kind: "text", text, font, align, x: align === "center" ? widthDots / 2 : align === "right" ? widthDots - PAD : PAD, y });
    y += Math.round(size * 1.3) + gap;
  };

  const para = (text, opts) => {
    for (const part of wrapText(text, opts.font, innerW)) textLine(part, opts);
  };

  const pair = (left, right, { font = FONT.body, rightFont = FONT.bold } = {}) => {
    measure.font = font;
    const leftW = measure.measureText(left).width;
    measure.font = rightFont;
    const rightW = measure.measureText(right).width;
    if (leftW + rightW + 16 <= innerW) {
      ops.push({ kind: "text", text: left, font, align: "left", x: PAD, y });
      ops.push({ kind: "text", text: right, font: rightFont, align: "right", x: widthDots - PAD, y });
      y += Math.round(SIZE.body * 1.3) + 4;
    } else {
      for (const part of wrapText(left, font, innerW)) textLine(part, { font });
      textLine(right, { font: rightFont, align: "right" });
    }
  };

  const rule = (dashed = true, thickness = 2) => {
    y += 6;
    ops.push({ kind: "rule", y, dashed, thickness });
    y += 12;
  };

  // Header
  textLine("STYLEARZ", { font: FONT.title, align: "center", gap: 2 });
  textLine("Point of sale invoice", { font: FONT.head, align: "center", gap: 6 });
  rule(true);

  // Meta
  const meta = [
    ["Receipt", sale.receiptNo || sale.id],
    ["Date", prettyDateTime(sale.createdAt)],
    ["Payment", sale.paymentMethod || "cash"],
  ];
  if (sale.customerPhone) meta.push(["Phone", sale.customerPhone]);
  for (const [label, value] of meta) {
    if (value) pair(label, String(value), { font: FONT.head, rightFont: FONT.head });
  }
  rule(true);

  // Items
  for (const line of sale.items || []) {
    const name = [line.name, line.color, line.size].filter(Boolean).join(" ");
    para(name || "Item", { font: FONT.bold, align: "left", gap: 2 });
    const details = line.barcode ? String(line.barcode) : "";
    if (details) para(details, { font: FONT.small, align: "left", gap: 2 });
    pair(`${Number(line.qty || 0)} x ${money(line.price)}`, money(line.lineTotal), { font: FONT.body, rightFont: FONT.bold });
    y += 4;
  }
  rule(true);

  // Totals
  const unitCount = (sale.items || []).reduce((sum, line) => sum + Number(line.qty || 0), 0);
  pair("Items", String(unitCount), { font: FONT.body, rightFont: FONT.body });
  pair("Subtotal", money(sale.subtotal), { font: FONT.body, rightFont: FONT.body });
  if (Number(sale.discount) > 0) {
    const percent = Number(sale.discountPercent) > 0 ? ` (${sale.discountPercent}%)` : sale.offerPercent ? ` (${sale.offerPercent}%)` : "";
    pair(`Discount${percent}`, `-${money(sale.discount)}`, { font: FONT.body, rightFont: FONT.body });
  }
  rule(false, 3);
  pair("TOTAL", money(sale.total), { font: FONT.total, rightFont: FONT.total });
  rule(true);

  // Notes and thanks
  const notes = [];
  if (sale.offerKind === "inaugural") {
    notes.push(`Grand opening guest #${sale.offerSlot} — ${sale.offerPercent}% today${sale.lifetimePercent ? ` + lifetime ${sale.lifetimePercent}%` : ""}.`);
  }
  if (sale.offerKind === "lifetime") notes.push(`Lifetime inauguration discount ${sale.lifetimePercent || sale.offerPercent}%.`);
  if (sale.giftEligible) notes.push(`Special gift eligible (${money(sale.giftMinSubtotal || 5000)}+).`);
  if (sale.note) notes.push(`Note: ${sale.note}`);
  for (const note of notes) para(note, { font: FONT.small, align: "center", gap: 4 });
  para("Thank you for shopping with StyleARZ.", { font: FONT.head, align: "center", gap: 4 });

  return { ops, height: y + 36 };
}

/** Draws the receipt onto a white canvas `widthDots` wide. */
export function renderReceiptCanvas(sale, widthDots = printDotsForRoll(56)) {
  const measureCanvas = document.createElement("canvas");
  const measure = measureCanvas.getContext("2d");
  const { ops, height } = layoutReceipt(sale, widthDots, measure);

  const canvas = document.createElement("canvas");
  canvas.width = widthDots;
  canvas.height = Math.ceil(height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "top";

  for (const op of ops) {
    if (op.kind === "text") {
      ctx.font = op.font;
      ctx.textAlign = op.align;
      ctx.fillText(op.text, op.x, op.y);
    } else if (op.kind === "rule") {
      ctx.lineWidth = op.thickness;
      ctx.setLineDash(op.dashed ? [7, 5] : []);
      ctx.beginPath();
      ctx.moveTo(PAD, op.y);
      ctx.lineTo(widthDots - PAD, op.y);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  return canvas;
}

/** Black/white dot rows (1 = print) from a canvas. Threshold keeps text crisp. */
export function canvasToRows(canvas, threshold = 150) {
  const { width, height } = canvas;
  const data = canvas.getContext("2d").getImageData(0, 0, width, height).data;
  const bytesPerRow = width / 8;
  const rows = new Uint8Array(bytesPerRow * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const gray = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      if (gray < threshold) rows[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { rows, bytesPerRow, height };
}

/**
 * ESC/POS bytes for one receipt: reset, raster image, feed, optional cut.
 * @param {object} sale
 * @param {{ rollMm?: number, cut?: boolean }} [options]
 */
export async function buildReceiptJob(sale, { rollMm = 56, cut = true } = {}) {
  await ensureReceiptFonts();
  const canvas = renderReceiptCanvas(sale, printDotsForRoll(rollMm));
  const { rows, bytesPerRow, height } = canvasToRows(canvas);

  const out = [];
  out.push(0x1b, 0x40); // ESC @ reset
  out.push(0x1b, 0x61, 0); // left align
  for (let start = 0; start < height; start += ROW_CHUNK) {
    const count = Math.min(ROW_CHUNK, height - start);
    // GS v 0 m xL xH yL yH: raster bit image, normal density
    out.push(0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, (bytesPerRow >> 8) & 0xff, count & 0xff, (count >> 8) & 0xff);
    const from = start * bytesPerRow;
    for (let i = from; i < from + count * bytesPerRow; i += 1) out.push(rows[i]);
  }
  out.push(0x1b, 0x64, 3); // ESC d 3: feed 3 lines
  if (cut) out.push(0x1d, 0x56, 66, 0); // GS V 66 0: feed to cutter and cut (ignored if none fitted)
  return new Uint8Array(out);
}
