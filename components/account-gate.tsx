"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import ChatDashboard from "./chat-dashboard";

type Account = { user: { id: string; name: string; credits: number; verified: boolean; role?: string }; models: { id: string; allowed: boolean; cost: number; reason?: string }[] };
type ChatModel = { id: string; label: string; efforts: string[] };
export default function AccountGate({ models, imageModels }: { models: ChatModel[]; imageModels: { id: string; label: string }[] }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const refreshing = useRef(false);
  const revision = useRef(0);
  async function refresh() {
    if (refreshing.current) return;
    refreshing.current = true;
    const current = revision.current;
    try {
      const response = await fetch("/api/account", { cache: "no-store", signal: AbortSignal.timeout(15000) });
      const result = await response.json();
      if (current !== revision.current) return;
      if (response.status === 401) { setAccount(null); return; }
      if (!response.ok) throw new Error(result.error || "Couldn't load your account.");
      if (!result.user || !Array.isArray(result.models)) throw new Error("Invalid account response.");
      setAccount(result); setError("");
    } catch (error) { setError(error instanceof Error ? error.message : "Account service unavailable."); }
    finally { refreshing.current = false; setLoading(false); }
  }
  useEffect(() => {
    void refresh();
    const refreshAccount = () => { void refresh(); };
    const refreshVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    const timer = window.setInterval(refreshVisible, 5000);
    window.addEventListener("alter-account-refresh", refreshAccount);
    window.addEventListener("focus", refreshAccount);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refreshVisible); window.removeEventListener("alter-account-refresh", refreshAccount); window.removeEventListener("focus", refreshAccount); };
  }, []);
  async function signIn(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "signin", contact: email, password }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Sign-in failed.");
      setPassword(""); await refresh();
    } catch (error) { setError(error instanceof Error ? error.message : "Sign-in failed."); }
    finally { setBusy(false); }
  }
  async function signOut() {
    setBusy(true);
    try {
      const response = await fetch("/api/account", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!response.ok) throw new Error("Couldn't sign out. Please try again.");
      revision.current++;
      setAccount(null);
    } catch (error) { setError(error instanceof Error ? error.message : "Couldn't sign out."); }
    finally { setBusy(false); }
  }
  const accessKey = JSON.stringify(account?.models || []);
  const access = useMemo(() => new Map<string, Account["models"][number]>(JSON.parse(accessKey).map((item: Account["models"][number]) => [item.id, item])), [accessKey]);
  const chatModels = useMemo(() => models.map(model => ({ ...model, available: access.get(model.id)?.allowed === true, reason: access.get(model.id)?.reason })), [models, access]);
  const availableImages = useMemo(() => imageModels.map(model => ({ ...model, available: access.get(model.id)?.allowed === true, reason: access.get(model.id)?.reason })), [imageModels, access]);
  const unlocked = account?.models.some(model => model.allowed);
  if (loading) return <main className="account-screen"><p role="status">Loading your account…</p></main>;
  return <div className={account?.user.verified ? "account-workspace" : undefined}>
    {account?.user.verified ? <ChatDashboard key={account.user.id} accountId={account.user.id} credits={account.user.credits} allowCodex={account.user.role === "admin"} models={chatModels} imageModels={availableImages} /> : <main className="account-screen"><section className="account-card">
      <h1>{account ? "Your Alter access" : "Sign in to Alter"}</h1>
      <p>{account ? !account.user.verified ? "Your dashboard account needs verification before you can use models." : "You need an unlocked model and enough dashboard credits to use Alter." : "Use your Beyond Marks dashboard account. Your model access and credits carry over."}</p>
      {!account && <form onSubmit={signIn}>
        <label htmlFor="account-email">Email</label><input id="account-email" type="email" autoComplete="username" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} />
        <label htmlFor="account-password">Password</label><input id="account-password" type="password" autoComplete="current-password" required minLength={8} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} />
        <button disabled={busy} type="submit">{busy ? "Signing in…" : "Sign in"}</button>
      </form>}
      <a href="https://dashboard.beyondmarks.ai" target="_blank" rel="noopener noreferrer">{account ? "Manage credits and models" : "Create an account on the dashboard"}</a>
      <button type="button" disabled={busy} onClick={() => void refresh()}>Refresh access</button>
      {error && <p role="alert">{error}</p>}
    </section></main>}
    {account && <aside className="account-status" aria-label="Dashboard account"><span>{account.user.name}{!unlocked ? " · No model access" : ""}</span><a href="https://dashboard.beyondmarks.ai" target="_blank" rel="noopener noreferrer">Dashboard</a><button disabled={busy} onClick={() => void refresh()} aria-label="Refresh credits">Refresh</button><button disabled={busy} onClick={() => void signOut()}>Sign out</button></aside>}
  </div>;
}
