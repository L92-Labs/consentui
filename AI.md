# Optional AI guidance

ConsentUI works without AI. The hosted alpha calls only the L92 Labs AI Smart Router. Self-hosters can enable all four providers together. Each request goes to exactly one selected provider. There is no failover to a different provider. Use a dedicated inference credential and deploy it through a server secret store. Never put it in client configuration, build arguments, examples, logs or source control.

## Deployment

Apply [assistant.sql](server/assistant.sql) after agency19.sql on D1 before deploying. Keep this additive table on rollback. The local dashboard applies it on startup. The native PostgreSQL API installs the same usage table on initialization and supports the owner API with its existing single-workspace bearer. The optional standalone scanner requires a persistent writable SQLite file via AI_DB_PATH before it advertises AI. Mount a volume for Docker. For multiple replicas, use a central metered checker or keep scanner AI disabled. Separate files do not share quotas.

| AI_PROVIDER | Server secret | AI_MODEL |
| --- | --- | --- |
| l92 (default) | SMART_ROUTER_API_KEY | auto by default |
| openai | OPENAI_API_KEY | Required chat model ID |
| anthropic | ANTHROPIC_API_KEY | Required Messages model ID |
| openrouter | OPENROUTER_API_KEY | Required chat model ID |

## Enable multiple connections

Set AI_PROVIDER to the default. AI_PROVIDERS adds a comma-separated list of allowed connections. Credentials alone never enable an additional connection. For example, configure the following non-secret settings and inject the four secrets from the table separately.

```dotenv
AI_PROVIDER=l92
AI_PROVIDERS=l92,openai,anthropic,openrouter
AI_OPENAI_MODEL=<OpenAI chat model ID>
AI_ANTHROPIC_MODEL=<Anthropic Messages model ID>
AI_OPENROUTER_MODEL=<OpenRouter chat model ID>
```

Replace the placeholders with IDs available in each provider account. A connection may override its model per feature, for example AI_OPENROUTER_MODEL_COPY. AI_ANTHROPIC_PRICES_JSON and the equivalent provider-prefixed price settings isolate estimates for overlapping IDs. The unprefixed model and price settings apply only to the default provider.

In Monitoring, choose a provider and then a model. GET returns a separate catalog per available provider. POST accepts the provider ID alongside the model. The default is used only when the provider is omitted. If default discovery fails, the owner must explicitly select a working connection. The public Inspector always uses the operator default and never accepts a provider choice from the visitor. All connections share the workspace budget.

On hosted alpha and beta, the Worker pins l92. The public scanner and dashboard never receive provider credentials. Operators remain responsible for provider processing terms. The L92 client uses bearer authentication, GET https://router-api.l92-labs.com/v1/models and POST /v1/chat/completions. Auto includes the hybrid pool. Explicit models omit the pool. Discovery lists project-authorized aliases and does not guarantee upstream capacity. On direct self-hosted providers the chooser lists only configured IDs present in discovery. OpenAI and OpenRouter use chat completions. Anthropic uses Messages.

Override the default per task with AI_MODEL_EXPLAIN, AI_MODEL_CLASSIFY, AI_MODEL_REMEDIATE, AI_MODEL_COMPARE, AI_MODEL_COPY, AI_MODEL_EXECUTIVE, AI_MODEL_DEVELOPER or AI_MODEL_CHECKER. The owner's explicit model selection takes priority. Use a model capable of producing JSON. Discovery has a 2.5 second timeout with one retry on transient errors. Workspace inference runs once with an 18 second timeout. The Inspector allows 4 seconds per planning request, 35 seconds for analysis, 18 seconds for review and 12 seconds for an optional fallback. Analysis, review and fallback share a 50 second network deadline including model discovery. Invalid output or provider failure leaves the original evidence intact.

## Usage and privacy

