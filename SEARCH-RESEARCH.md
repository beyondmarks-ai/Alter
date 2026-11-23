# ChatGPT Search and Alter source handling

Investigated November 23, 2026. This is a study of first-party product documentation, API specifications, and Alter's existing source-handling code. Direct inspection of ChatGPT's current Chrome interface was unavailable: Computer Use rejected access to Google Chrome. No private ChatGPT backend code, prompts, ranking weights, or production network traces were obtained. Product behavior below comes from published documentation, rather than a live visual comparison.

## What the real product documents

ChatGPT can choose to search when a question needs current information, or the user can explicitly choose search. On desktop web, selecting a citation opens its source and pointing to it previews it. The **Sources** control, when present, shows cited sources **and other relevant links**. The Help Center warns that results/citations can be incomplete, outdated, or incorrect and recommends opening the source, checking publication/update dates, and consulting an authoritative source. A source card is therefore an inspection aid, not proof of correctness. [1]

ChatGPT search typically rewrites a request into one or more targeted queries sent to search providers. After reviewing initial results, it can send more specific follow-up queries. It may use general location and relevant saved memories to improve queries; the documentation says the user's actual IP address and account information are not sent to third-party search providers to run the search. This is a documented iterative workflow, not simply a search-results list attached to a generated answer. [1]

The 2024 launch article describes a fine-tuned GPT-4o search model, third-party search providers, and partner-provided content. That page now explicitly labels itself a historical introduction and directs readers to the Help Center for the current experience. Its historical model description must not be treated as the current implementation. [2]

The public documents do **not** disclose current ChatGPT ranking weights, private orchestration prompts, exact search budgets, trust scores, or a complete backend architecture. Alter can reproduce useful documented behavior and inspect its own native provider output; it cannot establish that it uses the same system as ChatGPT. [1][2]

## Available API evidence

| Capability | First-party documentation | Implication for Alter |
| --- | --- | --- |
| Search, open a page, find text in a page | OpenAI Responses emits `web_search_call.action`; reasoning models support `search`, `open_page`, and `find_in_page`. Search queries are usually, but not always, included. [3] | Let a reasoning model refine queries and inspect source pages; do not equate every action with a new search query. |
| Claim citations | `message` output has `url_citation` annotations with URL, title, and text location. Inline citations must be prominent and clickable. [3] | Preserve the provider's claim association and display inspectable citations beside claims. |
| Other consulted sources | `include: ["web_search_call.action.sources"]` returns consulted URLs, often more than the inline citation subset. [3][4] | Show cited and consulted links distinctly. A consulted URL is not evidence for every claim. |
| Azure titles | Azure says `action.sources` entries contain `type`/`url`, without page titles. Titles are in the message's citation annotations. [4] | Merge citation metadata first; use hostname fallback for uncited URLs instead of inventing page titles. |
| Search-result snippets | Azure supports `include: ["web_search_call.results"]` for reasoning models. `open_page`/`find_in_page` do not expose their results through that field and can use cached content. [4] | Avoid claims that every linked source was fetched live or fully read. Missing exposed results do not establish missing model context. |
| Search context | OpenAI documents `search_context_size`: low, medium, high. It changes the context exposed to the model, not an exact token/source count or quality guarantee. [3] | A higher context setting can help detailed requests; test acceptance on Azure rather than assuming every OpenAI control is supported. |
| Domain filtering | OpenAI and Azure support `filters.allowed_domains` and `blocked_domains` with hosted Responses `web_search`; subdomains are included. [3][4] | Useful for an explicit authoritative-domain task. A universal blacklist/allowlist would discard useful sources for unrelated tasks. |
| Live access | OpenAI documents `external_web_access`, default true; false uses only cached/indexed content. Azure's page inspected here does not establish support for that control and explicitly mentions cached page content. [3][4] | Do not label all evidence "live verified" or introduce an untested provider parameter solely from OpenAI docs. |
| Billing and budgets | `max_tool_calls` caps total built-in calls across tools, rather than just search queries. Azure billing uses `tool_usage.web_search.num_requests` for Bing request count; counting action items does not reliably count billable requests. [4][5] | The existing cap of four can constrain query/refine/open operations. A bounded increase is a product decision, not a recovered ChatGPT constant. |

Azure describes its native web-search backing as **Web IQ**, and documents Bing request accounting. Its nonreasoning path forwards the user query and grounds in top-ranked results, while reasoning models can analyze results and decide whether to continue searching. Therefore passing the same bare tool declaration to all models does not guarantee the same source quality. [4]

Claude's web search is also iterative: the model decides when to search, searches can repeat within a turn, and the answer includes cited sources. Native search results carry URL/title/`page_age`; citations can contain `cited_text`. The currently configured `web_search_20250305` is basic search. Newer tool versions add capabilities, but changing them needs actual model/platform verification. Its `max_uses` counts searches (including failed attempts); the docs say simple facts typically need 1–3 searches and comparative research can need 10 or more. [6]

The OpenAI/Azure pages describe citation character ranges but do not precisely define their Unicode coordinate unit in the text examined. Validate live provider offsets against text containing emoji/non-BMP characters before selecting a JavaScript indexing strategy. A passing test that merely finds a link cannot prove that the link still follows the correct claim. [3][4]

## Gaps found in the existing implementation

