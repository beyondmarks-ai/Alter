import { dashboardRequest } from "@/lib/dashboard-account.mjs";
import { answerInstructions, reaInstructions, FoundryError, generateReply, validateChat } from "@/lib/foundry.mjs";
import { HistoryError, session } from "@/lib/chat-history.mjs";
import { attachmentMessages } from "@/lib/uploads.mjs";

export const runtime = "nodejs";

async function handlePOST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "Cross-origin chat requests aren't allowed." }, { status: 403 });
  try {
    if (Number(request.headers.get("content-length")) > 150_000) throw new FoundryError("The message is too large.", 413);
    const text = await request.text();
    if (text.length > 150_000) throw new FoundryError("The message is too large.", 413);
    let body;
    try { body = JSON.parse(text); } catch { throw new FoundryError("Invalid JSON request.", 400); }
    const chat = validateChat(body);
    chat.search ??= "auto";
    if (chat.messages.some((message: { attachmentIds?: string[] }) => message.attachmentIds?.length)) chat.messages = await attachmentMessages(chat.messages, session(request).owner, chat.model.provider);
    const reply = await generateReply(chat, AbortSignal.any([request.signal, AbortSignal.timeout(180_000)]), 8192, `${answerInstructions}\n${reaInstructions}`);
    return Response.json(reply, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof FoundryError || error instanceof HistoryError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "Couldn't complete the model request. Please try again." }, { status: 502 });
  }
}

export async function POST(request: Request) { return dashboardRequest(request, () => handlePOST(request)); }
