import { createClient } from '@supabase/supabase-js';
function reply(res, status, body) {
  res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body));
}
export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return reply(res, 405, { error: 'Method not allowed.' }); }
  if (typeof req.headers.authorization !== 'string' || !req.headers.authorization.startsWith('Bearer ')) return reply(res, 401, { error: 'Sign in as the owner first.' });
  let body = req.body;
  if (typeof body === 'string') try { body = JSON.parse(body); } catch { body = null; }
  if (!body || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId || '') || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 160
    || typeof body.email !== 'string' || body.email.length > 254 || !['CASHIER', 'MANAGER'].includes(body.role)) return reply(res, 400, { error: 'Enter a staff name, email and supported role.' });
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const publicKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  const adminKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !publicKey || !adminKey) return reply(res, 503, { error: 'Owner invitations require server-side Supabase configuration.' });
  try {
    const requester = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: req.headers.authorization } } });
    const prepared = await requester.rpc('finance_staff_prepare', { p_request: body.requestId, p_email: body.email, p_name: body.name, p_role: body.role });
    if (prepared.error) return reply(res, /allowance|limit/i.test(prepared.error.message) ? 429 : 403, { error: prepared.error.message });
    if (['READY', 'ALREADY_MEMBER'].includes(prepared.data.state)) return reply(res, 200, { status: prepared.data.state, userId: prepared.data.userId, invitationLink: null });
    let userId = prepared.data.userId, invitationLink = null;
    if (!prepared.data.emailConfirmed) {
      const site = process.env.SHOP_PRO_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');
      if (!site) return reply(res, 503, { error: 'Configure the trusted shop sign-in URL before creating invitation links.' });
      const redirect = new URL('/signin', site);
      if (redirect.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(redirect.hostname)) return reply(res, 503, { error: 'The configured shop sign-in URL must use HTTPS.' });
      const admin = createClient(url, adminKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const generated = await admin.auth.admin.generateLink({ type: 'invite', email: prepared.data.email, options: { data: { full_name: body.name.trim() }, redirectTo: redirect.href } });
      if (generated.error || !generated.data?.user?.id || !generated.data.properties?.action_link) return reply(res, 502, { error: 'The invitation link could not be prepared. No link was returned; check access before retrying.' });
      if (userId && userId !== generated.data.user.id) return reply(res, 409, { error: 'The invitation identity changed. Ask the owner to review this account.' });
      const link = new URL(generated.data.properties.action_link);
      if (link.origin !== new URL(url).origin || !link.pathname.endsWith('/auth/v1/verify') || link.searchParams.get('type') !== 'invite') return reply(res, 502, { error: 'The invitation link could not be verified.' });
      if (link.searchParams.get('redirect_to') !== redirect.href) return reply(res, 503, { error: 'Allow the configured shop sign-in URL in Supabase Auth redirects before inviting staff.' });
      userId = generated.data.user.id; invitationLink = link.href;
    }
    const finished = await requester.rpc('finance_staff_finish', { p_request: body.requestId, p_user: userId });
    if (finished.error) return reply(res, 403, { error: finished.error.message });
    // The one-time link is never stored in a database, audit log or chat history.
    return reply(res, 200, { status: 'READY', userId, invitationLink });
  } catch { return reply(res, 503, { error: 'Staff access could not be confirmed. Reload the staff list before retrying.' }); }
}
