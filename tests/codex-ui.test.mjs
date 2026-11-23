import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { mockHistory } from "./fixtures/cloud-history.mjs";

test("bottom-corner Codex handover sends the active chat, shows launch feedback and works on mobile", async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1852, height: 976 } });
  let calls = 0;
  try {
    await mockHistory(page);
    await page.route("**/api/chat", route => route.fulfill({ json: { content: "I can build this project from your requirements.", truncated: false } }));
    await page.route("**/api/codex", async route => {
      calls++;
      const chat = route.request().postDataJSON();
      assert.match(chat.id, /^[\da-f-]{36}$/);
      assert.equal(chat.messages.length, 2);
      assert.equal(chat.messages[0].content, "Build a weather dashboard");
      assert.equal(chat.model, "gpt-6.1-sol");
      await new Promise(resolve => setTimeout(resolve, 200));
      if (calls === 1) return route.fulfill({ status: 503, json: { error: "Couldn't open Codex. Please try again." } });
      return route.fulfill({ json: { folder: "D:\\Alter\\Projects\\Weather", model: "GPT-6.1 Sol", permission: "Full access" } });
    });
    await page.goto(process.env.TEST_URL || "http://localhost:3000");
    const message = page.getByRole("textbox", { name: "Message ChatGPT" });
    await message.fill("Build a weather dashboard");
    await message.press("Enter");
    await page.getByText("I can build this project from your requirements.", { exact: true }).waitFor();
    const button = page.getByRole("button", { name: "Hand over to Codex", exact: true });
    const bounds = await button.boundingBox();
    assert.ok(bounds.x > 1500 && bounds.y > 900);
    await page.screenshot({ path: "evidence/codex-button-desktop.png" });
    await button.click();
    assert.ok(await page.getByRole("button", { name: "Opening Codex…" }).isDisabled());
    await page.getByText("Couldn't open Codex. Please try again.", { exact: true }).waitFor();
    assert.equal(await page.locator(".message").count(), 2);
    await button.click();
    await page.getByText(/Opened .* in Codex with full access/).waitFor();
    assert.equal(calls, 2);
    await page.getByRole("button", { name: "Dismiss notification" }).click();
    await page.setViewportSize({ width: 375, height: 812 });
    const mobileButton = await button.boundingBox();
    const composer = await page.locator(".composer").boundingBox();
    assert.ok(mobileButton.x >= 0 && mobileButton.x + mobileButton.width <= 375);
    assert.ok(mobileButton.y >= composer.y + composer.height && mobileButton.y + mobileButton.height <= 812);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: "evidence/codex-button-mobile.png" });
  } finally { await browser.close(); }
});
