import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { mockHistory } from "../tests/fixtures/cloud-history.mjs";

const url = process.env.TEST_URL || "http://localhost:3001";
const prompt = "Explain how a USB power bank supplies an ESP32 development board, ESP32-CAM, a hobby servo and a voltage-compatible sensor. Include one compact Mermaid flowchart TB showing the illustrative power distribution, with rounded nodes, short quoted labels, a specific accTitle and accDescr, and at most three nodes across. Use the app's default theme without color overrides. Distinguish board power inputs from 3.3V GPIO logic. No exact wiring pin assumptions. Keep the surrounding explanation short.";
const response = await fetch(`${url}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: "gpt-6.1-sol", effort: "medium", messages: [{ role: "user", content: prompt }] }), signal: AbortSignal.timeout(180_000) });
const answer = await response.json();
assert.equal(response.status, 200, answer.error || "Live diagram request failed");
assert.match(answer.content, /```mermaid\s*\n/);
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  await mockHistory(page);
  await page.route("**/api/chat", route => route.fulfill({ json: answer }));
  await page.goto(url);
  await page.getByRole("textbox", { name: "Message ChatGPT" }).fill("How do the power connections work? Show a diagram.");
  await page.getByRole("textbox", { name: "Message ChatGPT" }).press("Enter");
  await page.locator(".diagram-canvas svg").first().waitFor();
  assert.equal(await page.locator(".diagram-status").count(), 0);
  const labels = await page.locator(".diagram-canvas svg").first().textContent();
  assert.match(labels, /ESP32/i);
  assert.match(labels, /power|USB/i);
  await page.locator(".diagram-card").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: "evidence/diagram-live.png" });
  await writeFile("evidence/diagram-api-tests.json", JSON.stringify({ testedAt: new Date().toISOString(), model: answer.model, effort: answer.effort, passed: true, content: answer.content, usage: answer.usage }, null, 2));
  console.log(`Passed live ${answer.model} ${answer.effort}: generated Mermaid flowchart rendered with visible labels.`);
} finally { await browser.close(); }
