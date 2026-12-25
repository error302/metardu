import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SubdivisionReviewDemo } from './SubdivisionReviewDemo'
import { exportSubdivisionDeliverables } from '@/lib/cadastral/subdivisionWorkflow'

jest.mock('@/lib/cadastral/subdivisionWorkflow', () => {
  const actual = jest.requireActual<typeof import('@/lib/cadastral/subdivisionWorkflow')>(
    '@/lib/cadastral/subdivisionWorkflow',
  )
  return {
    ...actual,
    exportSubdivisionDeliverables: jest.fn(async () => ({
      filenames: {
        planPdf: 'JOB-DEMO-01-A-plan-draft.pdf',
        planSetPdf: 'JOB-DEMO-01-A-plan-set-draft.pdf',
        boundaryScheduleCsv: 'JOB-DEMO-01-A-boundary-schedule.csv',
        lotRegisterCsv: 'JOB-DEMO-01-A-lot-register.csv',
        dxf: 'JOB-DEMO-01-A-boundary-draft.dxf',
        landXml: 'JOB-DEMO-01-A-boundary-draft.xml',
        geojson: 'JOB-DEMO-01-A-parcels-draft.geojson',
        annotationsCsv: 'JOB-DEMO-01-A-annotations.csv',
        qaQcReportJson: 'JOB-DEMO-01-A-qa-qc.json',
        manifestJson: 'JOB-DEMO-01-A-manifest.json',
      },
      planPdf: new Uint8Array([37, 80, 68, 70]),
      planSetPdf: new Uint8Array([37, 80, 68, 70]),
      boundaryScheduleCsv: 'Plot,Area (m²)\n',
      lotRegisterCsv: 'Plot,Parcel number\n',
      dxf: 'DXF',
      landXml: '<LandXML />',
      geojson: '{"type":"FeatureCollection","features":[]}',
      annotationsCsv: 'Type,Annotation ID\n',
      qaQcReportJson: '{}',
      manifestJson: '{}',
      companyTemplate: {
        id: 'metardu-company-draft',
        name: 'METARDU draft template',
        companyName: 'METARDU',
        companyAddress: '',
        companyContact: '',
        surveyorName: '',
        registrationNo: '',
        accentColor: '#12624e',
        footerNote: '',
        includeSchedules: true,
        includeAnnotations: true,
        includeAuditTrail: true,
      },
      deliverableAnnotations: { automatic: [], manual: [], all: [] },
    })),
  }
})

const mockedExport = exportSubdivisionDeliverables as jest.MockedFunction<
  typeof exportSubdivisionDeliverables
>

