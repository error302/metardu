'use client'

/**
 * Search expand (origin awareness + interruptible motion, principles 5 and 17):
 * a search icon button that expands into a controlled input in place. The
 * trigger advertises `aria-expanded`/`aria-controls`, opening moves focus into
 * the input immediately, and Escape collapses it and returns focus to the
 * trigger. Only the input width and opacity transition (200 ms, inside the
 * Doherty budget); under prefers-reduced-motion the panel snaps open.
 */

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePrefersReducedMotion } from '../motion-primitives'

export interface ExpandingSearchProps {
  /** Controlled input value. */
  value: string
  /** Called with the next value on every keystroke. */
  onChange: (value: string) => void
  /** Accessible label for the input. */
  label: string
  /** Accessible name for the icon trigger. Defaults to "Search". */
  triggerLabel?: string
  placeholder?: string
  disabled?: boolean
  className?: string
}

export function ExpandingSearch({
  value,
  onChange,
  label,
  triggerLabel = 'Search',
  placeholder,
  disabled = false,
  className,
}: ExpandingSearchProps) {
  const reducedMotion = usePrefersReducedMotion()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const generatedId = useId()
  const inputId = `expanding-search-${generatedId.replace(/:/g, '')}`

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  const collapse = (returnFocus: boolean) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }

  const handleTrigger = () => {
    if (disabled) return
    setOpen((previous) => !previous)
  }

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onChange(event.target.value)
  }

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    collapse(true)
  }

  const Icon = open ? X : Search

  return (
    <div
      className={cn(
        'inline-flex max-w-full items-center rounded-xl border border-[var(--line)] bg-[var(--bg-tertiary)]',
        'focus-within:border-[var(--accent)]',
        className,
      )}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={inputId}
        aria-label={triggerLabel}
        disabled={disabled}
        onClick={handleTrigger}
        className={cn(
          'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)]',
          'hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
          'disabled:pointer-events-none disabled:opacity-50',
        )}
      >
        <Icon aria-hidden="true" className="size-4" />
      </button>
      <div
        id={inputId}
        className={cn(
          'overflow-hidden transition-[width,opacity] duration-200 ease-[var(--ease-standard)]',
          open ? 'w-48 opacity-100 sm:w-56' : 'w-0 opacity-0',
          reducedMotion && 'transition-none',
        )}
      >
        <input
          ref={inputRef}
          type="search"
          aria-label={label}
          aria-hidden={open ? undefined : true}
          tabIndex={open ? 0 : -1}
          disabled={!open || disabled}
          value={value}
          onChange={handleChange}
          onKeyDown={handleInputKeyDown}
          placeholder={placeholder}
          className={cn(
            'h-11 w-48 min-w-0 bg-transparent px-2 pr-3 text-sm text-[var(--text-primary)] outline-none sm:w-56',
            'placeholder:text-[var(--text-muted)]',
          )}
        />
      </div>
    </div>
  )
}
