/**
 * Requirement: status is contextual. The shell must not render a permanent
 * generic connection message when there is nothing wrong.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { OfflineIndicator } from '@/components/app/OfflineIndicator'

function setOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
}

afterEach(() => setOnline(true))

it('renders nothing while online', () => {
  setOnline(true)
  const { container } = render(<OfflineIndicator />)
  expect(container).toBeEmptyDOMElement()
})

it('warns only while offline and is dismissible', () => {
  setOnline(false)
  render(<OfflineIndicator />)

  const alert = screen.getByRole('alert')
  expect(alert).toHaveTextContent('Connection lost')
  expect(alert).toHaveTextContent('Save a device copy before leaving your work.')

  const dismiss = screen.getByRole('button', { name: 'Dismiss offline indicator' })
  expect(dismiss.className).toContain('h-11')
  expect(dismiss.className).toContain('w-11')
  fireEvent.click(dismiss)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
