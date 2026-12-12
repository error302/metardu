import { fireEvent, render, screen } from '@testing-library/react'
import { OfflineCacheIndicator } from './MobileFieldUX'

test('no network badge when online with nothing waiting', () => {
  render(<OfflineCacheIndicator online cachedReadings={3} pendingSync={0} />)

  expect(screen.getByText('3 saved on this device')).toBeInTheDocument()
  expect(screen.queryByText(/Online/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Offline/)).not.toBeInTheDocument()
})

test('local save, pending sync, delivered and offline are reported separately', () => {
  render(
    <OfflineCacheIndicator
      online={false}
      cachedReadings={4}
      pendingSync={2}
      deliveredCount={1}
      lastSync="2026-12-12T10:00:00Z"
    />,
  )

  expect(screen.getByText('4 saved on this device')).toBeInTheDocument()
  expect(screen.getByText('· 2 pending sync')).toBeInTheDocument()
  expect(screen.getByText('· 1 delivered')).toBeInTheDocument()
  expect(screen.getByText('Offline')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button'))
  expect(screen.getByText('Local save:')).toBeInTheDocument()
  expect(screen.getByText('Cloud sync:')).toBeInTheDocument()
  expect(screen.getByText('2 waiting')).toBeInTheDocument()
  expect(screen.getByText('Last sync:')).toBeInTheDocument()
})

test('online with pending work says it is ready to sync, not just online', () => {
  render(<OfflineCacheIndicator online cachedReadings={2} pendingSync={2} />)

  expect(screen.getByText('Ready to sync')).toBeInTheDocument()
  expect(screen.queryByText(/^Online$/)).not.toBeInTheDocument()
})

test('optional instrument, revision and collaboration details appear only when supplied', () => {
  const { rerender } = render(<OfflineCacheIndicator online cachedReadings={1} pendingSync={0} />)
  fireEvent.click(screen.getByRole('button'))
  expect(screen.queryByText('Instrument:')).not.toBeInTheDocument()
  expect(screen.queryByText('Revision:')).not.toBeInTheDocument()
  expect(screen.queryByText('Collaboration:')).not.toBeInTheDocument()

  rerender(
    <OfflineCacheIndicator
      online
      cachedReadings={1}
      pendingSync={0}
      instrumentLabel="Leica TS16"
      revision="7"
      collaboration="2 surveyors"
    />,
  )
  expect(screen.getByText('Instrument:')).toBeInTheDocument()
  expect(screen.getByText('Leica TS16')).toBeInTheDocument()
  expect(screen.getByText('Revision:')).toBeInTheDocument()
  expect(screen.getByText('Collaboration:')).toBeInTheDocument()
})
