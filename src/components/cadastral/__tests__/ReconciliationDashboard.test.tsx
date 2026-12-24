import '@testing-library/jest-dom/jest-globals'
import { describe, it, expect, jest, beforeEach } from '@jest/globals'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ReconciliationDashboard } from '../ReconciliationDashboard'
import type { ParcelSourceRecord } from '@/lib/cadastral/reconciliation/types'

const demoRecords: ParcelSourceRecord[] = [
  {
    sourceId: 'src-1',
    parcelId: 'pid-1',
    parcelNumber: 'PLOT 1',
    ownerText: 'Owner A',
    blockId: 'BLOCK A',
    rings: [
      [
        [0, 0], [100, 0], [100, 100], [0, 100], [0, 0],
      ],
    ],
  },
  {
    sourceId: 'src-2',
    parcelId: 'pid-2',
    parcelNumber: 'PLOT 1', // duplicate parcel number
    ownerText: 'Owner B',
    blockId: 'BLOCK A',
    rings: [
      [
        [0, 0], [100, 0], [100, 100], [0, 100], [0, 0],
      ],
    ],
  },
  {
    sourceId: 'src-3',
    parcelId: 'pid-3',
    parcelNumber: '', // missing number
    ownerText: 'Owner C',
    blockId: 'BLOCK B',
    rings: [
      [
        [200, 200], [300, 200], [300, 300], [200, 300], [200, 200],
      ],
    ],
  },
]

describe('ReconciliationDashboard', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2026-12-20T12:00:00Z'))
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('renders the dashboard with demo data', () => {
    render(<ReconciliationDashboard records={demoRecords} />)
    expect(screen.getByText('Cadastral QA/QC Workspace')).toBeInTheDocument()
    expect(screen.getByText('Total features checked')).toBeInTheDocument()
    // Check total features count within the first stats card
    const totalCards = screen.getAllByText('3')
    expect(totalCards.length).toBeGreaterThanOrEqual(1)
  })

  it('shows duplicate parcel number issue', () => {
    render(<ReconciliationDashboard records={demoRecords} />)
    expect(screen.getByText('Duplicate Parcel Number')).toBeInTheDocument()
  })

  it('shows missing parcel number issue', () => {
    render(<ReconciliationDashboard records={demoRecords} />)
    expect(screen.getByText('Missing Parcel Number')).toBeInTheDocument()
  })

  it('shows exact duplicate geometry issue', () => {
    render(<ReconciliationDashboard records={demoRecords} />)
    expect(screen.getByText('Duplicate Geometry')).toBeInTheDocument()
  })

  it('displays dashboard statistics', () => {
    render(<ReconciliationDashboard records={demoRecords} />)
    expect(screen.getByText('Critical (blocking, open)')).toBeInTheDocument()
    expect(screen.getByText('Warnings (advisory, open)')).toBeInTheDocument()
    expect(screen.getByText('Unverified / not evaluated')).toBeInTheDocument()
  })

  it('opens issue detail panel on row click', async () => {
    render(<ReconciliationDashboard records={demoRecords} />)
    // Click on the "Duplicate Geometry" category text in an issue row
    const geometryCategory = screen.getByText('Duplicate Geometry')
    fireEvent.click(geometryCategory)
    // Dialog should open asynchronously
    await waitFor(() => {
      expect(screen.getByText(/Issue detail:/)).toBeInTheDocument()
    })
  })

  it('names all three issue filters for assistive technology', () => {
    render(<ReconciliationDashboard records={demoRecords} />)
    expect(screen.getByRole('combobox', { name: 'Severity' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Resolution status' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Rule category' })).toBeInTheDocument()
  })

  it('downloads draft JSON and CSV from the actual scan', () => {
    const created: Blob[] = []
    const createDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
    const revokeDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: (blob: Blob) => {
      created.push(blob)
      return 'blob:synthetic-reconciliation'
    } })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() })
    const clicks = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    try {
      render(<ReconciliationDashboard records={demoRecords} />)
      fireEvent.click(screen.getByRole('button', { name: 'Export QA/QC report (JSON)' }))
      fireEvent.click(screen.getByRole('button', { name: 'Export issue register (CSV)' }))
      expect(created.map(blob => blob.type)).toEqual(['application/json', 'text/csv;charset=utf-8;'])
      expect(created.every(blob => blob.size > 0)).toBe(true)
      expect(clicks).toHaveBeenCalledTimes(2)
    } finally {
      clicks.mockRestore()
      if (createDescriptor) Object.defineProperty(URL, 'createObjectURL', createDescriptor)
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (revokeDescriptor) Object.defineProperty(URL, 'revokeObjectURL', revokeDescriptor)
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })
  it('shows QA/QC report summary', () => {
    render(<ReconciliationDashboard records={demoRecords} />)
    expect(screen.getByText('QA/QC report summary')).toBeInTheDocument()
    expect(screen.getByText('Validation coverage')).toBeInTheDocument()
  })

  it('handles empty records gracefully', () => {
    render(<ReconciliationDashboard records={[]} />)
    expect(screen.getByText('Total features checked')).toBeInTheDocument()
    // "0" appears in multiple places; check it appears at least once
    const zeros = screen.getAllByText('0')
    expect(zeros.length).toBeGreaterThanOrEqual(1)
  })
})
