import { randomUUID } from 'node:crypto';
import { resolveLedgerMatePeriods } from '../shared/ledgerMatePeriods.js';

export class LedgerMateAccessError extends Error {
  constructor(status, message, retryAfter) { super(message); this.status = status; this.retryAfter = retryAfter; }
}

function cloudConfig(authorization, signal) {
  return {
    signal,
    url: (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, ''),
    headers: { apikey: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY,
      Authorization: authorization, 'Content-Type': 'application/json' },
  };
}

async function rpc(config, name, args, timeout = 8000) {
  let response;
  try {
    response = await fetch(`${config.url}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: config.headers, body: JSON.stringify(args),
      signal: config.signal ? AbortSignal.any([config.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
    });
  } catch { throw new LedgerMateAccessError(503, 'AI authorization or ledger data could not be verified. Please retry.'); }
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const denied = response.status === 401 || response.status === 403 || error.code === '42501';
    throw new LedgerMateAccessError(denied ? 403 : 503, denied
      ? 'Active shop access, a valid session and required MFA verification are needed to use AI.'
      : 'AI safeguards or ledger data are unavailable. Ask the administrator to verify the release setup.');
  }
  try { return await response.json(); }
  catch { throw new LedgerMateAccessError(503, 'AI returned an incomplete authorization or ledger response.'); }
}

export function ledgerMateQuery(messages, businessDate) {
  const question = messages.at(-1).content;
  const resolution = resolveLedgerMatePeriods(question, messages.slice(0, -1), businessDate);
  let terms = [];
  if (/colou?r(?:ed)?\s*print/i.test(question)) terms = ['colour', 'color'];
  else if (/stamp\s*paper|\bstamp\b/i.test(question)) terms = ['stamp'];
  else if (/printing|\bprint\b|photocopy|photostat|\bcopy\b/i.test(question)) terms = ['print', 'copy', 'photocopy', 'photostat'];
  else if (/lamination/i.test(question)) terms = ['lamination'];
  else if (/spiral\s*binding|binding/i.test(question)) terms = ['binding', 'spiral'];
  const allTimeRanking = resolution.periods.length === 0 && terms.length === 0 &&
    /\b(most|highest|top|sab se zyada|best)\b/i.test(question) && /\b(income|earning|kamai|service|category)\b/i.test(question);
  return { p_periods: allTimeRanking ? [{ allTime: true, summaryOnly: true }] : resolution.periods.map(({ startDate, endDate }) => ({ startDate, endDate })), p_terms: terms,
    p_balances: /\b(balance|cash|bank|wallet|ra[ss]?id|account)\b/i.test(question),
    p_details: !allTimeRanking && /\b(detail|details|complete|all|show|list|entries|records|transaction)\b/i.test(question) };
}

export function createLedgerMateRequest(authorization, signal) {
  const config = cloudConfig(authorization, signal), requestId = randomUUID();
  let attempted = false;
  return {
    async begin(kind) {
      attempted = true;
      const result = await rpc(config, 'ledger_mate_begin', { p_request: requestId, p_kind: kind });
      if (result?.allowed === false && Number.isInteger(result.retryAfterSeconds)) {
        throw new LedgerMateAccessError(429, 'Your AI usage limit is reached. Please wait before trying again.',
          Math.min(86400, Math.max(1, result.retryAfterSeconds)));
      }
      if (result?.allowed !== true || !/^\d{4}-\d{2}-\d{2}$/.test(result.businessDate || '')) {
        throw new LedgerMateAccessError(503, 'AI authorization returned an incomplete response.');
      }
      return result.businessDate;
    },
    async context(messages, businessDate) {
      const result = await rpc(config, 'ledger_mate_snapshot', { p_request: requestId, ...ledgerMateQuery(messages, businessDate) });
      if (result?.source !== 'authorized_cashbook_snapshot' || !Array.isArray(result.periods) || !Array.isArray(result.accounts) ||
          typeof result.asOf !== 'string' || result.businessDate !== businessDate) {
        throw new LedgerMateAccessError(503, 'The server ledger snapshot could not be verified.');
      }
      const context = JSON.stringify(result);
      if (context.length > 40000) throw new LedgerMateAccessError(413, 'This ledger result is too large. Ask for a shorter period or fewer details.');
      return context;
    },
    async finish() {
      if (!attempted) return;
      // Failed acknowledgement never refunds the durable usage count. A lease
      // expires after 90 seconds if its explicit release cannot be confirmed.
      try { await rpc({ ...config, signal: undefined }, 'ledger_mate_finish', { p_request: requestId }, 3000); } catch { /* Lease expiry is the fallback. */ }
    },
  };
}
