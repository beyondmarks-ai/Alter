import { dashboardRequest } from "@/lib/dashboard-account.mjs";
import { FoundryError } from "@/lib/foundry.mjs";
import { HistoryError, session } from "@/lib/chat-history.mjs";
import { enhanceImagePrompt } from "@/lib/image-prompt.mjs";

export const runtime = "nodejs";
const state = globalThis as typeof globalThis & { alterPromptRequests?: Set<string> };
const pending = state.alterPromptRequests ||= new Set<string>();

async function handlePOST(request: Request) {
  let owner: string | undefined;
  let admitted = false;
  try {
    const origin = request.headers.get("origin");
    if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") throw new FoundryError("Cross-origin prompt requests aren't allowed.", 403);
    const requestOwner: string = session(request).owner;
    owner = requestOwner;
    if (Number(request.headers.get("content-length")) > 20_000) throw new FoundryError("The image prompt is too large.", 413);
    const reader = request.body?.getReader();
    if (!reader) throw new FoundryError("Describe an image before enhancing the prompt.", 400);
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
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new FoundryError("Invalid prompt request.", 400); }
    if (pending.has(requestOwner) || pending.size >= 2) throw new FoundryError("A prompt is already being enhanced. Please try again shortly.", 429);
    pending.add(requestOwner);
    admitted = true;
    const result = await enhanceImagePrompt(body, AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]));
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof FoundryError || error instanceof HistoryError ? error.message : "Couldn't enhance the prompt. Please try again." }, { status: error instanceof FoundryError || error instanceof HistoryError ? error.status : 502, headers: { "Cache-Control": "no-store" } });
  } finally { if (admitted && owner) pending.delete(owner); }
}

export async function POST(request: Request) { return dashboardRequest(request, () => handlePOST(request)); }
