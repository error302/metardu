'use client'

/**
 * Velocity tilt (anticipation, principle 12 + interruptible motion, 17): a
 * card wrapper that tilts with perspective from the pointer position, with a
 * velocity term for fast flicks, clamped to 6 degrees. It springs back to
 * neutral on leave, cancel or blur. It is a transparent wrapper: no role, no
 * click handlers and no preventDefault, so child links and buttons keep their
 * semantics. Coarse/touch pointers and prefers-reduced-motion get a plain
 * static card.
 */

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type HTMLAttributes,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { cn } from '@/lib/utils'
import { usePrefersReducedMotion } from '../motion-primitives'

/** Hard ceiling for the tilt angle, in degrees. */
export const MAX_TILT_DEG = 6
const PERSPECTIVE_PX = 800
const VELOCITY_GAIN = 1.2
const FALLBACK_FRAME_MS = 16

interface Tilt {
  rotateX: number
  rotateY: number
}

interface PointerSample {
  x: number
  y: number
  time: number
}

const NEUTRAL: Tilt = { rotateX: 0, rotateY: 0 }

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function roundDegrees(value: number): number {
  return Math.round(value * 100) / 100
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

export interface VelocityTiltProps extends HTMLAttributes<HTMLDivElement> {
  /** Maximum tilt in degrees. Capped at 6. */
  maxTilt?: number
}

export function VelocityTilt({
  children,
  className,
  maxTilt = MAX_TILT_DEG,
  style,
  onPointerMove,
  onPointerLeave,
  onPointerCancel,
  onBlur,
  ...props
}: VelocityTiltProps) {
  const reducedMotion = usePrefersReducedMotion()
  const coarsePointer = useCoarsePointer()
  const active = !coarsePointer && !reducedMotion
  const [tilt, setTilt] = useState<Tilt>(NEUTRAL)
  const lastPointer = useRef<PointerSample | null>(null)

  useEffect(() => {
    if (!active) setTilt(NEUTRAL)
  }, [active])

  const reset = () => {
    lastPointer.current = null
    setTilt(NEUTRAL)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    onPointerMove?.(event)
    if (!active || event.pointerType === 'touch') return
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const limit = Math.min(Math.max(maxTilt, 0), MAX_TILT_DEG)
    if (limit === 0) return

    const time = nowMs()
    const previous = lastPointer.current
    const elapsed = previous ? Math.max(time - previous.time, 1) : FALLBACK_FRAME_MS
    const velocityX = previous ? (event.clientX - previous.x) / elapsed : 0
    const velocityY = previous ? (event.clientY - previous.y) / elapsed : 0
    lastPointer.current = { x: event.clientX, y: event.clientY, time }

    const normalizedX = (event.clientX - (rect.left + rect.width / 2)) / Math.max(rect.width / 2, 1)
    const normalizedY = (event.clientY - (rect.top + rect.height / 2)) / Math.max(rect.height / 2, 1)
    const next: Tilt = {
      rotateX: roundDegrees(clamp(-normalizedY * limit - velocityY * VELOCITY_GAIN, -limit, limit)),
      rotateY: roundDegrees(clamp(normalizedX * limit + velocityX * VELOCITY_GAIN, -limit, limit)),
    }
    setTilt((current) =>
      current.rotateX === next.rotateX && current.rotateY === next.rotateY ? current : next,
    )
  }

  const handlePointerLeave = (event: ReactPointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(event)
    reset()
  }

  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    onPointerCancel?.(event)
    reset()
  }

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    onBlur?.(event)
    reset()
  }

  const tiltStyle: CSSProperties = active
    ? {
        ...style,
        transform: `perspective(${PERSPECTIVE_PX}px) rotateX(${tilt.rotateX}deg) rotateY(${tilt.rotateY}deg)`,
      }
    : { ...style }

  return (
    <div
      {...props}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerCancel={handlePointerCancel}
      onBlur={handleBlur}
      style={tiltStyle}
      className={cn(
        'relative',
        active && 'transition-transform duration-200 ease-[var(--ease-spring)] will-change-transform',
        className,
      )}
    >
      {children}
    </div>
  )
}
