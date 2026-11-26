# Configuration

Use resources you own. The committed model metadata and historical Python helpers describe the original workspace, not shared access.

## Storage and session identity

Sign-in, model entitlements, and credits come from the existing Beyond Marks dashboard. `DASHBOARD_API_ORIGIN` defaults to `https://dashboard.beyondmarks.ai`; only HTTPS or an HTTP localhost development service is accepted. Every user-facing model call passes through that dashboard and its dedicated APIM routes. Do not copy the dashboard signing secret or APIM subscription key into Alter. See [the dashboard contract](DASHBOARD-INTEGRATION.md).

Copy `.env.example` to `.env.local`, then set `AZURE_CHAT_STORAGE` to your storage connection string, `AZURE_CHAT_CONTAINER` to an existing private container (default `alter-chats`), and `CHAT_SESSION_SECRET` to a stable random secret of at least 32 characters. Disable public container access. Never prefix credentials with `NEXT_PUBLIC_`.

Generate a secret locally with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Store the result only in your environment file or server secret store. Private storage ownership is derived from the dashboard account and this secret. Changing the secret changes those storage prefixes; keep it stable to retain access to saved content.

## Chat allowlist

Edit `lib/models.json` to match your successful Azure deployments. For example:

```json
[
  {
    "id": "gpt-4.1-mini",
    "label": "GPT-4.1 Mini",
    "deployment": "YOUR_DEPLOYMENT_NAME",
    "version": "YOUR_MODEL_VERSION",
    "endpoint": "https://YOUR_ACCOUNT.openai.azure.com",
    "keyEnv": "AZURE_FOUNDRY_KEY",
    "provider": "openai",
    "efforts": ["standard"]
  }
]
```

Set `AZURE_FOUNDRY_KEY` in `.env.local` to your resource key. Multiple entries can share a credential variable. The browser receives labels, not key values.

OpenAI deployments use Responses API. Azure-hosted Claude entries use `provider: "anthropic"` and the resource's Foundry endpoint supporting `/anthropic/v1/messages`. List only reasoning levels your deployment supports. The UI prefers GPT-6.1 Sol / Medium when present, otherwise the first model and a supported level. GPT-4.1 Mini generates titles when available; failures retain a fallback title.

Native web-search support depends on deployment access. Historical discovery/configuration scripts have original resource-name assumptions: review/change their targets before using them. `configure-foundry.py` replaces `.env.local`; preserve other settings first. Manual configuration is recommended for a different account.

## Image models and Google authentication

Azure entries in `lib/image-models.json` need your deployment, endpoint, and `keyEnv`. Keep a nonempty image allowlist and verify actual availability rather than treating the seven included choices as a deployment guarantee. The bundled tests describe the included allowlists; adapt their model expectations if you replace them.

Google entries use hosted Vertex AI publisher models. Set `GCP_IMAGE_PROJECT` to your enabled project and `GCP_GCLOUD_PATH` to a trusted absolute Windows `gcloud.cmd` path. Sign in on the server with `gcloud auth login`, select your project, and verify Vertex AI/model access and quota.

The server refreshes CLI access tokens and uses the configured project for billing. Tokens stay off the browser and disk exports. Dedicated GPU deployments are not required. The CLI launcher is Windows-specific; non-Windows hosting needs an appropriate server authentication implementation.

## Optional REA

Set `REA_CLI_PATH` to a trusted, separately installed REA `rea.mjs`, and optionally `REA_NODE_PATH` to a compatible Node runtime. If unavailable, the dossier reports the limitation and retains collected public source evidence.

Inspection does not sign into websites or execute their scripts. It bounds collection and validates DNS, redirects, reserved addresses, source paths, and archives. Evidence is untrusted reference material.

## Optional Codex handover

Enable only on a trusted localhost Windows installation:

```dotenv
CODEX_HANDOVER_ENABLED=true
CODEX_CLI_PATH=C:\YOUR_PATH\codex.cmd
CODEX_PROJECTS_ROOT=D:\YOUR_PROJECTS
CODEX_RUNTIME_HOME=D:\YOUR_CODEX_RUNTIME
```

Handover exports the chat and original files, then opens Codex with full filesystem/network access and approval prompts disabled. Exports remain after chat deletion, including explicitly handed-over temporary chats. Credentials pass through a minimal child environment and are not written into exports. Later chat messages require another handover.

## Operational boundaries

- Signed cookies isolate browser sessions, not named users. The same browser profile can access its saved content.
- Temporary files expire after 30 minutes or server restart. Regular files retain originals; model image input is resized.
- Five files per message, twenty per chat; max 20 MB each, images max 10 MB / 40 million pixels. Parser format limits apply.
- Queries reach provider search services. Instructions discourage private data in queries; this is not a technical redaction guarantee.
- Cancellation does not guarantee provider billing stops.
- Histories currently load without pagination. Interrupted uploads or aborted replies after image storage can leave unreferenced private files.

Public deployment needs account authentication, a suitable session policy, bounded usage, secure credentials, and storage cleanup. The app currently binds to localhost.
