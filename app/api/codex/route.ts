import { dashboardAdmin, dashboardContext, dashboardRequest } from "@/lib/dashboard-account.mjs";
import { handoverChat } from "@/lib/codex-handover.mjs";
import { HistoryError, session } from "@/lib/chat-history.mjs";
import { FoundryError } from "@/lib/foundry.mjs";

export const runtime = "nodejs";

async function handlePOST(request: Request) {
  try {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || (origin && origin !== url.origin) || request.headers.get("sec-fetch-site") === "cross-site") throw new HistoryError("Codex handover is available only from this computer's local Alter app.", 403);
    if (process.env.CODEX_HANDOVER_ENABLED !== "true") throw new HistoryError("Codex handover isn't enabled on this computer.", 503);
    const { owner } = session(request);
    if (Number(request.headers.get("content-length")) > 200_000) throw new HistoryError("This chat is too large to hand over.", 413);
    const reader = request.body?.getReader();
    if (!reader) throw new HistoryError("Choose a chat to hand over.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if ((size += chunk.value.byteLength) > 200_000) { await reader.cancel(); throw new HistoryError("This chat is too large to hand over.", 413); }
      chunks.push(chunk.value);
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new HistoryError("Invalid chat handover request."); }
    return Response.json(await handoverChat(owner, body), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof HistoryError || error instanceof FoundryError ? error.message : "Couldn't open Codex. The chat remains available; check the local launcher and try again." }, { status: error instanceof HistoryError || error instanceof FoundryError ? error.status : 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: Request) {
  return dashboardRequest(request, async () => {
    if (!["localhost", "127.0.0.1"].includes(new URL(request.url).hostname) || !await dashboardAdmin(request, dashboardContext().user.id)) return Response.json({ error: "Codex handover is available only to an administrator on a trusted local installation." }, { status: 403 });
    return handlePOST(request);
  });
}
