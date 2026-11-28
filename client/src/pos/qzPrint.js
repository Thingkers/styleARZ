/**
 * Direct printing through QZ Tray (free helper app on the computer the printer is attached to).
 * Sends the receipt as a raster image in raw ESC/POS, so the printer driver's page orientation
 * and fonts are never involved. Settings are per computer (localStorage).
 */
import qz from "qz-tray";
import { buildReceiptJob } from "./receiptRaster";

export const QZ_DOWNLOAD_URL = "https://qz.io/download/";
export const DEFAULT_QZ_PRINTER = "XP-365B";

const KEYS = {
  printer: "sa-qz-printer",
  cut: "sa-qz-cut",
  auto: "sa-qz-auto",
};

export function getQzSettings() {
  return {
    printerName: localStorage.getItem(KEYS.printer) || DEFAULT_QZ_PRINTER,
    cut: localStorage.getItem(KEYS.cut) !== "0",
    autoPrint: localStorage.getItem(KEYS.auto) === "1",
  };
}

export function saveQzSettings(patch) {
  if (patch.printerName !== undefined) localStorage.setItem(KEYS.printer, String(patch.printerName || DEFAULT_QZ_PRINTER));
  if (patch.cut !== undefined) localStorage.setItem(KEYS.cut, patch.cut ? "1" : "0");
  if (patch.autoPrint !== undefined) localStorage.setItem(KEYS.auto, patch.autoPrint ? "1" : "0");
}

let anonymousSetup = false;
let connecting = null;

function setupAnonymous() {
  if (anonymousSetup) return;
  // Unsigned mode: QZ Tray asks the user to allow this site once (tick "Remember" to stop the prompt).
  qz.security.setCertificatePromise((resolve) => resolve());
  qz.security.setSignaturePromise(() => (resolve) => resolve());
  anonymousSetup = true;
}

/** Connects to QZ Tray on this computer. Throws an error flagged `qzConnection` when it is not running. */
export async function connectQz() {
  setupAnonymous();
  if (qz.websocket.isActive()) return;
  if (!connecting) {
    connecting = qz.websocket
      .connect({ retries: 1, delay: 1 })
      .catch(() => {
        const err = new Error(`QZ Tray is not running on this computer. Install it from ${QZ_DOWNLOAD_URL} and open it.`);
        err.qzConnection = true;
        throw err;
      })
      .finally(() => {
        connecting = null;
      });
  }
  return connecting;
}

/** Name of the installed Windows printer that matches the query (e.g. "XP-365B"). */
export async function findQzPrinter(query) {
  await connectQz();
  const found = await qz.printers.find(query || DEFAULT_QZ_PRINTER);
  const name = Array.isArray(found) ? found[0] : found;
  if (!name) {
    throw new Error(`No Windows printer matches "${query || DEFAULT_QZ_PRINTER}". Check the name in Windows Settings → Printers.`);
  }
  return name;
}

function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/** Sends raw ESC/POS bytes to the named printer. */
export async function printRawBytes(printerName, bytes) {
  await connectQz();
  const config = qz.configs.create(printerName);
  await qz.print(config, [{ type: "raw", format: "command", flavor: "base64", data: bytesToBase64(bytes) }]);
}

/** Prints one sale on this computer's printer with the saved settings. Returns the printer name used. */
export async function printSaleDirect(sale, rollMm = 56) {
  const settings = getQzSettings();
  const printer = await findQzPrinter(settings.printerName);
  const bytes = await buildReceiptJob(sale, { rollMm, cut: settings.cut });
  await printRawBytes(printer, bytes);
  return printer;
}
