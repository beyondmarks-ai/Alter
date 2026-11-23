import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { mockHistory } from "./fixtures/cloud-history.mjs";

test("image prompt enhancement supports review, undo, errors, cancel and mobile without generating an image", async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let release;
  let imageRequests = 0;
  const requests = [];
  try {
    await mockHistory(page);
    await page.route("**/api/images", route => { imageRequests++; return route.fulfill({ status: 503, json: { error: "Image fixture" } }); });
    await page.route("**/api/images/enhance", async route => {
      const body = route.request().postDataJSON();
      requests.push(body);
      if (body.prompt === "Failure") return route.fulfill({ status: 503, json: { error: "Enhancer unavailable" } });
      if (body.prompt === "Wait") await new Promise(resolve => { release = resolve; });
      await route.fulfill({ json: { prompt: `${body.prompt}, warm studio lighting and a clean composition.` } }).catch(() => {});
    });
    await page.goto(process.env.TEST_URL || "http://localhost:3001");
    await page.getByRole("button", { name: "Image generation", exact: true }).click();
    const prompt = page.getByRole("textbox", { name: "Message ChatGPT", exact: true });
    const enhance = page.getByRole("button", { name: "Enhance prompt", exact: true });
    assert.equal(await enhance.isDisabled(), true);
    await prompt.fill('Orange mug with "Alter"');
    await enhance.click();
    const enhanced = 'Orange mug with "Alter", warm studio lighting and a clean composition.';
    await page.waitForFunction(value => document.querySelector("#message").value === value, enhanced);
    assert.equal(requests[0].model, "gpt-6.1-sol");
    assert.equal(await page.locator(".message").count(), 0);
    assert.equal(await page.locator("dialog[open]").count(), 0);
    await page.screenshot({ path: "evidence/image-prompt-desktop.png" });
    await prompt.fill(`${enhanced} Square format.`);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    assert.equal(await prompt.inputValue(), 'Orange mug with "Alter"');
    await prompt.fill("Failure");
    await enhance.click();
    await page.getByText("Enhancer unavailable", { exact: true }).waitFor();
    assert.equal(await prompt.inputValue(), "Failure");
    await prompt.fill("Wait");
    await enhance.click();
    await page.getByRole("button", { name: "Cancel", exact: true }).waitFor();
    assert.equal(await prompt.getAttribute("readonly"), "");
    assert.equal(await page.getByRole("button", { name: "Send message" }).isDisabled(), true);
    assert.equal(await page.getByLabel("Image model", { exact: true }).isDisabled(), true);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(await prompt.inputValue(), "Wait");
    for (let attempt = 0; !release && attempt < 50; attempt++) await page.waitForTimeout(10);
    assert.ok(release, "The pending enhancer request reached the fixture");
    release();
    await page.waitForTimeout(100);
    assert.equal(await prompt.inputValue(), "Wait");
    assert.equal(imageRequests, 0);
    await page.getByRole("button", { name: "Switch to light mode" }).click();
    await page.getByRole("button", { name: "Dismiss notification" }).click();
    await page.waitForTimeout(400);
    await page.setViewportSize({ width: 390, height: 844 });
    await prompt.fill("A mountain landscape");
    await enhance.click();
    await page.getByRole("button", { name: "Undo", exact: true }).waitFor();
    const bounds = await enhance.boundingBox();
    assert.ok(bounds.height >= 44 && bounds.x >= 0 && bounds.x + bounds.width <= 390);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: "evidence/image-prompt-mobile.png" });
    await prompt.press("Enter");
    await page.getByText("Image fixture", { exact: true }).waitFor();
    assert.equal(imageRequests, 1);
    assert.equal(await prompt.inputValue(), "A mountain landscape, warm studio lighting and a clean composition.");
  } finally { release?.(); await browser.close(); }
});

test("prompt enhancement API rejects requests without a session and cross-origin calls", async () => {
  const url = `${process.env.TEST_URL || "http://localhost:3001"}/api/images/enhance`;
  for (const [body, headers, status] of [
    [{ prompt: "Mug", model: "gpt-6.1-sol" }, {}, [401, 503]],
    [{ prompt: "Mug" }, { origin: "https://other.example" }, 403],
    [{ prompt: "Mug" }, { "sec-fetch-site": "cross-site" }, 403],
  ]) {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
    assert.ok((Array.isArray(status) ? status : [status]).includes(response.status));
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});
