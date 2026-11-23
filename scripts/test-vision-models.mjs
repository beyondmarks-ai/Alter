import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { generateReply, models } from "../lib/foundry.mjs";
import { attachmentMessages, prepareUpload } from "../lib/uploads.mjs";
import { uploadFixtures } from "../tests/fixtures/uploads.mjs";

process.loadEnvFile(".env.local");
const fixture = (await uploadFixtures())[0];
const file = await prepareUpload(fixture.name, fixture.buffer);
const previous = process.argv.includes("--pending") ? JSON.parse(await readFile("evidence/vision-model-tests.json", "utf8")).results : [];
const jobs = models.filter(model => !previous.some(result => result.model === model.id && result.passed));
const results = previous.filter(result => result.passed);
async function worker() {
  while (jobs.length) {
    const model = jobs.shift();
    const effort = model.efforts.includes("low") ? "low" : model.efforts[0];
    const messages = await attachmentMessages([{ role: "user", content: "Read the number printed in the attached image. Reply only with the number.", attachmentIds: [file.id] }], "test", model.provider, async () => file);
    try {
      const response = await generateReply({ model, effort, messages }, AbortSignal.timeout(90_000), 2048);
      assert.match(response.content, /\b73\b/);
      results.push({ model: model.id, effort, passed: true });
      console.log(`PASS image reading ${model.label} (${effort})`);
    } catch (error) {
      results.push({ model: model.id, effort, passed: false, error: error.message });
      console.log(`FAIL image reading ${model.label}: ${error.message}`);
    }
  }
}
await Promise.all([worker(), worker(), worker()]);
await writeFile("evidence/vision-model-tests.json", JSON.stringify({ testedAt: new Date().toISOString(), results }, null, 2));
assert.ok(results.every(result => result.passed), "One or more deployed models failed the live image check");
console.log(`Passed image input and OCR on ${results.length}/${models.length} deployed models.`);
