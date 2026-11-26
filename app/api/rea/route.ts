import { dashboardRequest } from "@/lib/dashboard-account.mjs";
import { collectEvidence } from "@/lib/rea.mjs";
import { FoundryError } from "@/lib/foundry.mjs";
import { HistoryError, session } from "@/lib/chat-history.mjs";
import { prepareUpload, storeUpload } from "@/lib/uploads.mjs";

export const runtime = "nodejs";

async function handlePOST(request: Request) {
  let admitted = false;
  try {
    const origin = request.headers.get("origin");
    if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") throw new FoundryError("Cross-origin REA requests aren't allowed.", 403);
    const { owner } = session(request);
    if (Number(request.headers.get("content-length")) > 4096) throw new FoundryError("The link request is too large.", 413);
    const reader = request.body?.getReader();
    if (!reader) throw new FoundryError("Enter a link to inspect.", 400);
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if ((size += chunk.value.byteLength) > 4096) { await reader.cancel(); throw new FoundryError("The link request is too large.", 413); }
      chunks.push(chunk.value);
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new FoundryError("Invalid link request.", 400); }
    if (!body || typeof body !== "object" || typeof body.url !== "string" || (body.temporary !== undefined && typeof body.temporary !== "boolean")) throw new FoundryError("Enter a website or repository link.", 400);
    const state = globalThis as typeof globalThis & { alterReaBusy?: boolean };
    if (state.alterReaBusy) throw new FoundryError("REA is inspecting another link. Please try again shortly.", 429);
    state.alterReaBusy = true;
    admitted = true;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(90_000)]);
    const result = await collectEvidence(body.url, signal);
    signal.throwIfAborted();
    const bytes = Buffer.from(result.evidence);
    const upload = await prepareUpload(result.name, bytes);
    const file = await storeUpload(owner, upload, bytes, body.temporary === true);
    return Response.json({ file, url: result.url, kind: result.kind, fileCount: result.fileCount }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof FoundryError || error instanceof HistoryError ? error.message : "Couldn't inspect this link. Try another public website or repository." }, { status: error instanceof FoundryError || error instanceof HistoryError ? error.status : 502, headers: { "Cache-Control": "no-store" } });
  } finally {
    if (admitted) (globalThis as typeof globalThis & { alterReaBusy?: boolean }).alterReaBusy = false;
  }
}

export async function POST(request: Request) { return dashboardRequest(request, () => handlePOST(request)); }
