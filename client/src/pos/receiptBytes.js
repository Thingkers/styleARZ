import { prettyDateTime } from "../format";

/**
 * ESC/POS receipt for thermal rolls (Xprinter XP-365B and similar).
 * Sent as raw bytes, so the printer driver never rotates or rescales the page.
 * Text only, ASCII only (the printer's built-in code page has no ৳ or Bangla).
 */

const ESC = 0x1b;
const GS = 0x1d;

const CMD = {
  init: [ESC, 0x40],
  left: [ESC, 0x61, 0],
  center: [ESC, 0x61, 1],
  boldOn: [ESC, 0x45, 1],
  boldOff: [ESC, 0x45, 0],
  normal: [GS, 0x21, 0],
  big: [GS, 0x21, 0x11],
};

/** Columns that fit the printable width of a roll (8 dots per mm, Font A is 12 dots wide). */
export function columnsForRoll(rollMm) {
  const printable = Math.max(30, Number(rollMm) || 56) - 8;
  return Math.max(20, Math.floor((printable * 8) / 12));
}

/** Plain-ASCII text the printer can show: accents folded, anything else becomes "?". */
export function asciiText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\x20-\x7e]/g, "?");
}

/** Money for the printer: "Tk 3,000". The ৳ sign is not in the printer's character set. */
export function taka(value) {
  const amount = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Number(value) || 0);
  return `Tk ${amount}`;
}

/** Word-wrap to a column width. Long words are split. */
export function wrap(text, cols) {
  const words = asciiText(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    let rest = word;
    while (rest.length > cols) {
      if (line) {
        lines.push(line);
        line = "";
      }
      lines.push(rest.slice(0, cols));
      rest = rest.slice(cols);
    }
    if (!line) line = rest;
    else if (line.length + 1 + rest.length <= cols) line += ` ${rest}`;
    else {
      lines.push(line);
      line = rest;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/** "Left ........ Right" filling the full width. */
export function leftRight(left, right, cols) {
  const l = asciiText(left);
  const r = asciiText(right);
  const space = Math.max(1, cols - l.length - r.length);
  return `${l}${" ".repeat(space)}${r}`;
}

function rule(cols, char = "-") {
  return char.repeat(cols);
}

function pad(label, width = 9) {
  return asciiText(label).padEnd(width, " ");
}

/**
 * Lines for one invoice. Each line: { text, align?, bold?, big? }.
 * @param {object} sale  same shape the POS invoice uses
 * @param {number} cols  characters per line
 */
export function receiptLines(sale, cols) {
  const lines = [];
  const add = (text, opts = {}) => lines.push({ text, ...opts });
  const dashed = () => add(rule(cols));
  const money = taka;

  add("STYLEARZ", { align: "center", bold: true, big: true });
  add("Point of sale invoice", { align: "center" });
  dashed();

  const meta = [
    ["Receipt", sale.receiptNo || sale.id],
    ["Date", prettyDateTime(sale.createdAt)],
    ["Payment", sale.paymentMethod || "cash"],
  ];
  if (sale.customerPhone) meta.push(["Phone", sale.customerPhone]);
  for (const [label, value] of meta) {
    if (value) wrap(String(value), Math.max(8, cols - 10)).forEach((part, index) => add(index ? `${" ".repeat(10)}${part}` : `${pad(label, 10)}${part}`));
  }
  dashed();

  for (const line of sale.items || []) {
    const qty = Number(line.qty || 0);
    const name = [line.name, line.color, line.size].filter(Boolean).join(" ");
    wrap(name || "Item", cols).forEach((part) => add(part, { bold: true }));
    const details = [line.barcode].filter(Boolean).join(" ");
    if (details) add(asciiText(details));
    add(leftRight(`  ${qty} x ${money(line.price)}`, money(line.lineTotal), cols));
  }
  dashed();

  const unitCount = (sale.items || []).reduce((sum, line) => sum + Number(line.qty || 0), 0);
  add(leftRight("Items", String(unitCount), cols));
  add(leftRight("Subtotal", money(sale.subtotal), cols));
  if (Number(sale.discount) > 0) {
    const percent = Number(sale.discountPercent) > 0 ? ` (${sale.discountPercent}%)` : sale.offerPercent ? ` (${sale.offerPercent}%)` : "";
    add(leftRight(`Discount${percent}`, `-${money(sale.discount)}`, cols));
  }
  add(rule(cols, "="));
  add(leftRight("TOTAL", money(sale.total), cols), { bold: true });
  dashed();

  const notes = [];
  if (sale.offerKind === "inaugural") {
    notes.push(`Grand opening guest #${sale.offerSlot} - ${sale.offerPercent}% today${sale.lifetimePercent ? ` + lifetime ${sale.lifetimePercent}%` : ""}.`);
  }
  if (sale.offerKind === "lifetime") notes.push(`Lifetime inauguration discount ${sale.lifetimePercent || sale.offerPercent}%.`);
  if (sale.giftEligible) notes.push(`Special gift eligible (Tk ${sale.giftMinSubtotal || 5000}+).`);
  if (sale.note) notes.push(`Note: ${sale.note}`);
  for (const note of notes) wrap(note, cols).forEach((part) => add(part, { align: "center" }));
  if (notes.length) add("");
  for (const part of wrap("Thank you for shopping with StyleARZ.", cols)) add(part, { align: "center" });
  return lines;
}

function toBytes(text) {
  const out = [];
  for (let i = 0; i < text.length; i += 1) out.push(text.charCodeAt(i) & 0xff);
  return out;
}

/**
 * Full job: reset, receipt lines, feed so the tear-off clears the head.
 * @returns {Uint8Array}
 */
export function buildReceiptBytes(sale, rollMm = 56, feedLines = 4) {
  const cols = columnsForRoll(rollMm);
  const bytes = [...CMD.init];
  for (const line of receiptLines(sale, cols)) {
    bytes.push(...(line.align === "center" ? CMD.center : CMD.left));
    bytes.push(...(line.bold ? CMD.boldOn : []));
    bytes.push(...(line.big ? CMD.big : CMD.normal));
    bytes.push(...toBytes(line.text), 0x0a);
    bytes.push(...CMD.normal, ...CMD.boldOff, ...CMD.left);
  }
  bytes.push(ESC, 0x64, Math.max(0, Math.min(10, feedLines)));
  return new Uint8Array(bytes);
}

/** Base64 of the bytes, which is what QZ Tray expects for raw jobs. */
export function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}
