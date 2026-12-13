import type { Account, BookData } from './types';

export function requiresReview(account: Account): boolean {
  return Boolean((account as Account & { reviewRequired?: boolean }).reviewRequired);
}
export function classificationReviewCount(book: BookData, asOf?: string): number {
  const accountIds = new Set(book.accounts.filter(requiresReview).map((account) => account.id));
  const posted = book.journals.filter((journal) => journal.status === 'posted' && (!asOf || journal.date <= asOf));
  const reversed = new Set(posted.map((journal) => journal.reversalOf).filter(Boolean));
  return posted.filter((journal) => !journal.reversalOf && !reversed.has(journal.id) && journal.lines.some((line) => accountIds.has(line.accountId))).length;
}
export const reviewNotice = 'Some imported expenses retain their original classification and await review. Profit and equity may change after review.';
