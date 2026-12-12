import { render, screen, within } from '@testing-library/react'
import { FieldbookSessionHeader } from './FieldbookSessionHeader'
import { EMPTY_FIELDBOOK_SESSION, type FieldbookSession } from '@/app/fieldbook/types'

const session: FieldbookSession = {
  ...EMPTY_FIELDBOOK_SESSION,
  date: '2026-12-12',
  party: 'Survey crew A',
  instrumentMake: 'Leica',
  instrumentModel: 'TS16',
  crs: 'EPSG:32737',
}

test('one primary line names the book, method and recorded session', () => {
  render(
    <FieldbookSessionHeader
      session={session}
      onChange={jest.fn()}
      projectName="Mwavumbo pilot"
      bookName="Block 4 traverse"
      methodLabel="Traverse"
    />,
  )

  const primary = screen.getByTestId('fieldbook-session-primary')
  expect(primary).toHaveTextContent('Mwavumbo pilot · Block 4 traverse · Traverse · Date 2026-12-12')
  expect(primary).toHaveTextContent('Leica TS16')
  expect(primary).toHaveTextContent('CRS EPSG:32737')
})

test('instrument, local save, cloud sync and revision are separate channels', () => {
  render(
    <FieldbookSessionHeader
      session={session}
      onChange={jest.fn()}
      status={{
        instrument: { state: 'disconnected' },
        localSave: 'saved',
        cloudSync: 'pending',
        revision: '7',
      }}
    />,
  )

  const status = screen.getByTestId('fieldbook-session-status')
  expect(within(status).getByText('Instrument disconnected')).toBeInTheDocument()
  expect(within(status).getByText('Saved locally')).toBeInTheDocument()
  expect(within(status).getByText('Cloud sync pending')).toBeInTheDocument()
  expect(within(status).getByText('Revision 7')).toBeInTheDocument()
})

test('no generic Disconnected message when no instrument or socket is in use', () => {
  render(<FieldbookSessionHeader session={session} onChange={jest.fn()} />)

  expect(screen.queryByTestId('fieldbook-session-status')).not.toBeInTheDocument()
  expect(screen.queryByText(/Disconnected/i)).not.toBeInTheDocument()
})

test('collaboration appears only when supplied, and delivered is distinct from saved', () => {
  const { rerender } = render(
    <FieldbookSessionHeader
      session={session}
      onChange={jest.fn()}
      status={{ localSave: 'saved', cloudSync: 'delivered' }}
    />,
  )

  const status = screen.getByTestId('fieldbook-session-status')
  expect(within(status).getByText('Saved locally')).toBeInTheDocument()
  expect(within(status).getByText('Cloud delivered')).toBeInTheDocument()
  expect(within(status).queryByText(/collaboration/i)).not.toBeInTheDocument()

  rerender(
    <FieldbookSessionHeader
      session={session}
      onChange={jest.fn()}
      status={{ collaboration: '2 surveyors' }}
    />,
  )
  expect(within(screen.getByTestId('fieldbook-session-status')).getByText('Live collaboration: 2 surveyors')).toBeInTheDocument()
})
