# Architecture

Alter separates browser interaction, provider requests, and private persistence without an additional agent framework.

| Location | Responsibility |
| --- | --- |
| `app/page.tsx` | Public model display metadata. |
| `components/chat-dashboard.tsx` | Composer, conversation, model/thinking selection, history, uploads, image mode, REA, and Codex controls. |
| `components/assistant-message.tsx` | Markdown, sanitized Mermaid, citations, previews, and source panels. |
| `components/theme-toggle.tsx` | Accessible theme control and browser preference; initial theme is applied in `app/layout.tsx`. |
| `app/api/chat` + `lib/foundry.mjs` | Request validation and native OpenAI Responses / Claude Messages routing. |
| `lib/search-results.mjs` | Safe citation links, claim positions, and consulted-source handling. |
| `app/api/images` + `lib/image-generation.mjs` | Bounded, session-scoped Azure / Vertex AI image generation. |
| `lib/generated-images.mjs` | Original image storage through the upload layer; in-chat images use conversation history. |
| `app/api/history` + `lib/chat-history.mjs` | Signed sessions, private JSON, titles, and ETag conflicts. |
| `app/api/uploads` + `lib/uploads.mjs` | Byte validation, document extraction, originals, and owned model inputs. |
| `lib/rea.mjs` | Public source collection, network validation, and optional local inspection. |
| `lib/codex-handover.mjs` | Checked project paths and conversation/attachment exports. |

## Flow and trust boundaries

The composer creates a user message and cancellable request. Server routes validate size, roles, model/parameter support, origins, and session ownership. Provider keys resolve from server variables. Replies become Markdown/citations or image messages, then regular history persists privately. A square orb placeholder reserves image layout during generation.

Do not trust browser model IDs, claimed file metadata, URLs, or ownership. Storage prefixes derive from signed cookies, and ETags protect cross-tab changes. Provider responses are bounded; arbitrary provider image URLs are not fetched. Raw Markdown HTML is disabled and Mermaid output is sanitized.

External inspection permits checked public targets and bounded source/archives. Evidence does not become application instructions. Subprocesses use trusted paths, checked roots, minimal environments, and explicit platform limits.

Deployment metadata is configuration, not a credential or availability promise. See [configuration](CONFIGURATION.md) and [search research](../SEARCH-RESEARCH.md).
