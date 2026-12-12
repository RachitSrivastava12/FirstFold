# FirstFold

You built the product. Now find your customers.

This repository currently contains the **landing page only**. Live analysis, reports, accounts and payments are not built yet; the URL form validates input and then says plainly that analysis isn't connected.

## Run

```bash
npm install
npm run dev      # http://localhost:3000
npm run lint
npm run build
```

## Optional environment variables

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Absolute site URL for canonical and Open Graph metadata. Defaults to `http://localhost:3000`. |
| `NEXT_PUBLIC_CONTACT_EMAIL` | Shows a "Contact" link in the footer. Hidden when unset, so there is never a dead link. |

## Where things live

- `src/app/` — layout, metadata, design tokens (`globals.css`), favicon
- `src/components/landing/` — one file per page section
- `src/components/ui/` — reusable pieces (URL input, tabs, comparison slider, highlight, scribbles)
- `src/lib/validation.ts` — website URL parsing and normalisation (Zod)
- `src/lib/analysis.ts` — `submitAnalysis()`, the single seam to wire to the backend
- `src/lib/example-report.ts` — fictional example data used by the demo sections
