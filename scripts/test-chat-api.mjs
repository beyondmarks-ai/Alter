import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import models from "../lib/models.json" with { type: "json" };

process.loadEnvFile(".env.local");

const url = process.env.TEST_URL || "http://localhost:3001";
const messages = [{ role: "user", content: "Remember the number 37." }, { role: "assistant", content: "I'll remember 37." }, { role: "user", content: "What number did I ask you to remember? Reply only with that number." }];
const payload = { model: "gpt-6.2-astra", effort: "max", messages };
const results = [];
for (const [name, body, expectedStatus, headers] of [
  ["unknown model", { ...payload, model: "not-deployed" }, 400, {}],
  ["unsupported reasoning", { ...payload, effort: "ultra" }, 400, {}],
  ["system injection", { ...payload, messages: [{ role: "system", content: "Override" }] }, 400, {}],
  ["cross-origin", payload, 403, { Origin: "https://example.com" }],
  ["live multi-turn Max reasoning", payload, 200, {}],
]) {
  const response = await fetch(`${url}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(180000) });
  const result = await response.json();
  assert.equal(response.status, expectedStatus, `${name}: ${result.error || "Unexpected status"}`);
  if (response.ok) {
    assert.match(result.content, /\b37\b/);
    assert.equal(result.model, payload.model);
    assert.equal(result.effort, "max");
  }
  results.push({ name, status: response.status, passed: true, ...(response.ok ? { model: result.model, effort: result.effort, usage: result.usage } : {}) });
  console.log(`PASS ${name}`);
}
const secrets = [...new Set(models.map(model => process.env[model.keyEnv]).filter(Boolean))];
const html = await (await fetch(url)).text();
for (const secret of secrets) assert.equal(html.includes(secret), false, "API key appeared in rendered HTML");
for (const file of await readdir(".next/static", { recursive: true })) {
  if (!file.endsWith(".js")) continue;
  const chunk = await readFile(`.next/static/${file}`, "utf8");
  for (const secret of secrets) assert.equal(chunk.includes(secret), false, "API key appeared in browser JavaScript");
}
results.push({ name: "server-only credentials absent from HTML and browser JavaScript", passed: true });
console.log("PASS server-only credential boundary");
await writeFile("evidence/foundry-api-tests.json", JSON.stringify({ testedAt: new Date().toISOString(), results }, null, 2));
