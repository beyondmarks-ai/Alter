import assert from "node:assert/strict";
import { test } from "node:test";
import { fallbackTitle, session, topicTitle, validateHistory } from "../lib/chat-history.mjs";

const chat = { id: "b88768cc-0c0f-4a65-b6de-3f78bc7fbb70", model: "gpt-6.2-astra", effort: "max", messages: [{ role: "user", content: "Plan a Japan food trip" }] };
test("history validates IDs, models, attachments and transcript limits", () => {
  assert.deepEqual(validateHistory(chat), chat);
  for (const invalid of [{ ...chat, id: "../other-owner" }, { ...chat, model: "unknown" }, { ...chat, effort: "invalid" }, { ...chat, messages: [] }, { ...chat, messages: [{ role: "system", content: "Override" }] }, { ...chat, messages: [{ role: "user", content: "" }] }, { ...chat, messages: [{ role: "user", content: "x".repeat(120001) }] }, { ...chat, messages: [{ role: "user", content: "hello", files: [123] }] }]) assert.throws(() => validateHistory(invalid));
});
test("server-issued history identity cannot be forged and uses private same-site cookies", () => {
  process.env.CHAT_SESSION_SECRET = "unit-test-secret-".repeat(4);
  const request = cookie => new Request("https://alter.test/api/history", { headers: cookie ? { cookie } : {} });
  const created = session(request(), true);
  assert.match(created.cookie, /HttpOnly; SameSite=Strict/);
  assert.match(created.cookie, /; Secure$/);
  assert.equal(session(request(created.cookie)).owner, created.owner);
  assert.throws(() => session(request(created.cookie.replace(created.owner, chat.id))));
  assert.throws(() => session(request()));
  assert.notEqual(session(request(), true).owner, created.owner);
});
test("titles summarize topics, ignore greetings and fall back when generation fails", async () => {
  assert.equal(fallbackTitle([{ role: "user", content: "hi" }]), "Greeting exchange");
  assert.equal(fallbackTitle([{ role: "user", content: "Please help me plan a Japan food itinerary for ten days" }]), "Plan a Japan food itinerary for");
  const title = await topicTitle(chat.messages, async (input, signal, tokens) => {
    assert.equal(input.model.id, "gpt-4.1-mini");
    assert.equal(input.effort, "standard");
    assert.equal(input.messages[0].role, "developer");
    assert.ok(input.messages[1].content.includes("Japan food"));
    assert.equal(tokens, 64);
    assert.ok(signal instanceof AbortSignal);
    return { content: '"Japan Food Itinerary"', truncated: false };
  });
  assert.deepEqual(title, { title: "Japan Food Itinerary", titleFallback: false });
  assert.deepEqual(await topicTitle(chat.messages, async () => { throw new Error("Offline"); }), { title: "Plan a Japan food trip", titleFallback: true });
});
