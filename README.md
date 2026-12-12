# FirstFold

You built the product. Now find your customers.

Enter a website URL and FirstFold reads the site, works out what the product is, and identifies who it could be for. Every claim is labelled as stated on the site (with a verified quote), our reading, or not stated.

**Built so far:** the landing page, website and product analysis, customer segment hypotheses, and optional public prospect research. Market research, growth opportunities, the website transformation, reports and payments are not built yet.

## Run

```bash
npm install
cp .env.example .env.local   # then fill in keys (see below)
npm run dev                  # http://localhost:3000
```

| Script | |
| --- | --- |
| `npm test` | Vitest unit and component tests |
| `npm run typecheck` | Route type generation + `tsc` |
| `npm run lint` | ESLint |
| `npm run build` | Production build |

## Credentials

See `.env.example` for every variable.

| Variable | Needed for | Without it |
| --- | --- | --- |
| `FIRECRAWL_API_KEY` | Stage 1, reading the website | Stage 1 fails with "Analysis isn't configured yet". Nothing is simulated. |
| `GEMINI_API_KEY` | Stages 2 and 3, understanding the product and identifying customers | Same as above, at stage 2 |
| `GEMINI_MODEL` | Model choice | Defaults to `gemini-3.1-flash-lite` |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Persistent analyses | Dev uses an in-memory store and says so on screen. Production refuses to start analyses. |

### LLM provider

FirstFold calls the **Gemini API directly** through the official `@google/genai` SDK, so development can run on Google's free tier. Create a key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).

- **Free-tier limits.** There are per-minute and per-day request limits for each project, and daily limits reset at midnight Pacific. When the per-minute limit is hit, FirstFold waits the delay Google suggests (up to 8 seconds) and retries. When the daily quota runs out, the stage stops and the founder sees "We've used today's free analysis capacity". Their findings so far are saved and they can retry later. If a model has no quota on your tier, the error says to change `GEMINI_MODEL`.
- **Data use.** Google's terms allow free-tier prompts and responses to be used to improve its products. Prompts contain the founder's public website text. Switch to a paid Gemini key before handling anything sensitive.
- **OpenRouter is optional.** Set `LLM_PROVIDER=openrouter` plus `OPENROUTER_API_KEY` to use it. Exactly one provider is active. There is **no automatic fallback**, so a Gemini quota error never turns into paid OpenRouter usage.

Both providers share one core (`src/lib/server/llm/structured.ts`). It handles JSON Schema derived from Zod, Zod validation, bounded retries, timeouts, the request deadline and token accounting. Each adapter only makes the call and classifies errors. The SDK's built-in retries are turned off so the core's limits apply.

### Supabase setup

1. Create a project, then apply the migrations in `supabase/migrations/` in filename order (`supabase db push`, or paste each into the SQL editor):
   - `20261212000000_analysis_pipeline.sql`: tables, RLS lockdown, state-transition functions.
   - `20261213000000_website_assessment.sql`: adds the nullable `product_profiles.website_assessment` column. It's additive, and older analyses keep working. Until it's applied, existing analyses still render (without a website review), but saving new ones fails with a clear server log.
   - `20261214000000_research.sql`: adds wider page types, measured hero and coverage, and research runs plus a public-data cache. It is required for new analyses and prospect research. Apply it locally first; this implementation did not apply it to production.
2. Copy the project URL and a **secret key** (`sb_secret_…`) from *Project Settings → API Keys*.

The migration enables RLS on every table and creates **no policies**. It also revokes all table and function privileges from `anon` and `authenticated`, so the publishable key can read nothing. Only the server, using the secret key, can access data.

## How an analysis runs

```
POST /api/analyses               validate URL → rate limit → DNS/SSRF check → create (or reuse a recent one)
POST /api/analyses/:id/advance   claim next stage → run it → validate → persist → return snapshot
GET  /api/analyses/:id           current snapshot (owner only)
```

