# METARDU Design System

This document is the design contract for METARDU. Read it before adding or changing any page
or shared component. It is derived from the official guidelines best suited to a professional,
information-dense surveying SaaS workspace:

- **IBM Carbon Design System** — grid, spacing, typography and accessible data-dense layouts.
- **Ant Design** — 24-column grid and practical admin/dashboard patterns.
- **Fluent 2** — 4px spacing rhythm, component grouping and visual order.
- **Apple HIG / Material Design 3** — touch targets, mobile adaptation and motion restraint.

Sources: carbondesignsystem.com, ant.design/docs/spec/layout, fluent2.microsoft.design,
developer.apple.com/design, m3.material.io.

## 1. Product character

METARDU is a surveying instrument, not a marketing toy. Interfaces must be calm, precise,
legible in sunlight, and fast to scan. Field surveyors use it on phones; office surveyors use
it on 14-inch laptops for hours. One dominant task per screen.

## 2. Design tokens

All colors come from CSS variables in `src/app/globals.css`. Never hardcode hex colors in
components. Use the semantic alias that describes intent.

| Token | Dark (default) | Light | Use |
| --- | --- | --- | --- |
| `--surface-base` | `#121314` | `#F6F3EE` | Page canvas |
| `--surface-raised` | `#1A1C1D` | `#FFFFFF` | Cards, panels, inputs |
| `--surface-overlay` | `#222427` | `#FBF9F5` | Menus, popovers, overlays |
| `--ink` | `#F7F4F0` | `#1C1917` | Primary text |
| `--ink-secondary` | `#B8B2AB` | `#4E4841` | Body / supporting text |
| `--ink-muted` | `#A39E96` | `#6B645B` | Metadata only (≥4.5:1 on raised) |
| `--line` | `#2B2F31` | `#DCD6CC` | Borders, dividers |
| `--brand` | `#E08A54` | `#B05222` | Primary action, focus, active |
| `--survey` | `#4FC3A1` | — | Survey geometry/status accent only |
| `--success` | `#75D8A0` | — | Passed / healthy |
| `--warning` | `#F0B65C` | — | Warning / review needed |
| `--error` | `#F98C7C` | — | Error / blocking issue |
| `--info` | `#7EB6F5` | — | Informational |

Rules:
- Brand copper is for **actions**. Survey teal is for **map/geometry state**. Never swap them.
- No gradients, glows, neon accents or decorative shadows. Elevation uses `--shadow-card` sparingly.
- Do not use `tailwind` gray/zinc palette for text where a semantic token exists.
- Never use color alone to communicate a state; pair with a label or icon.

## 3. Spacing (4px rhythm, Fluent 2)

Use the 4px scale exclusively: `0, 4, 8, 12, 16, 24, 32, 40, 48, 64` (`p-1`…`p-16`).
- Component inner padding: 12–16px.
- Between related controls: 8–12px.
- Between sections: 24–32px.
- Page gutters: 16px mobile, 24–32px desktop.
- Remove arbitrary values (`p-[13px]`, `mt-[22px]`) when adding new code.

## 4. Typography

Families (local, `src/app/fonts.css`): `--font-sans` = Geist, `--font-display` = Newsreader,
`--font-mono` = JetBrains Mono. Use monospace only for coordinates, bearings, distances,
codes and identifiers.

| Role | Size / line-height | Weight |
| --- | --- | --- |
| Page title | 24–28px / 1.2 | 600 |
| Section heading | 16–18px / 1.3 | 600 |
| Body | 14px / 1.5 | 400 |
| Compact UI / labels | 12–13px / 1.4 | 500 |
| Data/table numerals | 12–13px mono, tabular | 400 |

Limits: at most three type sizes per screen region. No uppercase eyebrow labels or
zero-padded numbering. Do not bold-select text if it changes width (layout shift).

## 5. Layout and grid (Carbon + Ant Design)

- 24-column conceptual grid; page containers align to a shared max width (not narrower than
  the content needs).
- Desktop workspace: top bar, collapsible left explorer, central canvas, right properties /
  assistant panel. Keep the canvas dominant; panels must not cover it on `lg+`.
