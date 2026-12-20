/**
 * Skeleton handoff: reserves and retains the content height, keeps the content
 * mounted while loading, crossfades the skeleton out over the motion budget,
 * snaps under reduced motion, and announces the loading label once.
 */
import { act, render } from '@testing-library/react'
import { MOTION_MEDIUM_MS } from '@/lib/motion/principles'
import { SkeletonHandoff } from './SkeletonHandoff'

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

function rect(height: number): DOMRect {
  return {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 0,
    bottom: height,
    width: 0,
    height,
    toJSON: () => ({ height }),
  }
}

function mockRectHeight(height: number): jest.SpyInstance {
  return jest
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(() => rect(height))
}

function region(container: HTMLElement): HTMLElement {
  const element = container.firstElementChild
  if (!(element instanceof HTMLElement)) throw new Error('handoff region not rendered')
  return element
}

describe('SkeletonHandoff', () => {
  beforeEach(() => mockMatchMedia(false))

  afterEach(() => {
    jest.clearAllTimers()
    jest.useRealTimers()
    jest.restoreAllMocks()
  })

  it('reserves the measured content height and announces loading once', () => {
    mockRectHeight(120)
    const { container } = render(<SkeletonHandoff loading>Report ready</SkeletonHandoff>)
    const root = region(container)

    expect(root).toHaveAttribute('aria-busy', 'true')
    expect(root.style.minHeight).toBe('120px')

    const content = container.querySelector('[data-handoff-content]')
    expect(content).toHaveTextContent('Report ready')
    expect(content).toHaveAttribute('aria-hidden', 'true')
    expect(container.querySelector('[data-handoff-label]')).toHaveTextContent('Loading...')
  })

  it('keeps the reserved height after the handoff and reveals the content', () => {
    mockRectHeight(120)
    const { container, rerender } = render(
      <SkeletonHandoff loading>Report ready</SkeletonHandoff>,
    )

    rerender(<SkeletonHandoff loading={false}>Report ready</SkeletonHandoff>)
    const root = region(container)

    expect(root).toHaveAttribute('aria-busy', 'false')
    expect(root.style.minHeight).toBe('120px')
    expect(container.querySelector('[data-handoff-content]')).not.toHaveAttribute('aria-hidden')
    expect(container.querySelector('[data-handoff-label]')).toBeNull()
  })

  it('retains the largest height when later content is shorter', () => {
    const spy = mockRectHeight(120)
    const { container, rerender } = render(
      <SkeletonHandoff loading>Report ready</SkeletonHandoff>,
    )
    rerender(<SkeletonHandoff loading={false}>Report ready</SkeletonHandoff>)

    spy.mockImplementation(() => rect(60))
    rerender(<SkeletonHandoff loading={false}>Short summary</SkeletonHandoff>)

    expect(region(container).style.minHeight).toBe('120px')
  })

  it('crossfades the skeleton out within the motion budget', () => {
    jest.useFakeTimers()
    mockRectHeight(80)
    const { container, rerender } = render(
      <SkeletonHandoff loading>Report ready</SkeletonHandoff>,
    )

    rerender(<SkeletonHandoff loading={false}>Report ready</SkeletonHandoff>)
    expect(container.querySelector('[data-handoff-skeleton]')).not.toBeNull()

    act(() => {
      jest.advanceTimersByTime(MOTION_MEDIUM_MS - 1)
    })
    expect(container.querySelector('[data-handoff-skeleton]')).not.toBeNull()

    act(() => {
      jest.advanceTimersByTime(1)
    })
    expect(container.querySelector('[data-handoff-skeleton]')).toBeNull()
  })

  it('snaps to the content under reduced motion', () => {
    mockMatchMedia(true)
    jest.useFakeTimers()
    mockRectHeight(80)
    const { container, rerender } = render(
      <SkeletonHandoff loading>Report ready</SkeletonHandoff>,
    )

    rerender(<SkeletonHandoff loading={false}>Report ready</SkeletonHandoff>)

    expect(container.querySelector('[data-handoff-skeleton]')).toBeNull()
    expect(container.querySelector('[data-handoff-content]')?.className).not.toContain(
      'transition-opacity',
    )
  })
})
