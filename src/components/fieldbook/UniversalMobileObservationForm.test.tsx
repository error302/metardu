import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  UniversalMobileObservationForm,
  MOBILE_OBSERVATION_METHOD_IDS,
  type MobileObservationMethod,
} from './UniversalMobileObservationForm'

jest.mock('./BeaconPhotoCapture', () => ({ BeaconPhotoCapture: () => null }))
jest.mock('./RapidPointKeypad', () => ({ RapidPointKeypad: () => null }))
jest.mock('@/components/shared/VoiceDictationButton', () => ({ VoiceDictationButton: () => null }))

it('shows a save failure, retains the observation and reuses its ID on retry', async () => {
  const onAdd = jest.fn<Promise<void>, [Record<string, string>, unknown[]]>().mockRejectedValueOnce(new Error('Device storage full')).mockResolvedValue(undefined)
  const onClose = jest.fn()
  render(<UniversalMobileObservationForm surveyType="leveling" initialValues={{ id: 'reading-1', station: 'TP1', bs: '1.023', is: '', fs: '', remarks: 'Road edge' }} onAdd={onAdd} onClose={onClose} />)
  for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save Reading' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Device storage full')
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save Reading' }))
  await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(2))
  expect(onAdd.mock.calls[0][0]).toEqual(onAdd.mock.calls[1][0])
  expect(onAdd.mock.calls[1][0]).toMatchObject({ id: 'reading-1', bs: '1.023', remarks: 'Road edge' })
  await waitFor(() => expect(onClose).toHaveBeenCalled())
})

it('keeps face observations that are not exposed by the mobile editor', async () => {
  const onAdd = jest.fn<Promise<void>, [Record<string, string>, unknown[]]>().mockResolvedValue(undefined)
  render(<UniversalMobileObservationForm surveyType="traverse" initialValues={{ id: 'leg-1', station: 'CP2', bearing: '45.5', slopeDist: '50.010', vaDeg: '90', hclDeg: '45', hclMin: '30', hclSec: '1', hcrDeg: '225', vaMin: '0', vaSec: '2', remarks: '' }} onAdd={onAdd} onClose={() => {}} />)
  for (let i = 0; i < 5; i++) fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save Reading' }))
  await waitFor(() => expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: 'leg-1', hclSec: '1', hcrDeg: '225', vaSec: '2' }), []))
})

/** Walk every wizard screen of one method and return the visible field labels. */
function labelsFor(method: MobileObservationMethod): string[] {
  const view = render(<UniversalMobileObservationForm surveyType={method} onAdd={jest.fn()} onClose={jest.fn()} />)
  const labels = new Set<string>()
  const stepCount = view.container.querySelectorAll('[aria-label^="Go to step"]').length
  for (let step = 1; step <= stepCount; step++) {
    fireEvent.click(view.getByRole('button', { name: `Go to step ${step}` }))
    for (const label of Array.from(view.container.querySelectorAll('label'))) {
      labels.add((label.textContent ?? '').replace(/^\d+\s*/, '').replace(/\s*\*$/, '').trim())
    }
  }
  view.unmount()
  return Array.from(labels)
}

const METHOD_FIELDS: Record<MobileObservationMethod, { has: string[]; not: string[] }> = {
  leveling: { has: ['Backsight (BS)', 'Intermediate (IS)', 'Foresight (FS)'], not: ['Feature Code', 'Fix Quality', 'Target / Design Point'] },
  traverse: { has: ['Slope Distance', 'Vertical Angle (°)'], not: ['Feature Code', 'Antenna Height (m)', 'Shot Point ID'] },
  control: { has: ['Instrument Height', 'Target Height'], not: ['Occupied Station', 'Measured Deviation', 'Feature Code'] },
  detail: { has: ['Feature Code', 'Northing', 'Easting'], not: ['Backsight (BS)', 'Fix Quality', 'Target / Design Point'] },
  gnss: { has: ['Fix Quality', 'Antenna Height (m)', 'Latitude'], not: ['Backsight (BS)', 'Target / Design Point', 'Shot Point ID'] },
  radiation: { has: ['Occupied Station', 'Shot Point ID', 'Orientation / Reference Bearing'], not: ['Target / Design Point', 'Feature Code', 'Fix Quality'] },
  stakeout: { has: ['Target / Design Point', 'Measured Deviation', 'Design Northing'], not: ['Occupied Station', 'Backsight (BS)', 'Fix Quality'] },
}

it('renders each registry method with its own contextual fields', () => {
  expect(MOBILE_OBSERVATION_METHOD_IDS).toHaveLength(Object.keys(METHOD_FIELDS).length)
  for (const method of MOBILE_OBSERVATION_METHOD_IDS) {
    const labels = labelsFor(method)
    for (const expected of METHOD_FIELDS[method].has) expect(labels).toContain(expected)
    for (const forbidden of METHOD_FIELDS[method].not) expect(labels).not.toContain(forbidden)
  }
})

it('keeps an entered zero distinct from a blank unknown reading', async () => {
  const onAdd = jest.fn<Promise<void>, [Record<string, string>, unknown[]]>().mockResolvedValue(undefined)
  render(<UniversalMobileObservationForm surveyType="leveling" initialValues={{ station: 'TP1', bs: '0', is: '', fs: '' }} onAdd={onAdd} onClose={jest.fn()} />)
  for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save Reading' }))
  await waitFor(() => expect(onAdd).toHaveBeenCalled())
  expect(onAdd.mock.calls[0][0]).toMatchObject({ bs: '0', is: '', fs: '' })
})

it('keeps the form open and shows an inline error for a non-finite reading', () => {
  const onAdd = jest.fn()
  render(<UniversalMobileObservationForm surveyType="leveling" initialValues={{ station: 'TP1', bs: '1e999' }} onAdd={onAdd} onClose={jest.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByRole('alert')).toHaveTextContent('finite number')
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2')
  expect(onAdd).not.toHaveBeenCalled()
})

it('reports capture-only methods as not evaluated instead of a verdict', () => {
  render(
    <UniversalMobileObservationForm
      surveyType="stakeout"
      initialValues={{ targetId: 'STK-1', designNorthing: '0', measuredNorthing: '1' }}
      onAdd={jest.fn()}
      onClose={jest.fn()}
    />,
  )
  expect(screen.getByText('Not evaluated')).toBeInTheDocument()
  expect(screen.getByText(/Capture only\. METARDU records this observation/)).toBeInTheDocument()
})

it('shows not evaluated when a book check lacks its input', () => {
  render(<UniversalMobileObservationForm surveyType="leveling" onAdd={jest.fn()} onClose={jest.fn()} />)
  expect(screen.getByText('Not evaluated')).toBeInTheDocument()
})
