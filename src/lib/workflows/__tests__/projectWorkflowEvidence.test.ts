import {
  computeEvidenceFingerprint,
  deriveQualityEvidence,
  latestReviewOutcome,
  loadProjectWorkflowEvidence,
  type WorkflowQuery,
} from '../projectWorkflowEvidence'

const projectId = '11111111-1111-4111-8111-111111111111'
const passFingerprint = computeEvidenceFingerprint({
  kind: 'quality_check',
  checkId: '22222222-2222-4222-8222-222222222222',
  status: 'pass',
  score: '99.5',
})

function projectRow(overrides: Record<string, unknown> = {}) {
  return {
    id: projectId,
    name: 'QA evidence project',
    survey_type: 'engineering',
    location: 'Nairobi',
    utm_zone: 37,
    hemisphere: 'S',
    workflow_step: 4,
    workflow_max_unlocked: 4,
    boundary_data: null,
    ...overrides,
  }
}

function fakeQuery(options: {
  project?: Record<string, unknown> | null
  qualityRows?: Array<Record<string, unknown>>
  outcomeRows?: Array<Record<string, unknown>>
  failQuality?: boolean
  failFieldbookCount?: boolean
  counts?: Record<string, number>
} = {}): { query: WorkflowQuery; calls: Array<{ text: string; params?: unknown[] }> } {
  const calls: Array<{ text: string; params?: unknown[] }> = []
  const counts = {
    points: 8,
    fieldbook: 3,
    computations: 1,
    deedPlan: 0,
    submission: 0,
    ...options.counts,
  }
  const query = (async <T>(text: string, params?: unknown[]) => {
    calls.push({ text, params })
    if (text.includes('FROM projects p')) {
      return { rows: (options.project === null ? [] : [options.project ?? projectRow()]) as unknown as T[] }
    }
    if (text.includes('FROM survey_points')) return { rows: [{ cnt: counts.points }] as unknown as T[] }
    if (text.includes('FROM project_fieldbook_entries')) {
      if (options.failFieldbookCount) throw new Error('project_fieldbook_entries unavailable')
      return { rows: [{ cnt: counts.fieldbook }] as unknown as T[] }
    }
    if (text.includes('FROM computations')) return { rows: [{ cnt: counts.computations }] as unknown as T[] }
    if (text.includes("document_id = 'deed-plan'")) return { rows: [{ cnt: counts.deedPlan }] as unknown as T[] }
    if (text.includes("document_id = 'full-package'")) return { rows: [{ cnt: counts.submission }] as unknown as T[] }
    if (text.includes('FROM quality_checks')) {
      if (options.failQuality) throw new Error('quality_checks unavailable')
      return { rows: (options.qualityRows ?? []) as unknown as T[] }
    }
    if (text.includes('FROM project_workflow_review_outcomes')) {
      return { rows: (options.outcomeRows ?? []) as unknown as T[] }
    }
    throw new Error(`Unexpected query: ${text}`)
  }) as unknown as WorkflowQuery
  return { query, calls }
}

describe('deriveQualityEvidence', () => {
  it('keeps only explicit pass and fail statuses as decided quality evidence', () => {
    expect(deriveQualityEvidence({
      surveyType: 'engineering',
      qualityCheck: { id: 'check-1', status: 'pass', score: '12.500' },
    })).toMatchObject({ kind: 'quality_check', checkId: 'check-1', status: 'pass' })

    expect(deriveQualityEvidence({
      surveyType: 'engineering',
      qualityCheck: { id: 'check-2', status: 'warn', score: null },
    })).toMatchObject({ kind: 'quality_check', checkId: 'check-2', status: 'warn' })

    expect(deriveQualityEvidence({
      surveyType: 'engineering',
      qualityCheck: { id: 'check-3', status: 'mystery', score: null },
    })).toMatchObject({ kind: 'quality_check', checkId: 'check-3', status: 'unrecognized' })
  })

  it('uses retained cadastral computation evidence only for field observations', () => {
    expect(deriveQualityEvidence({
      surveyType: 'cadastral',
      boundaryData: { computation: { source: 'field-observations', passes: false }, adjustedStations: [{}, {}, {}] },
    })).toMatchObject({ kind: 'cadastral_computation', cadastralPasses: false })

    expect(deriveQualityEvidence({
      surveyType: 'cadastral',
      boundaryData: { computation: { source: 'manual-import', passes: true }, adjustedStations: [{}, {}, {}] },
    })).toMatchObject({ kind: 'unknown' })

    expect(deriveQualityEvidence({
      surveyType: 'cadastral',
      boundaryData: { computation: { source: 'field-observations' }, adjustedStations: [] },
    })).toMatchObject({ kind: 'cadastral_computation', cadastralPasses: null })
  })
})

