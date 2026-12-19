/**
 * Velocity tilt: tilts toward the pointer within 6 degrees, springs back on
 * leave and blur, never blocks child links/buttons, is inert for coarse
 * pointers and reduced motion, and cleans up its media listeners.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { VelocityTilt, MAX_TILT_DEG } from './VelocityTilt'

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

function wrapperOf(container: HTMLElement): HTMLElement {
  const wrapper = container.firstElementChild
  if (!(wrapper instanceof HTMLElement)) throw new Error('VelocityTilt wrapper missing')
  return wrapper
}

function parseTilt(transform: string): { rotateX: number; rotateY: number } {
  const x = /rotateX\((-?\d+(?:\.\d+)?)deg\)/.exec(transform)
  const y = /rotateY\((-?\d+(?:\.\d+)?)deg\)/.exec(transform)
  if (!x || !y) throw new Error(`Unexpected transform: ${transform}`)
  return { rotateX: Number(x[1]), rotateY: Number(y[1]) }
}

describe('VelocityTilt', () => {
  beforeEach(() => {
    mockMatchMedia()
  })

  it('tilts toward the pointer, clamps to 6 degrees and resets on leave', () => {
    const { container } = render(
      <VelocityTilt>
        <p>Project card</p>
      </VelocityTilt>,
    )
    const wrapper = wrapperOf(container)
    mockRect(wrapper, rect(0, 0, 200, 100))

    firePointerMove(wrapper, 200, 100)
    const tilt = parseTilt(wrapper.style.transform)
    expect(tilt.rotateY).toBeCloseTo(MAX_TILT_DEG)
    expect(tilt.rotateX).toBeCloseTo(-MAX_TILT_DEG)

    firePointerMove(wrapper, 100000, -100000)
    const clamped = parseTilt(wrapper.style.transform)
    expect(Math.abs(clamped.rotateX)).toBeLessThanOrEqual(MAX_TILT_DEG)
    expect(Math.abs(clamped.rotateY)).toBeLessThanOrEqual(MAX_TILT_DEG)

    fireEvent.pointerOut(wrapper, { relatedTarget: document.body })
    expect(parseTilt(wrapper.style.transform)).toEqual({ rotateX: 0, rotateY: 0 })
  })

  it('resets to neutral on blur', () => {
    const { container } = render(
      <VelocityTilt>
        <p>Project card</p>
      </VelocityTilt>,
    )
    const wrapper = wrapperOf(container)
    mockRect(wrapper, rect(0, 0, 200, 100))

    firePointerMove(wrapper, 200, 100)
    expect(parseTilt(wrapper.style.transform).rotateY).not.toBe(0)

    fireEvent.blur(wrapper)
    expect(parseTilt(wrapper.style.transform)).toEqual({ rotateX: 0, rotateY: 0 })
  })

  it('does not intercept child clicks or change link/button semantics', () => {
    const onButton = jest.fn()
    const onLink = jest.fn()
    const { container } = render(
      <VelocityTilt>
        <a
          href="/docs"
          onClick={(event) => {
            event.preventDefault()
            onLink()
          }}
        >
          Docs
        </a>
        <button type="button" onClick={onButton}>
          Act
        </button>
      </VelocityTilt>,
    )
    const wrapper = wrapperOf(container)
    mockRect(wrapper, rect(0, 0, 200, 100))
    firePointerMove(wrapper, 180, 20)

    const link = screen.getByRole('link', { name: 'Docs' })
    expect(link).toHaveAttribute('href', '/docs')
    fireEvent.click(link)
    expect(onLink).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Act' }))
    expect(onButton).toHaveBeenCalledTimes(1)

    expect(wrapper).not.toHaveAttribute('role')
  })

  it('does nothing under reduced motion but still renders children', () => {
    mockMatchMedia({ reduced: true })
    const { container } = render(
      <VelocityTilt>
        <p>Project card</p>
      </VelocityTilt>,
    )
    const wrapper = wrapperOf(container)
    mockRect(wrapper, rect(0, 0, 200, 100))

    firePointerMove(wrapper, 200, 100)
    expect(wrapper.style.transform).toBe('')
    expect(wrapper.className).not.toContain('transition-transform')
    expect(screen.getByText('Project card')).toBeInTheDocument()
  })

  it('does nothing for coarse/touch pointers', () => {
    mockMatchMedia({ coarse: true })
    const { container } = render(
      <VelocityTilt>
        <p>Project card</p>
      </VelocityTilt>,
    )
    const wrapper = wrapperOf(container)
    mockRect(wrapper, rect(0, 0, 200, 100))

    firePointerMove(wrapper, 200, 100)
    expect(wrapper.style.transform).toBe('')
    expect(wrapper.className).not.toContain('transition-transform')
  })

  it('removes its media listeners on unmount', () => {
    const queries = mockMatchMedia()
    const { unmount } = render(
      <VelocityTilt>
        <p>Project card</p>
      </VelocityTilt>,
    )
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
