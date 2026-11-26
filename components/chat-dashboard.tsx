"use client";

import { useEffect, useRef, useState } from "react";
import { Orb } from "@yogesharc/thinking-orbs";
import Icon from "./icon";
import ThemeToggle from "./theme-toggle";
import AssistantMessage from "./assistant-message";
import { acceptedFiles, maxFileSize } from "@/lib/upload-settings.mjs";
import { isSearchSource } from "@/lib/search-results.mjs";

type UploadedFile = { id: string; name: string; size: number; kind: "image" | "pdf" | "document"; type: string; truncated: boolean; temporary?: boolean };
function isUploadedFile(value: unknown): value is UploadedFile {
  if (!value || typeof value !== "object") return false;
  const file = value as Partial<UploadedFile>;
  return typeof file.id === "string" && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(file.id)
    && typeof file.name === "string" && file.name.length <= 255 && typeof file.size === "number" && Number.isFinite(file.size)
    && ["image", "pdf", "document"].includes(file.kind || "") && typeof file.type === "string" && typeof file.truncated === "boolean"
    && (file.temporary === undefined || typeof file.temporary === "boolean");
}
type SearchSource = { url: string; title: string; cited?: boolean };
type Message = { role: "user" | "assistant"; content: string; files?: string[]; attachments?: UploadedFile[]; searched?: boolean; sources?: SearchSource[]; imageModel?: string };
type ChatModel = { id: string; label: string; efforts: string[]; available?: boolean; reason?: string };
type SavedChat = { id: string; messages: Message[]; model: string; effort: string; updated: number; title?: string; pending?: boolean; revision?: string; imageModel?: string };
const chatFingerprint = (chat: SavedChat) => JSON.stringify({ id: chat.id, messages: chat.messages, model: chat.model, effort: chat.effort, imageModel: chat.imageModel });
const legacyHistoryKey = "rea-chat-history-v1";
function chatTitle(messages: Message[]) {
  return /^(hi|hello|hey)[!.\s]*$/i.test(messages[0]?.content || "")
    ? "Greeting exchange" : messages[0]?.content.slice(0, 48) || "New chat";
}
function isSavedChat(value: unknown): value is SavedChat {
  if (!value || typeof value !== "object") return false;
  const chat = value as Partial<SavedChat>;
  return typeof chat.id === "string" && typeof chat.model === "string" && typeof chat.effort === "string"
    && (chat.imageModel === undefined || typeof chat.imageModel === "string")
    && (chat.title === undefined || (typeof chat.title === "string" && chat.title.length <= 52))
    && (chat.pending === undefined || typeof chat.pending === "boolean")
    && typeof chat.updated === "number" && Number.isFinite(chat.updated) && Math.abs(chat.updated) <= 8640000000000000 && Array.isArray(chat.messages)
    && chat.messages.length > 0 && chat.messages.every(message => message && (message.role === "user" || message.role === "assistant")
      && typeof message.content === "string" && (message.files === undefined || (Array.isArray(message.files) && message.files.every(file => typeof file === "string")))
      && (message.attachments === undefined || (Array.isArray(message.attachments) && message.attachments.length <= 5 && message.attachments.every(isUploadedFile)))
      && (message.imageModel === undefined || (message.role === "assistant" && typeof message.imageModel === "string" && message.attachments?.length === 1 && message.attachments[0].kind === "image"))
      && (message.searched === undefined || typeof message.searched === "boolean")
      && (message.sources === undefined || (Array.isArray(message.sources) && message.sources.length <= 20 && message.sources.every(isSearchSource))));
}
const effortLabels: Record<string, string> = { standard: "Standard", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };
type Recognition = {
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: { [index: number]: { [index: number]: { transcript: string } } } }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

