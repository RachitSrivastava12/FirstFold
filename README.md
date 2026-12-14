# FirstFold

**You built the product. Now find your customers.**

FirstFold is an AI-powered customer discovery and market intelligence workspace for founders, indie hackers and early-stage startups.

Turn a product website into an actionable customer acquisition plan, backed by real companies, public evidence, competitor research and practical recommendations.

[Try FirstFold](https://firstfold-zeta.vercel.app)

Built for the **8x Play Engineer assignment**.

---

## The idea

AI has dramatically reduced the barrier to building software. A solo founder can now ship a functional SaaS product in days rather than months.

But building a product and building a business are two different things.

Founders still struggle with fundamental questions:

- Who should my first customers be?
- Where can I find them?
- Why would they buy my product?
- What alternatives are they already using?
- Is my website communicating the right message?
- What should I do next?

Answering these questions often involves hours of manual research across search engines, company websites, developer communities and competitor pricing pages.

FirstFold brings that workflow into a single product.

The goal is not to generate another generic AI business report. It is to help founders move from a shipped product to their first paying customers.

## Who it is for

- Indie hackers launching their first SaaS.
- Technical founders who are comfortable building but unfamiliar with distribution.
- Early-stage startups validating new customer segments.
- Small teams exploring new markets without a dedicated research team.

## Why now?

AI-assisted development is making product creation increasingly accessible.

As the cost of building decreases, customer acquisition, positioning and distribution become increasingly important differentiators.

FirstFold is built around that shift.

**The next bottleneck is not necessarily building software. It is finding people willing to pay for it.**

---

## The user journey

FirstFold is designed around progressive value delivery rather than a lengthy onboarding process.

### 1. Paste a website

No questionnaire, account creation or credit card is required to begin.

The founder enters their product URL, and FirstFold analyses the website to understand its offering, positioning, capabilities and likely customers.

### 2. Receive immediate value

Before signing up, users receive an initial product overview and website review, including:

- Product understanding.
- Potential customer segments.
- Website messaging and positioning.
- Prioritised recommendations.
- Existing strengths worth preserving.
- Suggested changes to validate with real visitors.

The initial experience is designed to deliver useful insights within the first minute, although actual processing time depends on website accessibility and external providers.

### 3. Discover customers

Users sign in to unlock deeper customer and market research.

FirstFold searches public sources for relevant companies, people, customer problems and distribution opportunities.

Findings are progressively surfaced as research runs, rather than making users wait for the entire report.

### 4. Evaluate the evidence

Each opportunity is assessed using three separate dimensions:

- **Product fit:** Does the prospect have a relevant workflow or use case?
- **Buying intent:** Is there evidence that they are actively looking for a solution?
- **Evidence confidence:** How strongly do the available sources support the finding?

A relevant company is not automatically treated as an active buyer.

### 5. Take action

Users can review source evidence, save opportunities, prepare outreach drafts, export research and track their progress.

The experience is designed to turn research into decisions, not simply accumulate information.

---

## Product capabilities

| Capability | Purpose |
|---|---|
| Website Review | Understand positioning, messaging, conversion friction and improvements worth testing. |
| Customer Discovery | Identify potential customers and relevant public evidence. |
| Market Intelligence | Understand competitors, published pricing, market pain and potential differentiation. |
| Opportunity Tracker | Save and organise prospects throughout the acquisition process. |
| Targeted Research | Investigate specific customer segments, industries, geographic markets or market problems. |
| Ask FirstFold | Explore questions through the contextual assistant. |
| Multiple Workspaces | Manage research for different products independently. |
| CSV Export | Bring research into existing sales and customer acquisition workflows. |

---

## Monetisation

FirstFold uses a freemium model with a contextual upgrade path.

Users experience the product's value before being asked to pay.

### Explorer — Free

- Website analysis and review.
- One product workspace.
- One included customer research run.
- Access to three qualified opportunities, when available.
- Basic market intelligence.
- Save up to three active opportunities.

### Founder Pass — $19 one-time

- Up to five product workspaces.
- One included research run per workspace.
- Ten additional research credits.
- Access to all available qualified opportunities.
- Full market intelligence.
- Expanded opportunity tracking.
- Outreach drafts and CSV export.
- Targeted follow-up research.

One research credit represents one additional research run. Viewing existing results, navigating the workspace or refreshing the browser does not consume credits.

### Where the paywall sits

The paywall appears when users encounter additional research findings or premium capabilities.

Rather than asking users to purchase access to an unknown outcome, FirstFold lets them evaluate the quality of the initial research first.

### Why users would pay

A founder does not need hundreds of generic leads. They need a small number of relevant opportunities that are worth pursuing.

If FirstFold saves several hours of research or helps a founder discover a valuable customer, the $19 purchase can justify itself.

The initial pricing is a hypothesis designed to validate willingness to pay. Longer-term pricing would be informed by retention, research costs and actual customer outcomes.

### Payment implementation

Checkout is integrated through Dodo Payments.

The implementation includes:

- Hosted checkout.
- Signed webhook verification.
- Server-side entitlement management.
- Idempotent payment processing.
- Research credit accounting.
- Refund and dispute reconciliation.
- Separation of test and live payment environments.

**The assignment deployment uses test-mode payments. No real payment is required to evaluate the checkout experience.**

---

## Architecture

FirstFold uses a full-stack TypeScript architecture with a server-driven research pipeline, persistent workspaces and database-backed entitlements.

```mermaid
flowchart TD
    U["Founder / User"] --> UI["Next.js + React Interface"]

    UI --> API["Server-side API Layer"]
    UI --> AUTH["Supabase Authentication"]

    AUTH --> API

    API --> WA["Website Analysis"]
    API --> RO["Research Orchestrator"]
    API --> WS["Workspace and Tracker Services"]
    API --> PAY["Payment and Entitlement Services"]

    WA --> FC["Firecrawl"]
    WA --> AI["Gemini"]

    RO --> EXA["Exa Search"]
    RO --> PUB["Public Web, GitHub and HN"]
    RO --> FC
    RO --> AI

    RO --> Q["Evidence Assessment and Qualification"]
    Q --> DB[("Supabase PostgreSQL")]

    WA --> DB
    WS --> DB
    PAY --> DB

    DB --> API

    PAY --> DODO["Dodo Payments Checkout"]
    DODO --> WH["Verified Payment Webhooks"]
    WH --> PAY

    API --> UI
```

### Technology stack

| Layer | Technology |
|---|---|
| Frontend | Next.js, React, TypeScript |
| Styling | Tailwind CSS |
| Backend | Next.js server-side APIs |
| Database | PostgreSQL via Supabase |
| Authentication | Supabase Auth, Google OAuth, email OTP |
| AI reasoning | Google Gemini |
| Website extraction | Firecrawl |
| Search and discovery | Exa and public-source research |
| Payments | Dodo Payments |
| Deployment | Vercel |
| Testing | Vitest, offline evaluations, SQL and concurrency tests |

---

## Research pipeline

The research system is designed as a multi-stage pipeline rather than a single prompt that generates an entire report.

```mermaid
flowchart TD
    A["Product URL"] --> B["Website discovery and extraction"]
    B --> C["Product understanding"]
    C --> D["Customer segments and research strategy"]

    D --> E["Customer discovery"]
    D --> F["Competitor discovery"]
    D --> G["Market pain discovery"]

    E --> H["Source retrieval"]
    F --> H
    G --> H

    H --> I["Evidence extraction"]
    I --> J["Qualification and deduplication"]

    J --> K["Fit, intent and confidence assessment"]
    K --> L["Persist verified findings"]
    L --> M{"Coverage sufficient?"}

    M -->|No, budget available| N["Targeted second research pass"]
    N --> H

    M -->|Yes or budget reached| O["Finalise available findings"]
    O --> P["Actionable recommendations"]
    P --> R["Workspace, tracker and export"]
```

### Product understanding

The website is analysed to establish:

- Core product capabilities.
- The problem being solved.
- Likely buyer segments.
- Observable customer workflows.
- Product positioning and differentiation.

This context guides subsequent research rather than relying on generic industry keywords.

### Adaptive discovery

Research queries are generated around the product's actual use cases.

When the initial research produces insufficient coverage, the system can perform a targeted second pass within its configured research budget.

### Evidence-based qualification

Candidates are assessed against retrieved source content.

The pipeline distinguishes between:

- Potential customers.
- Identifiable decision-makers.
- Active demand signals.
- Market pain.
- Competitors.
- Communities and distribution channels.

These categories are deliberately separated to avoid presenting every relevant search result as a sales lead.

### Progressive results

Verified findings are persisted and surfaced during research.

This reduces perceived latency and allows users to begin evaluating results before the entire research process finishes.

### Cost and reliability controls

External research introduces variable latency and cost.

The implementation incorporates:

- Bounded provider concurrency.
- Research budgets and spending reservations.
- Request timeouts and retries.
- Source deduplication.
- Persistent research state.
- Controlled research frequency.
- Server-side credit enforcement.

These controls help keep research costs predictable and protect the product's monetisation model.

---

## Key product and engineering decisions

### Value before registration

Website analysis is available before authentication.

Requiring an account before demonstrating any value creates unnecessary friction, particularly for founders evaluating a new product.

### Evidence over volume

Returning fewer relevant prospects is preferable to returning a large list of poorly qualified leads.

FirstFold separates inferred product fit from demonstrated buying intent and provides supporting sources.

### AI for reasoning, deterministic code for business rules

AI is useful for understanding products, interpreting evidence and generating research strategies.

However, authentication, payments, workspace ownership, entitlements and credit accounting should not depend on model decisions.

These responsibilities are enforced through application logic and database operations.

### Progressive disclosure

The overview presents the most important next action first.

Detailed research, source evidence and supporting explanations remain available when users need them.

### Research credits instead of unlimited generation

Research involves paid external providers.

A bounded credit model creates a clear relationship between customer value, usage and operational cost while allowing unlimited access to existing results.

### Research is not certainty

A recommendation is a hypothesis to validate, not a guaranteed business outcome.

Missing evidence, incomplete coverage and unavailable competitor pricing should be communicated rather than fabricated.

---

## Security and data integrity

The application includes:

- Server-side authentication and workspace ownership checks.
- Database-backed access controls.
- Protected provider credentials.
- Atomic workspace and credit accounting operations.
- Idempotent payment processing.
- Webhook signature verification.
- Server-side premium feature enforcement.
- Protection against duplicate research submissions.
- Controlled research budgets and usage limits.

Security-sensitive operations are kept outside the client and AI reasoning layers.

---

## Getting the first 100 paying customers

I would use FirstFold itself as part of its initial customer acquisition strategy.

The initial target is technical founders who have recently launched a product but have not established a repeatable distribution channel.

### Phase 1 — Founder-led acquisition

**Target: 20 paying customers**

Find recently launched SaaS products through founder communities, launch platforms and public founder posts.

Personally review their products using FirstFold and share a genuinely useful finding.

The objective is to start conversations, understand their acquisition problems and convert early users into paying customers.

### Phase 2 — Build in public

**Target: 30 additional paying customers**

Publish practical product and customer acquisition breakdowns on X, LinkedIn and relevant founder communities.

Examples:

- How a newly launched SaaS could find its first customers.
- Which customer segments an early-stage developer tool should investigate.
- How competitor positioning reveals underserved workflows.

Each breakdown demonstrates FirstFold's value through a real use case rather than generic promotional content.

### Phase 3 — Partnerships and referrals

**Target: 25 additional paying customers**

Partner with indie hacker communities, startup newsletters, developer communities and founder-focused creators.

Introduce a referral mechanism after validating the core product experience.

### Phase 4 — Organic discovery

**Target: 25 additional paying customers**

Create useful, search-oriented content around customer discovery, SaaS positioning, competitor research and go-to-market planning.

Use anonymised or permissioned research examples to demonstrate the product's capabilities.

### Acquisition targets

| Channel | Target paying customers |
|---|---:|
| Founder-led acquisition | 20 |
| Build-in-public content | 30 |
| Partnerships and referrals | 25 |
| Organic discovery | 25 |
| **Total** | **100** |

At the current $19 price, 100 Founder Pass purchases would generate $1,900 in gross sales before taxes, payment fees and operating costs.

These are acquisition targets, not existing traction.

### Metrics I would track

- Time to first useful insight.
- Website analysis completion rate.
- Visitor-to-signup conversion.
- Research completion rate.
- Percentage of users saving an opportunity.
- Free-to-paid conversion.
- Research cost per paying customer.
- Repeat research usage.
- Customer-reported acquisition outcomes.

The most important long-term signal is whether users actually start valuable customer conversations because of FirstFold.

---

## What I would build next

The immediate priority is improving customer discovery quality rather than expanding the feature surface.

1. Improve named decision-maker discovery using permitted public sources.
2. Improve detection of active demand and unmet customer needs.
3. Strengthen website extraction for dynamic and interactive pages.
4. Introduce feedback loops based on which opportunities users pursue.
5. Measure onboarding and checkout conversion with real users.
6. Validate recurring pricing based on actual research usage and retention.

The longer-term vision is a founder operating system that connects product understanding, customer acquisition, positioning and market feedback.

However, the immediate focus remains simple:

**Help founders find their first customers.**

---

## Local development

### Prerequisites

- Node.js
- npm
- Supabase project
- Gemini API access
- Firecrawl API access
- Exa API access
- Dodo Payments test account

### Installation

```bash
npm install
```

Configure the environment variables required by the application in `.env.local`.

Core configuration includes:

```env
NEXT_PUBLIC_SITE_URL=http://localhost:3000

NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SECRET_KEY=

GEMINI_API_KEY=
GEMINI_MODEL=

FIRECRAWL_API_KEY=
EXA_API_KEY=

DODO_PAYMENTS_API_KEY=
DODO_PAYMENTS_PRODUCT_ID=
DODO_PAYMENTS_WEBHOOK_KEY=
DODO_PAYMENTS_ENVIRONMENT=test_mode
```

Apply the SQL migrations in `supabase/migrations` in chronological order to a development Supabase database.

Configure the authentication providers and callback URLs for your environment.

Start the development server:

```bash
npm run dev
```

Open `http://localhost:3000`.

Never commit real API keys or production credentials.

---

## Testing and validation

The project includes automated coverage for:

- Website understanding and extraction.
- Research qualification and evidence assessment.
- Research budgets and failure handling.
- Workspace ownership and access.
- Authentication and entitlement flows.
- Payment processing and reconciliation.
- Research credit accounting.
- Database migrations and concurrent operations.

Offline research evaluations are used alongside live research benchmarks to assess discovery quality without relying exclusively on paid API calls.

Type checking, linting and production builds are also part of the validation process.

---

## Current limitations

FirstFold is a working early-stage product, not a finished commercial research platform.

- Research coverage depends on publicly accessible sources.
- Relevant prospects may not demonstrate active buying intent.
- Named decision-makers and public contact routes are not always available.
- Dynamic websites can introduce extraction inaccuracies.
- Research latency varies with external providers.
- Checkout is currently demonstrated in test mode.

These are areas for continued validation and improvement with real users.

---

## Author

**Rachit Srivastava**

[Portfolio](https://rachit.fun) · [GitHub](https://github.com/RachitSrivastava12)

Built for the 8x Play Engineer assignment.

*AI made it easier to build products. FirstFold is built to help with what comes next.*
