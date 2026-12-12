import { fireEvent, render, screen } from '@testing-library/react'
import { QuickAddModal } from './QuickAddModal'

jest.mock('./BeaconPhotoCapture', () => ({
  BeaconPhotoCapture: () => null,
  revokeCapturedPhotos: jest.fn(),
}))
jest.mock('@/components/shared/VoiceDictationButton', () => ({ VoiceDictationButton: () => null }))

it('passes a blank angle as unknown and preserves an entered zero', async () => {
  const onAdd = jest.fn()
  render(<QuickAddModal onAdd={onAdd} onClose={jest.fn()} />)

  fireEvent.change(screen.getByLabelText('From Station'), { target: { value: 'a' } })
  fireEvent.change(screen.getByLabelText('To Station'), { target: { value: '1' } })
  fireEvent.change(screen.getByLabelText('Slope Distance (m)'), { target: { value: '100' } })
  fireEvent.change(screen.getByLabelText('Horiz. Angle (°)'), { target: { value: '0' } })
  fireEvent.click(screen.getByRole('button', { name: /Save Observation/ }))

  expect(onAdd).toHaveBeenCalledWith(
    expect.objectContaining({
      station_from: 'A',
      station_to: '1',
      horizontal_angle: 0,
      vertical_angle: undefined,
      slope_distance: 100,
      target_height: undefined,
      instrument_height: undefined,
    }),
    [],
  )
})

it('keeps the form open and does not save a non-finite measurement', () => {
  const onAdd = jest.fn()
  render(<QuickAddModal onAdd={onAdd} onClose={jest.fn()} />)

  fireEvent.change(screen.getByLabelText('From Station'), { target: { value: 'A' } })
  fireEvent.change(screen.getByLabelText('To Station'), { target: { value: '1' } })
  fireEvent.change(screen.getByLabelText('Slope Distance (m)'), { target: { value: '100' } })
  fireEvent.change(screen.getByLabelText('Vert. Angle (°)'), { target: { value: 'Infinity' } })
  fireEvent.click(screen.getByRole('button', { name: /Save Observation/ }))

  expect(screen.getByRole('alert')).toHaveTextContent('finite number')
  expect(onAdd).not.toHaveBeenCalled()
})
