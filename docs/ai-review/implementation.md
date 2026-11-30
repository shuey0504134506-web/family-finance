# Review implementation and verification

Reference inputs: [financial behavior, 30 sections](financial-spec.md) and [development, 18 sections](development-spec.md). These files are not bundled into prompts. “Prompt” below means a model instruction, not an enforced postcondition. “Existing” identifies reused application behavior. “Partial” identifies a requirement that still needs work or live validation.

| # | Requirement | Implementation and verification |
|---|---|---|
| 1 | Identity and priorities | Core instructions in `review-policy.js`. |
| 2 | Scope | Core, exact refusal instruction, and help/analysis modules. Scope classification for free-form questions is still model-based. |
| 3 | Available data | Existing `aiSummary.ts`, server projection, and core disclosure. Some datasets, including tithe calculation details, are not supplied. |
| 4 | Workflow before answering | Existing aggregators, exact router, and core checklist. General model answers are not independently reconciled. |
| 5 | Intent and follow-ups | Existing retrieval context plus local module selection; ambiguous language is delegated. |
| 6 | Dates | Exact local daily, explicit month/year and previous-month calculations; periods module for ranges. Hebrew holiday ranges are not computed. |
| 7 | Source hierarchy | Core precedence and exact selection of single aggregate rows. General source-conflict detection is model-based. |
| 8 | Coverage | Existing row counts and truncation metadata; core and local missing-data checks. Semantic recall cannot be certified. |
| 9 | Zero vs missing | Exact router requires a valid aggregate; local regression tests. |
| 10 | Search | Existing keyword retrieval across records, search module, and stable-ID deduplication. Full morphological and semantic indexing is pending. |
| 11 | Duplicates | `useAiSummaryData.ts` deduplicates scoped source records by ID before summarization; distinct IDs survive. |
| 12 | Exact calculations | Shared calculator and exact aggregates; currency/minor-unit checks. Unrecognized calculations still use the existing fallback/model. |
| 13 | Currency | Existing conversion and omission metadata; core and exact results. Tests cover omitted conversion disclosure. |
| 14 | Business transfers | Existing `periodTotals` and application settings; core/business module avoids double counting. |
| 15 | Comparisons | Periods module; existing aggregated totals. Comparable-period deterministic comparison is partial. |
| 16 | Budget | Budget-specific projection and instructions. Exact budget utilization across scopes still needs work. |
| 17 | Debt and recurring | Existing fields, local fallback, debt module. Automated amortization and recurring reconciliation are pending. |
| 18 | Tithes | Tithe module; no new structured tithe input or exact calculator. |
| 19 | Savings | Exact monthly goal/gap from existing settings; future projections remain model-based. |
| 20 | Analysis | Analysis/business modules with evidence limits; no new anomaly detector. |
| 21 | Forecasts | Forecast module; independent scenario engine pending. |
| 22 | Recommendations | Analysis/forecast modules. |
| 23 | External finance | Core distinguishes general knowledge and bans invented changing facts; no external fact-verification tool is added. |
| 24 | Answer format | Core and language, detail and title options; existing UI rendering retained. |
| 25 | Transaction detail | Search module and existing truncation metadata. Exhaustive semantic detail is not guaranteed. |
| 26 | Transparency | Core and exact route. No universal validation of every generated claim. |
| 27 | Privacy and injection | Existing verified admin and account checks, server-only credentials, prompt/data separation, no-persist process cache. LLM instruction defenses are not a security boundary. |
| 28 | Efficient context | Selected modules, scoped payload for explicit cases, existing bounded provider/413 fallback. Broad queries still use broader evidence. |
| 29 | Final checks | Exact local checks and model checklist; independent numeric/semantic verification of remote output is pending. |
| 30 | Accuracy first | Deterministic routes take priority for supported questions, conservative evidence rules elsewhere. |

## Development coverage

