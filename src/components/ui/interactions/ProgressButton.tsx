'use client'

/**
 * Button to progress (state machine + change blindness, principles 10 and 16):
 * an explicit `status` drives a spinner, check or error icon while the visible
 * label (and therefore the accessible name) stays put. Only idle and error are
 * interactive; pending and success advertise `aria-disabled` without the
 * native attribute so focus is never dropped. Success and error are announced
 * politely, and the spinner stops under prefers-reduced-motion.
 */

import { type ButtonHTMLAttributes, type ReactNode } from 'react'
import { AlertCircle, Check, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePrefersReducedMotion } from '../motion-primitives'

export type ProgressButtonStatus = 'idle' | 'pending' | 'success' | 'error'

export interface ProgressButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'children'> {
  /** Current state of the underlying action. */
  status: ProgressButtonStatus
  /** Fires only while idle or error. */
  onClick?: () => void
  /** Visible label; always the accessible name. */
  children: ReactNode
  /** Announced when status becomes success. */
  successMessage?: string
  /** Announced when status becomes error. */
  errorMessage?: string
}

export function ProgressButton({
  status,
  onClick,
  children,
  successMessage = 'Action completed successfully',
  errorMessage = 'Action failed. Try again.',
  disabled = false,
  className,
  ...props
}: ProgressButtonProps) {
  const reducedMotion = usePrefersReducedMotion()
  const interactive = status === 'idle' || status === 'error'
  const busy = status === 'pending'
  const announcement =
    status === 'success' ? successMessage : status === 'error' ? errorMessage : ''

  const handleClick = () => {
    if (disabled || !interactive) return
    onClick?.()
  }

  const icon = busy ? (
    <Loader2
      aria-hidden="true"
      className={cn('size-4 shrink-0', !reducedMotion && 'animate-spin')}
    />
  ) : status === 'success' ? (
    <Check aria-hidden="true" className="size-4 shrink-0" />
  ) : status === 'error' ? (
    <AlertCircle aria-hidden="true" className="size-4 shrink-0" />
  ) : null

  return (
    <>
      <button
        type="button"
        {...props}
        disabled={disabled}
        aria-disabled={disabled || !interactive}
        aria-busy={busy}
        onClick={handleClick}
        className={cn(
          'inline-flex min-h-11 min-w-11 touch-manipulation items-center justify-center gap-2 rounded-xl border px-4 text-sm font-medium',
          'border-[var(--line)] bg-[var(--bg-tertiary)] text-[var(--text-primary)]',
          'hover:border-[var(--line-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]',
          'disabled:pointer-events-none disabled:opacity-50',
          !interactive && 'cursor-default opacity-80',
          busy && 'cursor-progress',
          status === 'success' && 'text-[var(--success)]',
          status === 'error' && 'text-[var(--error)]',
          className,
        )}
      >
        {icon}
        <span>{children}</span>
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </>
  )
}
