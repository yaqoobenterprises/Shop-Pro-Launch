import { afterEach, describe, expect, it, vi } from "vitest";
import handler from "../api/ai-chat.js";

const userId = "11111111-1111-1111-1111-111111111111";
const membership = { user_id: userId, organization_id: "22222222-2222-2222-2222-222222222222", role: "OWNER", is_active: true };

function guardResponse(input: RequestInfo | URL) {
  const url = String(input);
  if (url.endsWith('/rpc/ledger_mate_begin')) return Response.json({ allowed: true, businessDate: '2026-12-06' });
  if (url.endsWith('/rpc/ledger_mate_snapshot')) return Response.json({ source: 'authorized_cashbook_snapshot', asOf: '2026-12-06T12:00:00Z',
    businessDate: '2026-12-06', periods: [], accounts: [] });
  if (url.endsWith('/rpc/ledger_mate_finish')) return Response.json(null);
  return null;
}

function responseStub() {
  const headers: Record<string, string> = {};
  return {
    headers,
    statusCode: 0,
    headersSent: false,
    output: "",
    setHeader(name: string, value: string) { headers[name] = value; },
    write(value: string) { this.output += value; this.headersSent = true; },
    end(value = "") { this.output += value; this.headersSent = true; },
  };
}

function authenticatedFetch(groqResponse?: Response) {
  return vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("/auth/v1/user")) return Response.json({ id: userId });
    if (String(input).includes("/rest/v1/organization_members?")) return Response.json([membership]);
    const guard = guardResponse(input); if (guard) return guard;
    return groqResponse || new Response("provider down", { status: 503 });
  });
}

