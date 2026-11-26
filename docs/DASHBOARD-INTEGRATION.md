# Dashboard accounts and model credits

Alter uses the existing account service at `https://dashboard.beyondmarks.ai`. Users sign in with their dashboard credentials or the shared `beyondmarks_session` cookie. Set the server-only `DASHBOARD_API_ORIGIN` to use another compatible dashboard; local development may use an HTTP localhost origin. Alter does not need the dashboard signing secret or APIM subscription key.

A model call requires a verified dashboard account, an entitlement to that exact model, and enough remaining credits for the dashboard's current per-call price. Existing marketplace purchases and gift-pack permissions are preserved. Claude Sonnet 5 uses the existing `claude-sonnet` marketplace entitlement. Unlisted models remain locked until explicitly assigned; this integration does not invent purchase prices or grant credits. Empty or invalid balances count as zero.

Locked model choices open a purchase dialog with a link to Dashboard, while Send remains disabled for unavailable models. Insufficient credits show an Add credits dialog. The current credit balance appears directly beneath the model name and refreshes every five seconds while the page is visible, after a model request, when the browser gains focus or becomes visible, and when the user selects Refresh. Concurrent refreshes are skipped, and responses from before sign-out cannot restore the signed-out account. Server checks remain authoritative: directly calling chat, image, or enhancement endpoints cannot bypass account permissions or credits. History and uploads are isolated by dashboard account, including browser recovery copies. Previous anonymous history is retained in storage but is not automatically assigned to a signed-in user.

## Request path

```mermaid
flowchart TB
  Browser[Signed-in Alter user] --> Server[Alter server]
  Server --> Dashboard[Dashboard authorization and credit debit]
  Dashboard --> APIM[Dedicated Alter APIM routes]
  APIM --> Provider[Azure Foundry or Vertex AI]
  Dashboard --> Ledger[Existing account balance and Cosmos activity ledger]
```

The dashboard exposes `/api/alter`:

- **GET** validates the signed account cookie and returns `user` (`id`, `name`, `credits`, `verified`) plus `models` (`id`, `cost`, `allowed`, `reason`). The user ID is the existing 64-character account ID.
- **POST** accepts `{ model, body }` with an Alter model ID and the native provider payload. It validates model, request size, supported thinking level, tools and output limits before charging. One square image is enforced. The dashboard then checks the latest account entitlement and debits credits using a Blob ETag.
- Replies preserve the native provider response and include `x-credits-remaining` and `x-ledger-request-id`. Authentication, permissions, balance and service failures return 401, 403, 402 and 503 respectively.

Credit deductions append a durable ledger outbox event in the same account write. Outcomes and provider token usage are mirrored to the existing Cosmos activity container with the same transaction ID. A failed mirror retains the event for the next account check; pending ledger entries are never silently removed. Concurrent profile and marketplace writes use their original account ETag so they cannot overwrite model deductions. Prompts, passwords and generated image bytes are not copied into the new usage ledger.

Credits follow the dashboard's existing per-attempt rules. A dispatched request can still spend credits when a provider fails or the user cancels. Chat titles and enhancement calls also need their own model entitlement and credits; title generation falls back locally when unavailable.

## Existing dashboard deployment

The source is `D:\Workshop`. The integration adds `app/api/alter/route.js`, `lib/alter-billing.mjs`, and `lib/alter-models.json`, and extends the existing account storage helper. The dashboard owns provider credentials and its server-only `APIM_ALTER_SUBSCRIPTION_KEY`.

`scripts/configure-alter-apim.py` is an administrator setup script for this workspace's Azure subscription and dashboard path. It writes 24 model operations under the new `alter` API, provider named values, and a dedicated API-scoped dashboard subscription. It uses ignored environment files and does not print credentials. Existing OpenAI, Claude, image, Vertex and student-product APIs are preserved. The shared Vertex function now uses Alter's billing-enabled project (`project-8eeef9d3-080a-4f49-95e`) instead of its billing-disabled project. Its existing service account has Vertex prediction and service-usage permissions there; function routes and the automatic refund job are unchanged. Configure the script's resource names and paths before using it with another account.

Provider smoke-test scripts are trusted administrator tools and retain their direct-provider integration checks. User-facing API requests always go through the dashboard. Full-access Codex handover is restricted to local administrator installations; its external CLI has its own billing.
