# Alter

**An AI workspace for conversations, web search, and image generation.**

Choose a model, explore an idea, inspect its sources, and create an image from the same composer. Alter combines Azure Foundry chat, Vertex AI image models, private conversation history, and a responsive Next.js interface.

[![CI](https://github.com/beyondmarks-ai/Alter/actions/workflows/ci.yml/badge.svg)](https://github.com/beyondmarks-ai/Alter/actions/workflows/ci.yml)
![Next.js 16](https://img.shields.io/badge/Next.js-16-111111?logo=nextdotjs)
![React 19](https://img.shields.io/badge/React-19-149eca?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)

![Alter's dark workspace with a conversation and rendered diagram](docs/screenshots/alter-dark.webp)

## What you can do

| Feature | Experience |
| --- | --- |
| **Chat with your models** | Configured Azure deployments, supported thinking levels, multi-turn replies, and cancellation. |
| **Search with sources** | Auto, Always, or Off; publisher citations, previews, and distinct cited/consulted source lists. |
| **Generate images in chat** | Choose an image model and press Enter. A large working orb reserves the image layout until the result arrives. |
| **Dashboard accounts and credits** | Shared sign-in, purchase prompts for locked models, live credits beneath the model name, and server-enforced permissions. |
| **Keep private history** | Account-scoped Azure Blob storage, topic titles, restore after reload, temporary chats, and a local recovery copy. |
| **Bring your files** | Images, PDF, Word, Excel, PowerPoint, text, and source files with authenticated original downloads. |
| **Make answers visual** | Markdown, code, tables, and Mermaid diagrams with zoom, expanded views, and SVG download. |
| **Inspect a site or repository** | REA gathers bounded public source evidence for model analysis and follow-up questions. |
| **Continue in Codex** | Optional Windows handover exports a chat and original attachments into a project folder. |

## Two themes, one workspace

Dark mode pairs a dark chat with a white sidebar. Light mode reverses them. The sun/moon control uses smooth transitions, remembers your selection, and respects reduced-motion preferences.

| Dark | Light |
| --- | --- |
| ![Dark chat and white sidebar](docs/screenshots/alter-dark.webp) | ![Light chat and dark sidebar](docs/screenshots/alter-light.webp) |

## From prompt to image

Image generation uses the normal composer. Download appears in the image's upper-right corner on hover or keyboard focus, and stays visible on touch devices.

| Working | Finished |
| --- | --- |
| ![A large working orb inside an image-sized placeholder](docs/screenshots/image-working.webp) | ![A generated orange ceramic mug with its corner download control](docs/screenshots/image-generation.webp) |

The current choices are **GPT Image 2**, **GPT Image 2.5 Flare**, **Nano Banana 2.1**, **Gemini 3 Pro Image**, **Gemini 3.1 Flash Image**, **Gemini 3.1 Flash Lite Image**, and **Gemini 2.5 Flash Image**. Availability depends on your deployments, region, access, and quota.

<details>
<summary>See the mobile layout</summary>

<p align="center"><img src="docs/screenshots/alter-mobile.webp" width="300" alt="Alter's light theme on a mobile-sized screen" /></p>

</details>

Screenshots use seeded demo conversations, not private chats. The mug is a real, previously generated test image. `npm run screenshots` reproduces these captures without paid model calls.

## Run locally

You need **Node.js 24+**, npm, a compatible Beyond Marks dashboard account service, and a private Azure Blob container. The Google CLI image integration and interactive Codex handover currently target **Windows**. Chrome is needed for browser tests and screenshot capture.

```powershell
git clone https://github.com/beyondmarks-ai/Alter.git
cd Alter
npm ci
Copy-Item .env.example .env.local
```

Set your private history storage in `.env.local`. Alter uses `https://dashboard.beyondmarks.ai` for sign-in, model permissions, credits, and the APIM proxy; set the server-only `DASHBOARD_API_ORIGIN` for another compatible account service. Provider credentials are needed only for trusted administrator smoke-test scripts. See [dashboard integration](docs/DASHBOARD-INTEGRATION.md) for the request path and account rules.

Follow [the configuration guide](docs/CONFIGURATION.md) for the schemas, storage, Google authentication, and optional tools. Keep `.env.local` out of Git.

```powershell
npm run dev -- --port 3001
```

Open **http://localhost:3001**. To run a production build locally:

```powershell
npm run build
npm run start -- --port 3001
```

Both commands bind to `127.0.0.1`. Pushing the repository does not deploy a public website.

## Controls

- **Enter** sends; **Shift+Enter** adds a line; **Stop** cancels pending work.
- The thinking pill opens its slider; its heading opens the chat model picker.
- The sidebar image icon switches the composer to image generation. Its close control switches back to text chat.
- **Enhance prompt** refines your image description in the same input bar using your selected chat model. Review or edit it, use **Undo** to restore your original, then Send to generate. Enhancement uses a separate billed text-model call and does not create an image.
- **Escape** dismisses menus and dialogs. Uploads also support drag-and-drop and pasted images.

## Architecture

```mermaid
flowchart LR
  UI[React workspace] --> API[Next.js server routes]
  API --> Accounts[Dashboard accounts and credit ledger]
  Accounts --> APIM[Azure API Management]
  APIM --> Chat[Azure chat and search]
  APIM --> Images[Azure and Vertex AI images]
  API --> Storage[Private Azure Blob storage]
  API --> Local[Optional REA and Codex tools]
```

The dashboard checks verification, model ownership, and credits before forwarding requests through APIM. Provider keys stay in the gateway. Server-verified account IDs scope history and original files; temporary files use expiring memory. Read [the architecture notes](docs/ARCHITECTURE.md) and [the search study](SEARCH-RESEARCH.md).

## Check your changes

```powershell
npm run build
npm run typecheck
# Start the built app in another terminal first.
$env:TEST_URL = 'http://localhost:3001'
npm test
```

The suite covers **35 automated tests** across provider parameters, validation, private sessions, history, uploads, diagrams, citations, image UI, prompt enhancement, themes, and optional-tool boundaries. GitHub Actions runs build, type checking, and these tests without cloud credentials or paid calls.

Separate `test:api`, `test:images`, `test:history`, and other `test:*` scripts exercise real integrations, require credentials, and can incur charges. See [verification notes](docs/VERIFICATION.md).

## Current limits

- Model access requires a verified Beyond Marks dashboard account, an unlocked model, and enough credits. Existing anonymous history is retained but is not automatically merged into an account.
- Chat, search, titles, images, and storage use your cloud billing. Stopping an already-started request can still incur charges.
- Image generation accepts one text prompt up to 4,000 characters and returns one square image up to 10 MB. Editing and reference-image generation are not implemented. Attach a downloaded image for visual follow-up in text chat.
- Temporary content expires after 30 minutes or a server restart and is not saved to Azure history.
- Answers can be wrong. Citations and static REA evidence do not prove every linked page was fully read or verified.
- Codex handover is restricted to administrators on trusted local installations. The external CLI has its own billing.

Before public server deployment, add real authentication, bounded usage, and lifecycle cleanup for interrupted uploads. [Configuration notes](docs/CONFIGURATION.md) explain the boundaries.

## Built with

Next.js 16, React 19, TypeScript, plain CSS, Azure Blob Storage, native provider APIs, Mermaid, Sharp, and [Thinking Orbs](https://www.npmjs.com/package/@yogesharc/thinking-orbs). Browser checks use Playwright with Chrome.

See [third-party notices](THIRD-PARTY-NOTICES.md) for the bundled test-fixture attribution.
