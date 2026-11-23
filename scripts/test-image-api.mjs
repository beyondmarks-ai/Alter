import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import sharp from "sharp";
import { storageContainer } from "../lib/storage.mjs";

process.loadEnvFile(".env.local");
const url = process.env.TEST_URL || "http://localhost:3001";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const owner = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const stranger = await browser.newContext();
const created = [], saved = [], results = [];
try {
  const connected = await owner.request.get(`${url}/api/history`);
  assert.equal(connected.status(), 200);
  const ownerId = connected.headers()["set-cookie"].match(/alter_session=([^.]*)/)[1];
  await stranger.request.get(`${url}/api/history`);
  assert.equal((await owner.request.post(`${url}/api/images`, { data: { model: "fake", prompt: "test", inChat: true } })).status(), 400);
  assert.equal((await owner.request.post(`${url}/api/images`, { headers: { origin: "https://other.test" }, data: { model: "gpt-image-2", prompt: "test", inChat: true } })).status(), 403);
  assert.equal((await owner.request.post(`${url}/api/images`, { data: { model: "gpt-image-2", prompt: "test", inChat: "wrong" } })).status(), 400);
  for (const [model, temporary] of [["gpt-image-2", false], ["gemini-3.1-flash-image", true]]) {
    const prompt = "An orange ceramic mug on a cream background, soft studio light, no text.";
    const response = await owner.request.post(`${url}/api/images`, { data: { model, temporary, prompt, inChat: true }, timeout: 200_000 });
    const data = await response.json();
    assert.equal(response.status(), 200, data.error || `${model} failed`);
    const image = data.image;
    created.push(image);
    assert.equal(image.model, model);
    assert.equal(image.temporary, temporary);
    const download = await owner.request.get(`${url}/api/uploads?id=${image.id}`);
    assert.equal(download.status(), 200);
    const bytes = await download.body();
    assert.equal(bytes.length, image.file.size);
    const metadata = await sharp(bytes).metadata();
    assert.ok(metadata.width > 0 && metadata.height > 0);
    assert.equal((await stranger.request.get(`${url}/api/uploads?id=${image.id}`)).status(), 404);
    assert.equal(await storageContainer().getBlobClient(`images/${ownerId}/${image.id}.json`).exists(), false);
    assert.equal(await storageContainer().getBlobClient(`uploads/${ownerId}/${image.id}.bin`).exists(), !temporary);
    const chat = { id: randomUUID(), model: "gpt-6.1-sol", effort: "medium", imageModel: model, messages: [{ role: "user", content: prompt }, { role: "assistant", content: image.modelLabel, imageModel: model, attachments: [image.file] }] };
    const save = await owner.request.put(`${url}/api/history`, { data: chat });
    if (temporary) assert.equal(save.status(), 400);
    else {
      const reply = await save.json();
      assert.equal(save.status(), 200, reply.error || "Image chat save failed");
      saved.push({ id: chat.id, revision: reply.revision });
      assert.equal((await stranger.request.put(`${url}/api/history`, { data: chat })).status(), 404);
      assert.equal((await owner.request.delete(`${url}/api/uploads?id=${image.id}`)).status(), 409);
      const page = await owner.newPage();
      await page.goto(url);
      await page.waitForFunction(() => document.querySelector(".image-response img")?.naturalWidth > 0);
      assert.equal(await page.getByLabel("Image model", { exact: true }).inputValue(), model);
      assert.equal(await page.locator("dialog[open]").count(), 0);
      await page.reload();
      await page.waitForFunction(() => document.querySelector(".image-response img")?.naturalWidth > 0);
      const actualDownload = page.waitForEvent("download");
      await page.locator(".image-response img").hover();
      await page.getByRole("link", { name: "Download image", exact: true }).click();
      assert.equal((await actualDownload).suggestedFilename(), image.file.name);
      await page.screenshot({ path: "evidence/image-chat-live-desktop.png" });
      await page.setViewportSize({ width: 375, height: 812 });
      await page.screenshot({ path: "evidence/image-chat-live-mobile.png" });
      await page.close();
    }
    results.push({ model, temporary, passed: true, bytes: bytes.length, width: metadata.width, height: metadata.height });
    console.log(`PASS ${model}: real in-chat generation, original download, isolation, ${temporary ? "memory-only; history rejected" : "history save/reload; referenced-file protection"}`);
  }
} finally {
  try {
    for (const chat of saved) {
      const deleted = await owner.request.delete(`${url}/api/history`, { data: chat });
      assert.equal(deleted.status(), 200);
      assert.equal((await deleted.json()).cleanupWarning, false);
    }
    for (const image of created) {
      if ((await owner.request.get(`${url}/api/uploads?id=${image.id}`)).status() === 200) assert.equal((await owner.request.delete(`${url}/api/uploads?id=${image.id}`)).status(), 200);
      assert.equal((await owner.request.get(`${url}/api/uploads?id=${image.id}`)).status(), 404);
    }
    console.log("Removed all integration-test images and chats.");
  } finally { await browser.close(); }
}
await writeFile("evidence/image-api-tests.json", JSON.stringify({ testedAt: new Date().toISOString(), results }, null, 2));
