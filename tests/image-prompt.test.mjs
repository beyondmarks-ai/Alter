import assert from "node:assert/strict";
import { test } from "node:test";
import { FoundryError, models } from "../lib/foundry.mjs";
import { enhanceImagePrompt } from "../lib/image-prompt.mjs";

test("image enhancement validates prompts, preserves input and uses a bounded text-only model request", async () => {
  const model = models.find(item => item.id === "gpt-4.1-mini");
  const fetch = globalThis.fetch;
  const key = process.env[model.keyEnv];
  process.env[model.keyEnv] = "fixture-key";
  const signal = new AbortController().signal;
  try {
    for (const value of [null, {}, { prompt: " " }, { prompt: "a".repeat(4001), model: model.id }, { prompt: "A mug", model: "unknown" }]) await assert.rejects(enhanceImagePrompt(value, signal), FoundryError);
    globalThis.fetch = async (url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(options.signal, signal);
      assert.equal(body.store, false);
      assert.equal(body.max_output_tokens, 2048);
      assert.equal(body.tools, undefined);
      assert.equal(body.reasoning, undefined);
      assert.deepEqual(body.input, [{ role: "user", content: 'Orange mug with the text "Alter"' }]);
      assert.match(body.instructions, /exact requested visible text/);
      return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: ' Orange ceramic mug with the text "Alter", soft studio lighting. ' }] }] });
    };
    assert.deepEqual(await enhanceImagePrompt({ model: model.id, prompt: ' Orange mug with the text "Alter" ' }, signal), { prompt: 'Orange ceramic mug with the text "Alter", soft studio lighting.' });
    for (const reply of [{ status: "incomplete", text: "Partial prompt" }, { status: "completed", text: "a".repeat(4001) }, { status: "completed", text: " " }]) {
      globalThis.fetch = async () => Response.json({ status: reply.status, output: [{ type: "message", content: [{ type: "output_text", text: reply.text }] }] });
      await assert.rejects(enhanceImagePrompt({ prompt: "A mug", model: model.id }, signal), FoundryError);
    }
  } finally {
    globalThis.fetch = fetch;
    if (key === undefined) delete process.env[model.keyEnv]; else process.env[model.keyEnv] = key;
  }
});
