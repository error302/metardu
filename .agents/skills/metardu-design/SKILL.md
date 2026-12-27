---
name: metardu-design
description: METARDU project design system and UI quality gate. Use before creating or modifying any METARDU page, component, loading state, map control, or translation. Enforces the tokens, spacing, RTL, loading and slop-removal rules in DESIGN.md.
---

# METARDU Design Skill

Read `/DESIGN.md` first. It is the source of truth. This skill is the short executable
checklist for every UI change in this repo.

## Non-negotiables

1. **Tokens only.** Colors/radius from CSS variables in `src/app/globals.css`
   (`--surface-*`, `--ink*`, `--line*`, `--brand`, `--survey`, `--success/warning/error/info`).
   No hardcoded hex, gradients, glows or decorative shadows.
2. **4px spacing rhythm.** Use `4/8/12/16/24/32/40/48/64` steps. Reuse `src/components/ui`
   and `src/components/shared` — do not create duplicates.
3. **One dominant task per screen.** One filled primary button per view. Specific action
   labels. Remove cards-in-cards, decorative left borders, badges for default metadata,
   sparkle icons, filler copy, placeholder buttons and fake data.
4. **Loading consistency.** Route boundaries use `<FullPageLoading />`. Inline loading uses
   skeletons matching the final layout. No hardcoded `message="Loading …"`; translate via
   `t('common.loading')`.
5. **i18n reactivity.** Client components use `useLanguage()` or `useTr()` from
   `@/lib/i18n/client`. Never call `tr()` from `@/lib/i18n/runtime` inside a client
   component. Add every key to `en`, `ar`, `de`, `fr` in the same change.
6. **RTL safety.** Use logical properties / Tailwind `start/end`, `ms/me`, `ps/pe`,
   `text-start/text-end`. Never let a fixed `left/right`, `translate-x`, or `overflow-hidden`
   clip controls under `dir="rtl"`. Check Arabic at 390px and 1280px.
7. **Map.** OpenLayers only. Authoritative measurements use the project CRS, never EPSG:3857.
   Map controls/labels stay within safe areas and away from overlays.
8. **States.** Implement and verify loading, empty, populated, disabled and error states.
   Never show empty while loading. Reserve layout space to prevent CLS.

## Verification before claiming done

- `npx tsc --noEmit` (or the repo's typecheck script) passes.
- Focused Jest tests for changed components pass.
- Run ESLint on changed files (repo ratchet baselines must hold).
- Render the changed page at 1440, 1280, 1024, 768 and 390 px, and in Arabic.
- Confirm no clipped controls, no untranslated text, no layout shift, no console errors.
- Record unresolved limits in `KNOWN_ISSUES.md`.
