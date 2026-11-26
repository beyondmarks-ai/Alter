import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { mockHistory } from "./fixtures/cloud-history.mjs";

test("history restores, switches, deletes, excludes temporary chats and cancels stale replies", async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const message = page.getByRole("textbox", { name: "Message ChatGPT" });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("rea-chat-history-v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa") || "[]"));
  const send = async text => {
    await message.fill(text);
    await message.press("Enter");
    await page.getByText(`Reply to ${text}`, { exact: true }).waitFor();
  };
  try {
    await mockHistory(page);
    await page.route("**/api/chat", async route => {
      const text = route.request().postDataJSON().messages.at(-1).content;
      if (text === "Slow reply") await new Promise(resolve => setTimeout(resolve, 1000));
      await route.fulfill({ json: { content: `Reply to ${text}`, truncated: false } }).catch(() => {});
    });
    await page.goto(process.env.TEST_URL || "http://localhost:3000");
    await send("First conversation");
    await page.getByLabel("Thinking level: Medium", { exact: true }).click();
    await page.getByRole("slider").fill("4");
    await message.click();
    await page.getByRole("button", { name: "Start new chat", exact: true }).click();
    await send("Second conversation");
    await page.reload();
    await page.getByText("Reply to Second conversation", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Start new chat", exact: true }).click();
    await page.getByRole("heading", { name: "Where should we begin?" }).waitFor();
    await page.reload();
    await page.waitForFunction(() => !document.querySelector("#message").disabled);
    assert.equal(await page.locator(".message").count(), 0);
    assert.ok(await page.getByRole("heading", { name: "Where should we begin?" }).isVisible());
    await page.getByRole("button", { name: "Chat history", exact: true }).click();
    assert.equal(await page.locator(".history-row").count(), 2);
    await page.screenshot({ path: "evidence/history-desktop.png" });
    await page.getByRole("button", { name: /^First conversation/ }).click();
    await page.getByText("Reply to First conversation", { exact: true }).waitFor();
    assert.ok(await page.getByLabel("Thinking level: Max", { exact: true }).isVisible());
    await message.fill("Slow reply");
    await message.press("Enter");
    await page.getByRole("button", { name: "Stop response" }).waitFor();
    await page.getByRole("button", { name: "Chat history", exact: true }).click();
    await page.getByRole("button", { name: /^Second conversation/ }).click();
    await page.waitForTimeout(1200);
    assert.equal(await page.getByText("Reply to Slow reply", { exact: true }).count(), 0);
    assert.equal(await page.locator(".message").count(), 2);
    await page.getByRole("button", { name: "Start temporary chat" }).click();
    await send("Private conversation");
    assert.equal((await saved()).some(chat => chat.messages[0].content === "Private conversation"), false);
    await page.reload();
    await page.getByText("Reply to Second conversation", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Chat history", exact: true }).click();
    await page.getByRole("button", { name: "Delete chat: Second conversation", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".history-row").length === 1);
    assert.equal(await page.locator(".history-row").count(), 1);
    await page.getByRole("button", { name: "Delete chat: First conversation", exact: true }).click();
    await page.getByText("Your conversations will appear here.").waitFor();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("rea-chat-history-v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa") || "[]").length === 0);
    assert.equal((await saved()).length, 0);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({ path: "evidence/history-mobile.png" });
    const panel = await page.locator(".history-panel").boundingBox();
    assert.ok(panel.x >= 0 && panel.x + panel.width <= 375);
    await page.keyboard.press("Escape");
    await page.locator(".history-panel").waitFor({ state: "detached" });
    assert.equal(await page.locator(".history-panel").count(), 0);
    await page.evaluate(() => localStorage.setItem("rea-chat-history-v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", '{"broken":true}'));
    await page.reload();
    await page.getByText("Couldn't load chat history in this browser.").waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("rea-chat-history-v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")), '{"broken":true}');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test("local history migrates to Azure, AI titles appear, and save/delete failures preserve chats", async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  const id = "b88768cc-0c0f-4a65-b6de-3f78bc7fbb70";
  try {
    const cloud = await mockHistory(page);
    await page.addInitScript(({ id }) => {
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem("rea-chat-history-v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", JSON.stringify([{ id, model: "gpt-6.2-astra", effort: "max", updated: Date.now(), messages: [{ role: "user", content: "Can you please help me plan a trip to Japan with a food itinerary?" }, { role: "assistant", content: "Explore Tokyo and Kyoto food markets." }] }]));
        sessionStorage.setItem("seeded", "true");
      }
    }, { id });
    await page.route("**/api/chat", route => route.fulfill({ json: { content: "New reply" } }));
    await page.goto(process.env.TEST_URL || "http://localhost:3000");
    await page.getByText("Japan Food Itinerary", { exact: true }).waitFor();
    assert.equal(cloud.chats.size, 1);
    await page.evaluate(() => localStorage.removeItem("rea-chat-history-v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));
    await page.reload();
    await page.getByText("Japan Food Itinerary", { exact: true }).waitFor();
    await page.getByText("Explore Tokyo and Kyoto food markets.", { exact: true }).waitFor();
    cloud.failSave = true;
    await page.getByRole("textbox", { name: "Message ChatGPT" }).fill("Include Osaka");
    await page.getByRole("textbox", { name: "Message ChatGPT" }).press("Enter");
    await page.getByText("Azure storage unavailable. Local copy preserved.", { exact: true }).waitFor();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("rea-chat-history-v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"))[0].messages.at(-1).content === "New reply");
    assert.equal(cloud.chats.get(id).messages.length, 2);
    cloud.failSave = false;
    await page.reload();
    await page.getByText("New reply", { exact: true }).waitFor();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("rea-chat-history-v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"))[0].pending === false);
    assert.equal(cloud.chats.get(id).messages.length, 4);
    cloud.failDelete = true;
    await page.getByRole("button", { name: "Chat history", exact: true }).click();
    await page.getByRole("button", { name: "Delete chat: Japan Food Itinerary" }).click();
    await page.getByText("Azure storage unavailable. Local copy preserved.", { exact: true }).waitFor();
    assert.equal(await page.locator(".history-row").count(), 1);
    assert.equal(cloud.chats.size, 1);
    cloud.chats.clear();
    await page.reload();
    await page.getByRole("button", { name: "Chat history", exact: true }).click();
    await page.getByText("Your conversations will appear here.").waitFor();
    assert.equal(cloud.chats.size, 0, "A stale synced cache must not recreate a chat deleted in Azure");
  } finally { await browser.close(); }
});
