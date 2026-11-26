import { dashboardRequest } from "@/lib/dashboard-account.mjs";
import { deleteHistory, HistoryError, listHistory, saveHistory, session } from "@/lib/chat-history.mjs";
import { FoundryError } from "@/lib/foundry.mjs";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
async function handle(request: Request, method: "GET" | "PUT" | "DELETE") {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new HistoryError("Cross-origin history requests aren't allowed.", 403);
    if (request.headers.get("sec-fetch-site") === "cross-site") throw new HistoryError("Cross-site history requests aren't allowed.", 403);
    const identity = session(request, method === "GET");
    if (method === "GET") return Response.json({ chats: await listHistory(identity.owner) }, { headers: { ...headers, ...(identity.cookie ? { "Set-Cookie": identity.cookie } : {}) } });
    if (Number(request.headers.get("content-length")) > 200_000) throw new HistoryError("The conversation is too large.", 413);
    const text = await request.text();
    if (text.length > 200_000) throw new HistoryError("The conversation is too large.", 413);
    let body;
    try { body = JSON.parse(text); } catch { throw new HistoryError("Invalid JSON request."); }
    if (method === "PUT") return Response.json(await saveHistory(identity.owner, body), { headers });
    const cleanupWarning = await deleteHistory(identity.owner, body?.id, body?.revision);
    return Response.json({ deleted: true, cleanupWarning }, { headers });
  } catch (error) {
    return Response.json({ error: error instanceof HistoryError || error instanceof FoundryError ? error.message : "Azure chat storage is unavailable. Your local copy is preserved; please try again." }, { status: error instanceof HistoryError || error instanceof FoundryError ? error.status : 503, headers });
  }
}
async function handleGET(request: Request) { return handle(request, "GET"); }
async function handlePUT(request: Request) { return handle(request, "PUT"); }
async function handleDELETE(request: Request) { return handle(request, "DELETE"); }

export async function GET(request: Request) { return dashboardRequest(request, () => handleGET(request)); }
export async function PUT(request: Request) { return dashboardRequest(request, () => handlePUT(request)); }
export async function DELETE(request: Request) { return dashboardRequest(request, () => handleDELETE(request)); }
