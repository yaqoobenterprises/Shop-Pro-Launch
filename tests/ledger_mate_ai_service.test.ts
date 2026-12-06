import { afterEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("../src/lib/supabase", () => ({
  getSupabaseClient: () => ({ auth: { getSession } }),
}));

import { sendLedgerMateMessage } from "../src/services/ledgerMateAiService";

describe("LedgerMate streaming client", () => {
  it('sends conversation messages without uploading browser-generated financial context', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'session-token' } }, error: null });
    const fetch = vi.fn(async () => Response.json({ reply: 'Server-derived answer', model: 'test' }));
    vi.stubGlobal('fetch', fetch);
    await sendLedgerMateMessage([{role:'user',content:'Income today?'}], 'Private browser balance 999999', vi.fn());
    const request = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(request[1].body))).toEqual({messages:[{role:'user',content:'Income today?'}]});
  });
  it("handles CRLF event separators split across byte chunks", async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: "session-token" } }, error: null });
    const encoder = new TextEncoder();
    const responseBody = new ReadableStream<Uint8Array>({ start(controller) {
      for (const text of ['event: delta\r', '\ndata: {"delta":"Exact .91"}\r', '\n\r', '\nevent: done\r\ndata: {"done":true}\r', '\n\r', '\n']) controller.enqueue(encoder.encode(text));
      controller.close();
    } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(responseBody, { headers: { "Content-Type": "text/event-stream" } })));
    await expect(sendLedgerMateMessage([{ role: "user", content: "Question" }], "Context", vi.fn())).resolves.toMatchObject({ reply: "Exact .91" });
  });
  it("does not send a cancelled question after waiting for a session token", async () => {
    let finish!: (value: unknown) => void;
    getSession.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const controller = new AbortController();
    const promise = sendLedgerMateMessage([{ role: "user", content: "Question" }], "Context", vi.fn(), controller.signal);
    controller.abort(); finish({ data: { session: { access_token: "session-token" } }, error: null });
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).not.toHaveBeenCalled();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    getSession.mockReset();
  });

  it("treats the server's done event as successful stream completion", async () => {
    getSession.mockResolvedValue({
      data: { session: { access_token: "session-token" } },
      error: null,
    });
    const encoder = new TextEncoder();
    const responseBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('event: delta\ndata: {"delta":"Rs 530.00"}\n\n'));
        controller.enqueue(encoder.encode('event: done\ndata: {"model":"openai/gpt-oss-20b"}\n\n'));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(responseBody, {
      status: 200,
      headers: { "Content-Type": "text/event-stream; charset=utf-8" },
    })));
    const deltas: string[] = [];

    await expect(sendLedgerMateMessage(
      [{ role: "user", content: "Aaj ki sale?" }],
      "Verified sales: Rs 530.00",
      (delta) => deltas.push(delta),
    )).resolves.toEqual({ reply: "Rs 530.00", model: "openai/gpt-oss-20b" });
    expect(deltas).toEqual(["Rs 530.00"]);
  });
});
