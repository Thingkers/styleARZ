import { useEffect, useState } from "react";
import { api } from "../api";
import { loadPrinterSettings } from "../pages/admin/printerSettings";
import { getQzSettings, printSaleDirect } from "./qzPrint";

const POLL_MS = 4000;
const RETRY_MS = 60000;

/**
 * Desk printer: when auto-print is on in Printer rolls, prints receipts that phones and tablets
 * queued (sales made without QZ Tray). Runs on any admin page; does nothing when off.
 */
export default function ReceiptQueue() {
  const [status, setStatus] = useState("");

  useEffect(() => {
    let alive = true;
    let busy = false;
    let roll = 56;
    let rollLoaded = false;
    const printing = new Set();
    const done = new Set();
    const retryAt = new Map();

    async function tick() {
      if (!alive || busy || !getQzSettings().autoPrint) return;
      busy = true;
      try {
        if (!rollLoaded) {
          // Only admins can read printer settings; visitors never reach this line.
          const printer = await loadPrinterSettings();
          roll = Number(printer?.invoice?.w) || 56;
          rollLoaded = true;
        }
        const { sales = [] } = await api("/api/pos/print-queue");
        for (const sale of sales) {
          if (!alive) break;
          if (done.has(sale.id) || printing.has(sale.id)) continue;
          if ((retryAt.get(sale.id) || 0) > Date.now()) continue;
          printing.add(sale.id);
          const label = sale.receiptNo || sale.id;
          try {
            const printer = await printSaleDirect(sale, roll);
            done.add(sale.id);
            api(`/api/pos/sales/${encodeURIComponent(sale.id)}/printed`, { method: "POST" }).catch(() => {});
            if (alive) setStatus(`Printed ${label} on ${printer}.`);
          } catch (err) {
            retryAt.set(sale.id, Date.now() + RETRY_MS);
            if (alive) setStatus(`Could not print ${label}: ${err.message || "unknown error"}`);
          } finally {
            printing.delete(sale.id);
          }
        }
      } catch {
        // Not signed in, or offline: try again on the next tick.
      } finally {
        busy = false;
      }
    }

    const timer = setInterval(tick, POLL_MS);
    tick();
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (!status) return null;
  return (
    <div className="receipt-queue-status" role="status" onClick={() => setStatus("")} title="Click to dismiss">
      {status}
    </div>
  );
}
