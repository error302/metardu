/**
 * Liquid heart: aria-pressed and the accessible label always match state,
 * the callback fires immediately on toggle, the liquid blobs reach their
 * final size, and reduced motion snaps them without transition.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { LiquidHeart } from './LiquidHeart'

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

describe('LiquidHeart', () => {
  beforeEach(() => mockMatchMedia(false))

  it('fires the toggle immediately and keeps aria state and label correct', () => {
    const onPressedChange = jest.fn()
    const { rerender } = render(
      <LiquidHeart pressed={false} onPressedChange={onPressedChange} label="Contour generator" />,
    )

    const button = screen.getByRole('button', { name: 'Add Contour generator to favorites' })
    expect(button).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(button)
    expect(onPressedChange).toHaveBeenCalledTimes(1)
    expect(onPressedChange).toHaveBeenCalledWith(true)

    rerender(<LiquidHeart pressed onPressedChange={onPressedChange} label="Contour generator" />)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(button).toHaveAccessibleName('Remove Contour generator from favorites')

    fireEvent.click(button)
    expect(onPressedChange).toHaveBeenLastCalledWith(false)
  })

  it('fills the heart with the liquid blobs when pressed', () => {
    const { container, rerender } = render(
      <LiquidHeart pressed={false} onPressedChange={jest.fn()} label="Project" />,
    )
    const blobs = Array.from(container.querySelectorAll<SVGCircleElement>('circle'))
    expect(blobs).toHaveLength(3)
    for (const blob of blobs) expect(blob.getAttribute('class')).toContain('scale-0')

    rerender(<LiquidHeart pressed onPressedChange={jest.fn()} label="Project" />)
    for (const blob of blobs) expect(blob.getAttribute('class')).toContain('scale-100')
  })

  it('snaps to the final state under reduced motion but still toggles', () => {
    mockMatchMedia(true)
    const onPressedChange = jest.fn()
    const { container } = render(
      <LiquidHeart pressed onPressedChange={onPressedChange} label="Project" />,
    )

    const blobs = Array.from(container.querySelectorAll<SVGCircleElement>('circle'))
    for (const blob of blobs) {
      expect(blob.getAttribute('class')).toContain('scale-100')
      expect(blob.style.transitionDuration).toBe('0ms')
    }

    fireEvent.click(screen.getByRole('button', { name: 'Remove Project from favorites' }))
    expect(onPressedChange).toHaveBeenCalledWith(false)
  })
})