- **One stage per request.** The analysis page calls `advance` repeatedly, and each call runs a single stage within the route's 60s `maxDuration`. No work depends on a background promise surviving a serverless response. Refreshing the page resumes from the persisted state.
- **Atomic claims with leases.** Two tabs can't run the same stage. If a request dies mid-stage, another can re-claim it once the lease expires, and the stale request's result is discarded.
- **Real progress only.** A stage is marked complete only when its backend operation succeeds. Elapsed times come from server timestamps.
- **Bounded cost.** Each stage gets at most 3 attempts and each LLM call at most 2, with output-token caps. The default model runs on Gemini's free tier. Extraction covers the homepage plus at most 3 pages (pricing, features and about), with timeouts and content caps. Limits apply per session, per IP and globally per day.

### Results workspace

A finished analysis opens a workspace at `/analyse/[id]/website`, and `/analyse/[id]` forwards there once complete. Five pages share one layout:

| Route | Page | Status |
| --- | --- | --- |
| `/analyse/[id]/website` | Website Analysis: first impression, health check, fixes, strengths, messaging before and after | live |
| `/analyse/[id]/product` | Product Intelligence: positioning, opportunity, capabilities, model and pricing | live |
| `/analyse/[id]/customers` | Customer Discovery: optional prospect research, evidence, filters and CSV export | live after research migration |
| `/analyse/[id]/market` | Market Opportunities | not yet available |
| `/analyse/[id]/growth` | Growth Plan | not yet available |

Workspace pages read the persisted analysis with an owner-checked query. Visiting Customer Discovery never starts a new research run. Once the founder explicitly starts one, the page advances its saved steps and can resume an incomplete run after navigation. Sections live in `src/lib/workspace/sections.ts`.

Prospect research defaults to at most 6 searches, 8 candidate companies, 14 page reads and 10 results shown per run. Search and page reads use a seven-day public-data cache. These are ceilings, not a promise of that many useful prospects. Weak fits and competitors are discarded. Company identity and quotations are checked against retrieved pages; fit and outreach remain interpretations. A related workflow alone does not establish an unmet need or buying intent. No outreach is sent.

The website review is produced by the **same** Gemini call as the product profile (stage 2), so it costs no extra request. Analyses from before it existed (schema version 1) still open: the page shows what was captured and offers a fresh analysis.

### Trust and safety

- **SSRF:** Only public `http(s)` URLs on standard ports are accepted. Every resolved IP is checked against private, loopback, link-local, metadata, CGNAT and NAT64 ranges. The same check runs again at extraction time, and again on the final URL after redirects.
- **Ownership:** No account is needed. Each browser gets a 256-bit token in an `HttpOnly`, `SameSite=Lax` cookie, and only its SHA-256 hash is stored. Every read filters on analysis ID *and* owner hash, so a guessed ID returns "not found". POSTs also require the same origin.
- **Prompt injection:** Scraped text is fenced inside `<source>` elements. Fence-breaking tags are neutralised, and the system prompt treats page text as untrusted data. The model has no tools, and its output must pass Zod validation.
- **No fabrication:** Each "observed" claim needs a verbatim quote. The server checks that the quote really appears in the cited page. If it doesn't, the claim is downgraded to "our reading" and the quote is dropped. Citations to pages that don't exist are removed. Provider failures surface as errors and never as filler content.

## Where things live

- `src/app/` — landing page, `/analyse/[id]`, API routes
- `src/components/landing/` — landing sections
- `src/components/analysis/` — progress screen (stages, illustration) and shared evidence components
- `src/components/workspace/` — workspace shell, navigation and the five pages' views
- `src/lib/analysis/` — shared stage registry, state machine, error catalogue, API types
- `src/lib/intelligence/` — product-profile and customer-insight schemas; interfaces for future stages
- `src/lib/server/` — server-only services: env, SSRF checks, Firecrawl extraction, LLM (`llm/`: shared core plus Gemini and OpenRouter adapters), intelligence generation, stores (Supabase and in-memory), sessions, pipeline
- `supabase/migrations/` — schema, constraints, RLS lockdown and state-transition functions
- `src/test/fixtures.ts` — fictional fixtures used only by tests
- `src/lib/example-report.ts` — fictional example data used by the landing demo sections