- Breakpoints to verify every change: **1440, 1280, 1024, 768, 390 px**.
- Sidebar rails collapse to drawers/bottom sheets below 1024px. Never compress a desktop
  toolbar onto a phone.
- Above the fold on 1440×900, the primary task and its primary action must be visible.
- Use full width before wrapping or truncating; avoid decorative max-width that creates
  dead space.
- All interactive targets ≥ 44×44px on touch. Focus ring uses `--brand` at 2px offset.

## 6. Surfaces and components

- Borders carry structure, not decoration. One border level per group; no cards inside cards.
- Radius: `--radius` (16px) for large panels, `10–12px` for buttons/inputs, `6px` for chips.
  Equivalent components must share a radius.
- One primary (filled) action per view. Secondary = outline/ghost; destructive = error color.
- Use existing shared components in `src/components/ui` and `src/components/shared` before
  writing new ones (Button, Input, Select, Dialog, Sheet, Skeleton, LoadingState, etc.).
- Icons: Lucide only, 16/18/20px, consistent stroke width. Icon-only controls require an
  accessible name. Remove decorative icons.
- Badges only for meaningful state (error, pending, verified); never for default metadata.
- Empty states: explain what is missing and offer the action that fixes it. Loading states
  must never masquerade as empty states.
- Tables: right-align numbers (or `text-end`), use sticky headers, virtualize above ~200 rows.

## 7. Loading, empty, and error states (mandatory consistency)

- Route loading boundaries use `<FullPageLoading />` from
  `src/components/shared/LoadingState.tsx`. Do not create new ad-hoc spinners or splash
  screens for route boundaries.
- Inline loading uses the existing skeleton primitive matching the final layout; do not
  show a spinner then a layout shift.
- All loading text is translated via `t('common.loading')` / `useLanguage()`; never pass
  hardcoded English `message="Loading …"` props.
- Timed transitions: 150–200ms ease-out; respect `prefers-reduced-motion`.
- Never display an "empty" state while a request is in flight.

## 8. Internationalisation and RTL

- All user-facing strings go through `useLanguage()` + `t('key')` (client) or `useTr()`
  (client reactive) — never raw `tr()` in client components.
- Add every key to `messages/en.json`, `ar.json`, `de.json`, `fr.json` in the same change.
- Logical properties only: prefer `ms-/me-` (`margin-inline`), `ps-/pe-`, `start-/end-`,
  `text-start/text-end` over `left/right`, `ml/mr`, `text-left/right` for layout. Do not
  use `translate-x` for drawers without flipping the sign under `[dir="rtl"]`.
- Never place critical controls at a fixed `left`/`right` that can clip under RTL.
- Arabic uses `dir="rtl"` on `<html>`; verify every changed page in `ar` at 390px and 1280px.
- Arabic/Latin text mixed: set `dir="auto"` on free-text user content and inputs.

## 9. Map and data visualisation

- Mapping architecture is OpenLayers. Do not introduce Leaflet or a second map engine.
- Use the project's declared CRS for measurements. Never compute authoritative distances or
  areas in Web Mercator (EPSG:3857).
- Overlays must not occlude map controls; map labels/controls stay inside safe areas on
  mobile. Coordinate readouts use monospace and the project's units.
- Charts must communicate measurements; remove decorative charts without decision value.
  Show isolated single values rather than an empty-looking line chart.

## 10. Slop-removal checklist (before every PR)

- Remove copy a surveyor doesn't need to finish the task; keep terminology consistent.
- No fake dashboards, mock counters, placeholder buttons or "coming soon" controls.
- No nested modals, card-in-card, decorative left borders, sparkle icons or AI gradients.
- Every visible element justifies its existence. Prefer deleting half over adding a card.
- Specific action labels ("Create project", "Run QA check"), not "Submit"/"Continue".
- Verify loading, empty, populated, disabled and error states.
- Run typecheck, focused tests and lint. Render the page at 1440/768/390 — including Arabic.
- Update `KNOWN_ISSUES.md` with any limitation you did not fix.

## 11. Acceptance

A page is ready when a surveyor can identify the task and next action within five seconds,
at every viewport and in every shipped language, with no clipped controls, no untranslated
loading text and no layout shift.