export default function ChatDashboard({ models, imageModels, accountId, credits, allowCodex = false }: { models: ChatModel[]; imageModels: { id: string; label: string; available?: boolean; reason?: string }[]; accountId?: string; credits?: number; allowCodex?: boolean }) {
  const historyKey = accountId ? `${legacyHistoryKey}:${accountId}` : legacyHistoryKey;
  const defaultModel = models.find(item => item.id === "gpt-6.1-sol" && item.available !== false) || models.find(item => item.available !== false) || models.find(item => item.reason === "Insufficient credits") || models[0];
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState("Chat");
  const [effort, setEffort] = useState(defaultModel.efforts.includes("medium") ? "medium" : defaultModel.efforts[0]);
  const [model, setModel] = useState(defaultModel.id);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [temporary, setTemporary] = useState(false);
  const [imageMode, setImageMode] = useState(models.every(item => item.available === false) && imageModels.some(item => item.available !== false));
  const [imageModel, setImageModel] = useState((imageModels.find(item => item.available !== false) || imageModels.find(item => item.reason === "Insufficient credits") || imageModels[0]).id);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const uploadBusy = useRef(false);
  const uploadGeneration = useRef(0);
  const [generating, setGenerating] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [originalPrompt, setOriginalPrompt] = useState<string | null>(null);
  const [search, setSearch] = useState<"auto" | "on" | "off">("auto");
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState("");
  const [accessNotice, setAccessNotice] = useState<{ label: string; credits: boolean } | null>(null);
  const accessDialog = useRef<HTMLDialogElement>(null);
  const [handingOver, setHandingOver] = useState(false);
  const handoverBusy = useRef(false);
  const temporaryChatId = useRef<string | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [reaOpen, setReaOpen] = useState(false);
  const [reaUrl, setReaUrl] = useState("");
  const [reaError, setReaError] = useState("");
  const [reaScanning, setReaScanning] = useState(false);
  const reaDialog = useRef<HTMLDialogElement>(null);
  const pendingRea = useRef<AbortController | null>(null);
  const [history, setHistory] = useState<SavedChat[]>([]);
  const [activeChat, setActiveChat] = useState<string | null>(null);
  const [historyReady, setHistoryReady] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [cloudReady, setCloudReady] = useState(false);
  const [syncFailed, setSyncFailed] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const cloudQueue = useRef<Promise<void>>(Promise.resolve());
  const cloudVersions = useRef(new Map<string, string>());
  const cloudFingerprints = useRef(new Map<string, string>());
  const currentChat = useRef(activeChat);
  currentChat.current = activeChat;
  const historyToggle = useRef<HTMLButtonElement>(null);
  const historyWritable = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const effortMenu = useRef<HTMLDetailsElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const pendingRequest = useRef<AbortController | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const hasChat = messages.length > 0;
  const selectedModel = models.find(item => item.id === model)!;
  const selectedImageModel = imageModels.find(item => item.id === imageModel)!;
  const thinkingLevels = selectedModel.efforts;
  const thinkingIndex = thinkingLevels.indexOf(effort);
  const effortLabel = effortLabels[effort];
  const title = history.find(chat => chat.id === activeChat)?.title || chatTitle(messages);
  function explainAccess(item: { label: string; reason?: string }, status?: number) {
    setAccessNotice({ label: item.label, credits: status === 402 || item.reason === "Insufficient credits" });
  }
  useEffect(() => {
    if (accessNotice) accessDialog.current?.showModal();
    else accessDialog.current?.close();
  }, [accessNotice]);

  useEffect(() => {
    if (!models.some(item => item.id === model && item.available !== false)) {
      const next = models.find(item => item.available !== false);
      if (next) { setModel(next.id); setEffort(next.efforts.includes(effort) ? effort : next.efforts[0]); }
    }
    if (!imageModels.some(item => item.id === imageModel && item.available !== false)) {
      const next = imageModels.find(item => item.available !== false);
      if (next) setImageModel(next.id);
    }
  }, [models, imageModels]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      let saved: SavedChat[] = [];
      try {
        const local: unknown = JSON.parse(localStorage.getItem(historyKey) || "[]");
        if (!Array.isArray(local) || !local.every(isSavedChat)) throw new Error("Invalid history");
        saved = local;
      } catch {
        historyWritable.current = false;
        setNotice("Couldn't load chat history in this browser.");
      }
      try {
        const response = await fetch("/api/history", { cache: "no-store", signal: AbortSignal.timeout(20_000) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        if (!Array.isArray(data.chats) || !data.chats.every(isSavedChat)) throw new Error("Invalid cloud history.");
        if (cancelled) return;
        const merged = new Map<string, SavedChat>();
        for (const chat of data.chats as SavedChat[]) {
          merged.set(chat.id, { ...chat, pending: false });
          if (chat.revision) cloudVersions.current.set(chat.id, chat.revision);
          cloudFingerprints.current.set(chat.id, chatFingerprint(chat));
        }
        for (const chat of saved) {
          if (chat.pending === false) continue;
          const remote = merged.get(chat.id);
          if (remote && chatFingerprint(chat) === chatFingerprint(remote)) continue;
          if (!remote || chat.pending || chat.updated > remote.updated) merged.set(chat.id, chat);
        }
        saved = [...merged.values()].sort((a, b) => b.updated - a.updated);
        setCloudReady(true);
      } catch {
        if (cancelled) return;
        setSyncFailed(true);
        setNotice("Azure history couldn't connect. Your local chats are preserved; reload to retry.");
      }
      if (cancelled) return;
      setHistory(saved);
      let latest: SavedChat | undefined = saved[0];
      try {
        const selected = localStorage.getItem("alter-active-chat");
        latest = selected === "new" ? undefined : saved.find(chat => chat.id === selected) || latest;
      } catch {}
      if (latest) {
        setActiveChat(latest.id);
        setMessages(latest.messages);
        setImageMode(!!latest.imageModel);
        if (imageModels.some(item => item.id === latest.imageModel)) setImageModel(latest.imageModel!);
        const restoredModel = models.find(item => item.id === latest.model);
        if (restoredModel) {
          setModel(restoredModel.id);
          setEffort(restoredModel.efforts.includes(latest.effort) ? latest.effort : restoredModel.efforts[0]);
        }
      }
      setHistoryReady(true);
    }
    void load();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!historyReady) return;
    try {
      if (activeChat) localStorage.setItem("alter-active-chat", activeChat);
      else if (!temporary) localStorage.setItem("alter-active-chat", "new");
    } catch {}
  }, [activeChat, historyReady, temporary]);

  useEffect(() => {
    if (!historyReady || temporary || !activeChat) return;
    setHistory(previous => {
      const otherChats = previous.filter(chat => chat.id !== activeChat);
      const existing = previous.find(chat => chat.id === activeChat);
      if (existing && existing.messages === messages && existing.model === model && existing.effort === effort && existing.imageModel === (imageMode ? imageModel : undefined)) return previous;
      return messages.length ? [{ ...existing, id: activeChat, messages, model, effort, imageModel: imageMode ? imageModel : undefined, updated: Date.now(), pending: true }, ...otherChats] : otherChats;
    });
  }, [messages, activeChat, model, effort, imageMode, imageModel, temporary, historyReady]);

  useEffect(() => {
    if (!historyReady || !historyWritable.current) return;
    try { localStorage.setItem(historyKey, JSON.stringify(history)); }
    catch { setNotice("History couldn't be saved. Browser storage may be full or unavailable."); }
  }, [history, historyReady]);

  useEffect(() => {
    if (!historyReady || !cloudReady || generating) return;
    for (const chat of history) {
      if (chat.id === deleting) continue;
      const fingerprint = chatFingerprint(chat);
      if (cloudFingerprints.current.get(chat.id) === fingerprint) continue;
      cloudFingerprints.current.set(chat.id, fingerprint);
      cloudQueue.current = cloudQueue.current.then(async () => {
        try {
          const response = await fetch("/api/history", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...chat, revision: cloudVersions.current.get(chat.id) }) });
          const saved = await response.json();
          if (!response.ok) throw new Error(saved.error || "Couldn't save to Azure.");
          cloudVersions.current.set(chat.id, saved.revision);
          setSyncFailed(false);
          setHistory(previous => previous.map(item => item.id === chat.id && chatFingerprint(item) === fingerprint ? { ...item, title: saved.title, updated: saved.updated, pending: false } : item));
        } catch (error) {
          if (cloudFingerprints.current.get(chat.id) === fingerprint) cloudFingerprints.current.delete(chat.id);
          setSyncFailed(true);
          setNotice(error instanceof Error ? error.message : "Couldn't save to Azure. Your local copy is preserved.");
        }
      });
    }
  }, [history, historyReady, cloudReady, deleting, generating]);

  async function deleteChat(chat: SavedChat) {
    if (deleting) return;
    setDeleting(chat.id);
    const deletion = cloudQueue.current.then(async () => {
      const response = await fetch("/api/history", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: chat.id, revision: cloudVersions.current.get(chat.id) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Couldn't delete this chat.");
      if (currentChat.current === chat.id) newChat();
      cloudVersions.current.delete(chat.id);
      cloudFingerprints.current.delete(chat.id);
      setHistory(previous => previous.filter(item => item.id !== chat.id));
      if (data.cleanupWarning) setNotice("Chat deleted. Some uploaded files couldn't be removed; please try again later.");
    });
    cloudQueue.current = deletion.catch(() => {});
    try { await deletion; }
    catch (error) { setNotice(error instanceof Error ? error.message : "Couldn't delete this chat. Please try again."); }
    finally { setDeleting(null); }
  }

  useEffect(() => {
    if (!historyOpen) return;
    document.querySelector<HTMLButtonElement>('.history-panel button')?.focus();
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setHistoryOpen(false); historyToggle.current?.focus(); }
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [historyOpen]);

  useEffect(() => () => {
    pendingRequest.current?.abort();
    pendingRea.current?.abort();
    recognition.current?.stop();
  }, []);

  useEffect(() => {
    if (reaOpen) reaDialog.current?.showModal();
    else reaDialog.current?.close();
  }, [reaOpen]);

  useEffect(() => {
    scrollArea.current?.scrollTo({ top: scrollArea.current.scrollHeight });
  }, [messages]);

  useEffect(() => {
    if (input.current) {
      input.current.style.height = "24px";
      input.current.style.height = `${Math.min(input.current.scrollHeight, 160)}px`;
    }
  }, [draft]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(id);
  }, [notice]);

  useEffect(() => {
    if (voiceOpen) dialog.current?.showModal();
    else dialog.current?.close();
  }, [voiceOpen]);

  useEffect(() => {
    if (modelPickerOpen) effortMenu.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus();
  }, [modelPickerOpen]);

  function stop() {
    pendingRequest.current?.abort();
    pendingRequest.current = null;
    setGenerating(false);
    setEnhancing(false);
  }

  function newChat() {
    stop();
    temporaryChatId.current = null;
    pendingRea.current?.abort();
    setReaOpen(false);
    pendingRea.current = null;
    setReaScanning(false);
    uploadGeneration.current++;
    uploadBusy.current = false;
    setUploading(false);
    const discarded = [...files, ...messages.flatMap(message => message.attachments?.filter(file => file.temporary) || [])];
    for (const file of new Map(discarded.map(file => [file.id, file])).values()) void fetch(`/api/uploads?id=${file.id}`, { method: "DELETE" }).catch(() => {});
    recognition.current?.stop();
    setActiveChat(null);
    setTemporary(false);
    setModel(defaultModel.id);
    setImageMode(false);
    setEffort(defaultModel.efforts.includes("medium") ? "medium" : defaultModel.efforts[0]);
    setMessages([]);
    setDraft("");
    setOriginalPrompt(null);
    setFiles([]);
    setNotice("");
    input.current?.focus();
  }

  function openChat(chat: SavedChat) {
    newChat();
    setActiveChat(chat.id);
    setMessages(chat.messages);
    setImageMode(!!chat.imageModel);
    if (imageModels.some(item => item.id === chat.imageModel)) setImageModel(chat.imageModel!);
    const restoredModel = models.find(item => item.id === chat.model);
    if (restoredModel) {
      setModel(restoredModel.id);
      setEffort(restoredModel.efforts.includes(chat.effort) ? chat.effort : restoredModel.efforts[0]);
    }
    setHistoryOpen(false);
  }

  async function enhancePrompt() {
    if (selectedModel.available === false) { explainAccess(selectedModel); return; }
    if (!draft.trim() || !imageMode || !historyReady || generating || enhancing || uploading || listening || pendingRequest.current) return;
    const original = draft;
    const controller = new AbortController();
    pendingRequest.current = controller;
    setEnhancing(true);
    try {
      const response = await fetch("/api/images/enhance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: original, model }), signal: controller.signal });
      const result = await response.json();
      if ((response.status === 402 || response.status === 403 && /^Model not unlocked$|^This model is locked\b/i.test(result.error || ""))) { explainAccess(selectedModel, response.status); return; }
      if (!response.ok) throw new Error(result.error || "Couldn't enhance the prompt. Please try again.");
      if (typeof result.prompt !== "string" || !result.prompt.trim() || result.prompt.length > 4000) throw new Error("The enhancer returned an invalid prompt. Please try again.");
      if (!controller.signal.aborted) { setOriginalPrompt(original); setDraft(result.prompt); }
    } catch (error) {
      if (!controller.signal.aborted) setNotice(error instanceof Error ? error.message : "Couldn't enhance the prompt. Please try again.");
    } finally {
      if (pendingRequest.current === controller) { pendingRequest.current = null; setEnhancing(false); window.dispatchEvent(new Event("alter-account-refresh")); }
    }
  }

  async function send(override?: string, attached = files) {
    const content = override || draft.trim() || (attached.length ? "Please analyze the attached files." : "");
    if (!content || generating || enhancing || uploading || !historyReady) return;
    if (pendingRequest.current) return;
    const creatingImage = imageMode && !override;
    if ((creatingImage ? selectedImageModel : selectedModel).available === false) { explainAccess(creatingImage ? selectedImageModel : selectedModel); return; }
    if (creatingImage && (content.length > 4000 || attached.length || messages.flatMap(message => message.attachments || []).length >= 20)) {
      setNotice(attached.length ? "Image generation uses a text prompt. Remove attachments or switch to chat." : content.length > 4000 ? "Describe your image in up to 4,000 characters." : "This chat has reached its attachment limit. Start a new chat.");
      return;
    }
    const controller = new AbortController();
    pendingRequest.current = controller;
    const conversation: Message[] = [...messages, { role: "user", content, files: attached.map(file => file.name), attachments: attached }];
    if (!temporary && !activeChat) setActiveChat(crypto.randomUUID());
    setMessages(conversation);
    setDraft("");
    setOriginalPrompt(null);
    setFiles([]);
    setGenerating(true);
    input.current?.focus();
    try {
      const response = await fetch(creatingImage ? "/api/images" : "/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(creatingImage ? { model: imageModel, prompt: content, temporary, inChat: true } : { model, effort, search, messages: conversation.map(({ role, content, attachments }) => ({ role, content, ...(role === "user" && attachments?.length ? { attachments: attachments.map(file => ({ id: file.id })) } : {}) })) }),
        signal: controller.signal,
      });
      const reply = await response.json();
      if (response.status === 402 || response.status === 403 && /^Model not unlocked$|^This model is locked\b/i.test(reply.error || "")) {
        explainAccess(creatingImage ? selectedImageModel : selectedModel, response.status);
        setDraft(content); setFiles(attached); setMessages(messages);
        return;
      }
      if (!response.ok) throw new Error(reply.error || "Couldn't get a response. Please try again.");
      if (creatingImage) {
        if (!reply.image || reply.image.model !== imageModel || !isUploadedFile(reply.image.file) || reply.image.file.kind !== "image" || !["image/png", "image/jpeg", "image/webp"].includes(reply.image.file.type) || reply.image.file.size <= 0 || reply.image.file.size > 10 * 1024 * 1024) throw new Error("The image model returned an invalid response.");
        if (!controller.signal.aborted) setMessages(previous => [...previous, { role: "assistant", content: selectedImageModel.label, imageModel, attachments: [reply.image.file] }]);
        return;
      }
      if (typeof reply.content !== "string" || !reply.content.trim() || (reply.searched !== undefined && typeof reply.searched !== "boolean") || (reply.sources !== undefined && (!Array.isArray(reply.sources) || reply.sources.length > 20 || !reply.sources.every(isSearchSource)))) throw new Error("The model returned an invalid response. Please try again.");
      if (!controller.signal.aborted) {
        setMessages(previous => [...previous, { role: "assistant", content: reply.content, ...(reply.searched !== undefined ? { searched: reply.searched } : {}), ...(reply.sources?.length ? { sources: reply.sources } : {}) }]);
        if (reply.truncated) setNotice("The response reached its token limit. Ask the model to continue.");
        else if (reply.searchWarning) setNotice(reply.searchWarning);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setDraft(content);
        setFiles(attached);
        setMessages(messages);
        setNotice(error instanceof Error ? error.message : "Couldn't get a response. Please try again.");
      }
    } finally {
      if (pendingRequest.current === controller) {
        pendingRequest.current = null;
        setGenerating(false);
        window.dispatchEvent(new Event("alter-account-refresh"));
      }
    }
  }

  function closeRea() {
    pendingRea.current?.abort();
    pendingRea.current = null;
    if (reaScanning) {
      uploadGeneration.current++;
      uploadBusy.current = false;
      setUploading(false);
      setReaScanning(false);
    }
    setReaOpen(false);
  }

  async function handover() {
    if (!hasChat || generating || uploading || !historyReady || handoverBusy.current) return;
    handoverBusy.current = true;
    setHandingOver(true);
    if (!activeChat && !temporaryChatId.current) temporaryChatId.current = crypto.randomUUID();
    const exportedTitle = title.replace(/\s+/g, " ").trim().slice(0, 52);
    try {
      const response = await fetch("/api/codex", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: activeChat || temporaryChatId.current, title: exportedTitle, model, effort, messages }), signal: AbortSignal.timeout(120_000) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Couldn't hand this chat over to Codex.");
      if (typeof result.folder !== "string" || typeof result.model !== "string") throw new Error("The handover returned an invalid project folder.");
      setNotice(`Opened ${exportedTitle} in Codex with full access. Project: ${result.folder}`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Couldn't open Codex. Please try again."); }
    finally { handoverBusy.current = false; setHandingOver(false); }
  }

  async function analyzeLink() {
    if (generating || uploading || !historyReady || uploadBusy.current) return;
    if (files.length >= 5 || messages.reduce((count, message) => count + (message.attachments?.length || 0), files.length) >= 20) { setReaError("Start a new chat or remove an attachment before adding another source."); return; }
    const controller = new AbortController();
    pendingRea.current = controller;
    const generation = ++uploadGeneration.current;
    uploadBusy.current = true;
    setUploading(true);
    setReaScanning(true);
    setReaError("");
    try {
      const response = await fetch("/api/rea", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: reaUrl.trim(), temporary }), signal: controller.signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Couldn't inspect this link.");
      if (!isUploadedFile(result.file) || typeof result.url !== "string") throw new Error("The inspection returned invalid evidence. Please try again.");
      if (generation !== uploadGeneration.current || controller.signal.aborted) { void fetch(`/api/uploads?id=${result.file.id}`, { method: "DELETE" }).catch(() => {}); return; }
      setReaOpen(false);
      const prompt = `Reverse engineer ${result.url} using the attached REA evidence. Explain what it does, the technologies used, architecture and data flow, how the main features were implemented, and practical steps to build something similar. Lead with a compact architecture diagram and add a separate simple feature-flow diagram where supported by evidence. Explain each visual in plain language. Cite source paths or asset URLs outside diagrams. Separate confirmed observations, likely inferences, and unknowns; respect the evidence's coverage limits. Use focused diagrams for follow-up explanations of flows or relationships.`;
      void send(prompt, [...files, result.file]);
    } catch (error) {
      if (!controller.signal.aborted) setReaError(error instanceof Error ? error.message : "Couldn't inspect this link. Please try again.");
    } finally {
      if (generation === uploadGeneration.current) {
        pendingRea.current = null;
        uploadBusy.current = false;
        setUploading(false);
        setReaScanning(false);
      }
    }
  }

  async function uploadFiles(selected: File[]) {
    if (!selected.length) return;
    if (imageMode) { setNotice("Switch to chat to upload files. Image generation uses a text prompt."); return; }
    if (uploadBusy.current || !historyReady) { setNotice("Wait for the current upload to finish."); return; }
    if (files.length + selected.length > 5) { setNotice("Attach up to five files per message."); return; }
    uploadBusy.current = true;
    setUploading(true);
    const generation = ++uploadGeneration.current;
    let errors = "";
    for (const file of selected) {
      if (generation !== uploadGeneration.current) break;
      try {
        if (file.size > maxFileSize) throw new Error(`${file.name}: files must be no larger than 20 MB.`);
        const form = new FormData();
        form.append("file", file);
        form.append("temporary", String(temporary));
        const response = await fetch("/api/uploads", { method: "POST", body: form });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || `Couldn't upload ${file.name}.`);
        if (!isUploadedFile(data.file)) throw new Error("The upload returned invalid metadata. Please try again.");
        if (generation !== uploadGeneration.current) { await fetch(`/api/uploads?id=${data.file.id}`, { method: "DELETE" }); continue; }
        setFiles(previous => [...previous, data.file]);
        if (data.file.truncated) errors = `${file.name}: only the first 100,000 text characters will be analyzed.`;
      } catch (error) { errors = error instanceof Error ? error.message : "Couldn't upload this file. Please try again."; }
    }
    if (generation === uploadGeneration.current) {
      uploadBusy.current = false;
      setUploading(false);
      setNotice(errors || "Files uploaded and ready to analyze.");
    }
  }

  async function removeFile(file: UploadedFile) {
    try {
      const response = await fetch(`/api/uploads?id=${file.id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Couldn't remove this file.");
      setFiles(previous => previous.filter(item => item.id !== file.id));
    } catch (error) { setNotice(error instanceof Error ? error.message : "Couldn't remove this file. Please try again."); }
  }

  function dictate() {
    if (listening) {
      recognition.current?.stop();
      return;
    }
    const browser = window as Window & {
      SpeechRecognition?: new () => Recognition;
      webkitSpeechRecognition?: new () => Recognition;
    };
    const SpeechRecognition = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setNotice("Dictation isn't supported in this browser. Try Chrome, or type your message.");
      return;
    }
    const session = new SpeechRecognition();
    session.lang = "en-US";
    session.onresult = event => {
      setDraft(previous => [previous, event.results[0][0].transcript].filter(Boolean).join(" "));
      setVoiceOpen(false);
      input.current?.focus();
    };
    session.onerror = () => setNotice("Couldn't use the microphone. Check microphone permissions and try again.");
    session.onend = () => setListening(false);
    recognition.current = session;
    try {
      session.start();
      setListening(true);
    } catch {
      setNotice("Couldn't start dictation. Please try again.");
    }
  }

  async function copyChat() {
    try {
      await navigator.clipboard.writeText(messages.map(message => `${message.role === "user" ? "You" : "ChatGPT"}: ${message.content}`).join("\n\n"));
      setNotice("Conversation copied. You can paste it to share.");
    } catch {
      setNotice("Clipboard access is unavailable. Use the conversation menu to download your chat.");
    }
  }

  function downloadChat() {
    const blob = new Blob([messages.map(message => `${message.role === "user" ? "You" : "ChatGPT"}: ${message.content}`).join("\n\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "conversation.txt";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function closeMenu(event: React.MouseEvent<HTMLButtonElement>) {
    const menu = event.currentTarget.closest("details");
    menu?.removeAttribute("open");
    if (menu === effortMenu.current) setModelPickerOpen(false);
  }

  return (
    <div className="chat-workspace">
      <aside className="sidebar-rail" aria-label="Chat navigation">
        <span className="rail-brand" role="img" aria-label="Alter" title="Alter">
          <img src="/alter-logo.svg" width="40" height="40" alt="" />
          <span aria-hidden="true">ALTER</span>
        </span>
        <nav className="rail-nav" aria-label="Chat shortcuts">
          <button className="rail-button" aria-label="Start new chat" title="New chat" onClick={() => { newChat(); setHistoryOpen(false); }}><Icon name="edit" /></button>
          <button ref={historyToggle} className={`rail-button ${historyOpen ? "rail-selected" : ""}`} aria-label="Chat history" title="Chat history" aria-expanded={historyOpen} aria-controls="chat-history" onClick={() => setHistoryOpen(previous => !previous)}><Icon name="history" /></button>
          <button className={`rail-button ${imageMode ? "rail-selected" : ""}`} aria-label="Image generation" title="Generate images in chat" aria-pressed={imageMode} disabled={!historyReady || generating || enhancing || uploading || !!files.length} onClick={() => { setHistoryOpen(false); setImageMode(previous => !previous); effortMenu.current?.removeAttribute("open"); input.current?.focus(); }}><Icon name="image" /></button>
          <button className={`rail-button rea-button ${reaOpen ? "rail-selected" : ""}`} aria-label="REA reverse engineer" title="REA · Reverse engineer a website or repository" aria-haspopup="dialog" disabled={generating || uploading || !historyReady} onClick={() => { setHistoryOpen(false); setReaError(""); setReaOpen(true); }}><Icon name="rea" /><span>REA</span></button>
        </nav>
        <div className="rail-bottom">
          <ThemeToggle />
          <button className="rail-button" aria-label="Download current chat" title="Download current chat" disabled={!hasChat} onClick={downloadChat}><Icon name="download" /></button>
          <button className={`rail-button ${temporary ? "rail-selected" : ""}`} aria-label="Start temporary chat" title="Temporary chat" onClick={() => { newChat(); setTemporary(true); setHistoryOpen(false); setNotice("Temporary chat on. This conversation won't be saved in history."); }}><Icon name="temporary" /></button>
          <span className="rail-avatar" title="Your private Azure chat session">S</span>
        </div>
      </aside>
      {historyOpen && <>
        <button className="history-backdrop" aria-label="Close chat history" onClick={() => { setHistoryOpen(false); historyToggle.current?.focus(); }} />
        <aside id="chat-history" className="history-panel" aria-label="Saved conversations">
          <div className="history-heading"><h2>Chat history</h2><button className="history-icon" aria-label="Hide chat history" onClick={() => { setHistoryOpen(false); historyToggle.current?.focus(); }}><Icon name="close" /></button></div>
          <button className="history-new" onClick={() => { newChat(); setHistoryOpen(false); }}><Icon name="plus" />New chat</button>
          <div className="history-list">
            {!history.length && <p className="history-empty">Your conversations will appear here.</p>}
            {history.map(chat => <div className={`history-row ${chat.id === activeChat ? "history-active" : ""}`} key={chat.id}>
              <button className="history-chat" aria-current={chat.id === activeChat ? "true" : undefined} onClick={() => openChat(chat)}><span>{chat.title || chatTitle(chat.messages)}</span><time dateTime={new Date(chat.updated).toISOString()}>{new Date(chat.updated).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</time></button>
              <button className="history-icon" aria-label={`Delete chat: ${chat.title || chatTitle(chat.messages)}`} title="Delete chat" disabled={!cloudReady || deleting !== null} onClick={() => void deleteChat(chat)}><Icon name="trash" width="16" height="16" /></button>
            </div>)}
          </div>
          <p className="history-footnote">{!historyReady ? "Connecting to Azure…" : syncFailed ? "Local backup preserved. Azure sync needs attention." : history.some(chat => chat.pending) ? "Saving to Azure…" : "Saved to Azure. Temporary chats aren't saved."}</p>
        </aside>
      </>}
    <main className={`dashboard ${hasChat ? "conversation" : "welcome"}`} onDragOver={event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }} onDrop={event => {
      if (event.dataTransfer.files.length) { event.preventDefault(); void uploadFiles(Array.from(event.dataTransfer.files)); }
    }} onPointerDown={event => {
      if (effortMenu.current?.open && event.target instanceof Node && !effortMenu.current.contains(event.target)) {
        effortMenu.current.open = false;
        setModelPickerOpen(false);
      }
    }}>
      <header className="topbar">
        {hasChat ?
          <div className="conversation-title">
            <button className="icon-button" onClick={newChat} aria-label="New chat" title="New chat"><Icon name="edit" /></button>
            <span>{title}</span>
          </div>
          : <nav className="mode-switch" aria-label="Workspace mode">
            {["Chat", "Work"].map(item => <button key={item} aria-pressed={mode === item} className={mode === item ? "selected" : ""} onClick={() => setMode(item)}>{item}</button>)}
          </nav>}
          <div className="header-actions">
            {hasChat && <>
            <details className="popover header-menu">
              <summary className="icon-button" aria-label="Conversation options" title="Conversation options"><Icon name="more" /></summary>
              <div className="menu">
                <button onClick={event => { downloadChat(); closeMenu(event); }}>Download conversation</button>
                <button onClick={event => { newChat(); closeMenu(event); }}>New chat</button>
              </div>
            </details>
            <button className="icon-button" onClick={copyChat} aria-label="Share conversation" title="Copy conversation to share"><Icon name="share" /></button>
            </>}
            <div className="model-status" aria-label="Current model">
              <span>{imageMode ? selectedImageModel.label : selectedModel.label}</span>
              {credits !== undefined && <small className="model-credits" role="status" aria-atomic="true">{credits.toLocaleString(undefined, { maximumFractionDigits: 4 })} credits remaining</small>}
              <small className="model-thinking">{imageMode ? "Image generation" : effort === "standard" ? "Standard" : `${effortLabel} thinking`}</small>
            </div>
          </div>
      </header>

      {hasChat && <div ref={scrollArea} className="message-scroll" role="log" aria-label="Conversation" aria-live="polite">
        <div className="message-list">
          {messages.map((message, index) => <div key={index} className={`message ${message.role} ${message.imageModel ? "image-response" : ""}`}>
            <span className="sr-only">{message.role === "user" ? "You" : "ChatGPT"}: </span>
            {message.attachments?.some(file => file.kind === "image") && <div className="message-images">
              {message.attachments.filter(file => file.kind === "image").map(file => <div key={file.id} className={message.imageModel ? "generated-image-frame" : undefined}>
                <a className="message-image" href={`/api/uploads?id=${file.id}`} download={message.imageModel ? undefined : file.name} target={message.imageModel ? "_blank" : undefined} rel={message.imageModel ? "noopener noreferrer" : undefined} title={file.name}><img src={`/api/uploads?id=${file.id}`} alt={message.imageModel ? messages[index - 1]?.content || file.name : file.name} loading="lazy" /></a>
                {message.imageModel && <a className="image-chat-download" href={`/api/uploads?id=${file.id}`} download={file.name} aria-label="Download image" title="Download image"><Icon name="download" width="20" height="20" /></a>}
              </div>)}
            </div>}
            {!message.imageModel && <div className="message-content">{message.role === "assistant" ? <AssistantMessage content={message.content} sources={message.sources} searched={message.searched} /> : message.content}
              {message.attachments?.filter(file => file.kind !== "image").map(file => <a className="message-upload" key={file.id} href={`/api/uploads?id=${file.id}`} download={file.name}>
                <Icon name="file" /><span>{file.name}</span>
              </a>)}
              {!message.attachments?.length && message.files?.map(file => <div className="message-file" key={file}><Icon name="file" />{file}</div>)}
            </div>}
          </div>)}
          {generating && (imageMode ? <div className="generated-image-frame image-generating" role="status" aria-label="Generating image"><Orb state="working" size={168} /></div> : <div className="thinking" role="status" aria-label="Generating response"><span /><span /><span /></div>)}
        </div>
      </div>}

      <section className="composer-area" aria-label="Message composer">
        {!hasChat && <h1>{imageMode ? "What would you like to create?" : mode === "Work" ? "What are you working on?" : "Where should we begin?"}</h1>}
        {hasChat && <p className="disclaimer">ChatGPT can make mistakes. Check important info.</p>}
        <form className="composer" onSubmit={event => { event.preventDefault(); send(); }}>
          {files.length > 0 && <div className="attachments">
            {files.map(file => <span className="attachment" key={file.id}>{file.kind === "image" ? <img className="attachment-thumbnail" src={`/api/uploads?id=${file.id}`} alt="" /> : <Icon name="file" />}<span>{file.name}</span><button type="button" aria-label={`Remove ${file.name}`} onClick={() => void removeFile(file)}><Icon name="close" width="14" height="14" /></button></span>)}
          </div>}
          {uploading && <p className="upload-status" role="status">{reaScanning ? "REA is inspecting your link…" : "Uploading and reading files…"}</p>}
          {imageMode && <div className="prompt-enhancer" aria-busy={enhancing}>
            <button type="button" className="enhance-button" disabled={!draft.trim() || !historyReady || generating || enhancing || uploading || listening || selectedModel.available === false} title={`Enhance using ${selectedModel.label}`} onClick={() => void enhancePrompt()}><Icon name="sparkle" /><span>{enhancing ? "Enhancing prompt…" : "Enhance prompt"}</span></button>
            {enhancing ? <button type="button" className="enhance-button" onClick={stop}>Cancel</button> : originalPrompt !== null && <button type="button" className="enhance-button" disabled={generating} onClick={() => { setDraft(originalPrompt); setOriginalPrompt(null); input.current?.focus(); }}>Undo</button>}
            <span className="sr-only" role="status">{enhancing ? "Enhancing image prompt" : originalPrompt !== null ? "Prompt enhanced. Review it before sending." : ""}</span>
          </div>}
          <div className="composer-row">
            <details className="popover attachment-menu">
              <summary className="icon-button" aria-label="Add attachment" title="Add attachment" aria-disabled={imageMode || uploading || !historyReady} onClick={event => { if (imageMode || uploading || !historyReady) event.preventDefault(); }}><Icon name="plus" width="24" height="24" /></summary>
              <div className="menu">
                <button type="button" onClick={event => { fileInput.current?.click(); closeMenu(event); }}><Icon name="file" />Add photos & files</button>
              </div>
            </details>
            <input ref={fileInput} type="file" multiple accept={acceptedFiles} hidden onChange={event => {
              const selected = Array.from(event.target.files || []);
              event.target.value = "";
              void uploadFiles(selected);
            }} />
            <label className="sr-only" htmlFor="message">Message ChatGPT</label>
            <textarea ref={input} id="message" rows={1} maxLength={imageMode ? 4000 : undefined} readOnly={enhancing} disabled={!historyReady} value={draft} placeholder={!historyReady ? "Loading chat history…" : imageMode ? "Describe an image" : mode === "Work" ? "Ask about your work" : "Ask ChatGPT"} onPaste={event => {
              if (event.clipboardData.files.length) { event.preventDefault(); void uploadFiles(Array.from(event.clipboardData.files)); }
            }} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }} />
            {!imageMode && <details className="popover search-menu" onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); } }}>
              <summary className={`search-control ${search}`} aria-label={`Web search: ${search === "on" ? "Always" : search === "off" ? "Off" : "Auto"}`} title="Web search · Auto searches when needed; Always searches every reply; Off uses no live web" aria-disabled={generating} onClick={event => { if (generating) event.preventDefault(); }}><Icon name="globe" /><span>{search === "on" ? "On" : search === "off" ? "Off" : "Auto"}</span></summary>
              <div className="menu" role="group" aria-label="Web search mode">
                {(["auto", "on", "off"] as const).map(value => <button type="button" key={value} aria-pressed={search === value} onClick={event => { setSearch(value); closeMenu(event); }}><span>{value === "auto" ? "Auto · Search when needed" : value === "on" ? "Always search the web" : "Off · No web search"}</span>{search === value && <Icon name="check" width="16" height="16" />}</button>)}
              </div>
            </details>}
            {imageMode ? <div className="image-composer-controls"><label className="sr-only" htmlFor="image-chat-model">Image model</label><select id="image-chat-model" value={imageModel} disabled={generating || enhancing} onChange={event => { const item = imageModels.find(model => model.id === event.target.value)!; if (item.available === false) { event.target.value = imageModel; explainAccess(item); } else setImageModel(item.id); }}>{imageModels.map(item => <option key={item.id} value={item.id}>{item.label}{item.available === false ? " - Locked" : ""}</option>)}</select><button type="button" className="icon-button" aria-label="Switch to text chat" title="Switch to chat" disabled={generating || enhancing} onClick={() => { setImageMode(false); input.current?.focus(); }}><Icon name="close" width="16" height="16" /></button></div> : <details ref={effortMenu} className="popover effort-menu" onKeyDown={event => {
              if (event.key === "Escape") {
                event.currentTarget.open = false;
                setModelPickerOpen(false);
                event.currentTarget.querySelector("summary")?.focus();
              }
            }} onBlur={event => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
                event.currentTarget.open = false;
                setModelPickerOpen(false);
              }
            }}>
              <summary className="effort-control" aria-label={`Thinking level: ${effortLabel}`} title={`${selectedModel.label} · ${effortLabel} thinking`} onClick={() => setModelPickerOpen(false)}><span>{effortLabel}</span><Icon name="chevron" width="16" height="16" /></summary>
              <div className={`menu ${modelPickerOpen ? "model-panel" : "thinking-panel"}`}>
                {modelPickerOpen ? models.map(item => <button type="button" key={item.id} data-locked={item.available === false} title={item.available === false ? "Purchase this model in Dashboard" : undefined} aria-pressed={model === item.id} onClick={event => {
                  if (item.available === false) { closeMenu(event); explainAccess(item); return; }
                  setModel(item.id);
                  if (!item.efforts.includes(effort)) setEffort(item.efforts.includes("medium") ? "medium" : item.efforts[0]);
                  closeMenu(event);
                }}>{item.label}{item.available === false ? <small>Locked</small> : model === item.id && <Icon name="check" width="16" height="16" />}</button>) : <>
                  <button type="button" className="thinking-heading" aria-label={`Choose model, current model: ${selectedModel.label}`} title={`Choose model · ${selectedModel.label}`} onClick={() => setModelPickerOpen(true)}>{effortLabel}<Icon name="chevron" width="12" height="12" /></button>
                  <div className="thinking-range">
                    <input type="range" min="0" max={Math.max(thinkingLevels.length - 1, 1)} step="1" value={thinkingIndex} disabled={thinkingLevels.length === 1} aria-label="Thinking level" aria-valuetext={effortLabel} onChange={event => setEffort(thinkingLevels[Number(event.currentTarget.value)])} style={{ background: `linear-gradient(to right, #4d83f7 ${thinkingLevels.length > 1 ? thinkingIndex / (thinkingLevels.length - 1) * 100 : 0}%, #444 ${thinkingLevels.length > 1 ? thinkingIndex / (thinkingLevels.length - 1) * 100 : 0}%)` }} />
                    <div className="range-ticks" aria-hidden="true">{thinkingLevels.map(item => <span key={item} />)}</div>
                  </div>
                </>}
              </div>
            </details>}
            <button type="button" className={`icon-button mic-button ${listening ? "active" : ""}`} aria-label={listening ? "Stop dictation" : "Dictate message"} aria-pressed={listening} title={listening ? "Stop dictation" : "Dictate"} disabled={enhancing} onClick={dictate}><Icon name="mic" /></button>
            {generating ? <button type="button" className="primary-button" aria-label="Stop response" title="Stop response" onClick={stop}><Icon name="stop" /></button>
              : draft.trim() || files.length ? <button type="submit" disabled={uploading || enhancing || (imageMode ? selectedImageModel : selectedModel).available === false} className="primary-button" aria-label="Send message" title="Send message"><Icon name="arrow" /></button>
                : <button type="button" className="primary-button" aria-label="Open voice input" title="Voice input" onClick={() => setVoiceOpen(true)}><Icon name="voice" /></button>}
          </div>
        </form>
      </section>
      {hasChat && <footer className="handover-footer"><button className="codex-handover" onClick={() => void handover()} disabled={!allowCodex || handingOver || generating || uploading || !historyReady} aria-busy={handingOver} title="Creates a project folder, exports this chat and its uploads, and opens Codex with full access"><Icon name="codex" /><span>{handingOver ? "Opening Codex…" : "Hand over to Codex"}</span></button></footer>}
      {notice && <div className="toast" role="status">{notice}<button className="icon-button" aria-label="Dismiss notification" onClick={() => setNotice("")}><Icon name="close" width="16" height="16" /></button></div>}
      <dialog ref={reaDialog} className="rea-dialog" aria-labelledby="rea-title" onCancel={event => { event.preventDefault(); closeRea(); }} onClick={event => { if (event.target === event.currentTarget) closeRea(); }}>
        <button className="icon-button dialog-close" aria-label="Close REA" onClick={closeRea}><Icon name="close" /></button>
        <div className="rea-heading-icon"><Icon name="rea" width="28" height="28" /></div>
        <h2 id="rea-title">Reverse engineer with REA</h2>
        <p>Explore how a website or repository works. Get its stack, architecture, and implementation explained, then ask anything about it.</p>
        <form onSubmit={event => { event.preventDefault(); void analyzeLink(); }}>
          <label htmlFor="rea-url">Website or GitHub repository link</label>
          <input id="rea-url" type="url" required maxLength={2048} placeholder="https://github.com/owner/repository" value={reaUrl} disabled={reaScanning} aria-describedby={reaError ? "rea-error" : "rea-help"} aria-invalid={!!reaError} onChange={event => { setReaUrl(event.target.value); setReaError(""); }} />
          <p id="rea-help" className="rea-help">Public links only. The evidence stays in this chat for follow-up questions.</p>
          {reaError && <p id="rea-error" className="rea-error" role="alert">{reaError}</p>}
          {reaScanning && <p className="rea-progress" role="status">Inspecting sources and tracing the structure…</p>}
          <div className="rea-dialog-actions"><button type="button" className="rea-cancel" onClick={closeRea}>{reaScanning ? "Cancel inspection" : "Cancel"}</button><button type="submit" className="rea-submit" disabled={reaScanning || !reaUrl.trim()}><Icon name="rea" />{reaScanning ? "Inspecting…" : "Analyze link"}</button></div>
        </form>
      </dialog>
      <dialog ref={accessDialog} className="rea-dialog" onCancel={() => setAccessNotice(null)} aria-labelledby="access-title" aria-describedby="access-description">
        <h2 id="access-title">{accessNotice?.credits ? "Add credits to continue" : "Purchase this model in Dashboard"}</h2>
        <p id="access-description">{accessNotice?.credits ? `You don't have enough credits to use ${accessNotice.label}. Add credits in your Beyond Marks dashboard, then return to Alter.` : `${accessNotice?.label || "This model"} isn't included in your account. Purchase or unlock it in your Beyond Marks dashboard, then return to Alter.`}</p>
        <div className="rea-dialog-actions"><button type="button" onClick={() => setAccessNotice(null)}>Close</button><a className="access-dashboard-link" href="https://dashboard.beyondmarks.ai" target="_blank" rel="noopener noreferrer">{accessNotice?.credits ? "Add credits in Dashboard" : "Purchase model in Dashboard"}</a></div>
      </dialog>
      <dialog ref={dialog} className="voice-dialog" onCancel={() => { recognition.current?.stop(); setVoiceOpen(false); }} onClick={event => {
        if (event.target === event.currentTarget) { recognition.current?.stop(); setVoiceOpen(false); }
      }} aria-labelledby="voice-title">
        <button className="icon-button dialog-close" aria-label="Close voice input" onClick={() => { recognition.current?.stop(); setVoiceOpen(false); }}><Icon name="close" /></button>
        <div className={`voice-orb ${listening ? "listening" : ""}`}><Icon name="voice" width="48" height="48" /></div>
        <h2 id="voice-title">{listening ? "Listening…" : "Speak your mind"}</h2>
        <p>Dictate a message with your browser's microphone. Review it before sending.</p>
        <button className="dictate-button" onClick={dictate}><Icon name="mic" />{listening ? "Stop listening" : "Start dictation"}</button>
      </dialog>
    </main>
    </div>
  );
}
