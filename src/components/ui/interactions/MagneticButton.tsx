'use client'

/**
 * Magnetic button (anticipation, principle 12 + rubber banding, principle 9):
 * a native button that leans toward the pointer, capped at 8 px, and springs
 * back to rest on leave, blur or focus. The pull is pointer-only: coarse or
 * touch pointers and prefers-reduced-motion get a plain, fully interactive
 * button. The offset is a transform, so it never affects layout, and the
 * accessible name, click handler and disabled state are forwarded untouched.
 */

import {
  forwardRef,
  useEffect,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type FocusEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { cn } from '@/lib/utils'
import { usePrefersReducedMotion } from '../motion-primitives'

/** Hard ceiling for the pointer pull, in px. */
export const MAX_MAGNETIC_OFFSET_PX = 8

interface Offset {
  x: number
  y: number
}

const REST: Offset = { x: 0, y: 0 }

function roundOffset(value: number): number {
  return Math.round(value * 100) / 100
}

function clampMagnitude(x: number, y: number, max: number): Offset {
  const magnitude = Math.hypot(x, y)
  if (magnitude <= max || magnitude === 0) return { x: roundOffset(x), y: roundOffset(y) }
  const scale = max / magnitude
  return { x: roundOffset(x * scale), y: roundOffset(y * scale) }
}

/** True for touch/coarse pointers, with SSR-safe fallbacks. */
function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
    return (
      window.matchMedia('(pointer: coarse)').matches
      || window.matchMedia('(hover: none)').matches
    )
  })

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const queries = [
      window.matchMedia('(pointer: coarse)'),
      window.matchMedia('(hover: none)'),
    ]
    const update = () => setCoarse(queries.some((query) => query.matches))
    update()
    for (const query of queries) query.addEventListener('change', update)
    return () => {
      for (const query of queries) query.removeEventListener('change', update)
    }
  }, [])

  return coarse
}

export interface MagneticButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Requested pull toward the pointer, in px. Capped at 8. */
  strength?: number
}

export const MagneticButton = forwardRef<HTMLButtonElement, MagneticButtonProps>(
  function MagneticButton(
    {
      children,
      className,
      disabled = false,
      strength = MAX_MAGNETIC_OFFSET_PX,
      style,
      onPointerMove,
      onPointerLeave,
      onPointerCancel,
      onBlur,
      onFocus,
      ...props
    },
    ref,
  ) {
    const reducedMotion = usePrefersReducedMotion()
    const coarsePointer = useCoarsePointer()
    const active = !disabled && !coarsePointer && !reducedMotion
    const [offset, setOffset] = useState<Offset>(REST)

    useEffect(() => {
      if (!active) setOffset(REST)
    }, [active])

    const reset = () => setOffset(REST)

    const handlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
      onPointerMove?.(event)
      if (!active || event.pointerType === 'touch') return
      const rect = event.currentTarget.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const max = Math.min(Math.max(strength, 0), MAX_MAGNETIC_OFFSET_PX)
      if (max === 0) return
      const dx = event.clientX - (rect.left + rect.width / 2)
      const dy = event.clientY - (rect.top + rect.height / 2)
      const next = clampMagnitude(
        (dx / Math.max(rect.width / 2, 1)) * max,
        (dy / Math.max(rect.height / 2, 1)) * max,
        max,
      )
      setOffset((current) => (current.x === next.x && current.y === next.y ? current : next))
    }

    const handlePointerLeave = (event: ReactPointerEvent<HTMLButtonElement>) => {
      onPointerLeave?.(event)
      reset()
    }

    const handlePointerCancel = (event: ReactPointerEvent<HTMLButtonElement>) => {
      onPointerCancel?.(event)
      reset()
    }

    const handleBlur = (event: FocusEvent<HTMLButtonElement>) => {
      onBlur?.(event)
      reset()
    }

    const handleFocus = (event: FocusEvent<HTMLButtonElement>) => {
      onFocus?.(event)
      reset()
    }

    const transform =
      offset.x === 0 && offset.y === 0
        ? undefined
        : `translate3d(${offset.x}px, ${offset.y}px, 0)`
    const mergedStyle: CSSProperties = { ...style, transform }

    return (
      <button
        ref={ref}
        type="button"
        {...props}
        disabled={disabled}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onPointerCancel={handlePointerCancel}
        onBlur={handleBlur}
        onFocus={handleFocus}
        style={mergedStyle}
        className={cn(
          'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium',
          'touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]',
          'disabled:pointer-events-none disabled:opacity-50',
          active && 'transition-transform duration-200 ease-[var(--ease-spring)] will-change-transform',
          className,
        )}
      >
        {children}
      </button>
    )
  },
)

MagneticButton.displayName = 'MagneticButton'
