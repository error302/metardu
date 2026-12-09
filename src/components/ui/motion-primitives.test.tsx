/**
 * Motion primitives: rolling numbers (interruptible, Doherty-capped),
 * reduced-motion behaviour, pressable, skeleton rows.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MorphBadge, Pressable, RollingNumber, SkeletonRows } from './motion-primitives'

function mockMatchMedia(reduced: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    value: jest.fn().mockImplementation((query: string) => ({
      matches: reduced,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    })),
    configurable: true,
  })
}

describe('RollingNumber', () => {
  beforeEach(() => {
    mockMatchMedia(false)
    jest.spyOn(performance, 'now').mockReturnValue(1000)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('animates to the target and lands exactly', () => {
    const callbacks: FrameRequestCallback[] = []
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      callbacks.push(cb)
      return callbacks.length
    })
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    const { container } = render(<RollingNumber value={100} suffix="%" durationMs={380} />)
    const shown = () => Number((container.textContent ?? '0').replace('%', ''))
    expect(container.textContent).toBe('0%')

    act(() => { callbacks.shift()?.(1000) })
    act(() => { callbacks.shift()?.(1190) })
    // Mid-flight value is between start and target, never beyond it.
    expect(shown()).toBeGreaterThan(0)
    expect(shown()).toBeLessThan(100)

    act(() => { callbacks.shift()?.(1380) })
    expect(container.textContent).toBe('100%')
  })

  it('retargets mid-flight from the displayed value instead of restarting (interruptible)', () => {
    const callbacks: FrameRequestCallback[] = []
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      callbacks.push(cb)
      return callbacks.length
    })
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    const { container, rerender } = render(<RollingNumber value={100} suffix="%" durationMs={380} />)
    const shown = () => Number((container.textContent ?? '0').replace('%', ''))
    act(() => { callbacks.shift()?.(1000) })
    act(() => { callbacks.shift()?.(1190) })
    const midValue = shown()
    expect(midValue).toBeGreaterThan(0)

    callbacks.length = 0
    rerender(<RollingNumber value={50} suffix="%" durationMs={380} />)
    act(() => { callbacks.shift()?.(1000) })
    // First frame after retarget continues from the displayed value toward
    // 50 — it does not reset to 0 or jump straight to 50.
    expect(shown()).toBeGreaterThan(50)
    expect(shown()).toBeLessThanOrEqual(midValue)
    act(() => { callbacks.shift()?.(1380) })
    expect(container.textContent).toBe('50%')
  })

  it('renders the target immediately under prefers-reduced-motion', () => {
    mockMatchMedia(true)
    const raf = jest.spyOn(window, 'requestAnimationFrame')
    const { container } = render(<RollingNumber value={42} suffix="%" />)
    expect(container.textContent).toBe('42%')
    expect(raf).not.toHaveBeenCalled()
  })
})

describe('Pressable', () => {
  it('renders a real button and forwards clicks', () => {
    mockMatchMedia(false)
    const onClick = jest.fn()
    render(<Pressable onClick={onClick}>Save</Pressable>)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('respects disabled', () => {
    mockMatchMedia(false)
    const onClick = jest.fn()
    render(<Pressable disabled onClick={onClick}>Save</Pressable>)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onClick).not.toHaveBeenCalled()
  })
})

describe('MorphBadge and SkeletonRows', () => {
  it('MorphBadge renders its label in both states', () => {
    mockMatchMedia(true)
    const { rerender } = render(<MorphBadge active>Active</MorphBadge>)
    expect(screen.getByText('Active')).toBeTruthy()
    rerender(<MorphBadge active={false}>Idle</MorphBadge>)
    expect(screen.getByText('Idle')).toBeTruthy()
  })

  it('SkeletonRows exposes a status role with the loading label', () => {
    render(<SkeletonRows rows={2} label="Loading evidence" />)
    expect(screen.getByRole('status', { name: 'Loading evidence' })).toBeTruthy()
    expect(screen.getByText('Loading evidence')).toBeTruthy()
  })
})
