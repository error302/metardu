/** @jest-environment jsdom */
import React from 'react'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import Area from '../area/page'
import Level from '../leveling/page'
import GNSS from '../gnss/page'
import Monitoring from '../deformation-monitoring/page'
import { useGCPValidation } from '../gcp-validation/useGCPValidation'
import { checkDeviations } from '@/lib/compute/asBuiltDeviation'
import { deviationReportToCsv } from '@/lib/compute/asBuiltDeviationCsv'

jest.mock('@/components/shared/PageHeader', () => ({ PageHeader: () => null }))
jest.mock('@/components/gnss/GNSSProcessingPanel', () => () => null)
jest.mock('@/components/SolutionStepsRenderer', () => () => null)
jest.mock('@/lib/analytics/events', () => ({ trackEvent: jest.fn() }))
jest.mock('@/lib/i18n/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }))
const fixtureGrid = 'EPSG:32737'
const mockSave = jest.fn<void, [Buffer]>()
jest.mock('jspdf', () => {
  const { jsPDF } = jest.requireActual<typeof import('jspdf')>('jspdf')
  return { __esModule: true, default: function (options: object) {
    const doc = new jsPDF(options)
    Object.defineProperty(doc, 'save', { value: () => mockSave(Buffer.from(doc.output('arraybuffer'))) })
    return doc
  } }
})
function save(name: string, data: string | Buffer) {
  const out = process.env.METARDU_TERRAIN_QA_DIR
  if (out) writeFileSync(join(out, name), data)
}
function fill(values: (string | number | null)[]) {
  const inputs = document.querySelectorAll('input,textarea')
  values.forEach((value, i) => {
    if (value !== null) fireEvent.change(inputs[i], { target: { value: String(value) } })
  })
}
const click = (text: string) => fireEvent.click(screen.getByText(text))
async function pdf(name: string) {
  mockSave.mockClear()
  click('toolUI.exportPdf')
  await waitFor(() => expect(mockSave).toHaveBeenCalled())
  const bytes = mockSave.mock.calls[0][0]
  expect(bytes.toString('ascii', 0, 4)).toBe('%PDF')
  save(name, bytes)
}
async function capture(action: () => void) {
  const previous = URL.createObjectURL
  const revoke = URL.revokeObjectURL
  const anchor = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  let file: Blob | undefined
  URL.createObjectURL = (b: Blob | MediaSource) => { file = b as Blob; return 'blob:qa' }
  URL.revokeObjectURL = () => undefined
  try {
    action()
    if (!file) throw Error('Missing CSV')
    const reader = new FileReader()
    const text = new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
    })
    reader.readAsText(file)
    return await text
  } finally {
    anchor.mockRestore()
    URL.createObjectURL = previous
    URL.revokeObjectURL = revoke
  }
}
it('exports the parcel calculation and invalidates it after an edit', async () => {
  render(<Area />)
  fill([9550000,550000,9550040,550000,9550040,550060,9550000,550060,'Synthetic QA parcel',fixtureGrid,'R01'])
  click('toolUI.calculateArea')
  await pdf('Parcel.pdf')
  fill([''])
  expect(screen.queryByText('toolUI.exportPdf')).toBeNull()
})
it('rejects a crossing parcel before issue', () => {
  render(<Area />)
  fill([0,0,40,60,0,60,40,0])
  click('toolUI.calculateArea')
  expect(screen.getByText(/crossing/)).toBeTruthy()
  expect(screen.queryByText('toolUI.exportPdf')).toBeNull()
})
it('exports the benchmark run', async () => {
  render(<Level />)
  for (let i=0;i<3;i++) click('toolUI.addReading')
  fill([100,100.5,0.25,'QA R01 / BM-A to BM-B / synthetic local datum',1.5,null,1.2,1,1.4,1.6,null,.998])
  click('toolUI.calculate')
  await pdf('Levelling.pdf')
})
it('exports the base-local vector', async () => {
  render(<GNSS />)
  click('toolUI.addPoint')
  fill(['QA-BASE',100,0,37,0,37,100,'QA-EAST',0,37.01,102,.003])
  click('Calculate Baseline')
  const csv = await capture(() => click('Download baseline CSV'))
  expect(csv).toContain('90.00000000')
  expect(csv).toContain('0.003,,')
  save('Baseline.csv', csv)
})
it('exports settlement and resets after a change', async () => {
  render(<Monitoring />)
  const epoch = (year: number, height: number) => JSON.stringify({ label: 'QA ' + year, epoch: year,
    monuments: [{ monumentId: 'DM-01', latitude: -1, longitude: 37, height, frame: 'ITRF2014', epoch: year, sigmaE: .002, sigmaN: .002 }] })
  fill([epoch(2024,1500), epoch(2025,1499.975), .1, .01])
  click('Compare Epochs')
  const csv = await capture(() => click('Download comparison CSV'))
  // Both epochs are propagated to the common reference epoch.
  expect(Number(csv.split('\n')[1].split(',')[8])).toBeCloseTo(-25, 2)
  save('Settlement.csv', csv)
  fill([''])
  expect(screen.queryByText('Download comparison CSV')).toBeNull()
})
it('exports drone errors and invalidates when reference changes', async () => {
  const { result } = renderHook(useGCPValidation)
  act(() => result.current.loadSampleGCPs())
  act(() => result.current.setResidualText('#point x(m) y(m) z(m) error(px)\nGCP-01 484500.030 9863100.040 120.510 0.5\nGCP-02 484749.970 9863249.960 118.240 0.5\nGCP-03 485000.030 9863400.040 115.810 0.5'))
  act(() => result.current.handleParseResiduals())
  act(() => result.current.handleRunValidation())
  const csv = await capture(result.current.handleExportCSV)
  expect(csv).toContain('0.0500,0.0100')
  save('Control-checks.csv', csv)
  act(() => result.current.setUtmZone(37))
  expect(result.current.validationSummary).toBeNull()
})
it('exports stable differences at inclusive limits', () => {
  const report = checkDeviations([{ chainage: 0, elevation: 100 }, { chainage: 100, elevation: 101 }],
    [4,-8,15,-5,-10].map((mm,i) => ({ id: 'QA'+i, chainage: 20*i, elevation: Number((100 + .2*i + mm/1000).toFixed(3)) })),
    { label: 'Synthetic', passLimit: 5, marginalLimit: 10 })
  const csv = deviationReportToCsv(report, 'Synthetic local benchmark', 'QA only')
  expect(csv).toContain('-0.01,10,MARGINAL')
  save('Construction.csv', csv)
})
