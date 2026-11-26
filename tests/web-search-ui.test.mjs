import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { mockHistory } from "./fixtures/cloud-history.mjs";

test("web search modes reach the API and citations survive reload", async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  const requests = [];
  const source = { url: "https://nextjs.org/blog", title: "Next.js releases" };
  const other = { url: "https://github.com/vercel/next.js/releases", title: "github.com", cited: false };
  try {
    const cloud = await mockHistory(page);
    await page.route("**/api/chat", route => {
      const { search } = route.request().postDataJSON();
      requests.push(search);
      return route.fulfill({ json: search === "off"
        ? { content: "Search is off." }
        : { content: "Release notes [1](<https://nextjs.org/blog>). Read the [documentation](<https://nextjs.org/blog>).", searched: true, sources: [source, other] } });
    });
    await page.goto(process.env.TEST_URL || "http://localhost:3000");
    const input = page.getByRole("textbox", { name: "Message ChatGPT" });
    for (const mode of ["auto", "on", "off"]) {
      if (mode !== "auto") {
        await page.locator(".search-control").click();
        await page.getByRole("button", { name: mode === "on" ? "Always search the web" : "Off · No web search", exact: true }).click();
      }
      await input.fill(`Check release ${mode}`);
      await input.press("Enter");
      await page.locator(".message.assistant").nth(["auto", "on", "off"].indexOf(mode)).waitFor();
      assert.equal(requests.at(-1), mode);
    }
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("rea-chat-history-v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa") || "[]").some(chat => chat.messages.length === 6));
    for (let attempt = 0; attempt < 100 && ![...cloud.chats.values()].some(chat => chat.messages.length === 6); attempt++) await page.waitForTimeout(50);
    assert.ok([...cloud.chats.values()].some(chat => chat.messages.length === 6), "Complete chat was saved before reload");
    await page.reload();
    await page.getByText("Search is off.", { exact: true }).waitFor();
    assert.equal(await page.getByText("Searched the web", { exact: true }).count(), 2);
    const chips = page.getByRole("link", { name: "Source 1: Next.js releases (nextjs.org)", exact: true });
    assert.equal(await chips.count(), 2);
    await chips.first().focus();
    const preview = page.locator(".citation-preview");
    await preview.waitFor();
    const previewBounds = await preview.boundingBox();
    assert.ok(previewBounds.x >= 0 && previewBounds.y >= 0 && previewBounds.x + previewBounds.width <= 1280 && previewBounds.y + previewBounds.height <= 720);
    await page.screenshot({ path: "evidence/search-citation-preview.png" });
    await page.keyboard.press("Escape");
    assert.equal(await preview.count(), 0);
    assert.equal(await chips.first().getAttribute("href"), source.url);
    assert.equal(await page.getByRole("link", { name: "documentation", exact: true }).count(), 2, "Ordinary links stay ordinary");
    const sourcesButton = page.getByRole("button", { name: "Sources · 2", exact: true }).first();
    await sourcesButton.click();
    const panel = page.getByRole("dialog", { name: "Sources", exact: true });
    await panel.waitFor();
    assert.equal(await panel.getByRole("navigation", { name: "Cited sources", exact: true }).getByRole("link").count(), 1);
    assert.equal(await panel.getByRole("navigation", { name: "Other search sources", exact: true }).getByRole("link").first().getAttribute("href"), other.url);
    await page.screenshot({ path: "evidence/search-sources-desktop.png" });
    await page.keyboard.press("Escape");
    assert.equal(await panel.isVisible(), false);
    assert.ok(await sourcesButton.evaluate(element => element === document.activeElement), "Closing restores focus");
    await page.setViewportSize({ width: 375, height: 812 });
    await sourcesButton.click();
    const bounds = await panel.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 375);
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 812);
    await page.screenshot({ path: "evidence/search-sources-mobile.png" });
    await panel.getByRole("button", { name: "Close sources", exact: true }).click();
    assert.equal(await panel.isVisible(), false);
  } finally { await browser.close(); }
});
