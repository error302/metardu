/**
 * Grant revoke: a completed hold issues exactly one DELETE and refreshes,
 * an aborted hold issues nothing, the keyboard path arms and confirms, and a
 * failed revoke surfaces the existing error without refreshing.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { DEFAULT_HOLD_MS } from '@/components/ui/interactions/HoldToConfirm'
import { GrantRevokeButton } from './GrantRevokeButton'

const mockRefresh = jest.fn<void, []>()

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh }) }))

const mockFetch = jest.fn<Promise<{ ok: boolean; status: number }>, [input: string, init?: { method: string }]>()
const originalFetch = global.fetch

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

async function completeHold(): Promise<void> {
  const button = screen.getByRole('button', { name: 'Revoke access' })
  firePointer(button, 'pointerdown')
  await act(async () => {
    jest.advanceTimersByTime(DEFAULT_HOLD_MS)
  })
}

describe('GrantRevokeButton', () => {
  beforeEach(() => {
    mockMatchMedia(false)
    jest.useFakeTimers()
    mockRefresh.mockReset()
    mockFetch.mockReset()
    global.fetch = mockFetch as unknown as typeof fetch
  })

  afterEach(() => {
    jest.clearAllTimers()
    jest.useRealTimers()
  })

  afterAll(() => {
    global.fetch = originalFetch
  })

  it('issues exactly one DELETE and refreshes after a completed pointer hold', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, status: 200 })
    render(<GrantRevokeButton grantId="grant 1" />)

    await completeHold()

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch).toHaveBeenCalledWith('/api/chatgpt/grants/grant%201', { method: 'DELETE' })
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  it('issues no request when the pointer is released before the hold completes', async () => {
    render(<GrantRevokeButton grantId="grant-1" />)
    const button = screen.getByRole('button', { name: 'Revoke access' })

    firePointer(button, 'pointerdown')
    await act(async () => {
      jest.advanceTimersByTime(DEFAULT_HOLD_MS / 2)
    })
    firePointer(button, 'pointerup')
    await act(async () => {
      jest.advanceTimersByTime(DEFAULT_HOLD_MS)
    })

    expect(mockFetch).not.toHaveBeenCalled()
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('arms the keyboard confirm with an aria-live hint and confirms on a second Enter', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, status: 200 })
    render(<GrantRevokeButton grantId="grant-1" />)
    const button = screen.getByRole('button', { name: 'Revoke access' })

    fireEvent.keyDown(button, { key: 'Enter' })
    expect(screen.getByRole('status')).toHaveTextContent('Press again to confirm')
    expect(mockFetch).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.keyDown(button, { key: 'Enter' })
    })

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  it('shows the existing error text and does not refresh when the revoke fails', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500 })
    render(<GrantRevokeButton grantId="grant-1" />)

    await completeHold()

    expect(screen.getByText('Could not revoke access. Try again.')).toBeInTheDocument()
    expect(mockRefresh).not.toHaveBeenCalled()
  })
})
