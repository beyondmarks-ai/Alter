import { dashboardRequest } from "@/lib/dashboard-account.mjs";
import { FoundryError } from "@/lib/foundry.mjs";
import { HistoryError, listHistory, session } from "@/lib/chat-history.mjs";
import { getUpload, maxFileSize, prepareUpload, removeUpload, storeUpload } from "@/lib/uploads.mjs";

export const runtime = "nodejs";
function identity(request: Request) {
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") throw new FoundryError("Cross-origin upload requests aren't allowed.", 403);
  return session(request).owner;
}
function failure(error: unknown) {
  return Response.json({ error: error instanceof FoundryError || error instanceof HistoryError ? error.message : "Couldn't access the upload. Please try again." }, { status: error instanceof FoundryError || error instanceof HistoryError ? error.status : 503, headers: { "Cache-Control": "no-store" } });
}
async function handlePOST(request: Request) {
  try {
    const owner = identity(request);
    const length = Number(request.headers.get("content-length"));
    if (length > maxFileSize + 64 * 1024) throw new FoundryError("Upload one file at a time, up to 20 MB per file.", 413);
    const reader = request.body?.getReader();
    if (!reader) throw new FoundryError("Choose a file to upload.", 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxFileSize + 64 * 1024) { await reader.cancel(); throw new FoundryError("The upload is too large.", 413); }
      chunks.push(chunk.value);
    }
    const form = await new Response(Buffer.concat(chunks), { headers: { "Content-Type": request.headers.get("content-type") || "" } }).formData();
    const file = form.get("file");
    if (!(file instanceof File) || form.getAll("file").length !== 1) throw new FoundryError("Choose one file to upload.", 400);
    if (file.size > maxFileSize) throw new FoundryError("Files must be no larger than 20 MB.", 413);
    const bytes = Buffer.from(await file.arrayBuffer());
    const upload = await prepareUpload(file.name, bytes);
    return Response.json({ file: await storeUpload(owner, upload, bytes, form.get("temporary") === "true") }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failure(error); }
}
async function handleGET(request: Request) {
  try {
    const owner = identity(request);
    const file = await getUpload(owner, new URL(request.url).searchParams.get("id"), true);
    return new Response(new Uint8Array(file.buffer), { headers: {
      "Content-Type": file.type,
      "Content-Disposition": `${file.kind === "image" ? "inline" : "attachment"}; filename="download"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    } });
  } catch (error) { return failure(error); }
}
async function handleDELETE(request: Request) {
  try {
    const owner = identity(request);
    const id = new URL(request.url).searchParams.get("id");
    const file = await getUpload(owner, id, false, true);
    if (!file.temporary) {
      const chats = await listHistory(owner);
      if (chats.some((chat: { messages: { attachments?: { id: string }[] }[] }) => chat.messages.some(message => message.attachments?.some(file => file.id === id)))) throw new FoundryError("This file belongs to a saved chat. Delete that chat to remove its uploads.", 409);
    }
    await removeUpload(owner, id);
    return Response.json({ deleted: true });
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) { return dashboardRequest(request, () => handlePOST(request)); }
export async function GET(request: Request) { return dashboardRequest(request, () => handleGET(request)); }
export async function DELETE(request: Request) { return dashboardRequest(request, () => handleDELETE(request)); }
