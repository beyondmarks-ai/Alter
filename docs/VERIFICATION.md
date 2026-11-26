# Verification

The workspace passed production build, strict TypeScript, and **35 automated tests** on Windows on November 26, 2026. This reports a tested configuration, not arbitrary cloud accounts.

Browser checks use Playwright with installed Chrome and mocked private/provider routes. They exercise actual rendering, focus, downloads, reload, themes, sources, image placeholders, and mobile bounds without paid calls. Unit checks cover validation, provider parameters, parsing, private sessions, cancellation, and local-tool boundaries.

Account checks cover sign-in, automatic balance updates without manual refresh, credits beneath the model name, chat/image purchase dialogs with Dashboard links, keyboard dismissal, server 402/403 recovery with preserved drafts, zero-credit and locked-model controls, server rejection of unsigned model calls, access refresh, draft preservation, sign-out, and account-specific storage ownership. The dashboard's separate tests cover atomic credit deduction, missing balances, verification, model permissions, output bounds, durable ledger synchronization, and conflicting profile/marketplace writes.

Prompt enhancement checks cover text-only provider requests, prompt bounds, truncated responses, editable results, Undo, failures, cancellation, mobile layout, and session/origin rejection. A live GPT-6.1 Sol enhancement also preserved the requested “Alter” lettering and minimal product-photo constraints; this is one functionality sample, not a quality benchmark.

```powershell
npm run build
npm run typecheck
# In another terminal: npm run start -- --port 3001
$env:TEST_URL = 'http://localhost:3001'
npm test
```

Restart after a build. Replacing `.next` during browser tests can cause stale-asset failures.

## Dashboard and APIM integration: November 26, 2026

The deployed dashboard endpoint rejects unsigned accounts with 401. Live Alter checks returned 402 for zero credits, 403 for an unowned model, and 403 for an unverified account, without changing their balances. A real sign-in through Alter used the existing dashboard account and a local session cookie.

GPT-4.1 Mini chat and GPT Image 2 generation succeeded through the dashboard/APIM path: two existing Cosmos activity rows totaled 1.5 credits, included chat token usage, and left no pending ledger events. A separate Gemini 3.1 Flash Image request succeeded through the same gateway and recorded 2 credits with no pending event. Another Gemini request returned no image; provider outcomes remain variable and the existing per-attempt charging rule still applies. Cross-account access to a generated original returned 404. Only synthetic accounts were used; their accounts, ledger entries and temporary images were removed.

The dashboard integration also passed 14 auth/storage tests in its Linux deployment build. Alter's production build, TypeScript, all 35 automated tests, and regenerated desktop/mobile screenshots passed after the account layout change. These checks do not retest every model deployment or benchmark image quality.

## Live integration scripts

| Command | Checks |
| --- | --- |
| `test:api` | Real chat routing, multi-turn requests, validation, and credential exclusion. |
| `test:models` | Configured chat model/thinking-level matrix. |
| `test:history` | Persistence, titles, conflicts, and restore. |
| `test:images` | Azure/Google output, downloads, history, isolation, temporary storage, and cleanup. |
| `test:uploads`, `test:vision` | Actual file reading and image OCR. |
| `test:search-models` | Native web search across configured deployments. |
| `test:rea` | Source collection and actual model analysis. |
| `test:codex` | A real full-access local Codex terminal; trusted installations only. |

Run with `npm run <command>`. They require your configuration, can incur charges, and are excluded from CI. Outputs stay in ignored `evidence/`; never publish credentials, cookies, inventories, or private content.

Previously observed in the original workspace: 69/69 model/thinking-level checks across 17 chat models; real generation from all seven image choices; regular Azure and temporary Google end-to-end checks. Initial search checks passed 16/17 with one rate limit, and targeted official-documentation checks passed after source improvements. These are functionality samples, not general quality/load benchmarks.

## Screenshots

Run `npm run screenshots` against the local server. A fresh browser context uses mocked provider/history/upload routes and a real previously generated sample image. Curated WebP images go into `docs/screenshots/`, without paid model calls or user history.
