import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import WorkflowStepPanel from '../WorkflowStepPanel'
import type { QualityEvidence } from '@/lib/workflows/projectWorkflowEvidence'

jest.mock('next/dynamic', () => () => () => null)
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))

const passQuality: QualityEvidence = {
  kind: 'quality_check',
  checkId: 'check-pass',
  status: 'pass',
  score: '99.5',
  fingerprint: 'a'.repeat(64),
}
const failQuality: QualityEvidence = {
  kind: 'quality_check',
  checkId: 'check-fail',
  status: 'fail',
  score: '4.2',
  fingerprint: 'b'.repeat(64),
}
const warnQuality: QualityEvidence = {
  kind: 'quality_check',
  checkId: 'check-warn',
  status: 'warn',
  score: null,
  fingerprint: 'c'.repeat(64),
}

function renderReview(quality: QualityEvidence | null, onAdvance: jest.Mock) {
  return render(
    <WorkflowStepPanel
      projectId="project-1"
      surveyType="engineering"
      stepIndex={4}
      projectName="QA project"
      quality={quality}
      onAdvance={onAdvance}
    />,
  )
}

describe('WorkflowStepPanel Review step', () => {
  it('continues a passed tolerance check through the workflow advance callback without acknowledgement fields', async () => {
    const onAdvance = jest.fn().mockResolvedValue({ ok: true })
    renderReview(passQuality, onAdvance)

    expect(screen.getByText(/tolerance check passed/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^continue$/i }))

    await waitFor(() => expect(onAdvance).toHaveBeenCalledWith({}))
    expect(screen.queryByRole('button', { name: /acknowledge failed tolerance/i })).not.toBeInTheDocument()
  })

  it('requires a reason, posts the acknowledgement, and retains the reason after a failed advance', async () => {
    const onAdvance = jest.fn().mockResolvedValue({ ok: false, error: 'Save failed' })
    renderReview(failQuality, onAdvance)

    const acknowledge = screen.getByRole('button', { name: /acknowledge failed tolerance and continue/i })
    expect(acknowledge).toBeDisabled()

    const reason = screen.getByLabelText(/acknowledgement reason/i)
    fireEvent.change(reason, { target: { value: 'Closure documented from site evidence.' } })
    expect(acknowledge).toBeEnabled()
    fireEvent.click(acknowledge)

    await waitFor(() => expect(onAdvance).toHaveBeenCalledWith({
      acknowledgeTolerance: true,
      acknowledgementReason: 'Closure documented from site evidence.',
    }))
    expect(screen.getByText(/save failed/i)).toBeInTheDocument()
    expect(reason).toHaveValue('Closure documented from site evidence.')
  })

  it('offers no acknowledgement control for warning evidence', () => {
    renderReview(warnQuality, jest.fn())

    expect(screen.getByText(/unresolved/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /acknowledge failed tolerance/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/acknowledgement reason/i)).not.toBeInTheDocument()
  })

  it('offers no acknowledgement control while quality evidence is unavailable', () => {
    renderReview(null, jest.fn())

    expect(screen.queryByRole('button', { name: /acknowledge failed tolerance/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/acknowledgement reason/i)).not.toBeInTheDocument()
  })
})
