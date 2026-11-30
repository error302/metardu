# METARDU task board

Working task list. Evidence first: each item records what was measured before
changing anything, and what remains open.

## P1 — Page performance on /map (score 58 → target: fast on normal connections)

Status: diagnosed 2026-11-18. App-side is NOT the bottleneck; the fix is edge
caching + client connection quality. Items below are ordered by impact.

### Evidence (measured 2026-11-18)

| Measurement | Result | Meaning |
|---|---|---|
| `http://127.0.0.1:3000/map` TTFB (5 runs) | **8–10 ms** | The app renders the /map shell in ~10 ms. Server compute is not the problem. |
| `https://metardu.space/api/public/health` TTFB (3 runs) | 0.6–2.0 s | The Cloudflare edge → cloudflared tunnel → app round trip adds ~0.6–2 s per request on the current connection. |
| Browser timing breakdown (/map) | TLS 719 ms + other-before-request 665 ms + first-byte 1,196 ms | Matches the tunnel overhead plus a slow client connection (this machine measured 6.6 s TLS to google.com the previous day). |
| Static JS asset through Cloudflare | 1st fetch `cf-cache-status: MISS` → next fetches `HIT` (Age increments) | Edge caching of immutable `/_next/static/*` works. First visit per region still pulls through the tunnel. |
| HTML responses (`/login` sampled) | `Cache-Control: private, no-store`, `cf-cache-status: DYNAMIC` | No HTML is edge-cached — including public marketing pages. Middleware's per-request CSP nonce marks every response dynamic. |
| Query diagnostics | `slowQueries: []` | Database indexes are not the current bottleneck. Most "recommended" indexes already exist (verified in pg_indexes: projects, survey_points, field_photos, project_submissions). No index migration is justified by evidence. |
| Container memory | metardu-app 543 MiB / 2 GiB | Healthy headroom; not memory-thrashing. |
| `Uncaught TypeError: Cannot redefine property: ethereum` | Browser console | Caused by a crypto-wallet browser extension injecting `window.ethereum`, not by METARDU code. Re-test in an incognito profile with extensions off. |

### Actions

- [x] Verify app TTFB on localhost (done — 8–10 ms).
- [x] Verify static-asset edge caching (done — MISS → HIT).
- [x] Verify DB index recommendations against `pg_indexes` (done — no slow queries, indexes exist; no migration).
- [x] Rule out container memory pressure (done — 543 MiB / 2 GiB).
- [ ] **Owner, 2 minutes in the Cloudflare dashboard (Free plan supports this):** add a Cache Rule so public marketing HTML is served from the edge.
      Zone `metardu.space` → Caching → Cache Rules → Create rule:
      - Rule name: `public-marketing-html-edge-cache`
      - When: Hostname equals `metardu.space` AND URI Path in
        `{"/", "/login", "/register", "/demo", "/pricing"}` OR URI Path starts with `/docs/`
        AND Cookie `next-auth.session-token` does not exist
      - Then: Eligible for cache, Edge TTL → Ignore cache-control and use this TTL → 1 day,
        Browser TTL → 5 minutes.
      - Signed-in surveyors (session cookie present) bypass the rule, so
        personalised pages are never cached.
- [ ] **Owner, 1 minute:** Cloudflare dashboard → Speed → Optimization → enable **Early Hints**.
      The HTML already contains `preload` links for the JS entry chunks; Early Hints
      pushes them before the HTML arrives and directly improves FCP/LCP.
- [ ] Re-run the browser performance sample after the two dashboard changes and
      record before/after FCP/LCP here.
- [ ] Optional app-side (only if numbers still miss budget): split the OpenLayers
      map client chunk further and preload the route chunk for `/map` from the
      dashboard.

### Honest expectation

100/100 is not a reachable target for a GIS SPA on the current connection:
TLS 719 ms and the tunnel round trip are charged to the score before the app
answers (the app itself answers in 10 ms). After the two dashboard changes,
repeat visits should see edge-served HTML + JS and a materially higher score;
first-visit-per-region and the connection quality set the floor.

## P2 — NTRIP correction provenance per point (in flight)

- [ ] Correction-session store (caster, mountpoint, last RTCM age) readable at capture.
- [ ] Capture writes parseable correction tokens with the point.
- [ ] Fix verdict downgrades RTK Fixed when corrections are absent or stale.

## P3 — Client delivery action

- [ ] Send the client-ready package link by email/WhatsApp from the Deliver
      stage (package route already returns a 7-day signed URL).

## P4 — Guided demo presentation

- [x] Remove the retired `/community` item from public navigation; keep the
      `/community` redirect for existing links. Source preview verified on
      desktop and 390 px mobile.
- [x] Replace the demo A4 export with a jurisdiction-neutral A3 practice
      boundary plan: title block, coordinate grid, adjusted leg schedule,
      coordinate schedule, closure summary, scale bar, legend, and explicit
      synthetic/uncertified notices. Focused Jest, lint, app/tests typecheck,
      and rendered-PDF inspection passed.
- [ ] Obtain an operator acceptance of the new PDF download from a normal
      browser before the next production promotion.

## P5 — Palette system investigation

- [x] Audit the existing CSS variables, Tailwind theme, light/dark usage, and
      high-traffic surfaces before proposing tokens.
- [x] Propose 2–3 accessible palette directions with semantic roles, not ad-hoc
      page colors. Preserve sufficient contrast and a restrained accent system.
- [x] Apply Graphite Copper Survey through semantic surface/ink/brand/survey
      tokens, preserve the shadcn aliases, and verify demo, landing,
      marketplace, mobile, and field mode. Demo WCAG A/AA browser audit: zero
      violations.

## P6 — Preserve field observations through supersession

- [x] Replace the collector's silent delete with an operator/reason
      supersession flow and an inline explanation that the original remains in
      the field record.
- [x] Exclude superseded observations from active work while retaining their
      raw content and original delivery hash. Pending totals include
      unacknowledged supersessions.
- [x] Record supersession idempotently in `observation_batches.quality_metadata`
      and return it in the delivery receipt without rewriting
      `survey_observations`.
- [x] Verify 60 focused field tests plus app/tests typechecks. Actual device,
      authenticated browser, and production-server acceptance remain open.

## P7 — Regulatory and CORS claim accuracy

- [x] Present `1:5000` as a configurable screening/practice target, not a
      universal Survey Regulations minimum. Regulation 97 is limited to plan
      certificate context in current code and guidance.
- [x] Describe CORS as corrections/reference services that require provider,
      datum, correction-age, coverage, fix and independent-control verification;
      removed blanket accuracy, approval and centimetre-level guarantees.
- [x] Traverse/onboarding tests and app/tests typechecks pass. Current authority
      requirements still need a reviewed, versioned jurisdiction pack.
