import assert from "node:assert/strict";
import { test } from "node:test";
import { models, validateChat, generateReply } from "../lib/foundry.mjs";
import { isSearchSource, searchResults } from "../lib/search-results.mjs";
import { validateHistory } from "../lib/chat-history.mjs";

test("shared citation ranges preserve the claim and consulted sources stay distinct", () => {
  const marker = "\uE200cite\uE202turn0search0\uE201";
  const text = `The release is stable.${marker} Further explanation.`;
  const citations = [
    { type: "url_citation", url: "https://nextjs.org/blog/release", title: "Official release", start_index: 0, end_index: 22 + marker.length },
    { type: "url_citation", url: "https://github.com/vercel/next.js/releases", title: "Release tags", start_index: 0, end_index: 22 + marker.length },
  ];
  const response = searchResults({ output: [
    { type: "web_search_call", status: "completed", action: { sources: [{ url: citations[0].url }, { url: "https://nextjs.org/docs" }, { url: "javascript:alert(1)" }] } },
    { type: "message", content: [{ type: "output_text", text, annotations: citations }] },
  ] });
  assert.equal(response.content, "The release is stable. [1](<https://nextjs.org/blog/release>) [2](<https://github.com/vercel/next.js/releases>) Further explanation.");
  assert.deepEqual(response.sources, [
    { url: citations[0].url, title: "Official release" },
    { url: citations[1].url, title: "Release tags" },
    { url: "https://nextjs.org/docs", title: "nextjs.org", cited: false },
  ]);
  const chat = { id: "bd8865e4-4cdb-4279-8ad6-388aa98a672b", model: "gpt-6.1-sol", effort: "medium", messages: [{ role: "user", content: "Latest release?" }, { role: "assistant", content: response.content, searched: true, sources: response.sources }] };
  assert.deepEqual(validateHistory(chat), chat);
  assert.equal(isSearchSource({ url: "https://example.com", title: "Example", cited: "yes" }), false);
});

test("web citations become safe clickable links and survive saved chat validation", () => {
  const text = "Current release.\uE200cite\uE202turn0search0\uE201";
  const citation = { type: "url_citation", url: "https://nextjs.org/blog", title: "Next.js releases", start_index: 16, end_index: text.length };
  const response = searchResults({ output: [{ type: "web_search_call", status: "completed" }, { type: "message", content: [{ type: "output_text", text, annotations: [citation, { ...citation, url: "javascript:alert(1)" }] }] }] });
  assert.equal(response.searched, true);
  assert.equal(response.content, "Current release. [1](<https://nextjs.org/blog>)");
  assert.deepEqual(response.sources, [{ url: "https://nextjs.org/blog", title: "Next.js releases" }]);
  const unicode = searchResults({ output: [{ type: "message", content: [{ type: "output_text", text: "Hello 🌎. Latest release", annotations: [{ ...citation, start_index: 10, end_index: 24 }] }] }] });
  assert.match(unicode.content, /\[1\]\(<https:\/\/nextjs.org\/blog>\)/);
  for (const url of ["javascript:alert(1)", "data:text/html,test", "https://user:password@example.com", "https://example.com\n"]) assert.equal(isSearchSource({ url, title: "Source" }), false);
  const chat = { id: "bd8865e4-4cdb-4279-8ad6-388aa98a672b", model: "gpt-6.1-sol", effort: "medium", messages: [{ role: "user", content: "Search for the latest release" }, { role: "assistant", content: response.content, searched: response.searched, sources: response.sources }] };
  assert.deepEqual(validateHistory(chat), chat);
  assert.throws(() => validateHistory({ ...chat, messages: [{ ...chat.messages[0], sources: response.sources }] }));
  assert.throws(() => validateHistory({ ...chat, messages: [chat.messages[0], { ...chat.messages[1], sources: [{ title: "Bad", url: "javascript:alert(1)" }] }] }));
});

test("native Markdown citations and Unicode keep the exact claim association", () => {
  const prefix = "🌎 Stable release. ";
  const marker = "([nextjs.org](https://nextjs.org/blog/release))";
  const text = prefix + marker + " Another claim.";
  const response = searchResults({ output: [{ type: "message", content: [{ type: "output_text", text, annotations: [
    { type: "url_citation", url: "https://nextjs.org/blog/release", title: "Release", start_index: [...prefix].length, end_index: [...prefix].length + marker.length },
  ] }] }] });
  assert.equal(response.content, prefix + " [1](<https://nextjs.org/blog/release>) Another claim.");
  const inRange = "Claim.\uE200cite\uE202search0\uE201 After.";
  const retained = searchResults({ output: [{ type: "message", content: [{ type: "output_text", text: inRange, annotations: [
    { type: "url_citation", url: "https://nextjs.org/blog/release", title: "Release", start_index: 0, end_index: inRange.length },
  ] }] }] });
  assert.equal(retained.content, "Claim. [1](<https://nextjs.org/blog/release>) After.");
  const nasa = searchResults({ output: [{ type: "message", content: [{ type: "output_text", text: "🌎 Apollo 11 launched on July 16, 1969, according to NASA’s official mission page. ([nasa.gov](https://www.nasa.gov/mission/apollo-11/))\n\nEnd of answer.", annotations: [
    { type: "url_citation", start_index: 82, end_index: 135, url: "https://www.nasa.gov/mission/apollo-11/", title: "Apollo 11 - NASA" },
  ] }] }] });
  assert.equal(nasa.content, "🌎 Apollo 11 launched on July 16, 1969, according to NASA’s official mission page.  [1](<https://www.nasa.gov/mission/apollo-11/>)\n\nEnd of answer.");
});

