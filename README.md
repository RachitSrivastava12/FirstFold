# FirstFold

FirstFold helps technical founders understand their product, find possible customers and act on evidence-backed growth opportunities. Enter a URL to see initial website and product findings; deeper opportunity research is an explicit action. The saved SendURL example at `/example` uses manually reviewed research and makes no provider calls.

## Local setup

```bash
npm install
cp .env.example .env.local
npm run dev
```

Set the provider and Supabase values in `.env.local`. Never put server keys in `NEXT_PUBLIC_` variables. Without Supabase, local development uses in-memory state; checkout and account recovery require persistent storage. No provider result is fabricated when a key is missing.

## Product and usage

- **Public:** the website review of any URL and the saved example. Everything else (research, market intelligence, tracker, payments) requires signing in with Google or a six-digit email code. Work done before signing in is claimed by the account atomically and once (`claim_owner`), so nothing is lost or duplicated.
- **Explorer (free):** one workspace (a registrable domain such as `acme.com`) with one included research run. It shows three qualified prospects with evidence, profile links and an editable draft, basic market intelligence, and three tracker saves.
- **Founder Pass:** $19 once. Five workspaces, each with one included run, plus ten pooled refreshes (at most one per workspace per 24 hours). Every result, the full market intelligence, unlimited tracker saves and drafts, and CSV export. Workspace, run and refresh limits are enforced atomically in Postgres (`create_workspace`, `start_research_run`); a terminal failed run returns its run or refresh. There is no subscription.
- **Named prospects:** the customers track looks for real people and organisations, verified on the page that names them. For prosumer and consumer products it looks for individuals' own posts (blogs, newsletters, Hacker News comments); for business products it looks for companies whose own pages, or job listings, show the workflow, plus the people their own site names. Each prospect carries a basis: *active demand* (they asked, in their own words) or *inferred fit* (they do the workflow, no request). Profile links are only ones the prospect publishes (their own site, their platform page, or their Hacker News "about"); nothing is guessed or looked up from private sources, and no email address is ever inferred. Reddit, Product Hunt, LinkedIn and X pages are not collected.
- Research only starts from an explicit button. GET routes only read persisted state. After the start, the server drives the leased steps itself inside `after()` for up to ~52 s per invocation, then hands over to `/api/research/worker` with an HMAC-signed, two-minute token, so a run continues after the tab closes. Every step is persisted; if a handover is lost (for example a platform kill), the next workspace visit or the in-app pulse resumes a run idle for 45 s. There is no queue or cron: an abandoned run whose chain broke waits for the next visit.
- The founder can correct the inferred buyer model (businesses, developers, prosumers, consumers, marketplace) before starting. Discovery tracks and sources follow that model.
- Results classify workflow relevance separately from buying intent. Source links and limitations are kept with each opportunity. Outreach is editable and never sent automatically.
- Accounts can be deleted from `/account` (`delete_account_data` then Supabase `auth.admin.deleteUser`): workspaces, analyses, research and saves are removed; payment records are kept, without name or email, for accounting and fraud checks. `/privacy` and `/terms` are public.

The workspace has Overview, Opportunities (Named prospects, Active demand, Communities, Distribution partners), Market Intelligence, Website Review and Tracker. Older saved analyses remain accessible; `/market` and `/growth` redirect to the new pages. Older customer and product routes are retained for saved links but are absent from primary navigation.

## Required configuration

