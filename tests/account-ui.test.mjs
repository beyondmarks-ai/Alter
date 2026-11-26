import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mockHistory } from "./fixtures/cloud-history.mjs";
import { models } from "../lib/foundry.mjs";
import { models as images } from "../lib/image-generation.mjs";

test("dashboard sign-in, credits and purchased model permissions control Alter without losing drafts", async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  let signedIn = false;
  let credits = 0;
  const calls = [];
  try {
    await mockHistory(page);
    await page.route("**/api/account", route => {
      if (route.request().method() === "POST") { signedIn = true; return route.fulfill({ json: { signedIn: true } }); }
      if (route.request().method() === "DELETE") { signedIn = false; return route.fulfill({ json: { signedIn: false } }); }
      if (!signedIn) return route.fulfill({ status: 401, json: { error: "Sign in" } });
      return route.fulfill({ json: { user: { id: "a".repeat(64), name: "Credit test", credits, verified: true }, models: [...models, ...images].map(model => ({ id: model.id, cost: 1, allowed: credits > 0 && model.id === "gpt-4.1" })) } });
    });
    await page.route("**/api/chat", route => { calls.push(route.request().postDataJSON()); return route.fulfill({ json: { content: "Authorized response" } }); });
    await page.goto(process.env.TEST_URL || "http://localhost:3001");
    await page.getByRole("heading", { name: "Sign in to Alter" }).waitFor();
    assert.equal(await page.locator(".composer").count(), 0);
    await page.getByLabel("Email", { exact: true }).fill("test@example.invalid");
    await page.getByLabel("Password", { exact: true }).fill("test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const input = page.getByRole("textbox", { name: "Message ChatGPT", exact: true });
    await input.fill("Keep this draft");
    assert.equal(await page.getByRole("button", { name: "Send message", exact: true }).isDisabled(), true);
    await input.press("Enter");
    assert.equal(calls.length, 0);
    credits = 5;
    await page.getByRole("button", { name: "Refresh credits" }).click();
    await page.waitForFunction(() => !document.querySelector('button[aria-label="Send message"]').disabled);
    assert.equal(await input.inputValue(), "Keep this draft");
    await input.press("Enter");
    await page.getByText("Authorized response", { exact: true }).waitFor();
    assert.equal(calls[0].model, "gpt-4.1");
    await input.fill("Keep after credit refresh");
    credits = 0;
    await page.getByRole("button", { name: "Refresh credits" }).click();
    await page.waitForFunction(() => document.querySelector('button[aria-label="Send message"]').disabled);
    assert.equal(await input.inputValue(), "Keep after credit refresh");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const bar = await page.locator(".account-status").boundingBox();
    const dashboard = await page.locator(".dashboard").boundingBox();
    assert.ok(bar.y + bar.height <= dashboard.y, "Account controls must not cover the conversation");
    await page.screenshot({ path: "evidence/account-credits-mobile.png" });
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.getByRole("heading", { name: "Sign in to Alter" }).waitFor();
    assert.equal(await page.locator(".message").count(), 0);
  } finally { await browser.close(); }
});

test("every model endpoint rejects unsigned requests before contacting a provider", async () => {
  const base = process.env.TEST_URL || "http://localhost:3001";
  for (const path of ["chat", "images", "images/enhance"]) {
    const response = await fetch(`${base}/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: "gpt-4.1", prompt: "Hello", effort: "standard", messages: [{ role: "user", content: "Hello" }] }) });
    assert.equal(response.status, 401);
  }
});
