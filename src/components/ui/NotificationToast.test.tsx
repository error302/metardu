/**
 * Global notification layer: contextual only (nothing rendered when empty),
 * bounded stack, dismissible, and layered below the app bar / modals.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { NotificationToast } from './NotificationToast'
import { useUIStore } from '@/stores/uiStore'

beforeEach(() => {
  useUIStore.setState({ notifications: [] })
})

it('renders nothing when there is no notification to show', () => {
  const { container } = render(<NotificationToast />)
  expect(container).toBeEmptyDOMElement()
})

it('renders a notification and dismisses it with a 44px close control', () => {
  jest.useFakeTimers()
  try {
    act(() => {
      useUIStore.getState().addNotification({
        type: 'warning',
        title: 'Offline',
        message: 'Save a device copy before leaving your work.',
        duration: 0,
      })
    })

    render(<NotificationToast />)

    expect(screen.getByText('Offline')).toBeInTheDocument()
    expect(screen.getByText('Save a device copy before leaving your work.')).toBeInTheDocument()

    const close = screen.getByRole('button', { name: 'Dismiss notification' })
    expect(close.className).toContain('h-11')
    fireEvent.click(close)

    // Exit animation is 200ms, then the notification leaves the store.
    act(() => { jest.advanceTimersByTime(250) })
    expect(useUIStore.getState().notifications).toHaveLength(0)
  } finally {
    jest.useRealTimers()
  }
})

it('caps the stack so a burst of toasts cannot swallow the viewport', () => {
  act(() => {
    for (let i = 0; i < 7; i += 1) {
      useUIStore.getState().addNotification({ type: 'info', title: `Note ${i}`, duration: 0 })
    }
  })

  render(<NotificationToast />)

  expect(screen.getAllByRole('alert')).toHaveLength(5)
  expect(screen.queryByText('Note 0')).not.toBeInTheDocument()
  expect(screen.getByText('Note 6')).toBeInTheDocument()
})

it('stays below the app bar and modal layers on phones', () => {
  act(() => {
    useUIStore.getState().addNotification({ type: 'info', title: 'Heads up', duration: 0 })
  })

  render(<NotificationToast />)

  const layer = screen.getByLabelText('Notifications')
  expect(layer.className).toContain('z-40')
  expect(layer.className).toContain('safe-area-inset-top')
  expect(layer.className).toContain('max-h-')
})
