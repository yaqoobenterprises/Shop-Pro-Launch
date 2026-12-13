import { assertOpenDate } from './journal';
import { businessDate, positiveMinor, sumMinor } from './money';
import type { Allocation, BookData } from './types';

export function allocationActiveAt(allocation: Allocation, asOf?: string): boolean {
  return (!asOf || allocation.date <= asOf) && (!allocation.voidedDate || Boolean(asOf && asOf < allocation.voidedDate));
}

/** Check the complete dated history so a backdated replacement cannot overallocate the past. */
export function validateAllocationHistory(book: BookData): void {
  for (const allocation of book.allocations) {
    positiveMinor(allocation.amount); businessDate(allocation.date);
    if (allocation.voidedDate) {
      businessDate(allocation.voidedDate);
      if (allocation.voidedDate < allocation.date || !allocation.voidReason?.trim()) throw new Error('Allocation reversal requires a reason and cannot precede its source.');
    }
  }
  for (const doc of book.documents) {
    const changes = new Map<string, number[]>();
    for (const item of book.allocations.filter(allocation => allocation.documentId === doc.id || allocation.paymentId === doc.id)) {
      changes.set(item.date, [...(changes.get(item.date) ?? []), item.amount]);
      if (item.voidedDate) changes.set(item.voidedDate, [...(changes.get(item.voidedDate) ?? []), -item.amount]);
    }
    let balance = 0;
    for (const [, amounts] of [...changes].sort(([a], [b]) => a.localeCompare(b))) {
      balance = sumMinor([balance, ...amounts]);
      if (balance < 0 || balance > doc.total) throw new Error('Allocation exceeds the document outstanding or unallocated payment at its business date.');
    }
  }
}

export function reverseAllocation(book: BookData, id: string, date: string, reason: string): BookData {
  assertOpenDate(book, date);
  const original = book.allocations.find(item => item.id === id);
  if (!original) throw new Error('Allocation does not exist.');
  if (original.voidedDate) throw new Error('Allocation has already been reversed.');
  if (date < original.date || !reason.trim()) throw new Error('Allocation reversal requires a reason and cannot precede its source.');
  const next = { ...book, allocations: book.allocations.map(item => item.id === id ? { ...item, voidedDate: date, voidReason: reason.trim() } : item) };
  validateAllocationHistory(next);
  return next;
}
