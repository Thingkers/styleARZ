import PrinterSettingsForm from "./PrinterSettingsForm";

/** Printer roll sizes for barcode labels and invoices, reachable by any admin. */
export default function PrinterRolls() {
  return (
    <div className="admin-settings">
      <PrinterSettingsForm />
    </div>
  );
}