These observations concern the code read at the start of this task, before the ongoing fixes:

- `lib/foundry.mjs` declared native search tools but requested no consulted-source metadata. Its search instructions asked for primary sources but did not explicitly require iterative refinement, exact source pages, date checks, and reconciliation of conflicting sources.
- `lib/search-results.mjs` constructed the entire source list from citation annotations, so other consulted URLs were discarded. It retained only URL/title, not the cited-versus-consulted distinction.
- The OpenAI parser changed citation ranges using JavaScript string slicing. Unicode handling, overlapping annotations, and preserving the correct claim association need explicit checks against native output.
- The renderer showed numbered Markdown links and an always-visible source-card list. The documented ChatGPT pattern adds publisher previews and an on-demand Sources view. [1]
- Existing live tests checked whether a search completed with at least one link. That establishes routing/citation presence, but does not establish the relevance, authority, recency, or claim support of those sources.

## Smallest useful improvement

1. Keep native provider search. Strengthen source selection instructions: rewrite targeted queries, refine weak results, prefer the original relevant document, inspect exact pages when supported, check publication/event dates, reconcile meaningful disagreements, and cite factual claims with the evidence actually supporting them. Do not fabricate sources, excerpts, or a claim of verification when evidence is missing.
2. Request consulted URLs on OpenAI/Azure. Merge cited metadata first, followed by uncited consulted URLs with honest hostname fallbacks. Preserve that distinction through the API, client validation, and saved history. Keep bounds on URLs/counts and reject unsafe links.
3. Preserve citation positions and group multiple sources for one claim without deleting or moving the claim text. Validate with actual native output and focused Unicode/grouped-citation regression cases.
4. Use compact publisher citation chips with a hover **and keyboard-focus** preview. Keep a direct source-opening action. Put the full list behind an accessible Sources control; show titled cited sources first and consulted links separately. Do not invent favicons, snippets, dates, ratings, or quality badges that the provider did not return.
5. Keep search bounded. A larger cap may permit query refinement and page inspection, but carries latency/cost; its value is not documented as ChatGPT's value. Use targeted live evaluations involving release facts, official policy facts, and multi-source comparisons, checking claim-source support as well as link presence.

## Native checks and implemented changes

The following observations are from Alter's configured Azure deployments, rather than ChatGPT's private implementation:

- A GPT-6.1 Sol request accepted `search_context_size: "high"`, `include: ["web_search_call.action.sources"]`, and an eight-action cap. Native output showed search refinement and `open_page` actions. The model reported that one exact release page could not be fetched; its search results also included old release-list pages and third-party aggregators. A larger budget does not itself eliminate weak results.
- A NASA lookup with a leading globe emoji produced citation positions `82..135` for the Markdown citation. Those positions count Unicode characters; JavaScript UTF-16 slicing included the wrong punctuation. Converting the native character positions to UTF-16 offsets fixes the captured regression. This was observed on the configured GPT-6.1 Sol endpoint, not established by a general Unicode-unit specification.
- The grouped-range regression reproduced deletion of the supported claim when two sources shared a range. Ranges are now grouped and processed without deleting prose; existing native Markdown source links are replaced with a single citation presentation.
- Live official-documentation checks on GPT-6.1 Sol, Claude Sonnet 5, and GPT-4.1 Nano returned exact `nextjs.org/docs` citations. Direct requests to the directive and Server/Client Components documentation confirmed the core placement and children-composition statements. Nano's sample was more verbose and its example did not directly demonstrate children composition; the primary-source assertion is a limited relevance check, not an answer-quality score. Public-prompt outputs are saved in ignored `evidence/search-quality-tests.json`.
- Alter now preserves cited pages and other provider search sources through history, displays publisher citation chips with hover/focus previews, and opens the full list in an accessible Sources panel. Untitled URLs use hostname labels. The interface does not invent excerpts, dates, logos, or trust scores. Forced searches without usable citations fail explicitly; Auto surfaces an unverified-answer warning.
- Search instructions now require targeted refinement, exact primary documents, date/recency checks, and claim-local citations. OpenAI has eight built-in actions with high context; Claude has eight searches. These are bounded product choices with extra latency/cost, not recovered ChatGPT constants. Full live coverage across all seventeen models was not repeated after the changes.

## Sources

1. OpenAI Help Center, **Searching the web with ChatGPT** (current article, retrieved November 23, 2026): https://help.openai.com/en/articles/9237897-chatgpt-search
2. OpenAI, **Introducing ChatGPT search** (October 31, 2024; historical launch description): https://openai.com/index/introducing-chatgpt-search/
3. OpenAI Developer Documentation, **Web search** (retrieved November 23, 2026): https://developers.openai.com/api/docs/guides/tools-web-search
4. Microsoft Learn, **Web search with the Responses API** (retrieved November 23, 2026): https://learn.microsoft.com/en-us/azure/ai-foundry/openai/how-to/web-search?view=foundry-classic
5. OpenAI API reference, **Create a model response** (`include` and `max_tool_calls`): https://developers.openai.com/api/reference/resources/responses/methods/create
6. Anthropic, **Web search tool** (retrieved November 23, 2026): https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool

No private ChatGPT implementation or current live UI was checked. Search quality remains model/provider dependent; documentation and a matching interface cannot guarantee correct sources.