describe("LedgerMate Groq API boundary", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    { rows: [] }, { rows: [{ ...membership, is_active: false }] },
    { rows: [{ ...membership, user_id: "other-user" }] }, { rows: [{ ...membership, role: "ADMIN" }] },
  ])("denies AI access without an active canonical shop membership: %j", async ({ rows }) => {
    vi.stubEnv("SUPABASE_URL", "https://tenant.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "public-key");
    vi.stubEnv("GROQ_API_KEY", "server-only-key");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/auth/v1/user")) return Response.json({ id: userId });
      return Response.json(rows);
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = responseStub();
    await handler({ method: "POST", headers: { authorization: "Bearer valid" },
      body: { messages: [{ role: "user", content: "Income?" }], context: "" } } as never, res as never);
    expect(res.statusCode).toBe(403);
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes("api.groq.com"))).toBe(true);
  });

  it.each([401, 403, 503])('does not contact the AI provider when membership verification fails (%s)', async status => {
    vi.stubEnv("SUPABASE_URL", "https://tenant.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "public-key");
    vi.stubEnv("GROQ_API_KEY", "server-only-key");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/auth/v1/user") ? Response.json({ id: userId }) : new Response("denied", { status }));
    vi.stubGlobal("fetch", fetchMock);
    const res = responseStub();
    await handler({ method: "GET", headers: { authorization: "Bearer valid" } } as never, res as never);
    expect(res.statusCode).toBe(status);
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes("api.groq.com"))).toBe(true);
  });

  it("rejects invalid sessions before accessing Groq", async () => {
    vi.stubEnv("SUPABASE_URL", "https://tenant.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "public-key");
    vi.stubEnv("GROQ_API_KEY", "server-only-key");
    const fetchMock = vi.fn(async () => new Response("unauthorized", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = responseStub();

    await handler({ method: "POST", headers: { authorization: "Bearer expired" }, body: { messages: [{ role: "user", content: "Hi" }], context: "" } } as never, res as never);

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.output).error).toContain("session is invalid");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("validates chat input before sending a provider request", async () => {
    vi.stubEnv("SUPABASE_URL", "https://tenant.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "public-key");
    vi.stubEnv("GROQ_API_KEY", "server-only-key");
    const fetchMock = authenticatedFetch();
    vi.stubGlobal("fetch", fetchMock);
    const res = responseStub();

    await handler({ method: "POST", headers: { authorization: "Bearer valid" }, body: { messages: [{ role: "system", content: "bad role" }], context: "" } } as never, res as never);

    expect(res.statusCode).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("streams authenticated Groq output and exposes the configured model", async () => {
    vi.stubEnv("SUPABASE_URL", "https://tenant.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "public-key");
    vi.stubEnv("GROQ_API_KEY", "server-only-key");
    vi.stubEnv("GROQ_MODEL", "openai/gpt-oss-20b");
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Rs 1,250.00"}}]}\n\ndata: [DONE]\n\n'));
        controller.close();
      },
    });
    const fetchMock = authenticatedFetch(new Response(body, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = responseStub();

    await handler({ method: "POST", headers: { authorization: "Bearer valid" }, body: { messages: [{ role: "user", content: "Income?" }], context: "verified data" } } as never, res as never);

    expect(res.statusCode).toBe(200);
    expect(res.headers["Content-Type"]).toContain("text/event-stream");
    expect(res.output).toContain('event: delta\ndata: {"delta":"Rs 1,250.00"}');
    expect(res.output).toContain('event: done\ndata: {"done":true,"model":"openai/gpt-oss-20b"}');
    expect(fetchMock).toHaveBeenCalledTimes(6);
    const membershipRequest = fetchMock.mock.calls[1][1] as RequestInit;
    expect(membershipRequest.headers).toMatchObject({ Authorization: "Bearer valid", apikey: "public-key" });
    const providerRequest = fetchMock.mock.calls.find(([url]) => String(url).includes('/chat/completions'))![1] as RequestInit;
    expect((providerRequest.headers as Record<string, string>).Authorization).toBe("Bearer server-only-key");
    expect(String(providerRequest.body)).toContain('authorized_cashbook_snapshot');
    expect(String(providerRequest.body)).not.toContain('verified data');
  });

  it("reports ready only when the configured model is available", async () => {
    vi.stubEnv("SUPABASE_URL", "https://tenant.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "public-key");
    vi.stubEnv("GROQ_API_KEY", "server-only-key");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/auth/v1/user")) return Response.json({ id: userId });
      if (String(input).includes("/rest/v1/organization_members?")) return Response.json([membership]);
      const guard = guardResponse(input); if (guard) return guard;
      return new Response(JSON.stringify({ data: [{ id: "openai/gpt-oss-20b", active: true }] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = responseStub();

    await handler({ method: "GET", headers: { authorization: "Bearer valid" } } as never, res as never);

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.output)).toMatchObject({ status: "ready", model: "openai/gpt-oss-20b", provider: "Groq" });
    expect(fetchMock).toHaveBeenCalledTimes(5);
    const providerRequest = fetchMock.mock.calls.find(([url]) => String(url).includes('/v1/models'))!;
    expect(providerRequest[0]).toBe("https://api.groq.com/openai/v1/models");
    expect((providerRequest[1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer server-only-key" });
  });

  it("reports offline when Groq does not list the configured model", async () => {
    vi.stubEnv("SUPABASE_URL", "https://tenant.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "public-key");
    vi.stubEnv("GROQ_API_KEY", "server-only-key");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/auth/v1/user")) return Response.json({ id: userId });
      if (String(input).includes("/rest/v1/organization_members?")) return Response.json([membership]);
      const guard = guardResponse(input); if (guard) return guard;
      return new Response(JSON.stringify({ data: [{ id: "openai/gpt-oss-120b", active: true }] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = responseStub();

    await handler({ method: "GET", headers: { authorization: "Bearer valid" } } as never, res as never);

    expect(res.statusCode).toBe(503);
    expect(JSON.parse(res.output).error).toContain("configured model");
  });

  it("returns a clear temporary rate-limit error without claiming a response", async () => {
    vi.stubEnv("SUPABASE_URL", "https://tenant.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "public-key");
    vi.stubEnv("GROQ_API_KEY", "server-only-key");
    const fetchMock = authenticatedFetch(new Response("rate limited", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = responseStub();

    await handler({ method: "POST", headers: { authorization: "Bearer valid" }, body: { messages: [{ role: "user", content: "Income?" }], context: "verified data" } } as never, res as never);

    expect(res.statusCode).toBe(429);
    expect(JSON.parse(res.output).error).toContain("rate limit");
    expect(res.headers["Content-Type"]).toContain("application/json");
  });

  it('honours durable quota denial before contacting the inference provider', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://tenant.supabase.co'); vi.stubEnv('SUPABASE_ANON_KEY', 'public-key'); vi.stubEnv('GROQ_API_KEY', 'server-only-key');
    const fallback = authenticatedFetch();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/rpc/ledger_mate_begin')
      ? Response.json({ allowed: false, retryAfterSeconds: 60 }) : fallback(input));
    vi.stubGlobal('fetch', fetchMock);
    const res = responseStub();
    await handler({ method: 'POST', headers: { authorization: 'Bearer valid' }, body: { messages: [{ role: 'user', content: 'Income today?' }] } } as never, res as never);
    expect(res.statusCode).toBe(429); expect(res.headers['Retry-After']).toBe('60');
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('api.groq.com'))).toBe(false);
  });

  it.each([403, 503])('fails closed and releases its lease when the server snapshot fails (%s)', async status => {
    vi.stubEnv('SUPABASE_URL', 'https://tenant.supabase.co'); vi.stubEnv('SUPABASE_ANON_KEY', 'public-key'); vi.stubEnv('GROQ_API_KEY', 'server-only-key');
    const fallback = authenticatedFetch();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/rpc/ledger_mate_snapshot')
      ? Response.json({ code: status === 403 ? '42501' : 'PGRST202' }, { status }) : fallback(input));
    vi.stubGlobal('fetch', fetchMock);
    const res = responseStub();
    await handler({ method: 'POST', headers: { authorization: 'Bearer valid' }, body: {
      messages: [{ role: 'user', content: 'Income today?' }], context: 'Invented balance 999999',
    } } as never, res as never);
    expect(res.statusCode).toBe(status);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('api.groq.com'))).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/rpc/ledger_mate_finish'))).toBe(true);
  });
});
