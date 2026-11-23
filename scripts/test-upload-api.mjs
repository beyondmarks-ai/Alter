import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { uploadFixtures } from "../tests/fixtures/uploads.mjs";
import { storageContainer } from "../lib/storage.mjs";

process.loadEnvFile(".env.local");
const url = process.env.TEST_URL || "http://localhost:3001";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const owner = await browser.newContext();
const stranger = await browser.newContext();
const uploaded = [];
let historyId, revision;
const results = [];
try {
  const connected = await owner.request.get(`${url}/api/history`);
  assert.equal(connected.status(), 200);
  const ownerId = connected.headers()["set-cookie"].match(/alter_session=([^.]*)/)[1];
  await stranger.request.get(`${url}/api/history`);
  const fixtures = await uploadFixtures();
  const pdfPage = await browser.newPage();
  await pdfPage.setContent(`<html><body style="margin:0"><img width="256" height="256" src="data:image/png;base64,${fixtures[0].buffer.toString("base64")}" /></body></html>`);
  fixtures.push({ name: "scanned.pdf", mimeType: "application/pdf", buffer: await pdfPage.pdf({ width: "280px", height: "280px", printBackground: true }) });
  fixtures.push({ name: "legacy.doc", mimeType: "application/msword", buffer: await readFile("tests/fixtures/legacy.doc") });
  await pdfPage.close();
  for (const fixture of fixtures) {
    const response = await owner.request.post(`${url}/api/uploads`, { multipart: { file: fixture, temporary: "false" } });
    const data = await response.json();
    assert.equal(response.status(), 200, `${fixture.name}: ${data.error || "upload failed"}`);
    uploaded.push(data.file);
    const download = await owner.request.get(`${url}/api/uploads?id=${data.file.id}`);
    assert.equal(download.status(), 200);
    assert.deepEqual(await download.body(), fixture.buffer);
    assert.equal((await stranger.request.get(`${url}/api/uploads?id=${data.file.id}`)).status(), 404);
    const questions = { "number.png": ["Read the number printed in the image. Reply only with the number.", /\b73\b/], "project.docx": ["What is the project's codename? Reply only with the codename.", /Amber Orchard/i], "inventory.xlsx": ["How many Sensors are listed? Reply only with that quantity.", /\b17\b/], "launch.pptx": ["What is the launch target date in this presentation? Reply only with the date.", /September 23|23 September/i], "notes.txt": ["What is the access phrase? Reply only with the phrase.", /Violet Harbor/i], "scanned.pdf": ["Read the number visible in the scanned PDF. Reply only with that number.", /\b73\b/], "legacy.doc": ["What is the first title of this document? Reply only with that title.", /Sample Word Document Title/i] };
    const [question, expected] = questions[fixture.name];
    const answer = await owner.request.post(`${url}/api/chat`, { data: { model: "gpt-4.1-mini", effort: "standard", messages: [{ role: "user", content: question, attachments: [{ id: data.file.id }] }] }, timeout: 180_000 });
    const reply = await answer.json();
    assert.equal(answer.status(), 200, reply.error || `${fixture.name} failed in model`);
    assert.match(reply.content, expected, `${fixture.name}: AI couldn't read fixture contents`);
    results.push({ name: fixture.name, passed: true });
    console.log(`PASS real upload/download, isolation and AI reading: ${fixture.name}`);
  }
  const pdf = uploaded.find(file => file.name === "scanned.pdf");
  const claude = await owner.request.post(`${url}/api/chat`, { data: { model: "claude-sonnet-5", effort: "high", messages: [{ role: "user", content: "What number is visible in the attached scanned PDF? Reply only with the number.", attachments: [{ id: pdf.id }] }] }, timeout: 180_000 });
  const claudeReply = await claude.json();
  assert.equal(claude.status(), 200, claudeReply.error || "Claude PDF request failed");
  assert.match(claudeReply.content, /\b73\b/);
  console.log("PASS Claude native scanned PDF input");
  const malicious = await stranger.request.post(`${url}/api/chat`, { data: { model: "gpt-4.1-mini", effort: "standard", messages: [{ role: "user", content: "Read this file", attachments: [{ id: uploaded[1].id }] }] } });
  assert.equal(malicious.status(), 404);
  assert.equal((await owner.request.post(`${url}/api/uploads`, { headers: { origin: "https://other.test" }, multipart: { file: fixtures[4] } })).status(), 403);
  assert.equal((await owner.request.post(`${url}/api/uploads`, { multipart: { file: { name: "bad.exe", mimeType: "application/octet-stream", buffer: Buffer.from("fake") } } })).status(), 415);
  const temporary = await owner.request.post(`${url}/api/uploads`, { multipart: { file: fixtures[4], temporary: "true" } });
  const temp = (await temporary.json()).file;
  uploaded.push(temp);
  assert.equal(temp.temporary, true);
  assert.equal(await storageContainer().getBlobClient(`uploads/${ownerId}/${temp.id}.bin`).exists(), false);
  const tempSave = await owner.request.put(`${url}/api/history`, { data: { id: randomUUID(), model: "gpt-4.1-mini", effort: "standard", messages: [{ role: "user", content: "Temporary", attachments: [{ id: temp.id }] }] } });
  assert.equal(tempSave.status(), 400);
  historyId = randomUUID();
  const selected = uploaded.slice(0, 2);
  const saved = await owner.request.put(`${url}/api/history`, { data: { id: historyId, model: "gpt-4.1-mini", effort: "standard", messages: [{ role: "user", content: "Analyze the image and project document", files: selected.map(file => file.name), attachments: selected }, { role: "assistant", content: "The image says 73 and the project is Amber Orchard." }] } });
  const savedData = await saved.json();
  assert.equal(saved.status(), 200, savedData.error || "History with uploads failed");
  revision = savedData.revision;
  assert.equal((await owner.request.delete(`${url}/api/uploads?id=${selected[0].id}`)).status(), 409);
  const page = await owner.newPage({ viewport: { width: 1440, height: 950 } });
  await page.goto(url);
  await page.getByRole("link", { name: /project.docx/ }).waitFor();
  await page.waitForFunction(() => document.querySelector(".message-images img")?.naturalWidth > 0);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole("link", { name: /project.docx/ }).waitFor();
  await page.waitForFunction(() => document.querySelector(".message-images img")?.naturalWidth > 0);
  await page.screenshot({ path: "evidence/uploads-live.png" });
  results.push({ name: "native Claude PDF, private access, invalid type/origin, temporary memory-only, attached history restore and referenced-file protection", passed: true });
  await writeFile("evidence/upload-api-tests.json", JSON.stringify({ testedAt: new Date().toISOString(), results }, null, 2));
  console.log("PASS attached-history restore and temporary/private upload checks");
} finally {
  if (historyId && revision) {
    const deleted = await owner.request.delete(`${url}/api/history`, { data: { id: historyId, revision } });
    assert.equal(deleted.status(), 200);
    assert.equal((await deleted.json()).cleanupWarning, false);
  }
  for (const file of uploaded) {
    const exists = await owner.request.get(`${url}/api/uploads?id=${file.id}`);
    if (exists.status() === 200) assert.equal((await owner.request.delete(`${url}/api/uploads?id=${file.id}`)).status(), 200);
    assert.equal((await owner.request.get(`${url}/api/uploads?id=${file.id}`)).status(), 404);
  }
  console.log("Removed all test uploads and the test chat.");
  await browser.close();
}
