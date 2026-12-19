# High-craft interaction system design

Date: 2026-12-19
Status: approved by owner

## Context

METARDU already ships a motion foundation: `src/lib/motion/principles.ts`
(19-principle registry, Doherty ≤400 ms budget, tokens), motion primitives
(`Pressable`, `OriginScale`, `MorphBadge`, `RollingNumber`, `SkeletonRows`,
view transitions) with `usePrefersReducedMotion`, framer-motion 12, and a
global reduced-motion kill-switch in `globals.css`. The owner requested ten
high-craft transitions as one accessible system.

## Goals

Implement all ten interactions as shared, tested primitives:

1. Toggle squash
2. Hold to confirm
3. Magnetic button
4. Tappable glide
5. Skeleton handoff
6. Button to progress
7. Search expand
8. Velocity tilt
9. Origin-aware menu
10. Liquid heart

## Non-goals

- No redesign of existing pages, routes, or data flows.
- No animation that ignores reduced-motion preferences.
- No touch-only or mouse-only interaction without a keyboard equivalent.
- No layout shift from skeleton or expanding controls.

## Architecture

New primitives live in `src/components/ui/interactions/`, one focused file per
primitive with a colocated test. They reuse `usePrefersReducedMotion`, the
`--motion-*` tokens and `.motion-*` utilities, and framer-motion for spring
physics already present in the project.

| Interaction | Primitive | Reuses | First surfaces |
|---|---|---|---|
| Toggle squash | `SquashToggle` | `Pressable`, `MorphBadge` | Catalog filter chips, settings switches |
| Hold to confirm | `HoldToConfirm` | progress ring, `aria-live` | Destructive deletes/revocations |
| Magnetic button | `MagneticButton` | proximity spring | Landing and pricing CTA |
| Tappable glide | `GlideCard` | hover/focus lift | Tool and project cards |
| Skeleton handoff | `SkeletonHandoff` | `SkeletonRows` | Dashboard, analytics card, projects |
| Button to progress | `ProgressButton` | state machine | Import save, project create, exports |
| Search expand | `ExpandingSearch` | existing catalog/palette inputs | Tool catalog, command palette |
| Velocity tilt | `VelocityTilt` | pointer velocity spring | Project/tool cards (fine pointer) |
| Origin-aware menu | `OriginMenu` | `OriginScale` | Quick Compute, notifications, dropdowns |
| Liquid heart | `LiquidHeart` | SVG morph | Favorite tool/project |

## Safeguards

- Every primitive honors `prefers-reduced-motion` and renders the final state
  instantly when reduced motion is requested.
- `VelocityTilt` and `MagneticButton` are disabled for coarse/touch pointers.
- `HoldToConfirm` has a keyboard alternative and announces state changes.
- `ProgressButton` preserves its accessible name and never traps focus.
- `SkeletonHandoff` reserves the final layout height (no cumulative shift).
- Motion stays within 400 ms; targets remain at least 44 px; layouts hold at
  360–412 px.
- Effects never block navigation, submission, or data writes; state changes
  happen independently of animation completion.

## Testing

Each primitive gets focused Jest/Testing Library tests covering its normal
path, reduced-motion path, and keyboard path where applicable. One integration
test per applied surface protects the existing behavior it wraps.

## Rollout

1. Primitives and tests (no page changes).
2. Apply in small reviewed batches: catalog/projects, field/documents, landing.
3. Focused tests, full typecheck, full lint, then one deployment.
