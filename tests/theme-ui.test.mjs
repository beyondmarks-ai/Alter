import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { mockHistory } from "./fixtures/cloud-history.mjs";

test("themes invert chat/sidebar, persist without changing drafts, and support keyboard, mobile and reduced motion", async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const color = (selector, property) => page.locator(selector).evaluate((element, property) => getComputedStyle(element)[property], property);
  const settled = async (theme) => {
    await page.waitForFunction(theme => document.documentElement.dataset.theme === theme && getComputedStyle(document.body).backgroundColor === (theme === "light" ? "rgb(255, 255, 255)" : "rgb(14, 14, 14)"), theme);
  };
  try {
    await mockHistory(page);
    await page.route("**/api/chat", route => route.fulfill({ json: { content: "## A clear answer\n\nA readable paragraph with `inline code`.\n\n```js\nconst answer = 42;\n```\n\n| Item | Count |\n| --- | --- |\n| Sample | 1 |" } }));
    await page.goto(process.env.TEST_URL || "http://localhost:3000");
    await settled("dark");
    assert.equal(await color(".sidebar-rail", "backgroundColor"), "rgb(255, 255, 255)");
    const input = page.getByRole("textbox", { name: "Message ChatGPT", exact: true });
    await input.fill("Keep this draft");
    const light = page.getByRole("button", { name: "Switch to light mode", exact: true });
    await light.focus();
    await page.keyboard.press("Enter");
    await settled("light");
    assert.equal(await color(".sidebar-rail", "backgroundColor"), "rgb(23, 25, 28)");
    assert.equal(await input.inputValue(), "Keep this draft");
    assert.equal(await page.evaluate(() => localStorage.getItem("alter-theme")), "light");
    await page.getByLabel("Thinking level: Medium", { exact: true }).click();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".thinking-panel")).backgroundColor === "rgb(229, 233, 239)");
    assert.equal(await color(".thinking-panel", "backgroundColor"), "rgb(229, 233, 239)");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Chat history", exact: true }).click();
    assert.equal(await color(".history-panel", "backgroundColor"), "rgb(23, 25, 28)");
    await page.getByRole("button", { name: "Hide chat history", exact: true }).click();
    await page.getByRole("button", { name: "REA reverse engineer", exact: true }).click();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".rea-dialog[open]")).backgroundColor === "rgb(245, 247, 250)");
    assert.equal(await color(".rea-dialog[open]", "backgroundColor"), "rgb(245, 247, 250)");
    assert.equal(await color(".rea-submit", "color"), "rgb(255, 255, 255)");
    await page.getByRole("button", { name: "Close REA", exact: true }).click();
    await input.press("Enter");
    await page.getByRole("heading", { name: "A clear answer", exact: true }).waitFor();
    assert.equal(await color(".assistant-markdown", "color"), "rgb(23, 26, 30)");
    assert.equal(await color(".code-block pre", "backgroundColor"), "rgb(245, 247, 250)");
    await page.screenshot({ path: "evidence/theme-light-desktop.png" });
    await page.reload();
    await settled("light");
    await page.getByRole("button", { name: "Switch to dark mode", exact: true }).waitFor();
    await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    await settled("dark");
    await page.screenshot({ path: "evidence/theme-dark-desktop.png" });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("button", { name: "Switch to light mode", exact: true }).click();
    await settled("light");
    assert.equal(await color(".sidebar-rail", "transitionDuration"), "0s");
    const toggle = await page.getByRole("button", { name: "Switch to dark mode", exact: true }).boundingBox();
    assert.ok(toggle.x >= 0 && toggle.y >= 0 && toggle.x + toggle.width <= 375 && toggle.y + toggle.height <= 812);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: "evidence/theme-light-mobile.png" });
    assert.deepEqual(errors, []);

    const blocked = await browser.newPage();
    await mockHistory(blocked);
    await blocked.addInitScript(() => {
      const get = Storage.prototype.getItem, set = Storage.prototype.setItem;
      Storage.prototype.getItem = function(key) { if (key === "alter-theme") throw new Error("Storage unavailable"); return get.call(this, key); };
      Storage.prototype.setItem = function(key, value) { if (key === "alter-theme") throw new Error("Storage unavailable"); return set.call(this, key, value); };
    });
    await blocked.goto(process.env.TEST_URL || "http://localhost:3000");
    await blocked.getByRole("button", { name: "Switch to light mode", exact: true }).click();
    assert.equal(await blocked.evaluate(() => document.documentElement.dataset.theme), "light");
    await blocked.close();
  } finally { await browser.close(); }
});
