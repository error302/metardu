'use client'

/**
 * MethodCaptureRoute
 * ------------------
 * Small presentational router for the chosen fieldbook method: it shows the
 * registry instruction and one primary action. Capture-only methods state
 * their limitation (observations, no closure) instead of implying a book.
 *
 * Purely presentational: the parent decides what the action does.
 */

import { useId } from 'react'
import {
  getFieldbookMethod,
  type FieldbookMethodDescriptor,
  type FieldbookMethodId,
} from '@/lib/fieldbook/bookMethods'

export interface MethodCaptureRouteProps {
  method: FieldbookMethodId
  /** The parent opens the book editor or capture surface for this method. */
  onPrimaryAction?: (method: FieldbookMethodDescriptor) => void
  disabled?: boolean
  className?: string
}

/** Primary action copy derived from the registry descriptor. */
export function methodPrimaryActionLabel(method: FieldbookMethodDescriptor): string {
  if (method.family === 'book') return `Open ${method.label} book`
  if (method.capture === 'stakeout') return 'Open stakeout'
  if (method.id === 'gnss') return 'Open GNSS capture'
  return `Open ${method.shortLabel.toLowerCase()} capture`
}

export function MethodCaptureRoute({
  method: methodId,
  onPrimaryAction,
  disabled = false,
  className,
}: MethodCaptureRouteProps) {
  const headingId = useId()
  const method = getFieldbookMethod(methodId)
  if (!method) return null

  return (
    <section
      aria-labelledby={headingId}
      className={['w-full min-w-0 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4', className].filter(Boolean).join(' ')}
    >
      <h2 id={headingId} className="text-base font-semibold text-[var(--text-primary)]">
        {method.label}
      </h2>
      <p className="mt-1 break-words text-sm leading-relaxed text-[var(--text-secondary)]">
        {method.instruction}
      </p>

      {method.family === 'capture' && (
        <p role="note" className="mt-2 break-words text-xs leading-relaxed text-[var(--text-muted)]">
          This method captures observations only; no closure is computed
          {method.capture === 'stakeout'
            ? ' and a changed design revision invalidates earlier acceptance.'
            : '.'}
        </p>
      )}

      <button
        type="button"
        disabled={disabled}
        onClick={() => onPrimaryAction?.(method)}
        className={[
          'mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold sm:w-auto',
          'bg-[var(--accent)] text-[var(--bg-primary)] transition-opacity',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]',
          disabled ? 'cursor-not-allowed opacity-60' : 'hover:opacity-90',
        ].join(' ')}
      >
        {methodPrimaryActionLabel(method)}
      </button>
    </section>
  )
}
