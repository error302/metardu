/** @jest-environment jsdom */
import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ColumnMappingImport } from '@/components/cadastral/ColumnMappingImport'
import type { FieldCodeDefinition } from '@/lib/engine/fieldToFinish'

const CSV = [
  'Point,Easting,Northing,Code',
  '1,100.000,200.000,MB',
  '2,110.000,200.000,MB',
  '3,110.000,210.000,MB',
  '4,100.000,210.000,MB',
  '1,100.000,200.000,MB',
].join('\n')

async function uploadCsv(content = CSV, name = 'observations.csv') {
  const input = screen.getByLabelText('Choose a CSV or TXT file')
  const file = new File([content], name, { type: 'text/csv' })
  fireEvent.change(input, { target: { files: [file] } })
}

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
  it('maps headers, previews rows and generates linework from the active code table', async () => {
    render(<ColumnMappingImport />)
    await uploadCsv()

    await waitFor(() => expect(screen.getByText(/Ready to import/i)).toBeInTheDocument())
    expect(screen.getAllByText('100.000').length).toBeGreaterThan(0)
    expect(screen.getAllByText('200.000').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: /Generate Linework Preview/i }))

    expect(await screen.findByText('4. Generated Linework')).toBeInTheDocument()
    expect(screen.getByText('Features')).toBeInTheDocument()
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
})
