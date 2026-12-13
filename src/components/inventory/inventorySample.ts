import { getKarachiBusinessDate } from "../../lib/dates";
import type { InventoryCatalog, InventoryDocument, loadInventoryDetail, loadInventoryDocuments, loadInventoryItemHistory, loadInventoryOutstanding } from "../../services/inventoryService";

const hours = 3_600_000;
const dateOffset = (days: number) => getKarachiBusinessDate(Date.now() + days * 24 * hours);
const catalog: InventoryCatalog = {
  items: [
    { id: "paper", name: "A4 paper · 80 gsm", kind: "stock", unit: "ream", quantity: "34", value_paisa: 1_972_000 },
    { id: "labels", name: "Thermal labels · 50 mm", kind: "stock", unit: "roll", quantity: "18", value_paisa: 531_000 },
    { id: "printing", name: "Colour printing", kind: "service", unit: "page", quantity: "0", value_paisa: 0 },
  ],
  components: [],
  parties: [
    { id: "ali", name: "Ali Traders", kind: "customer" },
    { id: "school", name: "Park Road School", kind: "customer" },
    { id: "paper-mill", name: "Metro Paper Supply", kind: "vendor" },
    { id: "labels-co", name: "City Label Works", kind: "vendor" },
  ],
  accounts: [],
};

function sampleDocuments(): InventoryDocument[] {
  const common = { cogs_paisa: 0, payment_revision: 0, reversal_id: null, reversed_on: null, reversal_reason: null, note: null };
  return [
    { ...common, id: "sale-42", document_number: 42, kind: "sale", party_id: "ali", reference: "INV-042",
      business_date: dateOffset(-3), due_date: dateOffset(-1), total_paisa: 1_248_000, paid_paisa: 500_000, due_paisa: 748_000, cogs_paisa: 696_000 },
    { ...common, id: "purchase-41", document_number: 41, kind: "purchase", party_id: "paper-mill", reference: "PM-209",
      business_date: dateOffset(-5), due_date: dateOffset(6), total_paisa: 2_668_000, paid_paisa: 1_000_000, due_paisa: 1_668_000 },
    { ...common, id: "sale-40", document_number: 40, kind: "sale", party_id: "school", reference: "SCH-118",
      business_date: dateOffset(-6), due_date: null, total_paisa: 429_000, paid_paisa: 429_000, due_paisa: 0, cogs_paisa: 174_000 },
    { ...common, id: "sale-39", document_number: 39, kind: "sale", party_id: "ali", reference: "INV-039",
      business_date: dateOffset(-12), due_date: null, total_paisa: 572_000, paid_paisa: 572_000, due_paisa: 0, cogs_paisa: 290_000 },
  ];
}

export async function loadSampleCatalog() { return catalog; }

export const loadSampleDocuments: typeof loadInventoryDocuments = async (_shop, filter, _page, partyId) => ({
  documents: sampleDocuments().filter(row => (!partyId || row.party_id === partyId) &&
    (filter === "activity" || (row.kind === (filter === "receivable" ? "sale" : "purchase") && row.due_paisa > 0))),
  more: false,
});

const quantities: Record<string, [string, number]> = {
  "sale-42": ["12", 104_000], "purchase-41": ["46", 58_000], "sale-40": ["3", 143_000], "sale-39": ["5", 114_400],
};

export const loadSampleDetail: typeof loadInventoryDetail = async (_shop, id) => {
  const document = sampleDocuments().find(row => row.id === id);
  if (!document) throw new Error("Sample document unavailable.");
  const [quantity, price] = quantities[document.id];
  return {
    document,
    lines: [{ id, item_name: "A4 paper · 80 gsm", item_unit: "ream", quantity, unit_price_paisa: price, total_paisa: document.total_paisa }],
    payments: document.paid_paisa ? [{
      id, document_id: id, account_id: "cash", amount_paisa: document.paid_paisa, business_date: document.business_date,
      reverses_payment_id: null, reversal_reason: null, payment_accounts: { name: "Cash Drawer" },
    }] : [],
    movements: [],
  };
};

export const loadSampleHistory: typeof loadInventoryItemHistory = async (_shop, itemId) => itemId !== "paper" ? [] : sampleDocuments().map(row => ({
  id: row.id,
  quantity_change: row.kind === "purchase" ? quantities[row.id][0] : `-${quantities[row.id][0]}`,
  value_change_paisa: row.kind === "purchase" ? row.total_paisa : -row.cogs_paisa,
  reverses_movement_id: null,
  inventory_lines: { inventory_documents: { business_date: row.business_date, document_number: row.document_number } },
  inventory_document_reversals: null,
}));

export const loadSampleOutstanding: typeof loadInventoryOutstanding = async (_shop, partyId) => {
  const outstanding = sampleDocuments().filter(row => row.due_paisa > 0 && (!partyId || row.party_id === partyId));
  const subtotal = (kind: "sale" | "purchase") => {
    const rows = outstanding.filter(row => row.kind === kind);
    return { count: rows.length, amount: rows.reduce((total, row) => total + row.due_paisa, 0) };
  };
  return { receivables: subtotal("sale"), payables: subtotal("purchase") };
};
