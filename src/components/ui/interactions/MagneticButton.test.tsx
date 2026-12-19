/**
 * Magnetic button: stays a native button (name, click, disabled), pulls
 * toward the pointer but never past 8 px, clears on leave and on focus, does
 * nothing for coarse pointers or reduced motion, and removes its media
 * listeners on unmount.
 */
import { createRef } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MagneticButton, MAX_MAGNETIC_OFFSET_PX } from './MagneticButton'

interface MediaQueryMock {
  matches: boolean
  media: string
  onchange: null
  addEventListener: jest.Mock
  removeEventListener: jest.Mock
  addListener: jest.Mock
  removeListener: jest.Mock
  dispatchEvent: jest.Mock
}

interface MatchMediaOptions {
  reduced?: boolean
  coarse?: boolean
}

function mockMatchMedia(options: MatchMediaOptions = {}): Map<string, MediaQueryMock> {
  const queries = new Map<string, MediaQueryMock>()
  const get = (query: string): MediaQueryMock => {
    const existing = queries.get(query)
    if (existing) return existing
    const matches = query.includes('prefers-reduced-motion')
      ? Boolean(options.reduced)
      : query === '(pointer: coarse)' || query === '(hover: none)'
        ? Boolean(options.coarse)
        : false
    const mock: MediaQueryMock = {
      matches,
      media: query,
      onchange: null,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }
    queries.set(query, mock)
    return mock
  }
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: jest.fn(get),
  })
  return queries
}

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({ x: left, y: top, left, top, width, height }),
  }
}

function mockRect(element: Element, box: DOMRect): void {
  jest.spyOn(element, 'getBoundingClientRect').mockReturnValue(box)
}

/** jsdom has no PointerEvent; a MouseEvent with the pointer type carries clientX/clientY. */
function firePointerMove(element: Element, clientX: number, clientY: number): void {
  fireEvent(
    element,
    new MouseEvent('pointermove', { bubbles: true, cancelable: true, clientX, clientY }),
  )
}

function parseTranslate(transform: string): { x: number; y: number } {
  const match = /translate3d\((-?\d+(?:\.\d+)?)px, (-?\d+(?:\.\d+)?)px, 0\)/.exec(transform)
  if (!match) throw new Error(`Unexpected transform: ${transform}`)
  return { x: Number(match[1]), y: Number(match[2]) }
}

describe('MagneticButton', () => {
  beforeEach(() => {
    mockMatchMedia()
  })

  it('renders a native button and forwards name, clicks and disabled state', () => {
    const onClick = jest.fn()
    const { rerender } = render(<MagneticButton onClick={onClick}>Launch</MagneticButton>)

    const button = screen.getByRole('button', { name: 'Launch' })
    expect(button.tagName).toBe('BUTTON')
    expect(button).toHaveAttribute('type', 'button')
    expect(button.className).toContain('min-h-11')
    expect(button.className).toContain('min-w-11')

    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)

    rerender(
      <MagneticButton onClick={onClick} disabled>
        Launch
      </MagneticButton>,
    )
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('forwards an attached ref to the native button', () => {
    const ref = createRef<HTMLButtonElement>()
    render(<MagneticButton ref={ref}>Launch</MagneticButton>)

    const button = screen.getByRole('button', { name: 'Launch' })
    expect(ref.current).toBe(button)
    expect(ref.current?.tagName).toBe('BUTTON')
  })

  it('pulls toward the pointer, caps the offset at 8 px and clears on leave', () => {
    render(<MagneticButton>Launch</MagneticButton>)
    const button = screen.getByRole('button', { name: 'Launch' })
    mockRect(button, rect(0, 0, 100, 50))

    firePointerMove(button, 500, 500)
    expect(button.style.transform).not.toBe('')
    const offset = parseTranslate(button.style.transform)
    expect(offset.x).toBeGreaterThan(0)
    expect(offset.y).toBeGreaterThan(0)
    expect(Math.hypot(offset.x, offset.y)).toBeLessThanOrEqual(MAX_MAGNETIC_OFFSET_PX + 0.001)

    fireEvent.pointerOut(button, { relatedTarget: document.body })
    expect(button.style.transform).toBe('')
  })

  it('keeps the offset proportional to the pointer distance', () => {
    render(<MagneticButton>Launch</MagneticButton>)
    const button = screen.getByRole('button', { name: 'Launch' })
    mockRect(button, rect(0, 0, 100, 50))

    // Dead centre pulls nowhere.
    firePointerMove(button, 50, 25)
    expect(button.style.transform).toBe('')

    // A quarter of the way right is a quarter-ish of the 8 px cap.
    firePointerMove(button, 75, 25)
    const offset = parseTranslate(button.style.transform)
    expect(offset.x).toBeGreaterThan(0)
    expect(offset.x).toBeLessThan(MAX_MAGNETIC_OFFSET_PX)
    expect(offset.y).toBe(0)
  })

  it('resets when the button receives keyboard focus', () => {
    render(<MagneticButton>Launch</MagneticButton>)
    const button = screen.getByRole('button', { name: 'Launch' })
    mockRect(button, rect(0, 0, 100, 50))

    firePointerMove(button, 100, 50)
    expect(button.style.transform).not.toBe('')

    fireEvent.focus(button)
    expect(button.style.transform).toBe('')
  })

  it('does nothing under reduced motion but stays clickable', () => {
    mockMatchMedia({ reduced: true })
    const onClick = jest.fn()
    render(<MagneticButton onClick={onClick}>Launch</MagneticButton>)
    const button = screen.getByRole('button', { name: 'Launch' })
    mockRect(button, rect(0, 0, 100, 50))

    firePointerMove(button, 500, 500)
    expect(button.style.transform).toBe('')
    expect(button.className).not.toContain('transition-transform')

    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('does nothing for coarse/touch pointers', () => {
    mockMatchMedia({ coarse: true })
    render(<MagneticButton>Launch</MagneticButton>)
    const button = screen.getByRole('button', { name: 'Launch' })
    mockRect(button, rect(0, 0, 100, 50))

    firePointerMove(button, 500, 500)
    expect(button.style.transform).toBe('')
    expect(button.className).not.toContain('transition-transform')
  })

  it('removes its media listeners on unmount', () => {
    const queries = mockMatchMedia()
    const { unmount } = render(<MagneticButton>Launch</MagneticButton>)
    const created = Array.from(queries.values())
    expect(created.length).toBeGreaterThan(0)

    unmount()

    for (const query of created) {
      expect(query.addEventListener).toHaveBeenCalledWith('change', expect.any(Function))
      expect(query.addEventListener).toHaveBeenCalledTimes(1)
      expect(query.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function))
      expect(query.removeEventListener).toHaveBeenCalledTimes(1)
    }
  })
})
