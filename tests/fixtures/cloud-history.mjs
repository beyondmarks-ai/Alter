export async function mockHistory(page) {
  const { models } = await import("../../lib/foundry.mjs");
  const { models: images } = await import("../../lib/image-generation.mjs");
  await page.route("**/api/account", route => route.fulfill({ json: { user: { id: "a".repeat(64), name: "Alter demo", credits: 100, verified: true, role: "admin" }, models: [...models, ...images].map(model => ({ id: model.id, cost: 1, allowed: true })) } }));
  const chats = new Map();
  const state = { chats, failSave: false, failDelete: false };
  await page.route("**/api/history", async route => {
    const method = route.request().method();
    if (method === "GET") return route.fulfill({ json: { chats: [...chats.values()].sort((a, b) => b.updated - a.updated) } });
    const body = route.request().postDataJSON();
    if ((method === "PUT" && state.failSave) || (method === "DELETE" && state.failDelete)) return route.fulfill({ status: 503, json: { error: "Azure storage unavailable. Local copy preserved." } });
    if (method === "DELETE") {
      chats.delete(body.id);
      return route.fulfill({ json: { deleted: true } });
    }
    const previous = chats.get(body.id);
    if (previous && previous.revision !== body.revision) return route.fulfill({ status: 409, json: { error: "This chat changed in another tab." } });
    const { pending, ...chat } = body;
    const topic = chat.messages.find(message => message.role === "user" && !/^(hi|hello|hey)[!.\s]*$/i.test(message.content))?.content;
    const title = topic === "Can you please help me plan a trip to Japan with a food itinerary?" ? "Japan Food Itinerary" : topic?.split(/\s+/).slice(0, 6).join(" ").slice(0, 52) || "Greeting exchange";
    const revision = `"${Number(previous?.revision?.replaceAll('"', '') || 0) + 1}"`;
    const saved = { ...chat, title, updated: Date.now(), revision };
    chats.set(chat.id, saved);
    return route.fulfill({ json: { title, updated: saved.updated, revision } });
  });
  return state;
}
