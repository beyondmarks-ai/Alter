import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium, request } from "playwright";
import { mockHistory } from "../tests/fixtures/cloud-history.mjs";

const url = process.env.TEST_URL || "http://localhost:3001";
const owner = await request.newContext({ timeout: 210_000 });
const stranger = await request.newContext();
const files = [], results = [];
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  assert.equal((await owner.get(`${url}/api/history`)).status(), 200);
  assert.equal((await stranger.get(`${url}/api/history`)).status(), 200);
  for (const [target, expected] of [["https://example.com", /example domain/i], ["https://github.com/vercel/nextjs-postgres-nextauth-tailwindcss-template", /Next\.js|React/i]]) {
    const response = await owner.post(`${url}/api/rea`, { data: { url: target, temporary: false } });
    const result = await response.json();
    assert.equal(response.status(), 200, result.error);
    files.push(result.file.id);
    const download = await owner.get(`${url}/api/uploads?id=${result.file.id}`);
    assert.equal(download.status(), 200);
    const evidence = await download.text();
    assert.match(evidence, /REA collected evidence/);
    if (result.kind === "repository") assert.match(evidence, /REA JavaScript application analyzer/, "The real REA engine must produce a graph");
    assert.equal((await stranger.get(`${url}/api/uploads?id=${result.file.id}`)).status(), 404);
    const messages = [{ role: "user", content: `Reverse engineer ${target} from the attached REA evidence. Show its architecture and main feature flow with two small diagrams and short explanations. Explain purpose, stack, implementation and limitations. Cite source paths or URLs outside the diagrams.`, attachments: [{ id: result.file.id }] }];
    const replyResponse = await owner.post(`${url}/api/chat`, { data: { model: "gpt-6.1-sol", effort: "medium", messages } });
    const reply = await replyResponse.json();
    assert.equal(replyResponse.status(), 200, reply.error);
    assert.match(reply.content, expected);
    const diagramCount = [...reply.content.matchAll(/```mermaid\s*\n/g)].length;
    assert.ok(diagramCount >= 2, "REA should explain architecture and feature flow visually");
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    await mockHistory(page);
    await page.route("**/api/chat", route => route.fulfill({ json: reply }));
    await page.goto(url);
    await page.getByRole("textbox", { name: "Message ChatGPT" }).fill(`Explain ${target} with diagrams`);
    await page.getByRole("textbox").press("Enter");
    await page.waitForFunction(count => document.querySelectorAll(".diagram-canvas svg").length === count, diagramCount);
    assert.equal(await page.locator(".diagram-status").count(), 0);
    await page.locator(".diagram-card").first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `evidence/rea-diagrams-${result.kind}.png` });
    await page.close();
    messages.push({ role: "assistant", content: reply.content }, { role: "user", content: "Which source confirms that? Give one precise source reference from the evidence in 60 words." });
    const followResponse = await owner.post(`${url}/api/chat`, { data: { model: "gpt-6.1-sol", effort: "medium", messages } });
    const follow = await followResponse.json();
    assert.equal(followResponse.status(), 200, follow.error);
    assert.match(follow.content, /index\.html|package\.json|README\.md|example\.com|app\//i);
    results.push({ target, kind: result.kind, fileCount: result.fileCount, engine: result.kind === "repository" ? "REA static analyzer" : "HTML capture", model: reply.model, effort: reply.effort, diagrams: diagramCount, analysis: "passed", followUp: "passed", isolation: "passed" });
    console.log(`PASS ${result.kind}: collection, evidence download, Sol 6.1 diagrams (${diagramCount}), follow-up, session isolation`);
  }
  for (const [data, status] of [[{ url: "http://127.0.0.1" }, 400], [{ url: "file:///etc/passwd" }, 400], [{ url: "https://example.com", temporary: "yes" }, 400]]) assert.equal((await owner.post(`${url}/api/rea`, { data })).status(), status);
  assert.equal((await owner.post(`${url}/api/rea`, { headers: { Origin: "https://foreign.example" }, data: { url: "https://example.com" } })).status(), 403);
  assert.equal((await owner.post(`${url}/api/rea`, { data: { url: "x".repeat(5000) } })).status(), 413);
  console.log("PASS private-link, request-size and same-origin boundaries");
  await writeFile("evidence/rea-api-tests.json", JSON.stringify({ testedAt: new Date().toISOString(), results }, null, 2));
} finally {
  for (const id of files) assert.equal((await owner.delete(`${url}/api/uploads?id=${id}`)).status(), 200);
  await owner.dispose();
  await stranger.dispose();
  await browser.close();
}
