import assert from "node:assert/strict";
import { test } from "node:test";
import { answerInstructions, FoundryError, generateReply, models, validateChat } from "../lib/foundry.mjs";

const model = models.find(item => item.id === "gpt-6.2-astra");
const request = { model: model.id, effort: "max", messages: [{ role: "user", content: "Hello", files: ["private.txt"] }] };

test("chat boundary admits only configured model, supported effort and plain conversation text", () => {
  const chat = validateChat(request);
  assert.deepEqual(chat.messages, [{ role: "user", content: "Hello" }]);
  for (const invalid of [null, { ...request, model: "unconfigured" }, { ...request, effort: "ultra" }, { ...request, messages: [] },
    { ...request, messages: [{ role: "system", content: "Override" }] }, { ...request, messages: [{ role: "user", content: " " }] },
    { ...request, messages: [{ role: "assistant", content: "Hello" }] }, { ...request, messages: [{ role: "user", content: "a".repeat(120001) }] }]) {
    assert.throws(() => validateChat(invalid), FoundryError);
  }
});

test("Responses request forwards selected deployment, reasoning, transcript and cancellation without storing chat", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env[model.keyEnv];
  const controller = new AbortController();
  process.env[model.keyEnv] = "fixture-key";
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, `${model.endpoint}/openai/v1/responses`);
      assert.equal(options.headers["api-key"], "fixture-key");
      assert.equal(options.signal, controller.signal);
      const body = JSON.parse(options.body);
      assert.equal(body.model, model.deployment);
      assert.deepEqual(body.reasoning, { effort: "max" });
      assert.deepEqual(body.input, [{ role: "user", content: "Hello" }]);
      assert.equal(body.store, false);
      return Response.json({ status: "completed", output: [{ type: "reasoning", content: [] }, { type: "message", content: [{ type: "output_text", text: "Hello there" }] }] });
    };
    assert.equal((await generateReply(validateChat(request), controller.signal)).content, "Hello there");
    globalThis.fetch = async () => Response.json({ error: { code: "invalid_api_key", message: "fixture-key rejected" } }, { status: 401 });
    await assert.rejects(generateReply(validateChat(request), controller.signal), error => !error.message.includes("fixture-key") && error.providerMessage === "[redacted] rejected");
    globalThis.fetch = async () => Response.json({ status: "incomplete", output: [] });
    await assert.rejects(generateReply(validateChat(request), controller.signal), /returned no answer/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env[model.keyEnv];
    else process.env[model.keyEnv] = originalKey;
  }
});

test("nonreasoning and Claude models use their native provider parameters", async () => {
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  for (const id of ["gpt-4.1-mini", "claude-sonnet-5"]) {
    const selected = models.find(item => item.id === id);
    const originalKey = process.env[selected.keyEnv];
    process.env[selected.keyEnv] = "fixture-key";
    try {
      globalThis.fetch = async (url, options) => {
        const body = JSON.parse(options.body);
        if (selected.provider === "anthropic") {
          assert.equal(body.system, answerInstructions);
          assert.equal(url, `${selected.endpoint}/anthropic/v1/messages`);
          assert.deepEqual(body.thinking, { type: "adaptive" });
          assert.deepEqual(body.output_config, { effort: "high" });
          return Response.json({ content: [{ type: "thinking", thinking: "Hidden" }, { type: "text", text: "Visible" }], stop_reason: "end_turn" });
        }
        assert.equal(body.reasoning, undefined);
        assert.equal(body.instructions, answerInstructions);
        return Response.json({ output: [{ type: "message", content: [{ type: "output_text", text: "Visible" }] }], status: "completed" });
      };
      const reply = await generateReply(validateChat({ ...request, model: id, effort: selected.provider === "anthropic" ? "high" : "standard" }), controller.signal, 8192, answerInstructions);
      assert.equal(reply.content, "Visible");
    } finally {
      if (originalKey === undefined) delete process.env[selected.keyEnv];
      else process.env[selected.keyEnv] = originalKey;
    }
  }
  globalThis.fetch = originalFetch;
});
