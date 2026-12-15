import { setModuleRegion, type ShopRegion } from "../regional/region";
import { buildReportsWorkbook, type ReportsWorkbookInput } from "../components/reports/buildReportsWorkbook";
import { buildPremiumXlsx } from "../lib/premiumXlsx";
self.onmessage = (event: MessageEvent<{ input: ReportsWorkbookInput; region: ShopRegion }>) => {
  try {
    setModuleRegion(event.data.region);
    const workbook = buildReportsWorkbook(event.data.input);
    const bytes = buildPremiumXlsx(workbook.sheets);
    const buffer = bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer : Uint8Array.from(bytes).buffer;
    self.postMessage({ bytes: buffer, fileName: workbook.fileName }, { transfer: [buffer] });
  } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : "The workbook could not be created." }); }
};
