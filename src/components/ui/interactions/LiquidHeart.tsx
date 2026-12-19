'use client'

/**
 * Liquid heart (morph, principle 6): a favourite button whose SVG fill is a
 * set of liquid blobs merging inside a heart-shaped clip. The toggle callback
 * fires synchronously on click, so state never waits for the animation;
 * `aria-pressed` and the accessible label always describe the current state.
 * Under prefers-reduced-motion the blobs snap to their final size.
 */

import { useId } from 'react'
import { cn } from '@/lib/utils'
import { usePrefersReducedMotion } from '../motion-primitives'

const HEART_PATH = 'M12 20.8 C12 20.8 3.4 15.6 3.4 9.2 C3.4 6 5.9 3.6 9 3.6 C10.6 3.6 12 4.8 12 4.8 C12 4.8 13.4 3.6 15 3.6 C18.1 3.6 20.6 6 20.6 9.2 C20.6 15.6 12 20.8 12 20.8 Z'

const LIQUID_BLOBS = [
  { cx: 8.8, cy: 9.8, r: 4.8 },
  { cx: 15.2, cy: 9.8, r: 4.8 },
  { cx: 12, cy: 14.2, r: 5.2 },
] as const

export interface LiquidHeartProps {
  pressed: boolean
  onPressedChange: (pressed: boolean) => void
  /** Name of the thing being favourited, used in the accessible label. */
  label: string
  disabled?: boolean
  className?: string
}

export function LiquidHeart({
  pressed,
  onPressedChange,
  label,
  disabled = false,
  className,
}: LiquidHeartProps) {
  const reducedMotion = usePrefersReducedMotion()
  const generatedId = useId()
  const clipId = `liquid-heart-${generatedId.replace(/:/g, '')}`

  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={pressed ? `Remove ${label} from favorites` : `Add ${label} to favorites`}
      disabled={disabled}
      onClick={() => onPressedChange(!pressed)}
      className={cn(
        'group inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-transparent',
        'text-[var(--text-secondary)] transition-colors hover:text-[var(--accent)] aria-pressed:text-[var(--accent)]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]',
        'disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="size-6">
        <defs>
          <clipPath id={clipId}>
            <path d={HEART_PATH} />
          </clipPath>
        </defs>
        <path
          d={HEART_PATH}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <g clipPath={`url(#${clipId})`}>
          {LIQUID_BLOBS.map((blob, index) => (
            <circle
              key={`${blob.cx}-${blob.cy}`}
              cx={blob.cx}
              cy={blob.cy}
              r={blob.r}
              fill="currentColor"
              className={cn(
                'transition-transform ease-[cubic-bezier(0.34,1.56,0.64,1)]',
                pressed ? 'scale-100' : 'scale-0',
              )}
              style={{
                transformBox: 'view-box',
                transformOrigin: `${blob.cx}px ${blob.cy}px`,
                transitionDuration: reducedMotion ? '0ms' : 'var(--motion-medium)',
                transitionDelay: reducedMotion ? '0ms' : `${index * 20}ms`,
              }}
            />
          ))}
        </g>
      </svg>
    </button>
  )
}
