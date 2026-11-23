import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { models, generateReply, validateChat } from "../lib/foundry.mjs";

process.loadEnvFile(".env.local");
const queue = [...models];
const results = [];
async function worker() {
  while (queue.length) {
    const model = queue.shift();
    const effort = model.efforts.includes("medium") ? "medium" : "standard";
    const started = Date.now();
    try {
      const reply = await generateReply(validateChat({ model: model.id, effort, search: "on", messages: [{ role: "user", content: "Search the web for the latest stable Next.js release. Prefer the official nextjs.org release post. Give a concise answer with dated citations." }] }), AbortSignal.timeout(120_000), 4096);
      assert.equal(reply.searched, true);
      const cited = reply.sources.filter(source => source.cited !== false);
      assert.ok(cited.length > 0, "Search returned no usable source citations");
      assert.ok(cited.some(source => {
        const url = new URL(source.url);
        return (url.hostname === "nextjs.org" && url.pathname.startsWith("/blog/")) || (url.hostname === "github.com" && url.pathname.startsWith("/vercel/next.js/releases"));
      }), "The release answer did not cite a relevant official release source");
      assert.match(reply.content, /\[\d+\]\(<https?:\/\//);
      assert.equal(reply.truncated, false);
      results.push({ model: model.id, effort, passed: true, sourceCount: cited.length, consultedSourceCount: reply.sources.length - cited.length, elapsedMs: Date.now() - started, usage: reply.usage });
      console.log(`PASS ${model.id} / ${effort}: ${cited.length} cited sources`);
    } catch (error) {
      results.push({ model: model.id, effort, passed: false, elapsedMs: Date.now() - started, error: error.message, detail: error.providerMessage || "" });
      console.log(`FAIL ${model.id}: ${error.message} ${error.providerMessage || ""}`);
    }
  }
}
await Promise.all([worker(), worker()]);
await writeFile("evidence/search-model-tests.json", JSON.stringify({ testedAt: new Date().toISOString(), results }, null, 2));
console.log(`${results.filter(row => row.passed).length}/${results.length} deployed models passed real web search.`);
process.exitCode = results.some(row => !row.passed) ? 1 : 0;