describe('SubdivisionReviewDemo', () => {
  beforeEach(() => {
    localStorage.clear()
    mockedExport.mockClear()
    Object.defineProperty(URL, 'createObjectURL', {
      writable: true,
      value: jest.fn(() => 'blob:demo'),
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      writable: true,
      value: jest.fn(),
    })
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('runs the synthetic four-lot subdivision and shows computed areas, lots and QA checks', () => {
    render(<SubdivisionReviewDemo />)
    expect(screen.getByText('Draft outputs complete')).toBeTruthy()
    expect(screen.getByText('1800.0000 m²')).toBeTruthy()
    expect(screen.getByText('600.0000 m²')).toBeTruthy()
    expect(screen.getByText('2400.0000 m²')).toBeTruthy()
    expect(screen.getAllByText('BLK7-01').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Mwavumbo Family Trust').length).toBeGreaterThan(0)
    expect(
      screen.getByText('No reconciliation exceptions reported for the current inputs.'),
    ).toBeTruthy()
    expect(screen.getByText(/23 schedule rows for 4 plot\(s\) plus the road reserve/)).toBeTruthy()
    const scheduleTable = screen.getByRole('table', { name: 'Boundary schedule rows' })
    expect(scheduleTable).toBeTruthy()
    expect(screen.getAllByText('Grid azimuth (deg)').length).toBeGreaterThan(0)
    expect(within(scheduleTable).getAllByText('ROAD').length).toBe(7)
  })

  it('reports injected blocking defects and returns to a complete draft when removed', () => {
    render(<SubdivisionReviewDemo />)
    const missing = screen.getByLabelText(/Comparison parcel with no parcel number/)
    fireEvent.click(missing)
    expect(screen.getByText('Draft not ready — resolve checks')).toBeTruthy()
    expect(screen.getByText(/cadastral\.register\.missing_number/)).toBeTruthy()
    expect(screen.getByText(/Blocking — source correction and fresh scan required/)).toBeTruthy()
    expect(screen.queryByText('Record waiver')).toBeNull()

    fireEvent.click(missing)
    expect(screen.getByText('Draft outputs complete')).toBeTruthy()
    expect(
      screen.getByText('No reconciliation exceptions reported for the current inputs.'),
    ).toBeTruthy()
  })

  it('detects duplicate, overlap, gap and degenerate comparison records', () => {
    render(<SubdivisionReviewDemo />)
    for (const label of [
      /Duplicate representation of Plot 1/,
      /Overlap of 2 m into Plot 1/,
      /Sliver gap of 0.02 m/,
      /Degenerate comparison ring/,
    ]) {
      fireEvent.click(screen.getByLabelText(label))
    }
    expect(screen.getAllByText(/cadastral\.duplicate\.exact_polygon/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/cadastral\.topology\.overlap/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/cadastral\.topology\.sliver_gap/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/cadastral\.geometry\.degenerate/).length).toBeGreaterThan(0)
    expect(screen.getByText('Draft not ready — resolve checks')).toBeTruthy()
  })

  it('records an append-only advisory waiver and allows reopening', () => {
    render(<SubdivisionReviewDemo />)
    fireEvent.click(screen.getByLabelText(/Near-duplicate of Plot 3/))
    expect(screen.getByText(/cadastral\.duplicate\.near_polygon/)).toBeTruthy()

    const waive = screen.getByText('Record waiver') as HTMLButtonElement
    expect(waive.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Reviewer'), { target: { value: 'R. Surveyor' } })
    fireEvent.change(screen.getByLabelText(/Reason \(required to waive\)/), {
      target: { value: 'Confirmed superseded representation in the synthetic demo' },
    })
    fireEvent.click(waive)
    expect(screen.getByText(/advisory \/ waived/)).toBeTruthy()
    expect(screen.getByText(/waive by R\. Surveyor/)).toBeTruthy()
    expect(screen.getByText('Reopen')).toBeTruthy()

    fireEvent.click(screen.getByText('Reopen'))
    expect(screen.getByText(/advisory \/ open/)).toBeTruthy()
  })

  it('reports invalid annotation targets through the QA/QC result', () => {
    render(<SubdivisionReviewDemo />)
    fireEvent.change(screen.getByLabelText('Target'), { target: { value: 'plot' } })
    fireEvent.change(screen.getByLabelText(/Target id \(plot or vertex\)/), {
      target: { value: 'UNKNOWN-99' },
    })
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Check beacon 99' } })
    fireEvent.click(screen.getByText('Add annotation'))
    expect(screen.getByText(/targets an unknown plot/)).toBeTruthy()
    expect(screen.getByText('Draft not ready — resolve checks')).toBeTruthy()
  })

  it('prepares a draft PDF download from the current result', async () => {
    render(<SubdivisionReviewDemo />)
    fireEvent.click(screen.getByText('Plan PDF (A3 draft)'))
    await waitFor(() => expect(mockedExport).toHaveBeenCalledTimes(1))
    expect(URL.createObjectURL).toHaveBeenCalled()
    expect(
      await screen.findByText('Prepared draft file: JOB-DEMO-01-A-plan-draft.pdf'),
    ).toBeTruthy()
  })

  it('shows automatic annotations and prepares a plan set with the company template', async () => {
    render(<SubdivisionReviewDemo />)
    expect(screen.getByText('Automatic annotations (9)')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Company name'), {
      target: { value: 'Acme Surveys' },
    })
    fireEvent.click(screen.getByText('Plan set PDF (vector)'))
    await waitFor(() => expect(mockedExport).toHaveBeenCalledTimes(1))
    const exportCall = mockedExport.mock.calls[0]
    expect(exportCall[1]?.companyTemplate?.companyName).toBe('Acme Surveys')
    expect(
      await screen.findByText('Prepared draft file: JOB-DEMO-01-A-plan-set-draft.pdf'),
    ).toBeTruthy()
    await waitFor(() => {
      const stored = JSON.parse(
        localStorage.getItem('metardu_company_deliverable_template') || '{}',
      ) as { companyName?: string }
      expect(stored.companyName).toBe('Acme Surveys')
    })
  })
})