test("search settings forward native provider tools, keep ordinary calls tool-free, and reject failed forced search", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const id of ["gpt-6.1-sol", "claude-sonnet-5"]) {
      const model = models.find(item => item.id === id);
      const previousKey = process.env[model.keyEnv];
      process.env[model.keyEnv] = "search-fixture-key";
      try {
        for (const search of [undefined, "off", "auto", "on"]) {
          const chat = validateChat({ model: id, effort: "medium", search, messages: [{ role: "user", content: "Latest release?" }] });
          globalThis.fetch = async (url, options) => {
            const body = JSON.parse(options.body);
            const active = search === "auto" || search === "on";
            assert.equal(Boolean(body.tools), active);
            if (active && model.provider === "openai") {
              assert.equal(body.tools[0].type, "web_search");
              assert.equal(body.tool_choice, search === "on" ? "required" : "auto");
              assert.equal(body.max_tool_calls, 8);
              assert.equal(body.tools[0].search_context_size, "high");
              assert.deepEqual(body.include, ["web_search_call.action.sources"]);
            }
            if (active && model.provider === "anthropic") {
              assert.equal(body.tools[0].type, "web_search_20250305");
              assert.equal(body.tools[0].max_uses, 8);
              assert.equal(body.tool_choice, undefined, "Adaptive thinking cannot use forced Claude tool choice");
            }
            const source = { url: "https://nextjs.org/blog", title: "Release notes" };
            return Response.json(model.provider === "anthropic" ? {
              content: [...(active ? [{ type: "web_search_tool_result", content: [{ type: "web_search_result", ...source }] }] : []), { type: "text", text: "Release notes", citations: active ? [{ type: "web_search_result_location", ...source }] : [] }], stop_reason: "end_turn",
            } : { status: "completed", output: [...(active ? [{ type: "web_search_call", status: "completed" }] : []), { type: "message", content: [{ type: "output_text", text: "Release notes", annotations: active ? [{ type: "url_citation", ...source, start_index: 0, end_index: 13 }] : [] }] }] });
          };
          const reply = await generateReply(chat, new AbortController().signal);
          if (search === "auto" || search === "on") { assert.equal(reply.searched, true); assert.equal(reply.sources.length, 1); assert.match(reply.content, /\[1\]/); }
          else { assert.equal(reply.content, "Release notes"); assert.equal(reply.searched, undefined); }
        }
        globalThis.fetch = async () => Response.json(model.provider === "anthropic" ? { content: [{ type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "unavailable" } }, { type: "text", text: "Couldn't search" }] } : { output: [{ type: "message", content: [{ type: "output_text", text: "No search" }] }] });
        await assert.rejects(generateReply(validateChat({ model: id, effort: "medium", search: "on", messages: [{ role: "user", content: "Search" }] }), new AbortController().signal), /Web search couldn't retrieve results/);
        globalThis.fetch = async () => Response.json(model.provider === "anthropic"
          ? { content: [{ type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://nextjs.org/docs", title: "Docs" }] }, { type: "text", text: "An uncited answer" }] }
          : { output: [{ type: "web_search_call", status: "completed", action: { sources: [{ url: "https://nextjs.org/docs" }] } }, { type: "message", content: [{ type: "output_text", text: "An uncited answer" }] }] });
        const uncitedChat = validateChat({ model: id, effort: "medium", search: "on", messages: [{ role: "user", content: "Search" }] });
        await assert.rejects(generateReply(uncitedChat, new AbortController().signal), /usable citations/);
        const auto = await generateReply({ ...uncitedChat, search: "auto" }, new AbortController().signal);
        assert.match(auto.searchWarning, /unverified/);
        assert.equal(auto.sources[0].cited, false);
      } finally { if (previousKey === undefined) delete process.env[model.keyEnv]; else process.env[model.keyEnv] = previousKey; }
    }
  } finally { globalThis.fetch = originalFetch; }
  assert.throws(() => validateChat({ model: "gpt-6.1-sol", effort: "medium", search: "untrusted", messages: [{ role: "user", content: "Hi" }] }), /Choose Auto/);
});