- In Projects → Monitoring, personal workspace owners can request guidance on a saved project. GET /api/projects/{id}/assistant returns availability, model IDs and usage. POST accepts feature, model and locale, plus tracker only for classification. Supported locales are en, fr, de, es, zh-TW and ja.
- Explain, remediate, executive and developer use scenario counts, completion, categories, coverage and state from the current audit. When measured, these include Google, server, replay and dialog checks, visual change counts, new vendor counts and a rate anomaly flag. Compare includes the preceding audit. Copy sends enabled purposes. Classify sends only a public registrable domain entered by the owner. Subdomains are removed. Never enter private or identifying labels.
- The Inspector accepts ai=true only by opt-in alongside ordinary scan authorization. On the automatic runner the optional planner can recommend a recognized control intent using bounded categories for control type and position. Only the browser can select a matching button and verify the result. A model cannot supply selectors, code or destinations. Regional runners use fixed browser actions.
- After a scan, advisory prompts include scenario status, aggregate request and storage changes, purpose counts, a verified banner choice when available, counts of requests signaling storage permission and Google signal states. The automatic runner can include control categories. Output is limited to predefined tips and scenarios. No raw HAR, screenshot, cookie, URL, receipt, visitor identifier or banner text goes to the model. Guidance cannot certify compliance or change scoring.
- Hosted alpha uses automatic hybrid routing through L92 for planning, ranking and a separate review. The two calls may use the same model. Ranking and review share a single fallback slot. If ranking returns a truncated or invalid answer, an unavailable model or a retryable failure, configuring AI_L92_MODEL_CHECKER_FALLBACK=auto for an explicitly selected ranking model allows a second ranking attempt within the same 50-second deadline. A successful second attempt leaves no fallback slot for the independent review. The L92 hybrid pool can choose an eligible model for the risk level of each scan. Catalog availability alone does not guarantee a request is eligible for a particular model.
- A deep scan can spend up to five public quota slots, one each for control planning, repeat selection, guidance, independent review and one optional fallback for ranking or review. Repeat selection adds eligible scenarios after the deterministic plan. Rejected model output leaves deterministic checks intact. AI_MODEL_PLANNER defaults to the checker model. The static Fold Press demo consumes neither quota nor inference.
- AI_DAILY_LIMIT defaults to 50 attempts per owner workspace per UTC day. AI_CHECK_DAILY_LIMIT defaults to 50 for the shared public checker, in addition to ordinary scan limits. Zero blocks inference. The production router project has its own 200-request daily cap across the service.
- Each attempted inference reserves one slot atomically. Failed and malformed replies count. The assistant_usage table stores daily totals, known microdollars, estimated call counts and unresolved counts, never prompts or outputs. Provider USD usage takes priority. For L92 aliases with missing prices, token counts and the snapshot in server/router-prices.mjs provide estimates. For self-hosted estimates, set AI_PRICES_JSON to a JSON object mapping exact model IDs to USD rates per million input and output tokens, for example `{"example-model":[1,3]}`. Estimates omit extras such as cache fees. Unpriced calls remain visible separately. Reconcile against provider invoices.

### Optional second review

Set `AI_CHECK_REVIEW=true` to review evidence-backed manual checks. The analyst receives a shortlist derived from observed, unique scenarios with complete evidence. The reviewer receives selected candidates in observation order, relevant counts and server-defined alternatives. The analyst's order and tips are withheld. The reviewer can only keep or remove candidates. A disputed result lists removed checks under `challenges`. Their alternatives are hypotheses for manual testing. An unavailable review preserves the original guidance. No AI output changes evidence, scores, saved settings or publishing.

`AI_MODEL_REVIEWER` defaults to the checker model. Set `AI_MODEL_REVIEWER_FALLBACK` to allow one further attempt with a different model selection on the same provider. For example, configure `AI_L92_MODEL_REVIEWER=gpt-6-luna` and `AI_L92_MODEL_REVIEWER_FALLBACK=auto` when the router permits this alias. Auto may resolve to the same underlying model. A missing model, transient service failure, timeout, malformed reply or token limit may trigger fallback when time remains. Rate limits, authorization errors and exhausted quota stop the review. Each attempted inference is metered independently, including replies discarded after validation. Catalog lookups consume no inference quota.

`reason` describes unavailable analysis. `reviewReason` describes an unavailable review. When the fallback path is selected, `reviewFallback` is true and `reviewFallbackReason` records the first failure, even if the fallback succeeds. Codes are limited to `timeout`, `quota`, `provider`, `rate-limit`, `model`, `invalid-output`, `truncated` and `metering`. No provider error details or generated prose are included.

## Optional checker feedback

Create a dedicated `consentui-checks` workload on the L92 project first.
Allow the hybrid pool, enable verified outcomes and keep automatic model
changes off while assessing coverage. An unknown workload can break ranking.
Set `SMART_ROUTER_FEEDBACK_KEY` to a separate server secret with the feedback
role for that project. Enable `AI_CHECK_FEEDBACK=true` only after setup.
Disable the flag before removing the workload.

Only automatic checker ranking uses this workload. The checker asks for
evidence-backed actions and verifies each selected scenario against its
local eligibility rules. A nonempty selection of reliable observations passes
when every selection has supporting evidence. Any unsupported selection in
that set fails. Missing, ambiguous or truncated observations, empty selections
and incomplete or invalid replies abstain. This measures evidence support.
Legal correctness, usefulness, human acceptance and reviewer agreement remain
unlabeled.

The server sends only the original router request ID and the versioned
boolean check to the outcomes endpoint. A 403 can trigger one retry while
the router records activity. Reporting can add up to about 1.35 seconds
within the checker deadline. Failures do not repeat inference or discard advice.
