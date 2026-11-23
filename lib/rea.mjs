import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import http from "node:http";
import https from "node:https";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { unzipSync } from "fflate";
import { FoundryError } from "./foundry.mjs";

const blocked = new BlockList();
for (const [address, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]]) blocked.addSubnet(address, prefix, "ipv4");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
blocked.addSubnet("2001::", 23, "ipv6");
blocked.addSubnet("2001:db8::", 32, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");

export function publicAddress(address) {
  const family = isIP(address);
  return family === 4 ? !blocked.check(address, "ipv4") : family === 6 && globalV6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}

export function parseTarget(value) {
  if (typeof value !== "string" || value.length > 2048) throw new FoundryError("Enter a website or public GitHub repository link.", 400);
  let url;
  try { url = new URL(value.trim()); } catch { throw new FoundryError("Enter a full link starting with https:// or http://.", 400); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || (url.port && !["80", "443"].includes(url.port))) throw new FoundryError("Use a public HTTP or HTTPS link without credentials or a custom port.", 400);
  url.hash = "";
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (hostname === "localhost" || hostname.endsWith(".localhost") || (!hostname.includes(".") && !isIP(hostname)) || (isIP(hostname) && !publicAddress(hostname))) throw new FoundryError("REA can inspect public links only. Local and private addresses aren't allowed.", 400);
  if (["github.com", "www.github.com"].includes(hostname.toLowerCase())) {
    const parts = url.pathname.replace(/\/$/, "").split("/").filter(Boolean);
    if (parts.length !== 2 || !parts.every(part => /^[\w.-]+$/.test(part)) || parts.some(part => part === "." || part === "..")) throw new FoundryError("Use the repository root link: https://github.com/owner/repository.", 400);
    const repo = parts[1].replace(/\.git$/, "");
    if (!repo) throw new FoundryError("Enter a valid GitHub repository link.", 400);
    return { kind: "repository", url: `https://github.com/${parts[0]}/${repo}`, owner: parts[0], repo };
  }
  return { kind: "website", url: url.href };
}

// Resolve every redirect and pin the connection to the checked address to prevent DNS rebinding.
export async function readPublic(value, signal, limit = 2_000_000, redirects = 0) {
  const url = new URL(value);
  parseTarget(value);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = await lookup(hostname, { all: true });
  if (!addresses.length || addresses.some(item => !publicAddress(item.address))) throw new FoundryError("The link resolves to a private or unsupported network address.", 400);
  signal?.throwIfAborted();
  const { address, family } = addresses[0];
  return new Promise((resolveRequest, reject) => {
    const request = (url.protocol === "https:" ? https : http).get(url, {
      signal, agent: false,
      headers: { "User-Agent": "Alter-REA/1.0", Accept: "*/*", "Accept-Encoding": "identity" },
      lookup: (_hostname, options, callback) => options.all ? callback(null, [{ address, family }]) : callback(null, address, family),
    }, response => {
      const status = response.statusCode || 502;
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        response.destroy();
        if (redirects >= 4) return reject(new FoundryError("The link redirects too many times.", 400));
        let next;
        try { next = new URL(response.headers.location, url).href; } catch { return reject(new FoundryError("The link has an invalid redirect.", 400)); }
        readPublic(next, signal, limit, redirects + 1).then(resolveRequest, reject);
        return;
      }
      if (status < 200 || status >= 300) { response.destroy(); reject(new FoundryError(`The source returned HTTP ${status}. Use a public link that doesn't require signing in.`, status === 429 ? 429 : 422)); return; }
      if (Number(response.headers["content-length"]) > limit) { response.destroy(); reject(new FoundryError("This source is too large to inspect. Try a smaller repository or page.", 413)); return; }
      let size = 0;
      const chunks = [];
      response.on("data", chunk => {
        size += chunk.length;
        if (size > limit) response.destroy(new FoundryError("This source exceeds the inspection size limit.", 413));
        else chunks.push(chunk);
      });
      response.on("error", reject);
      response.on("end", () => resolveRequest({ buffer: Buffer.concat(chunks), url: url.href, headers: response.headers }));
    });
    request.setTimeout(12_000, () => request.destroy(new FoundryError("The source took too long to respond. Try again.", 504)));
    request.on("error", reject);
  });
}

