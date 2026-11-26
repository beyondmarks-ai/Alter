import { test } from "node:test";
import assert from "node:assert/strict";
import { dashboardRequest, dashboardModelFetch } from "../lib/dashboard-account.mjs";
import { session } from "../lib/chat-history.mjs";

test("dashboard authentication guards model transport, denies locked models and isolates user history", async () => {
  const original = globalThis.fetch;
  const secret = process.env.CHAT_SESSION_SECRET;
  process.env.CHAT_SESSION_SECRET = "test-session-secret".repeat(4);
  const calls = [];
  let id = "a".repeat(64);
  let allowed = true;
  try {
    globalThis.fetch = async (url, options) => {
      calls.push({ url, options });
      if (options.method === "POST") { assert.equal(options.headers.Cookie, "beyondmarks_session=test.signature"); assert.equal(options.headers["api-key"], undefined); return Response.json({ output: [] }); }
      return Response.json({ user: { id, credits: 5, verified: true }, models: [{ id: "gpt-4.1", cost: 1, allowed }] });
    };
    const unsigned = new Request("http://localhost/api/chat");
    assert.equal((await dashboardRequest(unsigned, () => { throw new Error("Must not run"); })).status, 401);
    assert.equal(calls.length, 0);
    const request = new Request("http://localhost/api/chat", { headers: { cookie: "beyondmarks_session=test.signature; unrelated=private" } });
    let first;
    await dashboardRequest(request, async () => { first = session(request).owner; assert.equal((await dashboardModelFetch({ id: "gpt-4.1" }, { input: "Hi" })).status, 200); return Response.json({ ok: true }); });
    assert.equal(calls.filter(call => call.options.method === "POST").length, 1);
    allowed = false; id = "b".repeat(64);
    await dashboardRequest(request, async () => { assert.notEqual(session(request).owner, first); assert.equal((await dashboardModelFetch({ id: "gpt-4.1" }, {})).status, 403); return Response.json({ ok: true }); });
    assert.equal(calls.filter(call => call.options.method === "POST").length, 1);
  } finally { globalThis.fetch = original; if (secret === undefined) delete process.env.CHAT_SESSION_SECRET; else process.env.CHAT_SESSION_SECRET = secret; }
});
