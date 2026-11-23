import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { mockHistory } from "./fixtures/cloud-history.mjs";

const content = `## How do you connect everything?

Think of your ESP32 as the **brain**, not the battery.

The power bank supplies electricity; the ESP32 sends instructions.

\`\`\`mermaid
flowchart TB
  accTitle: Power distribution overview
  accDescr: A power bank feeds a distributor, which supplies the development boards, servo and rated sensor.
  PB("Power Bank · 5V, 2A+") --> PD("Power distributor")
  PD --- ESP("ESP32 dev board")
  PD --- CAM("ESP32-CAM")
  PD --- SERVO("Servo")
  PD --- SENSOR("5V-rated sensor")
  classDef source fill:#e5f2e8,stroke:#7dab89,color:#254f3f,stroke-width:3px
  classDef distributor fill:#f6e5ca,stroke:#ca9d51,color:#815014,stroke-width:2px
  class PB source
  class PD distributor
\`\`\`

All share a common **GND**. Verify each board's rated power input; ESP32 GPIO logic remains 3.3V.

| Component | Role |
| --- | --- |
| Power bank | Supply |
| ESP32 | Control |

1. Check voltage ratings.
2. Connect the correct regulated inputs.

\`\`\`cpp
const int servoPin = 18;
\`\`\`

<script>window.diagramInjected = true</script>
`;

test("formatted answers render responsive safe diagrams and downloadable SVGs", async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await mockHistory(page);
    await page.route("**/api/chat", route => route.fulfill({ json: { content } }));
    await page.goto(process.env.TEST_URL || "http://localhost:3000");
    await page.getByRole("textbox", { name: "Message ChatGPT" }).fill("Explain the power connections with a diagram");
    await page.getByRole("textbox", { name: "Message ChatGPT" }).press("Enter");
    await page.getByRole("heading", { name: "How do you connect everything?" }).waitFor();
    await page.locator(".diagram-canvas svg").waitFor();
    assert.match(await page.locator(".diagram-canvas svg").textContent(), /Power\s*distributor/);
    assert.equal(await page.locator(".diagram-heading strong").textContent(), "Power distribution overview");
    assert.equal(await page.locator(".diagram-canvas .node rect").first().getAttribute("rx"), "14");
    assert.equal(await page.locator(".diagram-canvas .node rect").first().evaluate(node => getComputedStyle(node).fill), "rgb(32, 53, 47)");
    assert.equal(await page.locator(".assistant-markdown table").count(), 1);
    assert.equal(await page.locator(".assistant-markdown ol li").count(), 2);
    assert.equal(await page.locator(".code-block pre code.language-cpp").textContent(), "const int servoPin = 18;\n");
    assert.equal(await page.evaluate(() => window.diagramInjected), undefined);
    assert.equal(await page.locator(".diagram-canvas script, .diagram-canvas foreignObject, .diagram-canvas image").count(), 0);
    await page.getByRole("heading", { name: "How do you connect everything?" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: "evidence/diagram-desktop.png" });
    const ready = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download diagram as SVG" }).click();
    const download = await ready;
    assert.equal(download.suggestedFilename(), "alter-diagram.svg");
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const svg = Buffer.concat(chunks).toString();
    assert.ok(svg.includes("<svg") && /Power\s*(?:<[^>]*>\s*)*distributor/.test(svg));
    assert.equal(svg.includes("<script"), false);
    await page.setViewportSize({ width: 375, height: 812 });
    assert.ok((await page.locator(".diagram-canvas svg").boundingBox()).width >= 500);
    const initialWidth = (await page.locator(".diagram-canvas svg").boundingBox()).width;
    await page.getByRole("button", { name: "Zoom in diagram", exact: true }).click();
    assert.ok((await page.locator(".diagram-canvas svg").boundingBox()).width > initialWidth);
    await page.getByRole("button", { name: "Fit diagram", exact: true }).click();
    assert.ok(await page.locator(".diagram-canvas").evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const bounds = await page.locator(".diagram-card").boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 375);
    await page.locator(".diagram-card").scrollIntoViewIfNeeded();
    await page.screenshot({ path: "evidence/diagram-mobile.png" });
    await page.getByRole("button", { name: "Expand diagram", exact: true }).click();
    const viewer = page.getByRole("dialog", { name: "Power distribution overview" });
    assert.ok(await viewer.isVisible());
    assert.equal(await page.locator(".diagram-canvas svg").count(), 1);
    await page.screenshot({ path: "evidence/diagram-expanded-mobile.png" });
    await page.keyboard.press("Escape");
    assert.equal(await viewer.isVisible(), false);
    await page.route("**/api/chat", route => route.fulfill({ json: { content: "```mermaid\nflowchart TB\nA -->\n```\n\n```mermaid\nflowchart TB\nclick A \"https://example.com\"\n```" } }));
    await page.getByRole("textbox", { name: "Message ChatGPT" }).fill("Test invalid diagrams");
    await page.getByRole("textbox", { name: "Message ChatGPT" }).press("Enter");
    await page.locator(".diagram-status").filter({ hasText: "simpler layout" }).first().waitFor();
    await page.waitForFunction(() => document.querySelectorAll(".diagram-status").length === 2);
    assert.equal(await page.locator(".diagram-source[open]").count(), 0);
    await page.locator(".diagram-source summary").last().click();
    assert.equal(await page.locator(".diagram-source[open]").count(), 1);
    assert.deepEqual(errors, []);
  } catch (error) { await page.screenshot({ path: "evidence/diagram-failure.png" }); throw error; }
  finally { await browser.close(); }
});