describe('computeEvidenceFingerprint', () => {
  it('is deterministic and changes when the quality decision inputs change', () => {
    const first = computeEvidenceFingerprint({ kind: 'quality_check', checkId: 'check-1', status: 'pass', score: '1' })
    const same = computeEvidenceFingerprint({ score: '1', status: 'pass', checkId: 'check-1', kind: 'quality_check' })
    const changed = computeEvidenceFingerprint({ kind: 'quality_check', checkId: 'check-1', status: 'fail', score: '1' })

    expect(same).toBe(first)
    expect(changed).not.toBe(first)
    expect(first).toMatch(/^[a-f0-9]{64}$/)
  })
})

describe('loadProjectWorkflowEvidence', () => {
  it('maps a passed quality check to tolerance passed and asks for an outcome by fingerprint', async () => {
    const { query, calls } = fakeQuery({
      qualityRows: [{ id: '22222222-2222-4222-8222-222222222222', status: 'pass', score: '99.500' }],
    })

    const loaded = await loadProjectWorkflowEvidence(projectId, query)

    expect(loaded?.quality).toMatchObject({ kind: 'quality_check', status: 'pass' })
    expect(loaded?.data.toleranceCheckPassed).toBe(true)
    expect(loaded?.data.toleranceAcknowledged).toBe(false)
    expect(loaded?.reviewOutcome).toBeNull()
    expect(calls.some(call => call.text.includes('FROM project_workflow_review_outcomes'))).toBe(true)
  })

  it('does not turn a warning into a pass or an acknowledgement', async () => {
    const { query } = fakeQuery({
      qualityRows: [{ id: 'check-warn', status: 'warn', score: null }],
    })

    const loaded = await loadProjectWorkflowEvidence(projectId, query)

    expect(loaded?.quality).toMatchObject({ kind: 'quality_check', status: 'warn' })
    expect(loaded?.data.toleranceCheckPassed).toBeNull()
    expect(loaded?.data.toleranceAcknowledged).toBe(false)
  })

  it('maps a database quality-read failure to unknown evidence', async () => {
    const { query } = fakeQuery({ failQuality: true })

    const loaded = await loadProjectWorkflowEvidence(projectId, query)

    expect(loaded?.quality.kind).toBe('unknown')
    expect(loaded?.data.toleranceCheckPassed).toBeNull()
    expect(loaded?.data.toleranceAcknowledged).toBe(false)
  })

  it('marks tolerance acknowledged only for a fingerprint-matching failed acknowledgement', async () => {
    const cadastralFingerprint = computeEvidenceFingerprint({
      kind: 'cadastral_computation',
      cadastralPasses: false,
      source: 'field-observations',
      adjustedStationsCount: 3,
    })
    const { query } = fakeQuery({
      project: projectRow({
        survey_type: 'cadastral',
        boundary_data: {
          computation: { source: 'field-observations', passes: false },
          adjustedStations: [{}, {}, {}],
        },
      }),
      outcomeRows: [{
        id: 'outcome-1',
        project_id: projectId,
        quality_check_id: null,
        outcome: 'failed_acknowledged',
        evidence_fingerprint: cadastralFingerprint,
        reviewer_id: 'reviewer-1',
        acknowledgement_reason: 'Documented site constraint.',
        created_at: '2026-12-08T00:00:00.000Z',
      }],
    })

    const loaded = await loadProjectWorkflowEvidence(projectId, query)

    expect(loaded?.quality).toMatchObject({ kind: 'cadastral_computation', cadastralPasses: false })
    expect(loaded?.data.toleranceCheckPassed).toBe(false)
    expect(loaded?.data.toleranceAcknowledged).toBe(true)
    expect(loaded?.reviewOutcome?.outcome).toBe('failed_acknowledged')
  })

  it('reports a failed count read as unavailable instead of a confident zero (SW-002)', async () => {
    const { query } = fakeQuery({ failFieldbookCount: true })

    const loaded = await loadProjectWorkflowEvidence(projectId, query)

    expect(loaded?.data.fieldbookEntryCount).toBe(0)
    expect(loaded?.data.countsUnavailable).toEqual(['fieldbook entries'])
    // Counts that did read successfully are unaffected.
    expect(loaded?.data.pointCount).toBe(8)
  })

  it('omits countsUnavailable when every count read succeeds', async () => {
    const { query } = fakeQuery({})

    const loaded = await loadProjectWorkflowEvidence(projectId, query)

    expect(loaded?.data.countsUnavailable).toBeUndefined()
    expect(loaded?.data.fieldbookEntryCount).toBe(3)
  })

  it('returns null when the project does not exist', async () => {
    const { query } = fakeQuery({ project: null })

    await expect(loadProjectWorkflowEvidence(projectId, query)).resolves.toBeNull()
  })
})

describe('latestReviewOutcome', () => {
  it('queries by project and the exact evidence fingerprint', async () => {
    const { query, calls } = fakeQuery({ outcomeRows: [] })

    await expect(latestReviewOutcome(projectId, passFingerprint, query)).resolves.toBeNull()
    expect(calls[0]?.params).toEqual([projectId, passFingerprint])
  })
})
