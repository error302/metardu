/**
 * Squash toggle: pressed state and aria contract, immediate callback, native
 * keyboard activation, disabled path, and the reduced-motion path dropping
 * the squash animation while keeping the final state.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { SquashToggle } from './SquashToggle'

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

describe('SquashToggle', () => {
  beforeEach(() => mockMatchMedia(false))

  it('is a native toggle button that reports and flips its pressed state', () => {
    const onPressedChange = jest.fn()
    const { rerender } = render(
      <SquashToggle pressed={false} onPressedChange={onPressedChange}>
        Filter
      </SquashToggle>,
    )

    const button = screen.getByRole('button', { name: 'Filter' })
    expect(button.tagName).toBe('BUTTON')
    expect(button).toHaveAttribute('type', 'button')
    expect(button).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(button)
    expect(onPressedChange).toHaveBeenCalledTimes(1)
    expect(onPressedChange).toHaveBeenCalledWith(true)

    rerender(
      <SquashToggle pressed onPressedChange={onPressedChange}>
        Filter
      </SquashToggle>,
    )
    expect(button).toHaveAttribute('aria-pressed', 'true')
  })

  it('uses an explicit label for icon-only content', () => {
    render(
      <SquashToggle pressed={false} onPressedChange={jest.fn()} label="Grid view">
        <span aria-hidden="true">G</span>
      </SquashToggle>,
    )
    expect(screen.getByRole('button', { name: 'Grid view' })).toBeInTheDocument()
  })

  it('does not fire while disabled', () => {
    const onPressedChange = jest.fn()
    render(
      <SquashToggle pressed={false} onPressedChange={onPressedChange} disabled>
        Filter
      </SquashToggle>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    expect(onPressedChange).not.toHaveBeenCalled()
  })

  it('plays the squash on state change but drops it under reduced motion', () => {
    const { rerender, unmount } = render(
      <SquashToggle pressed={false} onPressedChange={jest.fn()}>
        Filter
      </SquashToggle>,
    )
    expect(screen.getByText('Filter').className).toContain('motion-rubber')

    rerender(
      <SquashToggle pressed onPressedChange={jest.fn()}>
        Filter
      </SquashToggle>,
    )
    expect(screen.getByText('Filter').className).toContain('motion-rubber')

    unmount()
    mockMatchMedia(true)
    render(
      <SquashToggle pressed={false} onPressedChange={jest.fn()}>
        Filter
      </SquashToggle>,
    )
    expect(screen.getByText('Filter').className).not.toContain('motion-rubber')
    expect(screen.getByRole('button', { name: 'Filter' })).toHaveAttribute('aria-pressed', 'false')
  })
})
