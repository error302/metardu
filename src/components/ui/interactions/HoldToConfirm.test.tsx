/**
 * Hold to confirm: pointer hold completes exactly once, release/leave/cancel
 * abort it, disabled blocks both paths, keyboard arms a two-step confirm that
 * expires, and the progress ring snaps under reduced motion.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { DEFAULT_ARM_TIMEOUT_MS, DEFAULT_HOLD_MS, HoldToConfirm } from './HoldToConfirm'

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

/** jsdom has no PointerEvent; a MouseEvent with the pointer type still reaches React. */
function firePointer(element: Element, type: string): void {
  fireEvent(element, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }))
}

/** React derives onPointerLeave from a bubbling pointerout with an outside target. */
function firePointerLeave(element: Element): void {
  fireEvent(
    element,
    new MouseEvent('pointerout', {
      bubbles: true,
      cancelable: true,
      relatedTarget: document.body,
    }),
  )
}

function progressRing(): SVGElement {
  const ring = document.querySelector<SVGElement>('[data-hold-progress]')
  if (!ring) throw new Error('progress ring not rendered')
  return ring
}

describe('HoldToConfirm', () => {
  beforeEach(() => {
    mockMatchMedia(false)
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.clearAllTimers()
    jest.useRealTimers()
  })

  it('fires onConfirm exactly once after the full hold', () => {
    const onConfirm = jest.fn()
    render(<HoldToConfirm onConfirm={onConfirm}>Delete project</HoldToConfirm>)
    const button = screen.getByRole('button', { name: 'Delete project' })

    firePointer(button, 'pointerdown')
    act(() => {
      jest.advanceTimersByTime(DEFAULT_HOLD_MS - 1)
    })
    expect(onConfirm).not.toHaveBeenCalled()

    act(() => {
      jest.advanceTimersByTime(1)
    })
    expect(onConfirm).toHaveBeenCalledTimes(1)

    act(() => {
      jest.advanceTimersByTime(DEFAULT_HOLD_MS * 4)
    })
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('cancels on pointer release and on pointer leave', () => {
    const onConfirm = jest.fn()
    render(<HoldToConfirm onConfirm={onConfirm}>Delete project</HoldToConfirm>)
    const button = screen.getByRole('button', { name: 'Delete project' })

    firePointer(button, 'pointerdown')
    act(() => {
      jest.advanceTimersByTime(300)
    })
    firePointer(button, 'pointerup')
    act(() => {
      jest.advanceTimersByTime(DEFAULT_HOLD_MS)
    })
    expect(onConfirm).not.toHaveBeenCalled()

    firePointer(button, 'pointerdown')
    act(() => {
      jest.advanceTimersByTime(300)
    })
    firePointerLeave(button)
    act(() => {
      jest.advanceTimersByTime(DEFAULT_HOLD_MS)
    })
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('restarts cleanly after a cancelled hold', () => {
    const onConfirm = jest.fn()
    render(<HoldToConfirm onConfirm={onConfirm}>Delete project</HoldToConfirm>)
    const button = screen.getByRole('button', { name: 'Delete project' })

    firePointer(button, 'pointerdown')
    act(() => {
      jest.advanceTimersByTime(200)
    })
    firePointer(button, 'pointerup')
    firePointer(button, 'pointerdown')
    act(() => {
      jest.advanceTimersByTime(DEFAULT_HOLD_MS)
    })
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('respects disabled for pointer and keyboard without confirming', () => {
    const onConfirm = jest.fn()
    render(
      <HoldToConfirm onConfirm={onConfirm} disabled>
        Delete project
      </HoldToConfirm>,
    )
    const button = screen.getByRole('button', { name: 'Delete project' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toBeDisabled()

    firePointer(button, 'pointerdown')
    act(() => {
      jest.advanceTimersByTime(DEFAULT_HOLD_MS)
    })
    fireEvent.keyDown(button, { key: 'Enter' })
    fireEvent.keyDown(button, { key: 'Enter' })

    expect(onConfirm).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('offers a keyboard two-step confirm announced through aria-live', () => {
    const onConfirm = jest.fn()
    render(<HoldToConfirm onConfirm={onConfirm}>Delete project</HoldToConfirm>)
    const button = screen.getByRole('button', { name: 'Delete project' })
    const status = screen.getByRole('status')

    fireEvent.keyDown(button, { key: 'Enter' })
    expect(onConfirm).not.toHaveBeenCalled()
    expect(status).toHaveTextContent('Press again to confirm')

    fireEvent.keyDown(button, { key: ' ' })
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(status.textContent).toBe('')
  })

  it('expires the armed keyboard state after the timeout', () => {
    const onConfirm = jest.fn()
    render(<HoldToConfirm onConfirm={onConfirm}>Delete project</HoldToConfirm>)
    const button = screen.getByRole('button', { name: 'Delete project' })
    const status = screen.getByRole('status')

    fireEvent.keyDown(button, { key: 'Enter' })
    act(() => {
      jest.advanceTimersByTime(DEFAULT_ARM_TIMEOUT_MS)
    })
    expect(status.textContent).toBe('')

    fireEvent.keyDown(button, { key: 'Enter' })
    expect(onConfirm).not.toHaveBeenCalled()
    expect(status).toHaveTextContent('Press again to confirm')
  })

  it('animates the progress ring during a hold and snaps under reduced motion', () => {
    const { unmount } = render(<HoldToConfirm onConfirm={jest.fn()}>Delete project</HoldToConfirm>)
    const button = screen.getByRole('button', { name: 'Delete project' })

    firePointer(button, 'pointerdown')
    expect(progressRing().style.transition).toContain(`${DEFAULT_HOLD_MS}ms linear`)
    firePointer(button, 'pointerup')
    unmount()

    mockMatchMedia(true)
    const onConfirm = jest.fn()
    render(<HoldToConfirm onConfirm={onConfirm}>Delete project</HoldToConfirm>)
    const reducedButton = screen.getByRole('button', { name: 'Delete project' })

    firePointer(reducedButton, 'pointerdown')
    expect(progressRing().style.transition).toBe('none')
    act(() => {
      jest.advanceTimersByTime(DEFAULT_HOLD_MS)
    })
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})
