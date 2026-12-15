import { decimalToMinorUnits } from "./decimalMoney";
import type { Category } from "../types/ledger";

export interface PaperRegisterRow {
  date: string;
  type: "income" | "expense";
  amountPaisa: number;
  description: string;
  categoryId?: string;
}
export interface RegisterPreview { rowNumber: number; row?: PaperRegisterRow; error?: string }

function parseCsv(source: string): string[][] {
  const records: string[][] = [];
  let fields: string[] = [];
  let field = "", quoted = false, afterQuote = false;
  const endField = () => { fields.push(field.trim()); field = ""; afterQuote = false; };
  const endRow = () => { endField(); records.push(fields); fields = []; };
  const text = source.replace(/^\uFEFF/, "");
  if (text.length > 8_000_000) throw new Error("Choose a smaller register to import.");
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index++; }
      else if (char === '"') { quoted = false; afterQuote = true; }
      else field += char;
    } else if (char === ",") endField();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      endRow();
    } else if (char === '"' && !field.trim() && !afterQuote) { field = ""; quoted = true; }
    else if (afterQuote && (char === " " || char === "\t")) continue;
    else if (char === '"' || afterQuote) throw new Error("Check the CSV quoting on row " + (records.length + 1) + ".");
    else field += char;
  }
  if (quoted) throw new Error("A quoted CSV field is missing its closing quote.");
  if (field || fields.length) endRow();
  return records;
}

export function previewPaperRegister(source: string, today: string, categories: Category[]): RegisterPreview[] {
  const records = parseCsv(source).map((cells, index) => ({ cells, rowNumber: index + 1 }))
    .filter(record => record.cells.some(Boolean));
  if (records[0]?.cells[0].toLowerCase() === "date") records.shift();
  if (records.length > 10_000) throw new Error("An import can contain up to 10,000 rows.");
  const categoryByName = new Map(categories.filter(row => row.is_active).map(row => [row.kind + ":" + row.name.toLowerCase(), row.id]));
  return records.map(({ cells, rowNumber }) => {
    const invalid = (error: string) => ({ rowNumber, error });
    if (cells.length < 3 || cells.length > 4) return invalid("Use three or four columns.");
    const [date, description, amount, typed = ""] = cells;
    const parsed = new Date(date + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== date || date > today || date.startsWith("0000")) return invalid("Choose a valid business date through today.");
    if (!description || description.length > 2000) return invalid("Enter a description of up to 2,000 characters.");
    const explicit = typed.toLowerCase();
    if (explicit && explicit !== "income" && explicit !== "expense") return invalid("Use income or expense.");
    const money = decimalToMinorUnits(amount);
    if (money.error || !money.minor) return invalid("Enter a nonzero amount with up to two decimal places.");
    if (money.minor < 0 && explicit === "income") return invalid("A negative amount cannot be classified as income.");
    const type = money.minor < 0 || explicit === "expense" ? "expense" : "income";
    return { rowNumber, row: { date, description, type, amountPaisa: Math.abs(money.minor),
      categoryId: categoryByName.get(type + ":" + description.toLowerCase()) } };
  });
}
