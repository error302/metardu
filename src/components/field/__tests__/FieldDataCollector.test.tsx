import { fireEvent, render, screen } from '@testing-library/react'
import { FieldDataCollector } from '../FieldDataCollector'

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'user-1' } } }),
}))

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}))

jest.mock('@/lib/field/autoDelivery', () => ({
  startFieldAutoDelivery: jest.fn(() => () => undefined),
}))

jest.mock('@/components/shared/OnboardingChecklist', () => ({
  markOnboardingStepComplete: jest.fn(),
}))

jest.mock('@/components/InstrumentConnectionPanel', () => ({
  InstrumentConnectionPanel: () => <div data-testid="instrument-panel" />,
}))

// The session hook owns capture/save behaviour (out of this scope); the shell
// test only needs a stable, fully set-up session.
jest.mock('@/hooks/useFieldSessionState', () => {
  const session = {
    loadMeasurements: jest.fn().mockResolvedValue(true),
    getSnapshot: () => ({ measurements: [] }),
    captureMeasurement: jest.fn(),
    setupStation: jest.fn(),
    syncNow: jest.fn(),
    supersedeMeasurement: jest.fn(),
    deactivateStakeout: jest.fn(),
  }
  return {
    useFieldSessionState: () => ({
      setup: { stationName: 'STN-1', instrumentHeight: 1.5, targetHeight: 1.5 },
      measurements: [],
      isOnline: true,
      isSyncing: false,
      pendingSyncCount: 0,
      toleranceStatus: null,
      syncMessage: null,
      lastSyncAt: null,
    }),
    useFieldSession: () => session,
  }
})

jest.mock('../FieldMeasureButton', () => ({
  FieldMeasureButton: () => <button type="button" aria-label="measure-point">Measure point</button>,
}))
jest.mock('../FieldObservationList', () => ({
  FieldObservationList: () => <div data-testid="observation-list" />,
}))
jest.mock('../FeatureCodePicker', () => ({
  FeatureCodePicker: () => <div data-testid="feature-codes" />,
}))
jest.mock('../ManualPointEntry', () => ({
  ManualPointEntry: () => <div data-testid="manual-entry" />,
}))
jest.mock('../FixVerdictBadge', () => ({
  FixVerdictBadge: () => <div data-testid="fix-badge" />,
}))
jest.mock('../FieldStationSetup', () => ({
  FieldStationSetup: () => <div data-testid="station-setup" />,
}))

const openCollector = () => {
  render(<FieldDataCollector projectId="project-1" projectName="Synthetic job" />)
  fireEvent.click(screen.getByRole('button', { name: /GNSS rover/ }))
}

describe('FieldDataCollector field shell', () => {
  it('switches between measure, point log and sync from the bottom actions', () => {
    openCollector()
    expect(screen.getByLabelText('measure-point')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Points \(0\)/ }))
    expect(screen.getByTestId('observation-list')).toBeInTheDocument()
    expect(screen.queryByLabelText('measure-point')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^Sync$/ }))
    expect(screen.getByText('Sync Status')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^Measure$/ }))
    expect(screen.getByLabelText('measure-point')).toBeInTheDocument()
  })

  it('states a disconnected instrument once instead of stacking duplicate banners over Measure', () => {
    openCollector()
    expect(screen.getAllByText(/No instrument connected/)).toHaveLength(1)
  })

  it('drops the instrument-only controls when the crew chooses manual entry', async () => {
    render(<FieldDataCollector projectId="project-1" projectName="Synthetic job" />)
    fireEvent.click(screen.getByRole('button', { name: /Manual entry/ }))

    expect(await screen.findByTestId('manual-entry')).toBeInTheDocument()
    expect(screen.queryByLabelText('measure-point')).not.toBeInTheDocument()
    expect(screen.queryByText(/Connect Instrument/)).not.toBeInTheDocument()
  })
})