See `.env.example` for optional limits and model controls.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Persistent analyses, research, credits, purchases and tracker. Required in production. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase Auth (Google OAuth and email codes). Use the publishable/anon key; database RLS denies direct data access. |
| `NEXT_PUBLIC_CONTACT_EMAIL` | Contact address shown on `/privacy`, `/terms` and the footer. |
| `FIRECRAWL_API_KEY` | Website extraction and web research. |
| `GEMINI_API_KEY` | Product understanding and opportunity research with the default LLM provider. `LLM_PROVIDER=openrouter` and `OPENROUTER_API_KEY` are the supported alternative. |
| `EXA_API_KEY` | Optional prospect discovery (URLs only; FirstFold reads each page itself). Also set `OPP_MAX_EXA_SEARCHES` above zero. Its searches share the combined Firecrawl/Exa ceiling. Confirm intended use against Exa's terms before production. |
| `DODO_PAYMENTS_API_KEY` | Dodo Payments API key for the configured mode. Server-only. |
| `DODO_PAYMENTS_WEBHOOK_KEY` | Signing secret (`whsec_…`) of the `/api/payments/webhook` endpoint. |
| `DODO_PAYMENTS_PRODUCT_ID` | The one-time $19 Founder Pass product (`pdt_…`). |
| `DODO_PAYMENTS_ENVIRONMENT` | `test_mode` (default) or `live_mode`. A key from the other mode is refused. |
| `NEXT_PUBLIC_SITE_URL` | Canonical deployed site URL for metadata, checkout redirects and (in production) research worker handovers. |
| `RESEARCH_WORKER_SECRET` | Optional. Signs worker handover tokens; otherwise derived from `SUPABASE_SECRET_KEY`. Must be identical across instances. |
| `RESEARCH_WORKER_ORIGIN` | Optional. Origin the server calls for handovers, when it differs from `NEXT_PUBLIC_SITE_URL` (for example, to bypass deployment protection). |

Payments use Dodo Payments hosted checkout. The server creates each checkout for the configured product and records the session against its owner before redirecting. A signed webhook (Standard Webhooks, verified by the official SDK) or the founder's return only names a payment: the server fetches that payment from Dodo and grants the Founder Pass only if it succeeded, is exactly one Founder Pass at 1,900 USD cents before tax, and came from a checkout this server created for that owner in the same mode. The grant and the five credits are one atomic, idempotent database call, so duplicate webhooks and return visits never add credits twice. The return URL's parameters are never trusted on their own. Sign-in uses Supabase Auth: Google OAuth (PKCE, `/auth/google` → `/auth/callback`) and email OTP (`/api/auth/email`, `/api/auth/verify`). The email template must send `{{ .Token }}`; test delivery before launch.

## Database migrations

Apply these additive migrations in filename order **to a local or staging database first**, then to production only after review:

1. `20261212000000_analysis_pipeline.sql` — analyses and owner-scoped state.
2. `20261213000000_website_assessment.sql` — website findings.
3. `20261214000000_research.sql` — saved research and cache.
4. `20261215000000_opportunity_research.sql` — three-track opportunity results and leases.
5. `20261216000000_research_spend_ledger.sql` — per-run provider reservations.
6. `20261217000000_product_completion.sql` — combined budget, purchases, credits, tracker and account sessions.
7. `20261218000000_explorer_tracker.sql` — Explorer tracker cap and statuses. **Already applied manually to the FirstFold project; do not reapply.**
8. `20261219000000_tracker_cap_active_only.sql` — counts only non-dismissed rows toward the Explorer cap. **Applied manually; do not reapply.**
9. `20261220000000_dodo_payments.sql` — Dodo checkout records, payments and the atomic grant function. Additive; the Stripe-era `founder_purchases` table is kept as history.
10. `20261221000000_accounts_workspaces.sql` — accounts linked to Supabase users, atomic claiming of anonymous work, workspaces, included runs, pooled refreshes, the Founder Pass grant with ten refreshes, and account deletion. Additive; converts unused legacy credits into refreshes. **Apply it before deploying this code**: the new routes call its functions.

`scripts/test-migrations.sh` applies every migration twice to a disposable local Postgres and runs `supabase/tests/*.test.sql` plus the concurrency races in `supabase/tests/concurrency.sh`. Run it before applying anything to production.

