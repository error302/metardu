'use client'

/**
 * FieldbookMethodPicker
 * ---------------------
 * Mobile-first, single-choice method picker for a field book.
 *
 * The registry in `@/lib/fieldbook/bookMethods` is the only source of methods:
 * "Books" compute a closure, "Point capture" methods only record observations.
 * There is deliberately no default selection — the parent owns the value and
 * passes `null` until the surveyor makes an explicit choice.
 *
 * Purely presentational: no data fetching, no storage, no business logic.
 */

import { useRef } from 'react'
import {
  bookMethods,
  captureMethods,
  type FieldbookMethodDescriptor,
  type FieldbookMethodId,
} from '@/lib/fieldbook/bookMethods'

const BOOK_OPTIONS = bookMethods()
const CAPTURE_OPTIONS = captureMethods()
/** DOM/arrow order: Books first, then Point capture, each in registry order. */
const ORDERED_METHODS = [...BOOK_OPTIONS, ...CAPTURE_OPTIONS]

export interface FieldbookMethodPickerProps {
  /** The chosen method, or null when nothing has been chosen yet. Never defaulted. */
  value: FieldbookMethodId | null
  /** Called with the method the surveyor chose (click, Enter/Space or arrow). */
  onChange: (method: FieldbookMethodId) => void
  disabled?: boolean
  className?: string
  /** Base id for the group label and each option's label/description ids. */
  id?: string
}

function optionClasses(selected: boolean, disabled: boolean): string {
  return [
    'flex min-h-11 w-full min-w-0 items-start gap-3 rounded-xl border p-3 text-left transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]',
    selected
      ? 'border-[color-mix(in_srgb,var(--accent)_55%,transparent)] bg-[color-mix(in_srgb,var(--accent)_8%,transparent)]'
      : 'border-[var(--border-color)] bg-[var(--bg-card)] hover:border-[color-mix(in_srgb,var(--accent)_35%,transparent)]',
    disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
  ].join(' ')
}

export function FieldbookMethodPicker({
  value,
  onChange,
  disabled = false,
  className,
  id = 'fieldbook-method-picker',
}: FieldbookMethodPickerProps) {
  const buttonRefs = useRef(new Map<FieldbookMethodId, HTMLButtonElement>())
  // Roving tabindex: the chosen radio, or the first option when nothing is chosen.
  // Being tabbable is not being selected: aria-checked stays false.
  const tabbableId = value ?? ORDERED_METHODS[0]?.id ?? null

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, methodId: FieldbookMethodId) {
    const index = ORDERED_METHODS.findIndex(method => method.id === methodId)
    if (index < 0) return

    let nextIndex: number | null = null
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        nextIndex = (index + 1) % ORDERED_METHODS.length
        break
      case 'ArrowUp':
      case 'ArrowLeft':
        nextIndex = (index - 1 + ORDERED_METHODS.length) % ORDERED_METHODS.length
        break
      case 'Home':
        nextIndex = 0
        break
      case 'End':
        nextIndex = ORDERED_METHODS.length - 1
        break
      case 'Enter':
      case ' ':
        // Select explicitly; prevent the native button activation from firing twice.
        event.preventDefault()
        onChange(methodId)
        return
      default:
        return
    }

    event.preventDefault()
    const next = ORDERED_METHODS[nextIndex]
    buttonRefs.current.get(next.id)?.focus()
    // Standard radio-group behaviour: moving the focus also chooses the option.
    onChange(next.id)
  }

  function renderOption(method: FieldbookMethodDescriptor) {
    const selected = value === method.id
    const computes = method.computes
    const labelId = `${id}-${method.id}-label`
    const statusId = `${id}-${method.id}-status`
    const purposeId = `${id}-${method.id}-purpose`

    return (
      <button
        key={method.id}
        ref={(element) => {
          if (element) buttonRefs.current.set(method.id, element)
          else buttonRefs.current.delete(method.id)
        }}
        type="button"
        role="radio"
        aria-checked={selected}
        aria-labelledby={`${labelId} ${statusId}`}
        aria-describedby={purposeId}
        data-method-id={method.id}
        tabIndex={method.id === tabbableId ? 0 : -1}
        disabled={disabled}
        onClick={() => onChange(method.id)}
        onKeyDown={(event) => handleKeyDown(event, method.id)}
        className={optionClasses(selected, disabled)}
      >
        <span
          aria-hidden="true"
          className={[
            'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border',
            selected
              ? 'border-[var(--accent)]'
              : 'border-[color-mix(in_srgb,var(--text-muted)_55%,transparent)]',
          ].join(' ')}
        >
          {selected && <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span id={labelId} className="text-sm font-medium text-[var(--text-primary)]">
              {method.label}
            </span>
            <span
              id={statusId}
              className={[
                'rounded-full border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                computes
                  ? 'border-[color-mix(in_srgb,var(--accent)_35%,transparent)] text-[var(--accent)]'
                  : 'border-[var(--border-color)] text-[var(--text-muted)]',
              ].join(' ')}
            >
              {computes ? (
                <>
                  Computes<span className="sr-only"> a closure</span>
                </>
              ) : (
                'Captures only'
              )}
            </span>
          </span>
          <span id={purposeId} className="mt-0.5 block break-words text-xs leading-relaxed text-[var(--text-muted)]">
            {method.purpose}
          </span>
        </span>
      </button>
    )
  }

  return (
    <div className={['w-full min-w-0', className].filter(Boolean).join(' ')}>
      <p id={`${id}-label`} className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
        Method
      </p>
      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
        Nothing is assumed: choose how this book will be used.
      </p>

      <div role="radiogroup" aria-labelledby={`${id}-label`} className="mt-3 w-full min-w-0 space-y-4">
        <div className="w-full min-w-0 space-y-2">
          <h3 id={`${id}-books`} className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Books <span className="font-normal normal-case tracking-normal text-[var(--text-muted)]">(compute a closure)</span>
          </h3>
          <div className="w-full min-w-0 space-y-2">{BOOK_OPTIONS.map(renderOption)}</div>
        </div>

        <div className="w-full min-w-0 space-y-2">
          <h3 id={`${id}-capture`} className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Point capture
          </h3>
          <div className="w-full min-w-0 space-y-2">{CAPTURE_OPTIONS.map(renderOption)}</div>
        </div>
      </div>
    </div>
  )
}
