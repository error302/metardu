import { fireEvent, render, screen, within } from '@testing-library/react'
import { ControlBook } from './ControlBook'

test('rejecting a control shot leaves computed coordinates on the matching point', () => {
  const shot = { instrumentHeight: '1.500', targetHeight: '1.500', bearing: '90', verticalAngle: '0', slopeDistance: '10', remarks: '' }
  const rows = [
    { ...shot, id: 'first', pointId: 'P1' },
    { ...shot, id: 'rejected', pointId: 'P2', rejected: true, rejectedReason: 'Prism moved' },
    { ...shot, id: 'last', pointId: 'P3' },
  ]
  const onRestore = jest.fn()
  render(
    <ControlBook
      t={(key) => key}
      station={{ name: 'STN1', e: '1000', n: '2000', z: '30' }}
      setStation={jest.fn()}
      rows={rows}
      setRows={jest.fn()}
      onRestore={onRestore}
      computed={{ ok: true, rows: [
        { id: 'first', computed: { easting: 1010, northing: 2000, elevation: 30 } },
        { id: 'last', computed: { easting: 1020, northing: 2000, elevation: 30 } },
      ] }}
    />,
  )

  const [, first, rejected, last] = screen.getAllByRole('row')
  expect(within(first).getByText('1010.0000')).toBeInTheDocument()
  expect(within(rejected).getAllByText('—')).toHaveLength(3)
  expect(within(rejected).getByText('Rejected: Prism moved')).toBeInTheDocument()
  expect(within(last).getByText('1020.0000')).toBeInTheDocument()
  fireEvent.click(within(rejected).getByRole('button', { name: 'common.restore' }))
  expect(onRestore).toHaveBeenCalledWith('rejected')
})
