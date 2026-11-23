import { storageContainer } from "./storage.mjs";
import { prepareUpload, storeUpload, removeUpload } from "./uploads.mjs";
import { FoundryError } from "./foundry.mjs";

const temporaryImages = globalThis.alterTemporaryImages ||= new Map();
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
function prefix(owner) {
  if (!uuid.test(owner || "")) throw new FoundryError("Invalid image session.", 401);
  return `images/${owner}/`;
}

export async function listGeneratedImages(owner, temporary = false) {
  const path = prefix(owner);
  if (temporary) {
    const now = Date.now();
    for (const [key, value] of temporaryImages) if (now - Date.parse(value.createdAt) >= 30 * 60 * 1000) temporaryImages.delete(key);
    return [...temporaryImages.entries()].filter(([key]) => key.startsWith(path)).map(([, value]) => value).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  const container = storageContainer();
  const records = [];
  // shortcut: galleries are capped at 50 images; add pagination before raising this limit.
  for await (const blob of container.listBlobsFlat({ prefix: path })) {
    if (!blob.name.endsWith(".json")) continue;
    if (records.length >= 50) throw new FoundryError("This image gallery exceeds its supported size.", 413);
    records.push(JSON.parse((await container.getBlockBlobClient(blob.name).downloadToBuffer()).toString("utf8")));
  }
  return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveGeneratedImage(owner, { model, prompt }, image, temporary = false, inChat = false) {
  const path = prefix(owner);
  const upload = await prepareUpload(`${model.id}-${Date.now()}.${image.extension}`, image.buffer);
  const file = await storeUpload(owner, upload, image.buffer, temporary);
  const record = { id: file.id, model: model.id, modelLabel: model.label, prompt, createdAt: new Date().toISOString(), file, temporary };
  if (inChat) return record;
  try {
    if (temporary) temporaryImages.set(path + file.id, record);
    else await storageContainer().getBlockBlobClient(`${path}${file.id}.json`).uploadData(Buffer.from(JSON.stringify(record)), { blobHTTPHeaders: { blobContentType: "application/json", blobCacheControl: "private, no-store" } });
  } catch (error) { await removeUpload(owner, file.id).catch(() => {}); throw error; }
  return record;
}

export async function deleteGeneratedImage(owner, id, temporary = false) {
  const path = prefix(owner);
  if (!uuid.test(id || "")) throw new FoundryError("Invalid image ID.", 400);
  if (temporary) {
    if (!temporaryImages.has(path + id)) throw new FoundryError("This image is unavailable.", 404);
  } else {
    try { await storageContainer().getBlockBlobClient(`${path}${id}.json`).getProperties(); }
    catch (error) { if (error.statusCode === 404) throw new FoundryError("This image is unavailable.", 404); throw error; }
  }
  await removeUpload(owner, id);
  if (temporary) temporaryImages.delete(path + id);
  else await storageContainer().getBlockBlobClient(`${path}${id}.json`).deleteIfExists();
}
