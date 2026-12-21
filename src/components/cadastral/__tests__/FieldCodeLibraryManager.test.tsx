/** @jest-environment jsdom */
import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { FieldCodeLibraryManager } from '@/components/cadastral/FieldCodeLibraryManager'
import { KENYA_FIELD_CODE_TABLE, type FieldCodeDefinition } from '@/lib/engine/fieldToFinish'

const STORAGE_KEY = 'metardu_field_code_libraries'
const ACTIVE_KEY = 'metardu_active_field_code_library'

interface TestLibrary {
  id?: string
  name: string
  description?: string
  codes: FieldCodeDefinition[]
}

const customCode: FieldCodeDefinition = {
  code: 'ZZZ',
  label: 'Custom Feature',
  layer: 'CUSTOM',
  lineType: 'Dashed',
  colorIndex: 3,
  symbol: 'square',
  symbolSize: 1,
  closeable: false,
  category: 'infrastructure',
  connectMode: 'sequential',
}

beforeEach(() => {
  localStorage.clear()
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

describe('FieldCodeLibraryManager', () => {
  it('loads and keeps an existing saved library instead of overwriting it with the default', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([
      {
        id: 'custom-co',
        name: 'Custom Co',
        description: 'Saved library',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        codes: [customCode],
      },
    ]))
    localStorage.setItem(ACTIVE_KEY, 'custom-co')
    const onLibraryChange = jest.fn((_library: TestLibrary) => {})

    render(<FieldCodeLibraryManager onLibraryChange={onLibraryChange} />)

    await waitFor(() => expect(onLibraryChange).toHaveBeenCalled())
    const calls = onLibraryChange.mock.calls
    const library = calls[calls.length - 1][0]
    expect(library.name).toBe('Custom Co')
    expect(library.codes).toEqual([customCode])
    expect(screen.getByText('ZZZ')).toBeInTheDocument()
  })

  it('adds a new code to the active library and persists it', async () => {
    const onCodesChange = jest.fn((_codes: FieldCodeDefinition[]) => {})
    render(<FieldCodeLibraryManager onCodesChange={onCodesChange} />)

    await waitFor(() => expect(screen.getByText('MB')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /New Code/i }))
    fireEvent.change(screen.getByPlaceholderText('e.g. BLD'), { target: { value: 'bld' } })
    fireEvent.change(screen.getByPlaceholderText('e.g. Building'), { target: { value: 'Building' } })
    fireEvent.change(screen.getByPlaceholderText('e.g. BUILDINGS'), { target: { value: 'BUILDINGS' } })
    fireEvent.click(screen.getByRole('button', { name: /^Add Code$/i }))

    await waitFor(() => expect(screen.getByText('BLD')).toBeInTheDocument())
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as { codes: FieldCodeDefinition[] }[]
    expect(stored[0].codes.some(c => c.code === 'BLD' && c.layer === 'BUILDINGS')).toBe(true)
    const codeCalls = onCodesChange.mock.calls
    const latestCodes = codeCalls[codeCalls.length - 1][0]
    expect(latestCodes.some(c => c.code === 'BLD')).toBe(true)
  })

  it('imports a library from pasted JSON and selects it', async () => {
    const onLibraryChange = jest.fn((_library: TestLibrary) => {})
    render(<FieldCodeLibraryManager onLibraryChange={onLibraryChange} />)

    await waitFor(() => expect(screen.getByText('MB')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Import / Export' }))
    const payload = JSON.stringify({ name: 'Nairobi Office', description: 'Office codes', codes: [customCode] })
    fireEvent.change(screen.getByPlaceholderText('Paste library JSON here...'), { target: { value: payload } })
    fireEvent.click(screen.getByRole('button', { name: 'Import Pasted JSON' }))

    await waitFor(() => expect(screen.getByText(/imported with 1 codes/i)).toBeInTheDocument())
    const importCalls = onLibraryChange.mock.calls
    const latest = importCalls[importCalls.length - 1][0]
    expect(latest.name).toBe('Nairobi Office')
    expect(latest.codes).toEqual([customCode])
  })

  it('exports the active library as JSON', async () => {
    const createObjectURL = jest.fn().mockReturnValue('blob:mock')
    const revokeObjectURL = jest.fn()
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true })
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toMatch(/^metardu-field-codes-.*\.json$/)
    })

    render(<FieldCodeLibraryManager />)
    await waitFor(() => expect(screen.getByText('MB')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Import / Export' }))
    fireEvent.click(screen.getByRole('button', { name: /Export Active Library/i }))

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock')
    expect(screen.getByText(/exported successfully/i)).toBeInTheDocument()
    expect(KENYA_FIELD_CODE_TABLE.length).toBeGreaterThan(0)
  })
})
