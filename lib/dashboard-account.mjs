import { AsyncLocalStorage } from "node:async_hooks";

const state = globalThis[Symbol.for("alter.dashboard.account")] ||= new AsyncLocalStorage();
export const dashboardContext = () => state.getStore();
export class AccountError extends Error {
  constructor(message, status = 503) { super(message); this.status = status; }
}
export function dashboardOrigin() {
  const url = new URL(process.env.DASHBOARD_API_ORIGIN || "https://dashboard.beyondmarks.ai");
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password || (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname))) throw new AccountError("The account service isn't configured correctly.");
  return url.origin;
}
export function accountCookie(request) {
  return (request.headers.get("cookie") || "").split(";").map(value => value.trim()).find(value => /^beyondmarks_session=[A-Za-z0-9_.-]{1,1100}$/.test(value)) || "";
}
export async function getDashboardAccount(request) {
  const cookie = accountCookie(request);
  if (!cookie) throw new AccountError("Sign in with your Beyond Marks account.", 401);
  const response = await fetch(`${dashboardOrigin()}/api/alter`, { headers: { Cookie: cookie }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
  const account = await response.json().catch(() => null);
  if (!response.ok) throw new AccountError(account?.error || "Couldn't load your dashboard account.", [401, 403].includes(response.status) ? response.status : 503);
  if (!/^[a-f0-9]{64}$/.test(account?.user?.id || "") || !Number.isFinite(account.user.credits) || !Array.isArray(account.models) || !account.models.every(model => typeof model.id === "string" && typeof model.allowed === "boolean" && Number.isFinite(model.cost))) throw new AccountError("The dashboard returned invalid account information.");
  return { ...account, cookie };
}
export async function dashboardRequest(request, callback) {
  try {
    const origin = request.headers.get("origin");
    if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") throw new AccountError("Cross-origin requests aren't allowed.", 403);
    const account = await getDashboardAccount(request);
    return await state.run(account, callback);
  } catch (error) {
    return Response.json({ error: error instanceof AccountError ? error.message : "The account service is unavailable. Please try again." }, { status: error instanceof AccountError ? error.status : 503, headers: { "Cache-Control": "no-store" } });
  }
}
export async function dashboardModelFetch(model, body, signal) {
  const account = dashboardContext();
  if (!account) return null;
  const access = account.models.find(item => item.id === model.id);
  if (!access?.allowed) return Response.json({ error: access?.reason || "This model is locked. Check your dashboard access and credits." }, { status: access?.reason === "Insufficient credits" ? 402 : 403 });
  return fetch(`${dashboardOrigin()}/api/alter`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: account.cookie, Origin: dashboardOrigin() }, body: JSON.stringify({ model: model.id, body }), cache: "no-store", redirect: "error", signal });
}

export async function dashboardAdmin(request, id) {
  const response = await fetch(`${dashboardOrigin()}/api/auth`, { headers: { Cookie: accountCookie(request) }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000) });
  if (!response.ok) return false;
  const result = await response.json();
  return result.user?.id === id && result.user.role === "admin";
}

export async function forwardAccountAuth(request) {
  try {
    if (request.headers.get("origin") !== new URL(request.url).origin || request.headers.get("content-type")?.split(";")[0] !== "application/json") throw new AccountError("Invalid account request.", 403);
    const text = await request.text();
    if (text.length > 16000) throw new AccountError("Account request is too large.", 413);
    const body = JSON.parse(text);
    if (request.method === "POST" && !["signin", "login"].includes(body.action)) throw new AccountError("Sign up on the Beyond Marks dashboard.", 400);
    const response = await fetch(`${dashboardOrigin()}/api/auth`, { method: request.method, headers: { "Content-Type": "application/json", Cookie: accountCookie(request), Origin: dashboardOrigin() }, body: text, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
    const result = await response.json();
    const headers = new Headers({ "Cache-Control": "no-store" });
    const local = ["localhost", "127.0.0.1"].includes(new URL(request.url).hostname);
    for (let cookie of response.headers.getSetCookie()) {
      if (!cookie.startsWith("beyondmarks_session=")) continue;
      if (local) cookie = cookie.replace(/;\s*Domain=[^;]+/ig, "").replace(/;\s*Secure\b/ig, "");
      else if (!new URL(request.url).hostname.endsWith(".beyondmarks.ai")) cookie = cookie.replace(/;\s*Domain=[^;]+/ig, "");
      headers.append("Set-Cookie", cookie);
    }
    return Response.json(result.error ? { error: result.error } : { signedIn: !!result.user }, { status: response.status, headers });
  } catch (error) {
    return Response.json({ error: error instanceof AccountError ? error.message : "Sign-in is unavailable. Please try again." }, { status: error instanceof AccountError ? error.status : 503, headers: { "Cache-Control": "no-store" } });
  }
}
