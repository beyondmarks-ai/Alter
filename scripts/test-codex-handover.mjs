import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { mockHistory } from "../tests/fixtures/cloud-history.mjs";

const url = process.env.TEST_URL || "http://localhost:3001";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1852, height: 976 } });
let fileId, project;
try {
  assert.equal((await context.request.get(`${url}/api/history`)).status(), 200);
  const page = await context.newPage();
  await mockHistory(page);
  await page.route("**/api/chat", route => route.fulfill({ json: { content: "The project will use a minimal static page and the exact marker from your uploaded notes.", truncated: false } }));
  await page.goto(url);
  await page.getByRole("textbox", { name: "Message ChatGPT" }).fill("");
  const uploaded = await context.request.post(`${url}/api/uploads`, { multipart: { file: { name: "handover-notes.txt", mimeType: "text/plain", buffer: Buffer.from("Acceptance marker: ALTER-HANDOVER-73. Page heading: Handover Ready.") } } });
  const upload = await uploaded.json();
  assert.equal(uploaded.status(), 200, upload.error);
  fileId = upload.file.id;
  await page.route("**/api/uploads", async route => {
    if (route.request().method() === "POST") return route.fulfill({ json: upload });
    return route.continue();
  });
  await page.locator('input[type="file"]').setInputFiles({ name: "handover-notes.txt", mimeType: "text/plain", buffer: Buffer.from("Acceptance marker: ALTER-HANDOVER-73. Page heading: Handover Ready.") });
  await page.getByRole("button", { name: "Remove handover-notes.txt" }).waitFor();
  await page.getByRole("textbox").fill("Build a minimal index.html page with the heading specified in my uploaded notes. Read the notes and write HANDOVER_READY.txt containing exactly their acceptance marker. Use plain HTML only. Work only in this project folder. Do not install packages or publish anything. Verify the files, report completion and wait.");
  await page.getByRole("textbox").press("Enter");
  await page.getByText("The project will use a minimal static page and the exact marker from your uploaded notes.", { exact: true }).waitFor();
  const responsePromise = page.waitForResponse(response => response.url().endsWith("/api/codex") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Hand over to Codex", exact: true }).click();
  const response = await responsePromise;
  const result = await response.json();
  assert.equal(response.status(), 200, result.error);
  project = result.folder;
  assert.equal(result.permission, "Full access");
  const metadata = JSON.parse(await readFile(join(project, ".alter", "handover.json"), "utf8"));
  assert.equal(metadata.approvals, "never");
  const index = JSON.parse(await readFile(join(project, ".alter", "attachments.json"), "utf8"));
  assert.equal(index.length, 1);
  assert.match(await readFile(join(project, index[0].path), "utf8"), /ALTER-HANDOVER-73/);
  console.log(`Opened Codex terminal ${result.pid}; waiting for the real agent to read the chat and attachment.`);
  const deadline = Date.now() + 180_000;
  let completed = false;
  while (Date.now() < deadline) {
    try {
      const marker = await readFile(join(project, "HANDOVER_READY.txt"), "utf8");
      const html = await readFile(join(project, "index.html"), "utf8");
      if (marker.trim() === "ALTER-HANDOVER-73" && html.includes("Handover Ready")) { completed = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.ok(completed, `Codex didn't complete the handover task. Check terminal ${result.pid}; exported project: ${project}`);
  assert.equal((await readFile(join(project, "HANDOVER_READY.txt"), "utf8")).trim(), "ALTER-HANDOVER-73");
  assert.match(await readFile(join(project, "index.html"), "utf8"), /Handover Ready/);
  await page.screenshot({ path: "evidence/codex-handover-live.png" });
  await writeFile("evidence/codex-handover-tests.json", JSON.stringify({ testedAt: new Date().toISOString(), folder: project, pid: result.pid, permission: result.permission, approvals: metadata.approvals, model: result.model, originalAttachments: "passed", actualCodexProjectWork: "passed" }, null, 2));
  assert.equal((await context.request.post(`${url}/api/codex`, { headers: { Origin: "https://foreign.example" }, data: { id: metadata.chatId } })).status(), 403);
  console.log("PASS real full-access Codex launch, full chat/original attachment context and verified project files.");
} finally {
  if (fileId) await context.request.delete(`${url}/api/uploads?id=${fileId}`);
  await browser.close();
}
