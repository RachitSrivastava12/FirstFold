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

- **Free:** initial website and product findings, saved example, and one limited real opportunity preview per owner. The preview shows at most two opportunities and hides contact routes and drafts.
- **Founder Pass:** $19 once. Unlocks full opportunity research, five additional research credits, full available details, market intelligence, tracker and CSV export. One credit starts one new full research run for an analysis. Resuming that run uses no additional credit. A terminal failed run refunds its credit. There is no unlimited tier or subscription.
- Research only starts from an explicit button. GET routes and workspace navigation only read persisted state. Each advancement runs in a request; research pauses when the browser leaves and resumes when the founder returns. This is not a background worker.
- Results classify workflow relevance separately from buying intent. A relevant company has not necessarily shown interest in purchasing. Source links and limitations are kept with each opportunity. Outreach is editable and never sent automatically.

The workspace has Overview, Opportunities (Potential customers, Active demand, Distribution), Market Intelligence, Website Review and Tracker. Older saved analyses remain accessible; `/market` and `/growth` redirect to the new pages. Older customer and product routes are retained for saved links but are absent from primary navigation.

## Required configuration

See `.env.example` for optional limits and model controls.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Persistent analyses, research, credits, purchases and tracker. Required in production. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase email-code account recovery. Use the publishable/anon key; database RLS denies direct data access. |
| `FIRECRAWL_API_KEY` | Website extraction and web research. |
| `GEMINI_API_KEY` | Product understanding and opportunity research with the default LLM provider. `LLM_PROVIDER=openrouter` and `OPENROUTER_API_KEY` are the supported alternative. |
| `EXA_API_KEY` | Optional company discovery. Also set `OPP_MAX_EXA_SEARCHES` above zero. Its searches share the combined Firecrawl/Exa ceiling. Confirm intended use against Exa's terms before production. |
| `STRIPE_SECRET_KEY` | Stripe **test** secret key (`sk_test_…`). Live keys are rejected. |
| `STRIPE_WEBHOOK_SECRET` | Signing secret (`whsec_…`) for the deployed `/api/stripe/webhook` endpoint. |
| `NEXT_PUBLIC_SITE_URL` | Canonical deployed site URL for metadata and provider headers. |

Checkout price is set on the server at 1,900 USD cents. A signed, paid Stripe webhook grants five credits atomically and idempotently. The success redirect waits for webhook confirmation and is not proof of payment. Account recovery uses Supabase email OTP and a hashed server-side device session. Set up an email template that actually sends a code, and test delivery before launch.

## Database migrations

Apply these additive migrations in filename order **to a local or staging database first**, then to production only after review:

1. `20261212000000_analysis_pipeline.sql` — analyses and owner-scoped state.
2. `20261213000000_website_assessment.sql` — website findings.
3. `20261214000000_research.sql` — saved research and cache.
4. `20261215000000_opportunity_research.sql` — three-track opportunity results and leases.
5. `20261216000000_research_spend_ledger.sql` — per-run provider reservations.
6. `20261217000000_product_completion.sql` — combined budget, purchases, credits, tracker and account sessions.

If earlier files were applied through the SQL Editor, first inspect the actual tables, columns and constraints. SQL Editor changes are absent from CLI migration history; running `supabase db push` against that project can try to replay already-applied files. For the currently connected FirstFold project, object inspection on 12 December 2026 found 12–14 present and 15–17 pending. Apply only the pending files, in order, after staging verification and review. Reconcile migration history separately before using `db push`. These migrations enable RLS and revoke `anon`/`authenticated` table access; the server uses the secret key and applies owner checks. Do not expose that key to the browser.

## Stripe test setup

1. Create or use a Stripe **test-mode** account. Set `STRIPE_SECRET_KEY=sk_test_…`. The app currently sends a server-controlled inline price of USD 19.00 in each Checkout Session. A Dashboard Price ID is not read by this integration; there is no `STRIPE_PRICE_ID` variable.
2. Add a test webhook endpoint at `https://YOUR_DOMAIN/api/stripe/webhook` for `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Set its `whsec_…` value as `STRIPE_WEBHOOK_SECRET`.
3. Apply the product migration and deploy the app with HTTPS. From an owned analysis, start checkout and use a Stripe test card. Confirm the paid webhook grants the pass and five credits once, even if the event is replayed.
4. Set `NEXT_PUBLIC_SITE_URL` to the HTTPS deployment origin. Verify a fresh research run consumes one credit, resuming consumes zero, and a terminal failure returns the credit. Do not switch to live Stripe keys without implementing and reviewing a live-payment release.

No Stripe keys are included in the repository. Without credentials, checkout returns a configuration error; it does not simulate payment.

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
2. Set production Supabase, provider and Stripe **test** variables; configure Supabase Auth email OTP and the Stripe webhook.
3. Run lint, typecheck, tests, offline evaluation and production build. Browser-check desktop and mobile, including loading, empty, partial, failure, cancellation and payment confirmation states.
4. Deploy to an HTTPS host with serverless route duration of at least 60 seconds. Set `NEXT_PUBLIC_SITE_URL` to its public origin. Send a Stripe test event and confirm persisted entitlement before enabling real users.

The app has no durable background research worker. A browser must remain open for progression; a saved run can be resumed. Provider costs are estimated and reserved before requests, with conservative per-run ceilings, but actual vendor invoices can differ. The free preview and account-code endpoints have rate limits; public launch still requires abuse monitoring. Real checkout, email delivery and SQL migrations cannot be confirmed without configured external services and a test database.
