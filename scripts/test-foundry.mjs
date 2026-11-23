import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { generateReply, models, validateChat } from "../lib/foundry.mjs";

process.loadEnvFile(".env.local");
const pendingOnly = process.argv.includes("--pending");
const results = pendingOnly ? JSON.parse(await readFile("evidence/foundry-model-tests.json", "utf8")).results : [];
const needsTest = (model, effort) => !pendingOnly || !results.some(row => row.model === model.id && row.effort === effort && row.passed);
const queue = models.filter(model => model.efforts.some(effort => needsTest(model, effort)));
const prompt = "What is 19 + 23? Reply only with the number 42.";

async function worker() {
  while (queue.length) {
    const model = queue.shift();
    for (const effort of model.efforts) {
      if (!needsTest(model, effort)) continue;
      const start = Date.now();
      const previous = results.findIndex(row => row.model === model.id && row.effort === effort);
      const attempt = previous < 0 ? 1 : (results[previous].attempt || 1) + 1;
      if (previous >= 0) results.splice(previous, 1);
      try {
        const chat = validateChat({ model: model.id, effort, messages: [{ role: "user", content: prompt }] });
        const reply = await generateReply(chat, AbortSignal.timeout(90_000), 2048);
        assert.match(reply.content, /\b42\b/, "Expected an arithmetic answer containing 42");
        assert.equal(reply.truncated, false, "Response was truncated");
        results.push({ model: model.id, effort, attempt, passed: true, elapsedMs: Date.now() - start, usage: reply.usage });
        console.log(`PASS ${model.id} / ${effort} (${Date.now() - start} ms)`);
      } catch (error) {
        results.push({ model: model.id, effort, attempt, passed: false, elapsedMs: Date.now() - start, error: error.message, detail: error.providerMessage || "" });
        console.log(`FAIL ${model.id} / ${effort}: ${error.message} ${error.providerMessage || ""}`);
      }
    }
  }
}

await Promise.all([worker(), worker(), worker()]);
await mkdir("evidence", { recursive: true });
await writeFile("evidence/foundry-model-tests.json", JSON.stringify({ testedAt: new Date().toISOString(), prompt, maxOutputTokens: 2048, results }, null, 2));
const failed = results.filter(row => !row.passed);
console.log(`${results.length - failed.length}/${results.length} model-and-effort checks passed.`);
process.exitCode = failed.length ? 1 : 0;
