import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { generateImage, models, validateImageRequest } from "../lib/image-generation.mjs";
import { listGeneratedImages, saveGeneratedImage, deleteGeneratedImage } from "../lib/generated-images.mjs";
import { getUpload, removeUpload } from "../lib/uploads.mjs";
import { validateHistory } from "../lib/chat-history.mjs";

test("image requests use exactly the seven selected models and native provider parameters", async () => {
  assert.equal(models.length, 7);
  assert.throws(() => validateImageRequest({ model: "untrusted", prompt: "Image" }), /available image model/);
  assert.throws(() => validateImageRequest({ model: models[0].id, prompt: " " }), /Describe/);
  assert.throws(() => validateImageRequest({ model: models[0].id, prompt: "a".repeat(4001) }), /4,000/);
  const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: "orange" } }).png().toBuffer();
  const originalFetch = globalThis.fetch;
  const oldKey = process.env[models[0].keyEnv];
  const oldProject = process.env.GCP_IMAGE_PROJECT;
  process.env[models[0].keyEnv] = "fixture-azure-key";
  process.env.GCP_IMAGE_PROJECT = "test-project-images";
  try {
    for (const model of models) {
      const controller = new AbortController();
      globalThis.fetch = async (url, options) => {
        const body = JSON.parse(options.body);
        assert.equal(options.signal, controller.signal);
        if (model.provider === "azure") {
          assert.equal(body.model, model.deployment);
          assert.equal(body.n, 1);
          assert.equal(body.output_format, "png");
          assert.equal(options.headers["api-key"], "fixture-azure-key");
          assert.match(url, /\/openai\/v1\/images\/generations$/);
          return Response.json({ data: [{ b64_json: png.toString("base64") }] });
        }
        assert.ok(url.endsWith(`/models/${model.id}:generateContent`));
        assert.equal(options.headers.Authorization, "Bearer fixture-google-token");
        assert.equal(options.headers["x-goog-user-project"], "test-project-images");
        assert.deepEqual(body.generationConfig.responseModalities, ["TEXT", "IMAGE"]);
        assert.match(body.contents[0].parts[0].text, /Generate one image/);
        return Response.json({ candidates: [{ content: { parts: [{ thought: true, inlineData: { data: "wrong" } }, { inlineData: { data: png.toString("base64"), mimeType: "image/png" } }] } }] });
      };
      const image = await generateImage(validateImageRequest({ model: model.id, prompt: "Orange mug" }), controller.signal, async () => "fixture-google-token");
      assert.deepEqual(image.buffer, png);
      assert.equal(image.extension, "png");
    }
    globalThis.fetch = async () => Response.json({ error: { code: "quota_exceeded", message: "fixture-azure-key is private" } }, { status: 429 });
    await assert.rejects(generateImage(validateImageRequest({ model: models[0].id, prompt: "Mug" }), new AbortController().signal), error => error.status === 429 && !error.message.includes("fixture-azure-key"));
    globalThis.fetch = async () => Response.json({ data: [{ url: "https://untrusted.example/image.png" }] });
    await assert.rejects(generateImage(validateImageRequest({ model: models[0].id, prompt: "Mug" }), new AbortController().signal), /returned no image/);
    globalThis.fetch = async () => Response.json({ data: [{ b64_json: "invalid!?" }] });
    await assert.rejects(generateImage(validateImageRequest({ model: models[0].id, prompt: "Mug" }), new AbortController().signal), /invalid/);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldKey === undefined) delete process.env[models[0].keyEnv]; else process.env[models[0].keyEnv] = oldKey;
    if (oldProject === undefined) delete process.env.GCP_IMAGE_PROJECT; else process.env.GCP_IMAGE_PROJECT = oldProject;
  }
});

test("temporary generated images keep original bytes private, reject bad bytes, and delete within their session", async () => {
  const owner = "b38fc879-3c1b-4d0d-bca8-535e6ed7ad16";
  const stranger = "c38fc879-3c1b-4d0d-bca8-535e6ed7ad16";
  const request = validateImageRequest({ model: models[0].id, prompt: "Orange mug" });
  const buffer = await sharp({ create: { width: 32, height: 32, channels: 3, background: "orange" } }).png().toBuffer();
  await assert.rejects(listGeneratedImages("../escape", true), /Invalid image session/);
  await assert.rejects(saveGeneratedImage(owner, request, { buffer: Buffer.from("bad image"), extension: "png" }, true), /Couldn't read/);
  const image = await saveGeneratedImage(owner, request, { buffer, extension: "png" }, true);
  assert.equal(image.temporary, true);
  assert.deepEqual((await getUpload(owner, image.id, true)).buffer, buffer);
  assert.equal((await listGeneratedImages(owner, true)).length, 1);
  assert.deepEqual(await listGeneratedImages(stranger, true), []);
  await assert.rejects(deleteGeneratedImage(stranger, image.id, true), error => error.status === 404);
  await deleteGeneratedImage(owner, image.id, true);
  assert.deepEqual(await listGeneratedImages(owner, true), []);
  const inChat = await saveGeneratedImage(owner, request, { buffer, extension: "png" }, true, true);
  assert.deepEqual(await listGeneratedImages(owner, true), []);
  assert.deepEqual((await getUpload(owner, inChat.id, true)).buffer, buffer);
  await removeUpload(owner, inChat.id);
});

test("generated assistant images and image selection survive history validation with strict metadata", () => {
  const file = { id: "b38fc879-3c1b-4d0d-bca8-535e6ed7ad16" };
  const message = { role: "assistant", content: "GPT Image 2", imageModel: models[0].id, attachments: [file] };
  const chat = { id: file.id, model: "gpt-6.1-sol", effort: "medium", imageModel: models[0].id, messages: [{ role: "user", content: "Orange mug" }, message] };
  assert.deepEqual(validateHistory(chat), chat);
  assert.throws(() => validateHistory({ ...chat, imageModel: "unknown" }), /available image model/);
  for (const invalid of [{ ...message, imageModel: "unknown" }, { ...message, role: "user" }, { ...message, attachments: [] }, { ...message, attachments: [file, file] }, { ...message, imageModel: undefined }]) {
    assert.throws(() => validateHistory({ ...chat, messages: [chat.messages[0], invalid] }), /generated image|uploaded attachments/);
  }
});
