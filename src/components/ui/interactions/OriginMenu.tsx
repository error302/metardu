'use client'

/**
 * Origin menu (origin awareness, principle 5): a popover menu that scales out
 * of its trigger corner via OriginScale instead of the screen centre. The
 * trigger owns `aria-expanded`, Escape closes and returns focus, and arrow /
 * Home / End keys move between menu items. Under prefers-reduced-motion
 * OriginScale fades without scaling, so the menu appears at its final size.
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { OriginScale } from '../motion-primitives'

export interface OriginMenuAction {
  id: string
  label: ReactNode
  icon?: ReactNode
  onSelect?: () => void
  href?: string
}

export interface OriginMenuProps {
  /** Visible trigger label; also names the menu. */
  label: string
  items: readonly OriginMenuAction[]
  /** Which trigger corner the menu scales from. Defaults to the right edge. */
  align?: 'start' | 'end'
  className?: string
  menuClassName?: string
}

export function OriginMenu({
  label,
  items,
  align = 'end',
  className,
  menuClassName,
}: OriginMenuProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const generatedId = useId()
  const menuId = `origin-menu-${generatedId.replace(/:/g, '')}`

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    const menu = menuRef.current
    menu?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (menu?.contains(target) || triggerRef.current?.contains(target)) return
      close(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close(true)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, close])

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const menu = menuRef.current
    if (!menu) return
    const menuItems = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    if (menuItems.length === 0) return
    const active = document.activeElement
    const currentIndex = active instanceof HTMLElement ? menuItems.indexOf(active) : -1

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      menuItems[(currentIndex + 1) % menuItems.length]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      menuItems[(currentIndex - 1 + menuItems.length) % menuItems.length]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      menuItems[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      menuItems[menuItems.length - 1]?.focus()
    }
  }

  const select = (item: OriginMenuAction) => {
    item.onSelect?.()
    close(true)
  }

  return (
    <div className={cn('relative inline-block', className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((previous) => !previous)}
        className={cn(
          'inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--line)] px-3 text-sm font-medium',
          'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
          'hover:border-[var(--line-hover)] hover:text-[var(--text-primary)]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]',
        )}
      >
        {label}
        <ChevronDown
          aria-hidden="true"
          className={cn('size-4 transition-transform duration-200', open && 'rotate-180')}
        />
      </button>

      {open && (
        <OriginScale
          origin={align === 'end' ? 'top right' : 'top left'}
          className={cn('absolute z-50 mt-2 min-w-48', align === 'end' ? 'right-0' : 'left-0')}
        >
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={label}
            onKeyDown={handleMenuKeyDown}
            className={cn(
              'rounded-xl border border-[var(--line)] bg-[var(--surface-overlay)] p-1 shadow-xl',
              menuClassName,
            )}
          >
            {items.map((item) =>
              item.href ? (
                <a
                  key={item.id}
                  role="menuitem"
                  href={item.href}
                  onClick={() => select(item)}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)] focus-visible:bg-[var(--bg-tertiary)] focus-visible:text-[var(--text-primary)] focus-visible:outline-none"
                >
                  {item.icon}
                  {item.label}
                </a>
              ) : (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => select(item)}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)] focus-visible:bg-[var(--bg-tertiary)] focus-visible:text-[var(--text-primary)] focus-visible:outline-none"
                >
                  {item.icon}
                  {item.label}
                </button>
              ),
            )}
          </div>
        </OriginScale>
      )}
    </div>
  )
}
