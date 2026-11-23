import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, writeFile, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { handoverChat, startupPrompt, validateHandover } from "../lib/codex-handover.mjs";

const owner = "9b815d88-9945-40ac-b588-1c3cf9010ff9";
const id = "adfd6aac-dda5-4fb2-acf8-7d281c115b41";
const fileId = "64c927ae-74fb-4d66-b3d8-b5a8ca141a99";
const chat = { id, title: "ThermoReflect Build", model: "gpt-6.1-sol", effort: "medium", messages: [{ role: "user", content: "Build the site. Preserve this exact correction: ocean-blue accents.", attachments: [{ id: fileId }] }, { role: "assistant", content: "Implementation plan with the user's constraints." }] };

test("Codex handover preserves the full chat and owned original uploads, then reuses the project folder", async () => {
  const root = await mkdtemp(join(process.cwd(), "evidence", "handover-test-"));
  const bytes = Buffer.from("Accent palette: ocean blue. Original upload bytes.");
  const load = async (session, uploadId, original) => {
    assert.equal(session, owner); assert.equal(uploadId, fileId); assert.equal(original, true);
    return { name: "notes & $literal.txt", kind: "document", text: bytes.toString(), buffer: bytes };
  };
  let launches = 0;
  try {
    const launch = async (folder, model) => {
      assert.equal(model.id, "gpt-6.1-sol");
      assert.match(await readFile(join(folder, ".alter", "CHAT.md"), "utf8"), /exact correction: ocean-blue/);
      const index = JSON.parse(await readFile(join(folder, ".alter", "attachments.json"), "utf8"));
      assert.equal(index.length, 1);
      assert.deepEqual(await readFile(join(folder, index[0].path)), bytes);
      assert.equal(await readFile(join(folder, index[0].extractedText), "utf8"), bytes.toString());
      launches++;
      return { pid: 123 };
    };
    const first = await handoverChat(owner, chat, root, load, launch);
    assert.equal(first.permission, "Full access");
    assert.equal(first.attachmentCount, 1);
    await writeFile(join(first.folder, "index.html"), "User project work, keep this.");
    const second = await handoverChat(owner, { ...chat, title: "Updated title", messages: [...chat.messages, { role: "user", content: "Make it responsive." }] }, root, load, launch);
    assert.equal(second.folder, first.folder);
    assert.equal(await readFile(join(second.folder, "index.html"), "utf8"), "User project work, keep this.");
    assert.match(await readFile(join(second.folder, ".alter", "CHAT.md"), "utf8"), /Make it responsive/);
    assert.equal(launches, 2);
    assert.doesNotMatch(startupPrompt, /ocean-blue|Updated title/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Codex handover rejects unsafe requests, missing uploads and folders escaping the owner's project", async () => {
  assert.throws(() => validateHandover({ ...chat, id: "../../outside" }));
  assert.throws(() => validateHandover({ ...chat, model: "unknown" }));
  assert.throws(() => validateHandover({ ...chat, title: "bad\nname" }));
  assert.throws(() => validateHandover({ ...chat, messages: [{ role: "user", content: "Build it", files: ["missing.txt"] }] }), /legacy attachments/);
  const root = await mkdtemp(join(process.cwd(), "evidence", "handover-boundary-"));
  const outside = await mkdtemp(join(process.cwd(), "evidence", "handover-outside-"));
  try {
    let launched = false;
    await assert.rejects(handoverChat(owner, chat, root, async () => { throw new Error("Attachment unavailable"); }, async () => { launched = true; }), /unavailable/);
    assert.equal(launched, false);
    await mkdir(join(root, owner));
    const project = join(root, owner, `project-existing-${id}`);
    await mkdir(project);
    await symlink(outside, join(project, ".alter"), "junction");
    await assert.rejects(handoverChat(owner, { ...chat, messages: [{ role: "user", content: "Build a site" }] }, root, undefined, async () => { launched = true; }), /outside/);
    assert.equal(launched, false);
  } finally { await rm(root, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true }); }
});
