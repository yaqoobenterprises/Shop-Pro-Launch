export class AiBoundaryError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
async function databaseRpc(req, endpoint, body) {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) throw new AiBoundaryError(503, 'Server authentication is not configured.');
  let response;
  try { response = await fetch(`${url}/rest/v1/rpc/${endpoint}`, { method: 'POST', headers: { apikey: key, Authorization: req.headers.authorization, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) }); }
  catch { throw new AiBoundaryError(503, 'The authorized bookkeeping context is temporarily unavailable.'); }
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (/allowance reached/i.test(result?.message || '')) throw new AiBoundaryError(429, 'The shop AI allowance is reached. Wait before trying again.');
    if (/expired or revoked/i.test(result?.message || '')) throw new AiBoundaryError(401, 'Your session has expired or was revoked. Sign in again.');
    if (/bounded period|explicit report periods/i.test(result?.message || '')) throw new AiBoundaryError(400, 'Choose at most three report periods of up to one year each, through today.');
    if (response.status === 401 || response.status === 403 || result?.code === 'P0001') throw new AiBoundaryError(403, 'An active owner or manager membership and required MFA are needed to use financial AI.');
    throw new AiBoundaryError(503, 'Server bookkeeping authorization is unavailable. Ask the owner to complete the server update.');
  }
  return result;
}
export async function loadAuthorizedContext(req, periods = []) {
  const result = await databaseRpc(req, 'finance_ai_context', { p_periods: periods });
  if (result?.source !== 'SERVER_DATABASE' || typeof result.asOf !== 'string' || !Array.isArray(result.periods)) throw new AiBoundaryError(503, 'The server context could not be verified.');
  function displayAmounts(value) {
    if (Array.isArray(value)) return value.map(displayAmounts);
    if (!value || typeof value !== 'object') return value;
    const output = {};
    for (const [field, entry] of Object.entries(value)) {
      output[field] = displayAmounts(entry);
      if (field.endsWith('Minor') && typeof entry === 'string' && /^-?\d+$/.test(entry)) {
        const amount = BigInt(entry), absolute = amount < 0n ? -amount : amount;
        output[field.slice(0, -5) + 'Display'] = `Rs ${amount < 0n ? '-' : ''}${(absolute / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${(absolute % 100n).toString().padStart(2, '0')}`;
      }
    }
    return output;
  }
  const context = JSON.stringify(displayAmounts(result));
  if (context.length > 40000) throw new AiBoundaryError(413, 'The report context is too large. Ask about fewer periods.');
  return context;
}
export async function reserveAssistantUsage(req, units) { await databaseRpc(req, 'finance_ai_reserve', { p_units: units }); }
