import { render, screen, within } from '@testing-library/react'
import { FieldbookTable, type FieldbookObservation } from './FieldbookTable'

// The desktop table is a separate branch from the phone record list; keep the
// test focused on the record rendering and the explicit state lines.
jest.mock('@/components/shared/VirtualizedTable', () => ({
  VirtualizedTable: ({ rows, emptyMessage }: { rows: unknown[]; emptyMessage?: string }) => (
    <div data-testid="desktop-table">
      {rows.length === 0 ? emptyMessage : `${rows.length} desktop row(s)`}
    </div>
  ),
}))

const base: FieldbookObservation = {
  id: 'obs-1',
  station: 'STN-01',
  target: 'BM-2',
  angle: '129°15\'20"',
  distance: '48.215',
  height: '1.512',
  remarks: 'North face of the kerb',
  photos: 2,
  status: 'draft',
}

function renderTable(observations: FieldbookObservation[]) {
  return render(
    <FieldbookTable observations={observations} onObservationsChange={jest.fn()} />,
  )
}

test('phone layout renders each row as a readable record with the key method values', () => {
  renderTable([base])
  const list = screen.getByTestId('fieldbook-mobile-list')

  expect(within(list).getByRole('heading', { name: 'STN-01' })).toBeInTheDocument()
  expect(within(list).getByText('Target BM-2')).toBeInTheDocument()
  expect(within(list).getByText('129°15\'20"')).toBeInTheDocument()
  expect(within(list).getByText('48.215')).toBeInTheDocument()
  expect(within(list).getByText('1.512')).toBeInTheDocument()
  expect(within(list).getByText('North face of the kerb')).toBeInTheDocument()
})

test('delivery states are separate, explicit and never a generic Disconnected message', () => {
  renderTable([
    { ...base, id: 'pending', station: 'P-01', syncState: 'pending' },
    { ...base, id: 'local', station: 'P-02', syncState: 'saved-local' },
    { ...base, id: 'delivered', station: 'P-03', syncState: 'delivered' },
  ])
  const list = screen.getByTestId('fieldbook-mobile-list')

  expect(within(list).getByText('Pending sync')).toBeInTheDocument()
  expect(within(list).getByText('Saved locally')).toBeInTheDocument()
  expect(within(list).getByText('Delivered')).toBeInTheDocument()
  expect(within(list).queryByText(/Disconnected/i)).not.toBeInTheDocument()
})

test('a rejected row stays visible with its reason', () => {
  renderTable([
    {
      ...base,
      status: 'flagged',
      reviewState: 'rejected',
      rejectedReason: 'Prism height entered twice',
    },
  ])
  const list = screen.getByTestId('fieldbook-mobile-list')

  expect(within(list).getByText('Rejected')).toBeInTheDocument()
  expect(within(list).getByText(/Prism height entered twice/)).toBeInTheDocument()
  expect(within(list).queryByText('Review required')).not.toBeInTheDocument()
})

test('a superseded row names the revision that replaced it', () => {
  renderTable([{ ...base, supersededBy: 'REV-2' }])
  const list = screen.getByTestId('fieldbook-mobile-list')

  expect(within(list).getByText('Superseded')).toBeInTheDocument()
  expect(within(list).getByText(/by REV-2/)).toBeInTheDocument()
})

test('deleted rows stay out of the active record list, as before', () => {
  renderTable([{ ...base, id: 'gone', station: 'OLD-01', status: 'deleted' }])
  const list = screen.getByTestId('fieldbook-mobile-list')

  expect(within(list).queryByText('OLD-01')).not.toBeInTheDocument()
  expect(within(list).getByText('No observations recorded yet')).toBeInTheDocument()
})
