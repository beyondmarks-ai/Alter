import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import sharp from "sharp";
import { mockHistory } from "../tests/fixtures/cloud-history.mjs";

const url = process.env.TEST_URL || "http://localhost:3001";
const directory = "docs/screenshots";
await mkdir(directory, { recursive: true });
const sample = await readFile("docs/demo-image.webp");
assert.equal((await sharp(sample).metadata()).format, "webp");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
const errors = [];
page.on("pageerror", error => errors.push(error.message));
async function capture(name) {
  await writeFile(`${directory}/${name}.webp`, await sharp(await page.screenshot()).webp({ quality: 90 }).toBuffer());
  console.log(`Captured ${name}`);
}
try {
  await mockHistory(page);
  await page.route("**/api/uploads?**", route => route.fulfill({ body: sample, contentType: "image/webp" }));
  await page.route("**/api/chat", route => route.fulfill({ json: {
    content: "## One workspace. From idea to image.\n\nAlter brings **chat, web search, image generation, and private history** into a single conversation.\n\n```mermaid\nflowchart LR\n  accTitle: Your conversation in Alter\n  accDescr: A prompt routes to chat, search, or images and returns to private history.\n  A[\"Your prompt\"] --> B[\"Chat and search\"]\n  A --> C[\"Generate an image\"]\n  B --> D[\"Private history\"]\n  C --> D\n```\n\n- Choose a model and its thinking level.\n- Inspect citations alongside an answer.\n- Create an image with the same composer.\n- Pick a theme that feels right.",
  } }));
  let releaseImage;
  await page.route("**/api/images", async route => {
    const body = route.request().postDataJSON();
    await new Promise(resolve => { releaseImage = resolve; });
    const id = randomUUID();
    await route.fulfill({ json: { image: { id, model: body.model, file: { id, name: "alter-demo-mug.webp", kind: "image", type: "image/webp", size: sample.length, truncated: false, temporary: false } } } });
  });
  await page.goto(url);
  const composer = page.getByRole("textbox", { name: "Message ChatGPT", exact: true });
  await composer.fill("Explore the Alter workspace.");
  await composer.press("Enter");
  await page.waitForFunction(() => document.querySelector(".diagram-canvas svg"));
  await page.locator(".message-scroll").evaluate(element => { element.scrollTop = 0; });
  await capture("alter-dark");
  await page.getByRole("button", { name: "Switch to light mode", exact: true }).click();
  await capture("alter-light");
  await page.getByRole("button", { name: "Start new chat", exact: true }).click();
  await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
  await page.getByRole("button", { name: "Image generation", exact: true }).click();
  await composer.fill("Create an orange ceramic mug.");
  await composer.press("Enter");
  await page.waitForFunction(() => document.querySelector(".image-generating svg")?.children.length > 0);
  await capture("image-working");
  assert.equal(typeof releaseImage, "function");
  releaseImage();
  await page.waitForFunction(() => document.querySelector(".image-response img")?.naturalWidth > 0);
  await page.locator(".image-response img").hover();
  await capture("image-generation");
  await page.getByRole("button", { name: "Switch to light mode", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await capture("alter-mobile");
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
