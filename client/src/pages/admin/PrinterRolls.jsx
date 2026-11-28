import PrinterSettingsForm from "./PrinterSettingsForm";
import QzPrintSettings from "./QzPrintSettings";

/** Printer roll sizes for barcode labels and invoices, reachable by any admin. */
export default function PrinterRolls() {
  return (
    <div className="admin-settings">
      <PrinterSettingsForm />
      <QzPrintSettings />
    </div>
  );
}