| # | Requirement | Status |
|---|---|---|
| 1 | Preserve existing behavior | Shared integration, same API and existing provider configuration; automated tests, no live account regression run. |
| 2 | Local finance engine | Existing arithmetic, new exact daily/monthly/yearly and savings routes, existing fallbacks. Full list of requested local intents is partial. |
| 3 | Smart routing | Exact, cached, remote and existing local fallback; mode selection uses no external classifier. |
| 4 | Exact calculations | Reuses app totals and minor-unit arithmetic; forecast, tithe and advanced comparisons remain partial. |
| 5 | Coverage | Existing per-source counts and new conservative exact gates. No universal coverage contract for all calculations. |
| 6 | Search | Existing retrieval with ID deduplication; semantic indexing and explicit confidence grading pending. |
| 7 | Prompt modules | Core plus locally selected modules; saved admin instructions retained. |
| 8 | Compact JSON | Narrow projections for selected explicit intents; broad intent retains more evidence. |
| 9 | Cache | Authenticated short-lived server memory, user and effective input hashed, successful complete remote responses only. An instance restart or scale-out is a cache miss. No persistent or cross-device offline remote-answer cache. |
| 10 | Provider caching | Fixed rules prefix and reported read token counters when available. No new paid cache resources or assumption of saved request quota. |
| 11 | Provider limits | Existing per-provider daily/monthly request quotas and bounded fallback; new cap on outgoing requests per review. Provider-live reset windows, RPM/TPM enforcement and model pricing are pending. |
| 12 | Admin | Reports server local/cache, attempts per model, reported token types, average reported attempt time, and existing quota status. Working toggles for server cache, provider attempt cap and output token cap. Client-only answers, provider costs, percent-of-quota controls and end-to-end savings are not measured. |
| 13 | No provider available | Existing local fallback before reservation when no provider is available, and after app-quota exhaustion; deterministic routes run before quota. |
| 14 | Privacy | Existing access checks, scoped payloads and short-lived cache. No finance text is added to telemetry. Persistent history behavior is unchanged. |
| 15 | Quality | Exact fixtures and model rules; quality comparison across providers remains unverified. |
| 16 | Tests | Existing suites plus tests for exact totals, omission, local routing, prompt isolation and scoped selection, cache expiration and user separation. No per-model live or signed installer verification. |
| 17 | Before/after | Offline prompt-only token sample below. No live quota, latency, cost or quality measurements. |
| 18 | Delivery | Source implementation for shared clients and Functions. Production rollout and signed client releases are separate and pending. |

## Offline measurement

Using `js-tiktoken` with `cl100k_base`, the former base prompt from commit `857947f` was 2,985 tokens. The supplied full specification was 24,439. On five sampled questions, the modular instruction strings alone measured 1,753, 1,548, 1,354, 1,669 and 1,195 tokens (mean 1,504, approximately 50% below the former **base prompt alone**). Questions covered Sabbath expenses, current budget utilization, loan payoff and saving, business purchase affordability, and emergency-fund education. Hebrew default, no custom admin text or title, no conversation history. No provider calls, transaction payload, completion or billing were included. The figures are tokenizer-specific; they do not establish production savings or answer-quality parity.

## Provider cache notes

- [Gemini](https://ai.google.dev/gemini-api/docs/caching): implicit behavior depends on model and minimum prefix. Explicit cache storage is not enabled.
- [Groq](https://console.groq.com/docs/prompt-caching): supported prompts can use provider caching. See [rate limits](https://console.groq.com/docs/rate-limits) for token vs request limits.
- [OpenRouter](https://openrouter.ai/blog/tutorials/prompt-caching-sticky-routing/): behavior depends on upstream model/provider; free routing does not guarantee a cache hit.
- [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/features/prompt-caching/): prefix and model eligibility apply. Neurons are not equivalent to tokens.
- Z.AI and alternate free models: report cache tokens if returned; live cache behavior, quota impact, resets and billing are unverified. No cache-specific request controls were enabled.
