import { Archive, Download, FileInput, HardDrive, Upload } from "lucide-react";

interface RecoveryToolsProps {
  exportingDevice: boolean;
  restoringDevice: boolean;
  exportingRecords: boolean;
  onExportDevice: () => void;
  onRestoreDevice: () => void;
  onImport: () => void;
  onExportRecords: (format: "csv" | "json") => void;
}

export function RecoveryTools({
  exportingDevice, restoringDevice, exportingRecords,
  onExportDevice, onRestoreDevice, onImport, onExportRecords,
}: RecoveryToolsProps) {
  return (
    <section className="workspace-panel settings-section recovery-tools" aria-labelledby="recovery-title">
      <h2 id="recovery-title">Data & recovery</h2>
      <p className="text-sm text-text-muted">Device recovery, transaction exports and cloud database backups are different. Keep private copies and verify recovery before relying on a backup.</p>
      <article className="recovery-tool">
        <span className="recovery-tool__icon"><HardDrive size={23} aria-hidden="true" /></span>
        <div>
          <h3>On this device</h3>
          <div className="recovery-tool__actions">
            <button className="button button-primary" type="button" onClick={onExportDevice} disabled={exportingDevice || restoringDevice}>
              <Download size={16} aria-hidden="true" />
              {exportingDevice ? "Preparing…" : "Download recovery file"}
            </button>
            <button className="button button-secondary" type="button" onClick={onRestoreDevice} disabled={restoringDevice || exportingDevice}>
              <Upload size={16} aria-hidden="true" />
              {restoringDevice ? "Restoring…" : "Restore from file"}
            </button>
          </div>
          <details>
            <summary>What this file includes</summary>
            <p>Queued transactions and offline drafts from this shop on this device. Desktop app files may also include the local shop database. Cloud records need a separate backup. Keep recovery files private.</p>
          </details>
        </div>
      </article>
      <article className="recovery-tool">
        <span className="recovery-tool__icon"><Archive size={23} aria-hidden="true" /></span>
        <div>
          <h3>Transaction exports</h3>
          <div className="recovery-tool__actions">
            <button className="button button-secondary" type="button" disabled={exportingRecords} onClick={() => onExportRecords("csv")}>
              <Download size={16} aria-hidden="true" />Export CSV
            </button>
            <button className="button button-secondary" type="button" disabled={exportingRecords} onClick={() => onExportRecords("json")}>
              <Download size={16} aria-hidden="true" />Export JSON
            </button>
            {exportingRecords && <span role="status">Preparing export…</span>}
          </div>
          <details><summary>Export details</summary><p>Cloud records, including voided entries. Record exports are not a complete database backup.</p></details>
        </div>
      </article>
      <article className="recovery-tool">
        <span className="recovery-tool__icon"><FileInput size={23} aria-hidden="true" /></span>
        <div>
          <h3>Paper register</h3>
          <button className="button button-secondary" type="button" onClick={onImport}>
            <Upload size={16} aria-hidden="true" />Import register
          </button>
        </div>
      </article>
    </section>
  );
}
