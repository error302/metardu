/**
 * Origin menu: opens from the trigger corner, advertises aria-expanded,
 * focuses the first item, supports arrow navigation, selects an item,
 * closes on Escape and returns focus, and still works under reduced motion.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { OriginMenu, type OriginMenuAction } from './OriginMenu'

function mockMatchMedia(reduced: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: jest.fn((query: string) => ({
      matches: reduced,
      media: query,
      onchange: null,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  })
}

function buildItems(onSelect: () => void): OriginMenuAction[] {
  return [
    { id: 'quick', label: 'Quick compute', onSelect },
    { id: 'settings', label: 'Settings' },
  ]
}

describe('OriginMenu', () => {
  beforeEach(() => mockMatchMedia(false))

  it('opens, focuses the first item and closes on Escape returning focus', () => {
    render(<OriginMenu label="Actions" items={buildItems(jest.fn())} />)

    const trigger = screen.getByRole('button', { name: 'Actions' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('menu', { name: 'Actions' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Quick compute' })).toHaveFocus()

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveFocus()
  })

  it('moves between items with arrow keys and wraps around', () => {
    render(<OriginMenu label="Actions" items={buildItems(jest.fn())} />)
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
    const menu = screen.getByRole('menu')

    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(screen.getByRole('menuitem', { name: 'Settings' })).toHaveFocus()

    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(screen.getByRole('menuitem', { name: 'Quick compute' })).toHaveFocus()

    fireEvent.keyDown(menu, { key: 'End' })
    expect(screen.getByRole('menuitem', { name: 'Settings' })).toHaveFocus()
  })

  it('runs the item action, closes and returns focus to the trigger', () => {
    const onSelect = jest.fn()
    render(<OriginMenu label="Actions" items={buildItems(onSelect)} />)
    const trigger = screen.getByRole('button', { name: 'Actions' })

    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Quick compute' }))

    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('anchors the menu at the requested trigger corner', () => {
    render(<OriginMenu label="Actions" align="start" items={buildItems(jest.fn())} />)
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
    const menu = screen.getByRole('menu')
    expect(menu.parentElement?.style.transformOrigin).toBe('top left')
  })

  it('opens and dismisses under reduced motion', () => {
    mockMatchMedia(true)
    render(<OriginMenu label="Actions" items={buildItems(jest.fn())} />)
    const trigger = screen.getByRole('button', { name: 'Actions' })

    fireEvent.click(trigger)
    expect(screen.getByRole('menuitem', { name: 'Quick compute' })).toBeInTheDocument()

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })
})
