/**
 * Direct printing through QZ Tray (free helper app on the shop computer).
 * Sends the receipt as raw ESC/POS to the Windows printer, so the printer driver's
 * page orientation is never involved. Requires QZ Tray running on that PC.
 */
import qz from "qz-tray";
import { bytesToBase64 } from "./receiptBytes";

export const QZ_DOWNLOAD_URL = "https://qz.io/download/";
export const DEFAULT_QZ_PRINTER = "XP-365B";

let anonymousSetup = false;
let connecting = null;

function setupAnonymous() {
  if (anonymousSetup) return;
  // Unsigned mode: QZ Tray asks the user to allow this site (tick "Remember" to stop the prompt).
  qz.security.setCertificatePromise((resolve) => resolve());
  qz.security.setSignaturePromise(() => (resolve) => resolve());
  anonymousSetup = true;
}

export async function connectQz() {
  setupAnonymous();
  if (qz.websocket.isActive()) return;
  if (!connecting) {
    connecting = qz.websocket
      .connect({ retries: 1, delay: 1 })
      .catch(() => {
        throw new Error(
          `QZ Tray is not running on this computer. Install it from ${QZ_DOWNLOAD_URL}, open it, then try again.`
        );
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

/** Sends raw ESC/POS bytes to the printer. */
export async function printRawBytes(printerName, bytes) {
  await connectQz();
  const config = qz.configs.create(printerName);
  await qz.print(config, [{ type: "raw", format: "command", flavor: "base64", data: bytesToBase64(bytes) }]);
}
