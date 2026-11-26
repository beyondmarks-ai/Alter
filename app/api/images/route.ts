import { dashboardRequest } from "@/lib/dashboard-account.mjs";
import { FoundryError } from "@/lib/foundry.mjs";
import { HistoryError, session } from "@/lib/chat-history.mjs";
import { generateImage, models, validateImageRequest } from "@/lib/image-generation.mjs";
import { deleteGeneratedImage, listGeneratedImages, saveGeneratedImage } from "@/lib/generated-images.mjs";

export const runtime = "nodejs";
const state = globalThis as typeof globalThis & { alterImageRequests?: Set<string> };
const pending = state.alterImageRequests ||= new Set<string>();
function identity(request: Request): string {
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") throw new FoundryError("Cross-origin image requests aren't allowed.", 403);
  return session(request).owner;
}
function failure(error: unknown) {
  return Response.json({ error: error instanceof FoundryError || error instanceof HistoryError ? error.message : "Couldn't generate or save the image. Please try again." }, { status: error instanceof FoundryError || error instanceof HistoryError ? error.status : 503, headers: { "Cache-Control": "no-store" } });
}
async function handleGET(request: Request) {
  try {
    const owner = identity(request);
    return Response.json({ models: models.map(({ id, label }: { id: string; label: string }) => ({ id, label })), images: await listGeneratedImages(owner, new URL(request.url).searchParams.get("temporary") === "true") }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return failure(error); }
}
async function handlePOST(request: Request) {
  let owner: string | undefined;
  let admitted = false;
  try {
    owner = identity(request);
    if (Number(request.headers.get("content-length")) > 20_000) throw new FoundryError("The image prompt is too large.", 413);
    const reader = request.body?.getReader();
    if (!reader) throw new FoundryError("Describe an image to generate.", 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 20_000) { await reader.cancel(); throw new FoundryError("The image prompt is too large.", 413); }
      chunks.push(chunk.value);
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new FoundryError("Invalid image request.", 400); }
    const imageRequest = validateImageRequest(body);
    if (body.temporary !== undefined && typeof body.temporary !== "boolean") throw new FoundryError("Invalid temporary image setting.", 400);
    if (body.inChat !== undefined && typeof body.inChat !== "boolean") throw new FoundryError("Invalid image destination.", 400);
    if (pending.has(owner) || pending.size >= 2) throw new FoundryError("An image is already being generated. Please try again shortly.", 429);
    pending.add(owner);
    admitted = true;
    if (!body.inChat && (await listGeneratedImages(owner, body.temporary === true)).length >= 50) throw new FoundryError("Your image gallery is full. Delete an older image before generating another.", 413);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(180_000)]);
    const image = await generateImage(imageRequest, signal);
    signal.throwIfAborted();
    const record = await saveGeneratedImage(owner, imageRequest, image, body.temporary === true, body.inChat === true);
    return Response.json({ image: record }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failure(error); }
  finally { if (admitted && owner) pending.delete(owner); }
}
async function handleDELETE(request: Request) {
  try {
    const owner = identity(request);
    const query = new URL(request.url).searchParams;
    await deleteGeneratedImage(owner, query.get("id"), query.get("temporary") === "true");
    return Response.json({ deleted: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failure(error); }
}

export async function GET(request: Request) { return dashboardRequest(request, () => handleGET(request)); }
export async function POST(request: Request) { return dashboardRequest(request, () => handlePOST(request)); }
export async function DELETE(request: Request) { return dashboardRequest(request, () => handleDELETE(request)); }
