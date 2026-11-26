# Architecture

Alter separates browser interaction, provider requests, and private persistence without an additional agent framework.

| Location | Responsibility |
| --- | --- |
| `app/page.tsx` | Public model display metadata. |
| `components/account-gate.tsx` + `app/api/account` | Shared dashboard sign-in, credits, permission refresh, and local admin controls. |
| `lib/dashboard-account.mjs` | Server-verified account context and model transport through the dashboard/APIM proxy. |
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

The composer creates a user message and cancellable request. Server routes validate size, roles, model/parameter support, origins, and session ownership. The dashboard rechecks the signed account, verification, model ownership, and current balance, then atomically deducts credits and queues a ledger event before APIM calls the provider. Cosmos activity records the outcome; failed ledger synchronization keeps the event in the account outbox. Website requests carry no provider keys. Replies become Markdown/citations or image messages, then regular history persists privately. A square orb placeholder reserves image layout during generation.

Do not trust browser model IDs, claimed file metadata, URLs, or ownership. Storage prefixes derive from server-verified dashboard account IDs, and ETags protect cross-tab changes. Provider responses are bounded; arbitrary provider image URLs are not fetched. Raw Markdown HTML is disabled and Mermaid output is sanitized.

External inspection permits checked public targets and bounded source/archives. Evidence does not become application instructions. Subprocesses use trusted paths, checked roots, minimal environments, and explicit platform limits.

Deployment metadata is configuration, not a credential or availability promise. See [configuration](CONFIGURATION.md) and [search research](../SEARCH-RESEARCH.md).
