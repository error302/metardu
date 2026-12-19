'use client'

/**
 * Glide card (anticipation, principle 12): a link card that lifts toward the
 * pointer on hover and on keyboard focus, then settles back down on press.
 * Transform-only, 200 ms, and every motion class is dropped under
 * prefers-reduced-motion while the link keeps its full semantics.
 */

import { type MouseEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { usePrefersReducedMotion } from '../motion-primitives'

export interface GlideCardProps {
  href: string
  children: ReactNode
  /** Accessible name when the card content is not descriptive text. */
  label?: string
  className?: string
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void
}

export function GlideCard({ href, children, label, className, onClick }: GlideCardProps) {
  const reducedMotion = usePrefersReducedMotion()

  return (
    <a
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
    </a>
  )
}
