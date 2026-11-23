import assert from "node:assert/strict";
import { test } from "node:test";
import { zipSync, strToU8 } from "fflate";
import { collectEvidence, parseTarget, publicAddress, readPublic, sourceAllowed } from "../lib/rea.mjs";

test("REA accepts public targets and rejects private networks, credentials and unsafe source paths", async () => {
  assert.equal(parseTarget("https://github.com/morluto/rea.git").url, "https://github.com/morluto/rea");
  assert.equal(parseTarget("https://example.com/path#section").url, "https://example.com/path");
  for (const url of ["file:///etc/passwd", "http://localhost", "http://127.1", "http://2130706433", "http://169.254.169.254", "https://[::1]", "https://user:pass@example.com", "https://example.com:3001", "https://github.com/owner/repo/tree/main"]) assert.throws(() => parseTarget(url));
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.1.1", "192.168.1.1", "100.64.0.1", "169.254.1.1", "224.0.0.1", "::ffff:127.0.0.1", "::ffff:7f00:1", "fe80::1", "fc00::1", "2001:db8::1", "2002:7f00:1::"]) assert.equal(publicAddress(ip), false, ip);
  assert.equal(publicAddress("8.8.8.8"), true);
  assert.equal(publicAddress("2606:4700:4700::1111"), true);
  await assert.rejects(readPublic("http://127.0.0.1", AbortSignal.timeout(100)), /public links/);
  for (const path of ["../secrets.js", "src/../../secrets.js", "src\\evil.js", "C:/evil.js", "node_modules/a/index.js", ".env.local", "src/.env", "dist/app.js", "package-lock.json"]) assert.equal(sourceAllowed(path), false, path);
  assert.equal(sourceAllowed("app/api/chat/route.ts"), true);
});

test("REA collects repository source with provenance, bounds and real analysis handoff", async () => {
  const archive = Buffer.from(zipSync({
    "demo-main/package.json": strToU8('{"dependencies":{"next":"16","react":"19"}}'),
    "demo-main/README.md": strToU8("A notes app backed by PostgreSQL."),
    "demo-main/app/page.tsx": strToU8('export default function Page(){return <h1>Notes</h1>}'),
    "demo-main/app/api/notes/route.ts": strToU8('export async function GET(){return Response.json({notes:[]})}'),
    "demo-main/.env.local": strToU8("DO_NOT_COLLECT=secret"),
    "demo-main/../escape.js": strToU8("DO_NOT_COLLECT"),
  }));
  const urls = [];
  const result = await collectEvidence("https://github.com/demo/notes.git", AbortSignal.timeout(1000), async url => {
    urls.push(url);
    return { buffer: url.includes("api.github.com") ? Buffer.from(JSON.stringify({ default_branch: "main", size: 2, language: "TypeScript", private: false })) : archive };
  }, async files => {
    assert.equal(files.length, 4);
    assert.ok(files.some(file => file.path === "app/api/notes/route.ts"));
    return "REA verified static imports and routes.";
  });
  assert.equal(result.fileCount, 4);
  assert.equal(result.name, "REA-notes.txt");
  assert.match(result.evidence, /next.*16/);
  assert.match(result.evidence, /REA verified static imports/);
  assert.match(result.evidence, /https:\/\/github.com\/demo\/notes\/blob\/main\/app\/api\/notes\/route.ts/);
  assert.match(result.evidence, /never installed or executed/);
  assert.doesNotMatch(result.evidence, /DO_NOT_COLLECT/);
  assert.equal(urls.length, 2);
});

test("REA collects website assets, reports unavailable evidence and respects cancellation", async () => {
  const controller = new AbortController();
  const result = await collectEvidence("https://example.com", controller.signal, async url => {
    if (url.includes("missing")) throw new Error("unavailable");
    return url === "https://example.com/"
      ? { buffer: Buffer.from('<!doctype html><title>Notes</title><link rel="stylesheet" href="/app.css"><script src="/app.js"></script><script src="/missing.js"></script>'), headers: { "content-type": "text/html", server: "nginx" }, url }
      : { buffer: Buffer.from(url.endsWith(".css") ? ".notes{display:grid;gap:16px}" : 'import React from "react";fetch("/api/notes")'), headers: {}, url };
  }, async files => `Static analysis of ${files.length} collected files`);
  assert.equal(result.fileCount, 3);
  assert.match(result.evidence, /nginx/);
  assert.match(result.evidence, /display:grid/);
  assert.match(result.evidence, /Asset not inspected/);
  assert.match(result.evidence, /Backend code, database and runtime behavior are unknown/);
  assert.match(result.evidence, /https:\/\/example.com\/app.js/);
  await assert.rejects(collectEvidence("https://example.com", controller.signal, async () => ({ buffer: Buffer.from("Just a moment... cf-chl-test"), headers: { "content-type": "text/html" }, url: "https://example.com" })), /blocked automated/);
  controller.abort();
  await assert.rejects(collectEvidence("https://example.com", controller.signal, async url => ({ buffer: Buffer.from('<html><script src="/a.js"></script></html>'), headers: {}, url })), /abort/i);
});