const sourcePattern = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|css|scss|html|py|rb|go|rs|java|php|cs|sql|prisma|graphql|ya?ml|toml|json|md)$/i;
export function sourceAllowed(path) {
  return path.length <= 240 && !path.split("/").some(part => !part || part === "." || part === ".." || /[:\\\x00-\x1f]/.test(part))
    && !/(^|\/)(?:node_modules|vendor|dist|build|coverage|\.git|\.next|\.env[^/]*|\.npmrc|\.pypirc)(\/|$)/i.test(path)
    && !/(?:lock\.json|\.lock|lock\.yaml|\.min\.[jc]s|\.map)$/i.test(path)
    && (sourcePattern.test(path) || /(^|\/)(?:Dockerfile|Procfile|requirements\.txt|go\.mod|Gemfile|LICENSE)$/i.test(path));
}
function priority(path) {
  if (/(^|\/)(package\.json|README\.md|pyproject\.toml|requirements\.txt|Cargo\.toml|go\.mod|composer\.json|Dockerfile)$/i.test(path)) return 0;
  if (/(route|page|layout|app|main|server|index|schema|config|model|controller|router)/i.test(path)) return 1;
  return 2;
}

export async function analyzeSources(files, signal) {
  const cli = process.env.REA_CLI_PATH;
  if (!cli) return "REA engine unavailable: server REA_CLI_PATH isn't configured. Source collection still succeeded; no REA graph was produced.";
  if (!files.some(file => /\.[cm]?[jt]sx?$/i.test(file.path))) return "REA JavaScript analysis isn't applicable to these sources. Review the collected files directly.";
  const base = resolve(process.cwd(), ".rea-work");
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(`${base}/scan-`);
  try {
    for (const file of files.filter(file => sourceAllowed(file.path))) {
      const path = resolve(directory, file.path);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.text);
    }
    const env = Object.fromEntries(["PATH", "SystemRoot", "WINDIR", "TEMP", "TMP"].filter(key => process.env[key]).map(key => [key, process.env[key]]));
    const { stdout } = await promisify(execFile)(process.env.REA_NODE_PATH || process.execPath, [cli, "analyze-javascript-application", directory, "--json", "--max-semantic-nodes", "500", "--max-semantic-unknowns", "100", "--max-heap-mb", "256", "--analysis-timeout-ms", "10000"], { cwd: directory, env, signal, timeout: 60_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
    const evidence = JSON.parse(stdout);
    const result = evidence.normalized_result;
    if (!result) throw new Error("Missing REA evidence");
    return JSON.stringify({ engine: evidence.provider, evidence_id: evidence.evidence_id, summary: result.summary, statistics: result.statistics, routes: result.route_inventory, graph: result.graph, limitations: evidence.limitations }, null, 2).replaceAll(directory, "collected-source").replaceAll(directory.replaceAll("\\", "\\\\"), "collected-source").slice(0, 18_000) + "\n[REA evidence excerpt; graph may be abbreviated. Static findings do not prove runtime execution.]";
  } catch (error) {
    if (signal?.aborted) throw error;
    return "REA engine couldn't complete within the analysis limits. Collected source evidence remains available; no complete REA graph was produced.";
  } finally { await rm(directory, { recursive: true, force: true }); }
}

export async function collectEvidence(value, signal, read = readPublic, analyze = analyzeSources) {
  const target = parseTarget(value);
  const files = [], notes = [];
  let inventory = [], metadata = {}, used = 0;
  function add(path, text, url) {
    if (used >= 60_000 || files.length >= 24 || !text.trim() || text.includes("\u0000")) return;
    const excerpt = text.slice(0, Math.min(10_000, 60_000 - used));
    used += excerpt.length;
    files.push({ path, text: excerpt, url, truncated: excerpt.length < text.length });
  }
  if (target.kind === "repository") {
    let info;
    try { info = JSON.parse((await read(`https://api.github.com/repos/${target.owner}/${target.repo}`, signal)).buffer.toString("utf8")); }
    catch (error) { if (error instanceof FoundryError) throw error; throw new FoundryError("Couldn't read this repository. Use a public GitHub repository root link.", 422); }
    if (typeof info.default_branch !== "string" || info.private || typeof info.size !== "number") throw new FoundryError("This repository isn't publicly accessible.", 422);
    if (info.size > 50_000) throw new FoundryError("This repository is too large for this inspection. Use a smaller repository.", 413);
    metadata = { description: info.description, language: info.language, default_branch: info.default_branch, license: info.license?.spdx_id };
    const archive = await read(`https://codeload.github.com/${target.owner}/${target.repo}/zip/refs/heads/${encodeURIComponent(info.default_branch)}`, signal, 20 * 1024 * 1024);
    let count = 0, total = 0;
    const sources = unzipSync(archive.buffer, { filter(file) {
      if (++count > 20_000 || (total += file.originalSize) > 64 * 1024 * 1024) throw new FoundryError("This repository expands beyond the inspection limit.", 413);
      const path = file.name.split("/").slice(1).join("/");
      if (!file.name.endsWith("/")) inventory.push(path);
      return sourceAllowed(path) && file.originalSize <= 300_000;
    } });
    for (const name of Object.keys(sources).sort((a, b) => priority(a) - priority(b) || a.localeCompare(b))) {
      const path = name.split("/").slice(1).join("/");
      add(path, Buffer.from(sources[name]).toString("utf8"), `${target.url}/blob/${encodeURIComponent(info.default_branch)}/${path.split("/").map(encodeURIComponent).join("/")}`);
    }
    notes.push(`Snapshot of default branch ${info.default_branch}. ${files.length} selected source excerpts from ${inventory.length} files; maximum 24 files / 60,000 source characters. Dependencies are declarations, not proof they run. Repository code was never installed or executed.`);
  } else {
    const page = await read(target.url, signal);
    const html = page.buffer.toString("utf8");
    if (!/html/i.test(String(page.headers["content-type"] || "")) && !/<(?:html|!doctype)/i.test(html)) throw new FoundryError("This link isn't a website page. Use a page URL or public GitHub repository.", 415);
    if (/cf-chl-|Just a moment\.\.\.|checking your browser/i.test(html)) throw new FoundryError("This website blocked automated inspection. Try its public repository or another accessible page.", 422);
    metadata = { final_url: page.url, title: html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1], server: page.headers.server, powered_by: page.headers["x-powered-by"] };
    const baseMatch = html.match(/<base\b[^>]*href\s*=\s*["']([^"']+)["']/i);
    const base = baseMatch ? new URL(baseMatch[1].replaceAll("&amp;", "&"), page.url).href : page.url;
    add("index.html", html, page.url);
    const assets = [...html.matchAll(/<(?:script|link)\b[^>]*>/gi)].flatMap(match => {
      const tag = match[0];
      if (/^<link/i.test(tag) && !/stylesheet/i.test(tag)) return [];
      const source = tag.match(/\b(?:src|href)\s*=\s*["']([^"']+)["']/i)?.[1];
      try { return source ? [new URL(source.replaceAll("&amp;", "&"), base).href] : []; } catch { return []; }
    });
    inventory = [...new Set(assets)];
    let index = 0;
    for (const asset of inventory.slice(0, 6)) {
      signal?.throwIfAborted();
      try {
        const response = await read(asset, signal, 2_000_000);
        const css = /\.css(?:\?|$)/i.test(asset) || /text\/css/i.test(String(response.headers["content-type"]));
        add(`assets/asset-${++index}.${css ? "css" : "js"}`, response.buffer.toString("utf8"), response.url);
      } catch (error) { if (signal?.aborted) throw error; notes.push(`Asset not inspected: ${asset} (${error instanceof FoundryError ? error.message : "unavailable"}).`); }
    }
    notes.push("Static website inspection: HTML and up to six linked CSS/JavaScript assets, with source excerpts. No page JavaScript was executed, no signed-in pages accessed. Backend code, database and runtime behavior are unknown unless evidenced by the public sources. JavaScript-only pages may have little visible content.");
  }
  if (!files.length) throw new FoundryError("No readable source was found at this link.", 422);
  const engine = await analyze(files, signal);
  const evidence = ["# REA collected evidence", `Target: ${target.url}`, `Type: ${target.kind}`, `Collected: ${new Date().toISOString()}`, `Metadata: ${JSON.stringify(metadata)}`, "\n## Coverage and limitations", ...notes, "\n## File / asset inventory (first 160)", ...inventory.slice(0, 160), "\n## REA static analysis", engine, ...files.map(file => `\n## Source: ${file.path}\nURL: ${file.url}\nCoverage: ${file.truncated ? "excerpt only" : "complete file"}\n${file.text}`)].join("\n");
  return { url: target.url, kind: target.kind, fileCount: files.length, name: `REA-${(target.kind === "repository" ? target.repo : new URL(target.url).hostname).slice(0, 220)}.txt`, evidence: evidence.length > 95_000 ? `${evidence.slice(0, 95_000)}\n[Dossier size limit reached; remaining sources omitted.]` : evidence };
}