If earlier files were applied through the SQL Editor, first inspect the actual tables, columns and constraints. SQL Editor changes are absent from CLI migration history; running `supabase db push` against that project can try to replay already-applied files. For the currently connected FirstFold project, object inspection on 12 December 2026 found 12–14 present and 15–17 pending. Apply only the pending files, in order, after staging verification and review. Reconcile migration history separately before using `db push`. These migrations enable RLS and revoke `anon`/`authenticated` table access; the server uses the secret key and applies owner checks. Do not expose that key to the browser.

## Dodo Payments test setup

1. In the Dodo dashboard, keep **Test mode** on (sidebar switch). Products, keys and webhooks belong to one mode.
2. **Products** → create a product: name "FirstFold Founder Pass", **Pricing type: One Time**, fixed price **19.00 USD**, and the tax category that fits a digital SaaS product. Tax-inclusive or tax-exclusive both work: the server reads the product's price from Dodo and checks each payment the way that price charges it. Keep **pay what you want**, **purchasing power parity**, discounts and adaptive pricing off: any of them changes the amount, and the server would then refuse to grant. Save, open **View details** and copy the `pdt_…` ID into `DODO_PAYMENTS_PRODUCT_ID`.
3. **Developer → API Keys → Add API key**; copy it once into `DODO_PAYMENTS_API_KEY` and set `DODO_PAYMENTS_ENVIRONMENT=test_mode`.
4. **Developer → Webhooks → Add endpoint**: URL `https://YOUR_DOMAIN/api/payments/webhook`, events `payment.succeeded`, `payment.failed`, `payment.cancelled`. Copy the signing secret from the endpoint's **Overview** into `DODO_PAYMENTS_WEBHOOK_KEY`.
5. Apply migration `20261220000000_dodo_payments.sql`, redeploy, then from an owned analysis click an upgrade button. Pay with test card `4242 4242 4242 4242`, expiry `06/32`, CVC `123`. The overview page confirms the pass; check `founder_payments` has one row and the entitlement shows ten refreshes. Replay the event from the dashboard: nothing changes. A declined test card (`4000 0000 0000 0002`) grants nothing.

No payment keys are included in the repository. Without them, checkout returns a configuration error; it never simulates payment. Live mode needs `live_mode` keys, product and webhook created in live mode, and a reviewed release.

**Going live (do once, in this order):** (1) set the live `DODO_PAYMENTS_*` values in Vercel; (2) in the Supabase SQL Editor run `select public.revoke_test_mode_grants();`, which withdraws every test-mode Founder Pass and what it granted (owners with a live or Stripe-era purchase keep the pass); (3) redeploy. A live deployment already refuses test-mode checkouts; this step removes what test purchases granted before the switch.

## Verification

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run eval:research
```

`eval:research` uses offline synthetic fixtures and a frozen independent holdout. The six manually reviewed SendURL companies are development regression cases, not independent evaluation. Live evaluation requires an explicit opt-in and spends provider credits; do not run it as part of routine tests.

## Deployment checklist and limits

1. Apply migrations locally or in staging and verify RLS, purchase idempotency and credit races with a real Postgres instance.
2. Set production Supabase, provider and Dodo Payments **test-mode** variables; configure Supabase Auth (Google provider, email OTP template, Site URL and redirect URLs `https://YOUR_DOMAIN/auth/callback` and `http://localhost:3000/auth/callback`) and the Dodo webhook.
3. Run lint, typecheck, tests, offline evaluation and production build. Browser-check desktop and mobile, including loading, empty, partial, failure, cancellation and payment confirmation states.
4. Deploy to an HTTPS host with serverless route duration of at least 60 seconds. Set `NEXT_PUBLIC_SITE_URL` to its public origin. Complete a Dodo test-mode purchase and confirm persisted entitlement before enabling real users.

Research continues server-side through worker handovers; with no queue or cron, a broken chain resumes on the next visit. Provider costs are estimated and reserved before requests, with conservative per-run ceilings, but actual vendor invoices can differ. The free preview and sign-in endpoints have rate limits; public launch still requires abuse monitoring. Real checkout, email delivery and SQL migrations cannot be confirmed without configured external services and a test database.
