'use client'

/**
 * Hold to confirm (deliberate commitment + Fitts's law, principles 11 and 14):
 * a destructive-action button that only fires after the pointer is held down
 * for a visible progress ring (default 600 ms). Release, pointer leave or
 * cancel aborts the hold, and completion calls `onConfirm` exactly once.
 *
 * The action is never pointer-only: Enter/Space arms a two-step confirm,
 * announced through an `aria-live` status ("Press again to confirm") that
 * expires after a timeout, and a second press within that window confirms.
 * The hold duration is a user action, not animation, so it is not capped by
 * the Doherty budget; the ring itself snaps under prefers-reduced-motion.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { cn } from '@/lib/utils'
import { usePrefersReducedMotion } from '../motion-primitives'

/** Default pointer hold before the action fires. */
export const DEFAULT_HOLD_MS = 600
/** Default window in which a second keyboard press confirms. */
export const DEFAULT_ARM_TIMEOUT_MS = 3000

const RING_RADIUS = 9
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

export interface HoldToConfirmProps {
  /** Called exactly once when the hold completes or the keyboard confirm lands. */
  onConfirm: () => void
  /** Visible label; also the button's accessible name. */
  children: ReactNode
  /** Pointer hold duration in ms. Defaults to 600. */
  holdMs?: number
  /** How long the keyboard "press again" state stays armed. Defaults to 3000 ms. */
  armedTimeoutMs?: number
  /** Disables both the pointer hold and the keyboard path. */
  disabled?: boolean
  /** Announced when the keyboard path is armed. */
  confirmHint?: string
  className?: string
}

export function HoldToConfirm({
  onConfirm,
  children,
  holdMs = DEFAULT_HOLD_MS,
  armedTimeoutMs = DEFAULT_ARM_TIMEOUT_MS,
  disabled = false,
  confirmHint = 'Press again to confirm',
  className,
}: HoldToConfirmProps) {
  const reducedMotion = usePrefersReducedMotion()
  const [holding, setHolding] = useState(false)
  const [armed, setArmed] = useState(false)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cancelHold = useCallback(() => {
    if (holdTimer.current !== null) {
      clearTimeout(holdTimer.current)
      holdTimer.current = null
    }
    setHolding(false)
  }, [])

  const cancelArm = useCallback(() => {
    if (armTimer.current !== null) {
      clearTimeout(armTimer.current)
      armTimer.current = null
    }
    setArmed(false)
  }, [])

  useEffect(
    () => () => {
      if (holdTimer.current !== null) clearTimeout(holdTimer.current)
      if (armTimer.current !== null) clearTimeout(armTimer.current)
    },
    [],
  )

  // Disabling mid-gesture aborts both paths; no confirm can land afterwards.
  useEffect(() => {
    if (!disabled) return
    cancelHold()
    cancelArm()
  }, [disabled, cancelHold, cancelArm])

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (disabled || event.button !== 0 || holdTimer.current !== null) return
    cancelArm()
    setHolding(true)
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null
      setHolding(false)
      onConfirm()
    }, holdMs)
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled || event.repeat) return
    if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return
    event.preventDefault()
    cancelHold()
    if (armed) {
      cancelArm()
      onConfirm()
      return
    }
    setArmed(true)
    armTimer.current = setTimeout(() => {
      armTimer.current = null
      setArmed(false)
    }, armedTimeoutMs)
  }

  return (
    <span className={cn('inline-flex', className)}>
      <button
        type="button"
        disabled={disabled}
        aria-disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerUp={cancelHold}
        onPointerLeave={cancelHold}
        onPointerCancel={cancelHold}
        onKeyDown={handleKeyDown}
        onBlur={cancelHold}
        className={cn(
          'relative inline-flex min-h-11 min-w-11 touch-manipulation select-none items-center justify-center gap-2 rounded-xl border px-4 text-sm font-medium',
          'border-[var(--line)] bg-[var(--bg-tertiary)] text-[var(--error)]',
          'hover:border-[var(--error)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]',
          'disabled:pointer-events-none disabled:opacity-50',
          holding && 'border-[var(--error)] bg-[color-mix(in_srgb,var(--error)_12%,transparent)]',
          armed && !holding && 'border-[var(--error)]',
        )}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 shrink-0">
          <circle
            cx="12"
            cy="12"
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.25}
            strokeWidth={2}
          />
          <circle
            data-hold-progress="true"
            cx="12"
            cy="12"
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={holding ? 0 : RING_CIRCUMFERENCE}
            style={{
              transform: 'rotate(-90deg)',
              transformOrigin: '50% 50%',
              transition:
                reducedMotion || !holding ? 'none' : `stroke-dashoffset ${holdMs}ms linear`,
            }}
          />
        </svg>
        <span>{children}</span>
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {armed ? confirmHint : ''}
      </span>
    </span>
  )
}
