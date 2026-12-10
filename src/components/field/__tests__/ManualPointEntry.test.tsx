import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ManualPointEntry } from '../ManualPointEntry'

const renderEntry = (onCapture = jest.fn(async () => true), disabled = false, disabledReason?: string) =>
  render(<ManualPointEntry nextPointId="P7" disabled={disabled} disabledReason={disabledReason} onCapture={onCapture} />)

const openAndFill = (easting = '500123.456', northing = '9850123.456', elevation = '30.5') => {
  fireEvent.click(screen.getByRole('button', { name: /Manual point entry/ }))
  fireEvent.change(screen.getByLabelText('Easting (manual entry)'), { target: { value: easting } })
  fireEvent.change(screen.getByLabelText('Northing (manual entry)'), { target: { value: northing } })
  if (elevation) fireEvent.change(screen.getByLabelText('Elevation (manual entry, optional)'), { target: { value: elevation } })
}

test('records typed coordinates and reports the delivered point', async () => {
  const onCapture = jest.fn(async () => true)
  renderEntry(onCapture)
  openAndFill()
  fireEvent.click(screen.getByRole('button', { name: 'Record P7 (manual)' }))
  await waitFor(() => expect(onCapture).toHaveBeenCalledWith({ easting: 500123.456, northing: 9850123.456, elevation: 30.5 }))
  expect(await screen.findByText(/Recorded P7 from manual entry/)).toBeInTheDocument()
})

test('records a point without elevation when the height is unknown', async () => {
  const onCapture = jest.fn(async () => true)
  renderEntry(onCapture)
  openAndFill('1000', '2000', '')
  fireEvent.click(screen.getByRole('button', { name: 'Record P7 (manual)' }))
  await waitFor(() => expect(onCapture).toHaveBeenCalledWith({ easting: 1000, northing: 2000 }))
})

test('non-numeric input keeps the record action disabled instead of storing junk', () => {
  renderEntry()
  openAndFill('not-a-number', '2000')
  expect(screen.getByRole('button', { name: 'Record P7 (manual)' })).toBeDisabled()
})

test('shows the disabled reason instead of failing silently when setup is missing', () => {
  renderEntry(jest.fn(async () => true), true, 'Finish station setup first')
  fireEvent.click(screen.getByRole('button', { name: /Manual point entry/ }))
  expect(screen.getByText('Finish station setup first')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Easting (manual entry)'), { target: { value: '500123.456' } })
  fireEvent.change(screen.getByLabelText('Northing (manual entry)'), { target: { value: '9850123.456' } })
  expect(screen.getByRole('button', { name: 'Record P7 (manual)' })).toBeDisabled()
})

test('a refused capture stays on screen with its reason instead of clearing the entry', async () => {
  const onCapture = jest.fn(async () => false)
  renderEntry(onCapture)
  openAndFill()
  fireEvent.click(screen.getByRole('button', { name: 'Record P7 (manual)' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/was not recorded/)
  expect(screen.getByLabelText('Easting (manual entry)')).toHaveValue('500123.456')
})
