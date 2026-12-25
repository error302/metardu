/** @jest-environment jsdom */
import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ColumnMappingImport } from '@/components/cadastral/ColumnMappingImport'
import { importGeoPackage } from '@/lib/import/geopackageImport'
import type { GeometryImportReport } from '@/lib/import/geometryImport'
import type { FieldCodeDefinition } from '@/lib/engine/fieldToFinish'

jest.mock('@/lib/import/geopackageImport', () => ({
  importGeoPackage: jest.fn(),
}))

const mockImportGeoPackage = jest.mocked(importGeoPackage)

const CSV = [
  'Point,Easting,Northing,Code',
  '1,100.000,200.000,MB',
  '2,110.000,200.000,MB',
  '3,110.000,210.000,MB',
  '4,100.000,210.000,MB',
  '1,100.000,200.000,MB',
].join('\n')

async function uploadFile(content = CSV, name = 'observations.csv', type = 'text/csv') {
  const input = screen.getByLabelText('Choose a CSV, TXT, KML, GPX or GPKG file')
  const file = new File([content], name, { type })
  fireEvent.change(input, { target: { files: [file] } })
}

async function uploadCsv(content = CSV, name = 'observations.csv') {
  await uploadFile(content, name, 'text/csv')
}

const KML_FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <Placemark>
      <name>Beacon B1</name>
      <ExtendedData><Data name="code"><value>BM</value></Data><Data name="elevation"><value>1700.5</value></Data></ExtendedData>
      <Point><coordinates>36.82,-1.28,1700.5</coordinates></Point>
    </Placemark>
    <Placemark>
      <name>Building 1</name>
      <Polygon><outerBoundaryIs><LinearRing><coordinates>
        36.8200,-1.2800,0 36.8300,-1.2800,0 36.8300,-1.2900,0 36.8200,-1.2900,0 36.8200,-1.2800,0
      </coordinates></LinearRing></outerBoundaryIs></Polygon>
    </Placemark>
  </Document>
</kml>`

const GPX_FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Metardu">
  <wpt lat="-1.2800" lon="36.8200"><name>BM1</name><sym>Benchmark</sym><type>monument</type></wpt>
  <rte>
    <name>Fence Route</name>
    <type>boundary</type>
    <rtept lat="-1.2800" lon="36.8200"/>
    <rtept lat="-1.2900" lon="36.8300"/>
    <rtept lat="-1.2800" lon="36.8400"/>
  </rte>
</gpx>`

beforeEach(() => {
  jest.restoreAllMocks()
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  }))
})

