const PREFIX = "SA";
const BODY_MIN = 7;

// Code 128 bar/space widths for symbol values 0..105 (start A/B/C = 103/104/105), then stop (106).
const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312",
  "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222",
  "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131",
  "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321",
  "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121",
  "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224",
  "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114",
  "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112",
  "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113",
  "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412",
  "211214", "211232",
];
const CODE128_STOP = "2331112";
const START_B = 104;
const START_C = 105;
const CODE_C = 99;
const CODE_B = 100;

function checkDigit(body) {
  const digits = String(body).replace(/\D/g, "");
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const fromRight = digits.length - 1 - i;
    sum += Number(digits[i]) * (fromRight % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function makeBarcode(seq) {
  const body = String(Math.max(0, Math.floor(Number(seq) || 0))).padStart(BODY_MIN, "0");
  return `${PREFIX}${body}${checkDigit(body)}`;
}

function isValidStyleBarcode(code) {
  const match = /^SA(\d{4,})$/.exec(String(code || ""));
  if (!match) return false;
  const digits = match[1];
  const body = digits.slice(0, -1);
  return checkDigit(body) === Number(digits.slice(-1));
}

function takenBarcodes(db) {
  const taken = new Set();
  (db.inventoryItems || []).forEach((item) => taken.add(String(item.barcode || "").toUpperCase()));
  // Active quick-label drafts reserve barcodes until they are converted or deleted.
  (db.labelDrafts || []).forEach((draft) => {
    if (draft && draft.status !== "converted") taken.add(String(draft.barcode || "").toUpperCase());
  });
  return taken;
}

// Allocates the next unique SA barcode and advances db.inventorySeq.
function allocateBarcode(db) {
  if (!Number.isFinite(db.inventorySeq)) db.inventorySeq = 1000;
  const taken = takenBarcodes(db);
  let code;
  do {
    db.inventorySeq += 1;
    code = makeBarcode(db.inventorySeq);
  } while (taken.has(code.toUpperCase()));
  return code;
}

function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[ch]);
}

function digitRunAt(str, index) {
  let count = 0;
  while (index + count < str.length && str.charCodeAt(index + count) >= 48 && str.charCodeAt(index + count) <= 57) {
    count += 1;
  }
  return count;
}

/**
 * Optimal Code 128B/C hybrid encoding (ISO/IEC 15417).
 * Uses double-density Code 128C for runs of 4+ digits (e.g. SA00011853 → 112 modules
 * instead of 145), making every bar ~30% wider and far easier to scan on 203 dpi thermal labels.
 */
function code128Symbols(text) {
  const value = String(text);
  if (!value.length) throw new Error("Nothing to encode.");
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code < 32 || code > 126) throw new Error("Barcode contains characters Code 128 cannot print.");
  }

  const symbols = [];
  let i = 0;
  const startDigits = digitRunAt(value, 0);
  let inC = startDigits >= 4 || (startDigits === value.length && startDigits >= 2 && startDigits % 2 === 0);
  symbols.push(inC ? START_C : START_B);

  while (i < value.length) {
    if (inC) {
      const digits = digitRunAt(value, i);
      if (digits >= 2) {
        symbols.push(Number(value.slice(i, i + 2)));
        i += 2;
      } else {
        symbols.push(CODE_B);
        inC = false;
      }
    } else {
      const digits = digitRunAt(value, i);
      // Switch to Code C if 4+ digits remain (or an even run to the end).
      if (digits >= 4 || (digits >= 2 && i + digits === value.length && digits % 2 === 0)) {
        // If odd number of digits, emit one digit in Code B first so the rest pair cleanly.
        if (digits % 2 === 1) {
          symbols.push(value.charCodeAt(i) - 32);
          i += 1;
        }
        symbols.push(CODE_C);
        inC = true;
      } else {
        symbols.push(value.charCodeAt(i) - 32);
        i += 1;
      }
    }
  }

  let sum = symbols[0];
  for (let idx = 1; idx < symbols.length; idx += 1) sum += symbols[idx] * idx;
  symbols.push(sum % 103);
  return symbols;
}

// Returns a standalone Code 128 SVG with crisp bars and human-readable text below.
function code128Svg(text, options = {}) {
  const moduleWidth = Math.min(6, Math.max(1, Number(options.scale) || 2));
  const barHeight = Math.min(300, Math.max(20, Number(options.height) || 64));
  const showText = options.text !== false;
  const quiet = 4 * moduleWidth;
  const symbols = code128Symbols(text);
  const widths = [];
  symbols.forEach((symbol) => {
    CODE128_PATTERNS[symbol].split("").forEach((w) => widths.push(Number(w)));
  });
  CODE128_STOP.split("").forEach((w) => widths.push(Number(w)));

  const totalModules = widths.reduce((sum, w) => sum + w, 0);
  const width = totalModules * moduleWidth + quiet * 2;
  const textHeight = showText ? 20 : 0;
  const height = barHeight + textHeight + 4;

  let x = quiet;
  const bars = [];
  widths.forEach((w, index) => {
    const span = w * moduleWidth;
    if (index % 2 === 0) bars.push(`<rect x="${x}" y="1" width="${span}" height="${barHeight}"/>`);
    x += span;
  });

  const label = showText
    ? `<text x="${width / 2}" y="${barHeight + 17}" text-anchor="middle" font-family="Menlo, Consolas, monospace" font-size="15" font-weight="700" fill="#000">${escapeXml(text)}</text>`
    : "";

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Barcode ${escapeXml(text)}">` +
    `<rect width="100%" height="100%" fill="#fff"/><g fill="#000" shape-rendering="crispEdges">${bars.join("")}</g>${label}</svg>`
  );
}

module.exports = {
  PREFIX,
  checkDigit,
  makeBarcode,
  isValidStyleBarcode,
  allocateBarcode,
  code128Svg,
  code128Symbols,
  CODE128_PATTERNS,
};
