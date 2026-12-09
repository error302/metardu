import { advanceWorkflow, getWorkflowStatus, type ProjectWorkflowData } from '../projectWorkflowEngine'

/** A project whose evidence completes every step up to `currentStep`. */
function projectAt(currentStep: number, overrides: Partial<ProjectWorkflowData> = {}): ProjectWorkflowData {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'QA workflow project',
    surveyType: 'cadastral',
    location: 'Nairobi',
    utmZone: 37,
    hemisphere: 'S',
    currentStep,
    maxUnlocked: currentStep,
    pointCount: 12,
    fieldbookEntryCount: 4,
    hasComputationResults: true,
    toleranceCheckPassed: true,
    toleranceAcknowledged: false,
    hasDeedPlan: true,
    hasSubmissionPackage: true,
    ...overrides,
  }
}

describe('projectWorkflowEngine advance through registered steps', () => {
  it('advances a non-contiguous workflow from step 4 to the registered step 6, not a phantom 5', () => {
    // Engineering registers steps 1,2,3,4,6. Index arithmetic produced the
    // historic sentinel step 5 here.
    const project = projectAt(4, { surveyType: 'engineering' })
    expect(advanceWorkflow(project)).toBe(6)
    expect(getWorkflowStatus(project).canAdvance).toBe(true)
  })

  it('advances a stored sentinel step 5 onto the registered step 6', () => {
    const project = projectAt(5, { surveyType: 'engineering' })
    expect(advanceWorkflow(project)).toBe(6)
    expect(getWorkflowStatus(project).canAdvance).toBe(true)
  })

  it('does not advance past the final registered step', () => {
    const project = projectAt(6, { surveyType: 'engineering' })
    expect(advanceWorkflow(project)).toBeNull()
    expect(getWorkflowStatus(project).canAdvance).toBe(false)
  })

  it('keeps cadastral and topographic step 5 advancing normally', () => {
    expect(advanceWorkflow(projectAt(5, { surveyType: 'cadastral' }))).toBe(6)
    expect(advanceWorkflow(projectAt(5, { surveyType: 'topographic' }))).toBe(6)
  })

  it('advances early steps normally for every survey type', () => {
    for (const surveyType of ['cadastral', 'engineering', 'construction', 'topographic', 'geodetic', 'drone', 'deformation'] as const) {
      expect(advanceWorkflow(projectAt(1, { surveyType }))).toBe(2)
      expect(advanceWorkflow(projectAt(3, { surveyType }))).toBe(4)
    }
  })

  it('navigates the fallback ladder by registered order for a type outside the registry', () => {
    // Types with no registered workflow (e.g. legacy 'mining') fall back to
    // the canonical ladder — still by position in the ordered steps, never
    // by +1 arithmetic (SW-003).
    expect(advanceWorkflow(projectAt(2, { surveyType: 'mining' }))).toBe(3)
    expect(advanceWorkflow(projectAt(5, { surveyType: 'mining' }))).toBe(6)
    expect(advanceWorkflow(projectAt(6, { surveyType: 'mining' }))).toBeNull()
    expect(advanceWorkflow(projectAt(99, { surveyType: 'mining' }))).toBeNull()
  })

  it('refuses to advance when the current step is incomplete', () => {
    const project = projectAt(4, {
      surveyType: 'engineering',
      toleranceCheckPassed: null,
      hasDeedPlan: false,
      hasSubmissionPackage: false,
    })
    expect(advanceWorkflow(project)).toBeNull()
    expect(getWorkflowStatus(project).canAdvance).toBe(false)
  })
})
