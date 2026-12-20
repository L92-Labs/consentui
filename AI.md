# Optional AI guidance

ConsentUI works without AI. The hosted alpha calls only the L92 Labs AI Smart Router. Self-hosters select a single provider. There is no failover to a different provider. Use a dedicated inference credential and deploy it through a server secret store. Never put it in client configuration, build arguments, examples, logs or source control.

## Deployment

Apply [assistant.sql](server/assistant.sql) after agency19.sql on D1 before deploying. Keep this additive table on rollback. The local dashboard applies it on startup. The native PostgreSQL API installs the same usage table on initialization and supports the owner API with its existing single-workspace bearer. The optional standalone scanner requires a persistent writable SQLite file via AI_DB_PATH before it advertises AI. Mount a volume for Docker. For multiple replicas, use a central metered checker or keep scanner AI disabled. Separate files do not share quotas.

| AI_PROVIDER | Server secret | AI_MODEL |
| --- | --- | --- |
| l92 (default) | SMART_ROUTER_API_KEY | auto by default |
| openai | OPENAI_API_KEY | Required chat model ID |
| anthropic | ANTHROPIC_API_KEY | Required Messages model ID |
| openrouter | OPENROUTER_API_KEY | Required chat model ID |

On hosted alpha and beta, the Worker pins l92. The public scanner and dashboard never receive provider credentials. Operators remain responsible for provider processing terms. The L92 client uses bearer authentication, GET https://router-api.l92-labs.com/v1/models and POST /v1/chat/completions. Auto includes the hybrid pool. Explicit models omit the pool. Discovery lists project-authorized aliases and does not guarantee upstream capacity. On direct self-hosted providers the chooser lists only configured IDs present in discovery. OpenAI and OpenRouter use chat completions. Anthropic uses Messages.

Override the default per task with AI_MODEL_EXPLAIN, AI_MODEL_CLASSIFY, AI_MODEL_REMEDIATE, AI_MODEL_COMPARE, AI_MODEL_COPY, AI_MODEL_EXECUTIVE, AI_MODEL_DEVELOPER or AI_MODEL_CHECKER. The owner's explicit model selection takes priority. Use a model capable of producing JSON. Discovery has a 2.5 second timeout with one retry on transient errors. Inference runs once, with an 18 second timeout for workspaces and 6.5 seconds for the scanner. Invalid output or provider failure leaves the original report intact.

## Usage and privacy

- In Projects → Monitoring, personal workspace owners can request guidance on a saved project. GET /api/projects/{id}/assistant returns availability, model IDs and usage. POST accepts feature, model and locale, plus tracker only for classification. Supported locales are en, fr, de, es, zh-TW and ja.
- Explain, remediate, executive and developer use scenario counts, completion, categories and state from the current audit. Compare includes the preceding audit. Copy sends enabled purposes. Classify sends only a public registrable domain entered by the owner. Subdomains are removed. Never enter private or identifying labels.
- The Inspector accepts ai=true only by opt-in alongside ordinary scan authorization. It sends scenario counts and fixed control hints on the default runner. Regional scans send counts only. The model can select predefined tips and scenarios to recheck. It cannot click, change observations, publish copy or certify compliance. No raw HAR, screenshot, cookie, URL, receipt, visitor identifier or banner text is included in AI prompts.
- AI_DAILY_LIMIT defaults to 50 attempts per owner workspace per UTC day. AI_CHECK_DAILY_LIMIT defaults to 50 for the shared public checker, in addition to ordinary scan limits. Zero blocks inference. The production router project has its own 200-request daily cap across the service.
- Each attempted inference reserves one slot atomically. Failed and malformed replies count. The assistant_usage table stores daily totals, known microdollars, estimated call counts and unresolved counts, never prompts or outputs. Provider USD usage takes priority. For L92 aliases with missing prices, token counts and the snapshot in server/router-prices.mjs provide estimates. For self-hosted estimates, set AI_PRICES_JSON to a JSON object mapping exact model IDs to USD rates per million input and output tokens, for example `{"example-model":[1,3]}`. Estimates omit extras such as cache fees. Unpriced calls remain visible separately. Reconcile against provider invoices.
