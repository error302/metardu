import type { ComponentProps } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MobileFieldbookShell } from './MobileFieldbookShell'

type ShellProps = ComponentProps<typeof MobileFieldbookShell>

const baseProps: ShellProps = {
  onSurveyTypeChange: jest.fn(),
  rows: [],
  onAddRow: jest.fn(),
  onRejectRow: jest.fn(),
  onRestoreRow: jest.fn(),
  online: true,
  qualitySummary: { type: 'leveling', metrics: [], messages: [], needsInput: false },
  summaryItems: [],
  summaryErrors: [],
  openingRL: '',
  setOpeningRL: jest.fn(),
  closingRL: '',
  setClosingRL: jest.fn(),
  distanceKm: '',
  setDistanceKm: jest.fn(),
  closureCoefficient: '10',
  setClosureCoefficient: jest.fn(),
  levelMethod: 'rise_and_fall',
  setLevelMethod: jest.fn(),
  travMode: 'open',
  setTravMode: jest.fn(),
  startStation: '',
  setStartStation: jest.fn(),
  startE: '',
  setStartE: jest.fn(),
  startN: '',
  setStartN: jest.fn(),
  closeE: '',
  setCloseE: jest.fn(),
  closeN: '',
  setCloseN: jest.fn(),
  controlSetups: [],
  setControlSetups: jest.fn() as unknown as ShellProps['setControlSetups'],
  activeControlSetupId: '',
  setActiveControlSetupId: jest.fn(),
  controlStation: { name: '', e: '', n: '', z: '' },
  setControlStation: jest.fn() as unknown as ShellProps['setControlStation'],
}

function renderShell(overrides: Partial<ShellProps> = {}) {
  return render(<MobileFieldbookShell {...baseProps} {...overrides} />)
}

function header() {
  const entry = screen.getByRole('region', { name: 'Observation entry' })
  const element = entry.querySelector('header')
  if (!element) throw new Error('mobile fieldbook header not found')
  return element
}

describe('method choice', () => {
  test('no method is assumed: the shell asks, grouped as Books and Point capture', () => {
    renderShell()

    expect(screen.getByRole('heading', { name: 'Choose a method' })).toBeInTheDocument()
    expect(screen.getByText('Books')).toBeInTheDocument()
    expect(screen.getByText('Point capture')).toBeInTheDocument()
    expect(screen.getByText('No method is assumed. Choose what this book records.')).toBeInTheDocument()

    // Leveling is one option among many, never preselected.
    expect(screen.getByRole('button', { name: /Leveling/ })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: /Detail \/ topo points/ })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('button', { name: /Add .* reading/ })).not.toBeInTheDocument()
  })

  test('selecting a book method shows only that method and its setup fields', () => {
    const onSurveyTypeChange = jest.fn()
    renderShell({ onSurveyTypeChange })

    fireEvent.click(screen.getByRole('button', { name: /^Traverse/ }))

    expect(onSurveyTypeChange).toHaveBeenCalledWith('traverse')
    expect(screen.getByRole('heading', { name: 'Traverse' })).toBeInTheDocument()
    expect(screen.getByLabelText('Start Stn')).toBeInTheDocument()
    expect(screen.getByLabelText('Start E (m)')).toBeInTheDocument()
    expect(screen.queryByLabelText('Opening RL (m)')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add Traverse reading' })).toBeInTheDocument()
  })

  test('selecting a capture method shows its instruction and route, never closure fields', () => {
    renderShell()

    fireEvent.click(screen.getByRole('button', { name: /^Detail \/ topo points/ }))

    expect(screen.getByRole('heading', { name: 'Capture only' })).toBeInTheDocument()
    expect(screen.getByText(/Capture a point with its code/)).toBeInTheDocument()
    expect(screen.getByText(/No closure is computed for this method/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open capture workspace' })).toHaveAttribute('href', '/field/collect')

    expect(screen.queryByText('Results & quality')).not.toBeInTheDocument()
    expect(screen.queryByText('Computed · read-only')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Opening RL (m)')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add .* reading/ })).not.toBeInTheDocument()
  })

  test('a controlled method prop wins and reports changes', () => {
    const onMethodChange = jest.fn()
    renderShell({ method: 'gnss', onMethodChange })

    expect(screen.getByRole('heading', { name: 'GNSS points' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    fireEvent.click(screen.getByRole('button', { name: /^Radiation/ }))
    expect(onMethodChange).toHaveBeenCalledWith('radiation')
  })
})

describe('mobile composition', () => {
  test('exactly one primary action is present for an active book method', () => {
    const { container } = renderShell({ surveyType: 'leveling' })

    const primary = container.querySelectorAll('.btn-primary')
    expect(primary).toHaveLength(1)
    expect(primary[0]).toHaveAccessibleName('Add Leveling reading')
  })

  test('existing props still drive the header, storage and book content', () => {
    renderShell({
      surveyType: 'leveling',
      online: false,
      unsyncedCount: 2,
      lastSaved: '2026-12-12T09:30:00.000Z',
      onViewAuditLog: jest.fn(),
    })

    const status = header()
    expect(within(status).getByText('Offline')).toBeInTheDocument()
    expect(within(status).getByText(/2 pending/)).toBeInTheDocument()
    expect(within(status).getByText(/saved/)).toBeInTheDocument()
    expect(within(status).getByRole('button', { name: 'View audit log' })).toBeInTheDocument()
    expect(within(status).getByRole('button', { name: 'Sync pending readings' })).toBeDisabled()

    expect(screen.getByText('Results & quality')).toBeInTheDocument()
    expect(screen.getByText('Storage & sync')).toBeInTheDocument()
    expect(screen.getByText('Setup & Coordinates')).toBeInTheDocument()
    expect(screen.getByText('No readings yet')).toBeInTheDocument()
  })
})