describe('ColumnMappingImport', () => {
  it('refuses incomplete and malformed coordinates instead of substituting zero', async () => {
    render(<ColumnMappingImport />)
    await uploadCsv('Point,Easting,Northing,Code\nP1,0,10,FNC\nP2,3, ,FNC\nP3,2m,12,FNC')
    expect(await screen.findByText(/2 rows have missing or invalid coordinates/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Generate Linework Preview/i })).toBeDisabled()
    expect(screen.queryByText('P2')).not.toBeInTheDocument()
  })

  it('maps headers, previews rows and generates linework from the active code table', async () => {
    render(<ColumnMappingImport />)
    await uploadCsv()

    await waitFor(() => expect(screen.getByText(/Ready to import/i)).toBeInTheDocument())
    expect(screen.getAllByText('100.000').length).toBeGreaterThan(0)
    expect(screen.getAllByText('200.000').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: /Generate Linework Preview/i }))

    expect(await screen.findByText('4. Generated Linework')).toBeInTheDocument()
    expect(screen.getByText('Features')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Export DXF/i })).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: /checked the working grid/i }))
    expect(screen.getByRole('button', { name: /Export DXF/i })).toBeEnabled()
  })

  it('uses a custom code library and exports a DXF download', async () => {
    const customTable: FieldCodeDefinition[] = [
      {
        code: 'ZZZ',
        label: 'Custom Line',
        layer: 'CUSTOM_LAYER',
        lineType: 'Dashed',
        colorIndex: 3,
        symbol: 'none',
        symbolSize: 0,
        closeable: false,
        category: 'infrastructure',
        connectMode: 'sequential',
      },
    ]
    const createObjectURL = jest.fn().mockReturnValue('blob:dxf')
    const revokeObjectURL = jest.fn()
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true })
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('field-to-finish-observations.dxf')
    })

    render(<ColumnMappingImport codeTable={customTable} libraryName="Custom Co" />)
    await uploadCsv('Point,Easting,Northing,Code\n1,0,0,ZZZ\n2,10,0,ZZZ\n')

    await waitFor(() => expect(screen.getByText(/Ready to import/i)).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /Generate Linework Preview/i }))
    await screen.findByText('4. Generated Linework')

    expect(screen.getAllByText('CUSTOM_LAYER').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('checkbox', { name: /checked the working grid/i }))
    fireEvent.click(screen.getByRole('button', { name: /Export DXF/i }))
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:dxf')
  })

  it('clears the form when Import Another File is selected', async () => {
    render(<ColumnMappingImport />)
    await uploadCsv()
    await waitFor(() => expect(screen.getByText(/Ready to import/i)).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /Generate Linework Preview/i }))
    await screen.findByText('4. Generated Linework')
    fireEvent.click(screen.getByRole('button', { name: /Import Another File/i }))
    expect(screen.queryByText('4. Generated Linework')).not.toBeInTheDocument()
    expect(screen.queryByText(/Ready to import/i)).not.toBeInTheDocument()
  })

  it('loads a KML file, converts features to projected points and generates linework', async () => {
    render(<ColumnMappingImport />)
    await uploadFile(KML_FIXTURE, 'survey.kml', 'application/vnd.google-earth.kml+xml')

    await waitFor(() => expect(screen.getByText('2 source features')).toBeInTheDocument())
    expect(screen.getByText(/UTM Zone 37S/i)).toBeInTheDocument()
    expect(screen.queryByText('2. Map Columns')).not.toBeInTheDocument()
    expect(screen.getByText('Beacon B1')).toBeInTheDocument()
    expect(screen.getByText('BM')).toBeInTheDocument()
    expect(screen.getByText(/Building 1 #1/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Generate Linework Preview/i }))
    await screen.findByText('4. Generated Linework')
    expect(screen.getByText('PARCEL_BDY')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Export DXF/i })).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: /checked the working grid/i }))
    expect(screen.getByRole('button', { name: /Export DXF/i })).toBeEnabled()
  })

  it('loads a GPX file and generates linework from its route', async () => {
    render(<ColumnMappingImport />)
    await uploadFile(GPX_FIXTURE, 'field.gpx', 'application/gpx+xml')

    await waitFor(() => expect(screen.getByText('2 source features')).toBeInTheDocument())
    expect(screen.getByText('BM1')).toBeInTheDocument()
    expect(screen.getByText(/Fence Route #1/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Generate Linework Preview/i }))
    await screen.findByText('4. Generated Linework')
    expect(screen.getByText('PARCEL_BDY')).toBeInTheDocument()
    expect(screen.getByText('Source Features')).toBeInTheDocument()
  })

  it('shows KML import errors and keeps the preview hidden for an invalid file', async () => {
    render(<ColumnMappingImport />)
    await uploadFile('<not-kml></not-kml>', 'broken.kml', 'application/vnd.google-earth.kml+xml')

    await waitFor(() => expect(screen.getByText('Import errors:')).toBeInTheDocument())
    expect(screen.getByRole('alert')).toHaveTextContent(/KML is not valid XML|Not a KML document/i)
    expect(screen.queryByText('3. Preview & Import')).not.toBeInTheDocument()
  })

  it('loads a GeoPackage file through the feature reader and generates linework', async () => {
    const report: GeometryImportReport = {
      sourceFormat: 'geopackage',
      features: [
        {
          id: 'features-1',
          sourceIndex: 0,
          geometry: {
            type: 'Polygon',
            coordinates: [[[36.82, -1.28], [36.83, -1.28], [36.83, -1.29], [36.82, -1.29], [36.82, -1.28]]],
          },
          properties: { name: 'Building 1', code: null },
        },
      ],
      errors: [],
      warnings: [],
      skipped: [],
      truncated: false,
      metadata: { srsId: 4326, byteLength: 1024 },
    }
    mockImportGeoPackage.mockResolvedValue(report)

    render(<ColumnMappingImport />)
    await uploadFile('fake-gpkg-bytes', 'survey.gpkg', 'application/geopackage+sqlite3')

    await waitFor(() => expect(screen.getByText('1 source features')).toBeInTheDocument())
    expect(mockImportGeoPackage).toHaveBeenCalledTimes(1)
    expect(mockImportGeoPackage.mock.calls[0][0]).toBeInstanceOf(Uint8Array)
    expect(screen.getByText(/EPSG:4326/i)).toBeInTheDocument()
    expect(screen.getByText(/Building 1 #1/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Generate Linework Preview/i }))
    await screen.findByText('4. Generated Linework')
    expect(screen.getByText('PARCEL_BDY')).toBeInTheDocument()
    expect(screen.getByText('Source Features')).toBeInTheDocument()
  })
})
