import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler from "../api/ai-chat.js";

function responseStub() {
  const headers: Record<string, string> = {};
  return {
    headers, statusCode: 0, headersSent: false, output: "",
    setHeader(key: string, value: string) { headers[key] = value; },
    write(value: string) { this.output += value; this.headersSent = true; },
    end(value = "") { this.output += value; this.headersSent = true; },
  };
}
const upstream = (provider?: Response) => vi.fn(async (url: string, _options?: RequestInit) => {
  if (url.endsWith("/auth/v1/user")) return Response.json({});
  if (url.endsWith("/ledgermate_available")) return Response.json(true);
  if (url.endsWith("/begin_ledgermate_request")) {
    return Response.json({ requestId: "verified-lease", context: { periods: [{ totals: { income_paisa: "125000" } }] } });
  }
  if (url.endsWith("/finish_ledgermate_request")) return new Response(null, { status: 204 });
  return provider ?? new Response(null, { status: 503 });
});
const body = { messages: [{ role: "user", content: "Income?" }], periods: [{ startDate: "2026-12-01", endDate: "2026-12-01" }] };
async function run(method: string, payload?: unknown) {
  const res = responseStub();
  await handler({ method, headers: { authorization: "Bearer session" }, body: payload } as never, res as never);
  return res;
}

describe("LedgerMate server boundary", () => {
  beforeEach(() => {
    vi.stubEnv("LEDGERMATE_ENABLED", "true");
    vi.stubEnv("SUPABASE_URL", "https://shop.example.test");
    vi.stubEnv("SUPABASE_ANON_KEY", "publishable-key");
    vi.stubEnv("GROQ_API_KEY", "server-only-key");
    vi.stubEnv("GROQ_MODEL", "openai/gpt-oss-20b");
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("keeps inference off before explicit release enablement", async () => {
    vi.stubEnv("LEDGERMATE_ENABLED","false");
    const fetch = upstream();
    vi.stubGlobal("fetch", fetch);
    expect((await run("POST",body)).statusCode).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("checks the authentication claim before reserving a lease", async () => {
    const fetch = upstream().mockResolvedValueOnce(new Response(null,{ status: 401 }));
    vi.stubGlobal("fetch",fetch);
    expect((await run("POST",body)).statusCode).toBe(401);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("validates the message shape before reserving a lease", async () => {
    const fetch = upstream();
    vi.stubGlobal("fetch",fetch);
    expect((await run("POST",{ ...body, messages: [{ role: "system", content: "Invalid role" }] })).statusCode).toBe(400);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("streams a reply grounded in server totals and releases the lease", async () => {
    const fetch = upstream(new Response('data: {"choices":[{"delta":{"content":"Rs 1,250.00"}}]}\n\ndata: [DONE]\n\n'));
    vi.stubGlobal("fetch",fetch);
    const res = await run("POST",{ ...body, context: "client-only amount" });
    expect(res.statusCode).toBe(200);
    expect(res.output).toContain('event: delta\ndata: {"delta":"Rs 1,250.00"}');
    expect(res.output).toContain("event: done");
    const [,reserve,provider,release] = fetch.mock.calls;
    expect(JSON.parse(String(reserve[1]?.body))).toMatchObject({ p_periods: body.periods });
    expect(provider[1]?.body).toContain("125000");
    expect(provider[1]?.body).not.toContain("client-only amount");
    expect(provider[1]?.headers).toMatchObject({ Authorization: "Bearer server-only-key" });
    expect(release[0]).toContain("/finish_ledgermate_request");
  });

  it("uses entitlement for status without calling the provider", async () => {
    const fetch = upstream();
    vi.stubGlobal("fetch",fetch);
    expect(JSON.parse((await run("GET")).output)).toMatchObject({ status: "ready", model: "openai/gpt-oss-20b" });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][0]).toContain("/ledgermate_available");
  });

  it.each([403,429])("blocks the provider for server response %s", async status => {
    const fetch = upstream().mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(new Response(null,{ status }));
    vi.stubGlobal("fetch",fetch);
    expect((await run("POST",body)).statusCode).toBe(status);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
