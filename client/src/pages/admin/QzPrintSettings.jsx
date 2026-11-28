import { useState } from "react";
import { QZ_DOWNLOAD_URL, connectQz, findQzPrinter, getQzSettings, printSaleDirect, saveQzSettings } from "../../pos/qzPrint";

/** Sample sale for the test print. Uses the same fields as a real invoice. */
function sampleSale() {
  return {
    id: "TEST",
    receiptNo: "TEST-0001",
    createdAt: new Date().toISOString(),
    paymentMethod: "cash",
    items: [
      { name: "Men Hoodie", color: "Ivory", size: "M", barcode: "SA0000001", qty: 1, price: 1500, lineTotal: 1500 },
      { name: "পাঞ্জাবি Premium Linen", color: "Beige", size: "L", barcode: "SA0000002", qty: 2, price: 1500, lineTotal: 3000 },
    ],
    subtotal: 4500,
    discount: 0,
    total: 4500,
  };
}

/** Direct receipt printing on this computer (QZ Tray). Saved per browser on this computer. */
export default function QzPrintSettings() {
  const [settings, setSettings] = useState(getQzSettings);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  function update(patch) {
    saveQzSettings(patch);
    setSettings((current) => ({ ...current, ...patch }));
  }

  async function check() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await connectQz();
      const printer = await findQzPrinter(settings.printerName);
      setNotice(`QZ Tray is running. Printer found: ${printer}.`);
    } catch (err) {
      setError(err.message || "Could not reach QZ Tray.");
    } finally {
      setBusy(false);
    }
  }

  async function testPrint() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const printer = await printSaleDirect(sampleSale(), 56);
      setNotice(`Test receipt sent to ${printer}. Check the paper: it should be upright and the cut should happen.`);
    } catch (err) {
      setError(err.message || "Test print failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-settings-card">
      <h2>Receipt printing on this computer</h2>
      <p className="muted">
        Receipts are printed as pictures, so the Windows printer settings (orientation, stock) do not matter. This needs
        the free QZ Tray app on the computer the printer is plugged into:{" "}
        <a href={QZ_DOWNLOAD_URL} target="_blank" rel="noreferrer">
          {QZ_DOWNLOAD_URL}
        </a>
        . Install it once, open it, then click Test print. The first time, QZ Tray asks to allow this site: tick “Remember
        this decision”.
      </p>
      <div className="printer-job-grid">
        <label>
          Windows printer name
          <input
            value={settings.printerName}
            onChange={(event) => update({ printerName: event.target.value })}
            placeholder="XP-365B"
          />
        </label>
        <label className="printer-check">
          <input type="checkbox" checked={settings.cut} onChange={(event) => update({ cut: event.target.checked })} />
          Cut paper after each receipt (needs the printer’s cutter)
        </label>
        <label className="printer-check">
          <input
            type="checkbox"
            checked={settings.autoPrint}
            onChange={(event) => update({ autoPrint: event.target.checked })}
          />
          Print phone and tablet sales here automatically (use on the one computer at the printer)
        </label>
      </div>
      <div className="admin-settings-actions">
        <button className="btn line" type="button" onClick={check} disabled={busy}>
          Check QZ Tray and printer
        </button>
        <button className="btn solid" type="button" onClick={testPrint} disabled={busy}>
          {busy ? "Printing…" : "Test print"}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
    </section>
  );
}
