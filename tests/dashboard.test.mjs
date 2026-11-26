import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { mockHistory } from "./fixtures/cloud-history.mjs";
import { mockUploads } from "./fixtures/uploads.mjs";

test("welcome, conversation, controls, cancellation and responsive layout", async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1852, height: 976 }, permissions: ["clipboard-read", "clipboard-write"] });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    const cloud = await mockHistory(page);
    await mockUploads(page, cloud);
    await page.route("**/api/chat", async route => {
      const body = route.request().postDataJSON();
      await new Promise(resolve => setTimeout(resolve, 650));
      if (body.messages.at(-1).content === "Simulate failure") {
        await route.fulfill({ status: 503, json: { error: "Service unavailable. Please try again." } });
        return;
      }
      await route.fulfill({ json: { content: "Hi! 👋 How can I help you today?", model: body.model, effort: body.effort, truncated: false } });
    });
    await page.goto(process.env.TEST_URL || "http://localhost:3000");
    await page.getByRole("heading", { name: "Where should we begin?" }).waitFor();
    const modelStatus = page.getByLabel("Current model", { exact: true });
    assert.equal(await modelStatus.locator("span").textContent(), "GPT-6.1 Sol");
    assert.equal(await modelStatus.locator(".model-thinking").textContent(), "Medium thinking");
    assert.equal(await page.locator('.topbar [aria-label="Temporary chat"]').count(), 0);
    const composer = await page.locator(".composer").boundingBox();
    assert.equal(composer.width, 768);
    assert.ok(Math.abs(composer.x - (96 + (1852 - 96 - 768) / 2)) < 1);
    await page.screenshot({ path: "evidence/welcome-desktop.png" });

    await page.getByRole("button", { name: "Work", exact: true }).click();
    await page.getByRole("heading", { name: "What are you working on?" }).waitFor();
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await page.getByLabel("Thinking level: Medium", { exact: true }).click();
    await page.screenshot({ path: "evidence/thinking-picker-desktop.png" });
    const thinkingSlider = page.getByRole("slider", { name: "Thinking level", exact: true });
    await thinkingSlider.focus();
    await thinkingSlider.press("ArrowRight");
    assert.equal(await thinkingSlider.getAttribute("aria-valuetext"), "High");
    await thinkingSlider.press("ArrowRight");
    assert.equal(await thinkingSlider.getAttribute("aria-valuetext"), "Extra high");
    await thinkingSlider.press("End");
    assert.equal(await thinkingSlider.getAttribute("aria-valuetext"), "Max");
    assert.equal(await modelStatus.locator(".model-thinking").textContent(), "Max thinking");
    await thinkingSlider.press("Home");
    assert.equal(await thinkingSlider.getAttribute("aria-valuetext"), "Low");
    await thinkingSlider.press("ArrowRight");
    await page.getByRole("button", { name: "Choose model, current model: GPT-6.1 Sol", exact: true }).click();
    assert.equal(await page.getByRole("button", { name: "GPT-6.1 Sol", exact: true }).getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator(".model-panel button").count(), 17);
    await page.screenshot({ path: "evidence/model-picker-desktop.png" });
    await page.getByRole("button", { name: "GPT-5.6 Sol", exact: true }).click();
    assert.equal(await modelStatus.locator("span").textContent(), "GPT-5.6 Sol");
    await page.getByLabel("Thinking level: Medium", { exact: true }).click();
    await page.getByRole("button", { name: "Choose model, current model: GPT-5.6 Sol", exact: true }).click();
    assert.equal(await page.getByRole("button", { name: "GPT-5.6 Sol", exact: true }).getAttribute("aria-pressed"), "true");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".effort-menu").getAttribute("open"), null);
    await page.getByLabel("Thinking level: Medium", { exact: true }).click();
    await page.getByRole("button", { name: "Choose model, current model: GPT-5.6 Sol", exact: true }).click();
    await page.getByRole("button", { name: "GPT-4.1 Mini", exact: true }).click();
    assert.equal(await modelStatus.locator("span").textContent(), "GPT-4.1 Mini");
    assert.equal(await modelStatus.locator(".model-thinking").textContent(), "Standard");
    await page.getByLabel("Thinking level: Standard", { exact: true }).click();
    assert.equal(await thinkingSlider.isDisabled(), true);
    await page.getByRole("button", { name: "Choose model, current model: GPT-4.1 Mini", exact: true }).click();
    await page.getByRole("button", { name: "GPT-6.2 Astra", exact: true }).click();

    await page.setViewportSize({ width: 1847, height: 970 });
    await page.getByRole("textbox", { name: "Message ChatGPT" }).fill("hi");
    await page.getByRole("textbox").press("Enter");
    await page.getByText("Hi! 👋 How can I help you today?", { exact: true }).waitFor();
    assert.ok(await page.getByText("Greeting exchange", { exact: true }).isVisible());
    assert.ok(await page.getByText("ChatGPT can make mistakes. Check important info.").isVisible());
    await page.getByText("Hi! 👋 How can I help you today?", { exact: true }).click();
    await page.screenshot({ path: "evidence/conversation-desktop.png" });
    await page.getByRole("button", { name: "Share conversation" }).click();
    await page.getByText("Conversation copied. You can paste it to share.").waitFor();
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /You: hi/);
    await page.getByRole("button", { name: "Dismiss notification" }).click();
    await page.getByLabel("Conversation options").click();
    const downloadReady = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download conversation" }).click();
    assert.equal((await downloadReady).suggestedFilename(), "conversation.txt");

    await page.getByRole("textbox").fill("Cancel this reply");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await page.getByRole("button", { name: "Stop response" }).click();
    await page.waitForTimeout(800);
    assert.equal(await page.locator(".message.assistant").count(), 1);
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    assert.equal(await modelStatus.locator("span").textContent(), "GPT-6.1 Sol");
    assert.equal(await modelStatus.locator(".model-thinking").textContent(), "Medium thinking");
    assert.equal(await page.locator(".message").count(), 0);
    await page.getByRole("textbox").fill("Simulate failure");
    await page.getByRole("textbox").press("Enter");
    await page.getByText("Service unavailable. Please try again.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("textbox").inputValue(), "Simulate failure");
    assert.equal(await page.locator(".message").count(), 0);
    await page.getByRole("textbox").fill("");
    await page.getByRole("button", { name: "Dismiss notification" }).click();

    await page.getByRole("button", { name: "Start temporary chat", exact: true }).click();
    assert.match(await page.getByRole("button", { name: "Start temporary chat", exact: true }).getAttribute("class"), /rail-selected/);
    await page.getByRole("button", { name: "Dismiss notification" }).click();
    await page.locator('input[type="file"]').setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Demo attachment") });
    await page.getByRole("button", { name: "Remove notes.txt" }).waitFor();
    await page.getByRole("button", { name: "Remove notes.txt" }).click();
    await page.getByRole("button", { name: "Dismiss notification" }).click();

    await page.getByRole("button", { name: "Open voice input" }).click();
    assert.ok(await page.getByRole("dialog").isVisible());
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog").isVisible(), false);

    for (const viewport of [{ width: 375, height: 812 }, { width: 768, height: 1024 }, { width: 812, height: 375 }]) {
      await page.setViewportSize(viewport);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const bounds = await page.locator(".composer").boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width);
      assert.ok(bounds.y >= 44 && bounds.y + bounds.height <= viewport.height);
      const statusBounds = await modelStatus.boundingBox();
      const modeBounds = await page.locator(".mode-switch").boundingBox();
      assert.ok(modeBounds.x + modeBounds.width <= statusBounds.x);
      assert.ok(statusBounds.x + statusBounds.width <= viewport.width);
      await page.getByLabel("Thinking level: Medium", { exact: true }).click();
      const popup = await page.locator(".thinking-panel").boundingBox();
      assert.ok(popup.x >= 0 && popup.x + popup.width <= viewport.width);
      assert.ok(popup.y >= 0 && popup.y + popup.height <= viewport.height);
      await page.getByRole("button", { name: "Chat", exact: true }).click();
      assert.equal(await page.getByRole("slider", { name: "Thinking level", exact: true }).isVisible(), false);
    }
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({ path: "evidence/welcome-mobile.png" });
    await page.getByRole("textbox").fill("hello");
    await page.getByRole("textbox").press("Enter");
    await page.getByText("Hi! 👋 How can I help you today?", { exact: true }).waitFor();
    await page.getByRole("textbox").fill("A longer draft\n".repeat(20));
    const composerBounds = await page.locator(".composer").boundingBox();
    const scrollBounds = await page.locator(".message-scroll").boundingBox();
    assert.ok(scrollBounds.y + scrollBounds.height <= composerBounds.y);
    await page.getByRole("textbox").fill("");
    await page.getByText("Hi! 👋 How can I help you today?", { exact: true }).click();
    await page.screenshot({ path: "evidence/conversation-mobile.png" });
    assert.deepEqual(errors, []);
  } catch (error) {
    await page.screenshot({ path: "evidence/ui-failure.png" });
    throw error;
  } finally {
    await browser.close();
  }
});
