import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { chromium } from "playwright";

const url = process.env.TEST_URL || "http://localhost:3001";
process.loadEnvFile(".env.local");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const owner = await browser.newContext();
const stranger = await browser.newContext();
const id = randomUUID();
let revision;
let created = false;
try {
  const initial = await owner.request.get(`${url}/api/history`);
  assert.equal(initial.status(), 200);
  assert.deepEqual((await initial.json()).chats, []);
  const cookie = initial.headers()["set-cookie"];
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  assert.equal((await stranger.request.get(`${url}/api/history`)).status(), 200);
  const chat = { id, model: "gpt-6.2-astra", effort: "max", messages: [{ role: "user", content: "hi" }] };
  const greeting = await owner.request.put(`${url}/api/history`, { data: chat });
  assert.equal(greeting.status(), 200);
  const greetingData = await greeting.json();
  revision = greetingData.revision;
  created = true;
  assert.equal(greetingData.title, "Greeting exchange");
  chat.messages.push({ role: "assistant", content: "How can I help?" }, { role: "user", content: "Help me plan a seven day Japan trip focused on Tokyo and Kyoto food markets and local restaurants." });
  const save = await owner.request.put(`${url}/api/history`, { data: { ...chat, revision } });
  assert.equal(save.status(), 200);
  const saved = await save.json();
  revision = saved.revision;
  assert.equal(saved.titleFallback, false, "The real Azure title model should produce a title");
  assert.ok(saved.title.length <= 52 && saved.title.split(/\s+/).length <= 6);
  assert.notEqual(saved.title, "Greeting exchange");
  assert.match(saved.title, /[a-z]/i, "An English conversation should have an English title");
  console.log(`Live Azure title: ${saved.title}`);
  const list = await (await owner.request.get(`${url}/api/history`)).json();
  assert.equal(list.chats[0].messages.length, 3);
  assert.equal(list.chats[0].title, saved.title);
  const ownerId = cookie.match(/alter_session=([^.]*)/)[1];
  const anonymousBlob = await stranger.request.get(`https://railguarddata617db570.blob.core.windows.net/alter-chats/${ownerId}/${id}.json`);
  assert.notEqual(anonymousBlob.status(), 200, "Cloud chat blobs must be private");
  assert.deepEqual((await (await stranger.request.get(`${url}/api/history`)).json()).chats, []);
  await stranger.request.delete(`${url}/api/history`, { data: { id, revision } });
  assert.equal((await (await owner.request.get(`${url}/api/history`)).json()).chats.length, 1);
  const stale = await owner.request.put(`${url}/api/history`, { data: { ...chat, revision: greetingData.revision } });
  assert.equal(stale.status(), 409);
  assert.equal((await owner.request.put(`${url}/api/history`, { headers: { origin: "https://other.test" }, data: { ...chat, revision } })).status(), 403);
  assert.equal((await owner.request.put(`${url}/api/history`, { data: { ...chat, id: "../other-owner", revision } })).status(), 400);
  const page = await owner.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(url);
  await page.getByText(saved.title, { exact: true }).waitFor();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByText(saved.title, { exact: true }).waitFor();
  await page.getByLabel("Thinking level: Max", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Chat history", exact: true }).click();
  await page.screenshot({ path: "evidence/azure-history.png" });
  const secrets = [process.env.AZURE_CHAT_STORAGE, process.env.CHAT_SESSION_SECRET, process.env.AZURE_CHAT_STORAGE?.match(/AccountKey=([^;]+)/)?.[1]].filter(Boolean);
  const html = await (await owner.request.get(url)).text();
  for (const secret of secrets) assert.equal(html.includes(secret), false, "Storage credentials appeared in HTML");
  for (const file of await readdir(".next/static", { recursive: true })) {
    if (!file.endsWith(".js")) continue;
    const chunk = await readFile(`.next/static/${file}`, "utf8");
    for (const secret of secrets) assert.equal(chunk.includes(secret), false, "Storage credentials appeared in browser JavaScript");
  }
  console.log("Passed private blob access and server-only storage credential checks.");
  console.log("Passed live Azure save/list, AI title update after greeting, isolation, stale-version protection, cross-origin/invalid-ID rejection and browser restore without local history.");
} finally {
  if (created) {
    const result = await owner.request.delete(`${url}/api/history`, { data: { id, revision } });
    assert.equal(result.status(), 200, "Remove only this test's own Azure chat");
    assert.deepEqual((await (await owner.request.get(`${url}/api/history`)).json()).chats, []);
    console.log("Passed Azure deletion; test chat removed.");
  }
  await browser.close();
}
