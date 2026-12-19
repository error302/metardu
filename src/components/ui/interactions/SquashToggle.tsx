'use client'

/**
 * Squash toggle (squash-and-stretch, principle 8): an accessible toggle
 * button that squashes on press and wobbles on state change. The wobble is a
 * transform-only CSS animation capped at the slow token (380 ms), and it is
 * dropped entirely under prefers-reduced-motion so the final state is instant.
 */

import { type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { usePrefersReducedMotion } from '../motion-primitives'

export interface SquashToggleProps {
  /** Current pressed (on) state. Controlled. */
  pressed: boolean
  /** Called with the next state as soon as the toggle is activated. */
  onPressedChange: (pressed: boolean) => void
  /** Visible label. Also the accessible name unless `label` is provided. */
  children: ReactNode
  /** Accessible name when children are an icon or short glyph. */
  label?: string
  disabled?: boolean
  className?: string
}

export function SquashToggle({
  pressed,
  onPressedChange,
  children,
  label,
  disabled = false,
  className,
}: SquashToggleProps) {
  const reducedMotion = usePrefersReducedMotion()

  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      disabled={disabled}
      onClick={() => onPressedChange(!pressed)}
      className={cn(
        'motion-press inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium',
        'border-[var(--line)] bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
        'hover:border-[var(--line-hover)] aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--accent)] aria-pressed:text-[var(--contrast-on-accent)]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]',
        'disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
    >
      {/* Keyed so a state change replays the squash without remounting the
          button and losing focus. */}
      <span
        key={pressed ? 'pressed' : 'idle'}
        className={
          reducedMotion
            ? 'inline-flex items-center gap-2'
            : 'motion-rubber inline-flex items-center gap-2'
        }
      >
        {children}
      </span>
    </button>
  )
}
