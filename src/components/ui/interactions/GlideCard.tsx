'use client'

/**
 * Glide card (anticipation, principle 12): a link card that lifts toward the
 * pointer on hover and on keyboard focus, then settles back down on press.
 * Transform-only, 200 ms, and every motion class is dropped under
 * prefers-reduced-motion while the link keeps its full semantics.
 *
 * The link element is injectable: pass Next's `Link` (or any component that
 * accepts href/className/onClick/children) so client-side routing is kept
 * instead of falling back to a full page reload from a plain anchor.
 */

import { type MouseEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { usePrefersReducedMotion } from '../motion-primitives'

/** Props the card forwards to its link element or injected link component. */
export interface GlideCardLinkProps {
  href: string
  className?: string
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void
  'aria-label'?: string
  children?: ReactNode
}

/**
 * Anything that renders a link from GlideCardLinkProps: a plain anchor or a
 * routing component such as Next's Link (whose extra props are all optional).
 */
export type GlideCardLinkComponent = 'a' | ((props: GlideCardLinkProps) => ReactNode)

export interface GlideCardProps {
  href: string
  children: ReactNode
  /** Accessible name when the card content is not descriptive text. */
  label?: string
  className?: string
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void
  /** Link element or component to render; defaults to a plain anchor. */
  linkComponent?: GlideCardLinkComponent
}

export function GlideCard({
  href,
  children,
  label,
  className,
  onClick,
  linkComponent: LinkComponent = 'a',
}: GlideCardProps) {
  const reducedMotion = usePrefersReducedMotion()

  return (
    <LinkComponent
      href={href}
      aria-label={label}
      onClick={onClick}
      className={cn(
        'group block min-h-11 rounded-2xl border border-[var(--line)] bg-[var(--surface-raised)] p-4',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]',
        !reducedMotion && [
          'transition-[transform,box-shadow,border-color] duration-200 ease-out',
          'hover:-translate-y-1 hover:border-[var(--line-hover)] hover:shadow-lg',
          'focus-visible:-translate-y-1 focus-visible:border-[var(--line-hover)] focus-visible:shadow-lg',
          'active:translate-y-0 active:scale-[0.99]',
        ],
        className,
      )}
    >
      {children}
    </LinkComponent>
  )
}
