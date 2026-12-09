/**
 * SW-005: configured automation chains are honest configuration, the
 * getters cannot corrupt the shared registry, and the runner core stops
 * after a blocking failure without ever claiming automatic execution.
 */
import {
  getAutomationChain,
  getAutomationChains,
  getAutomationSummary,
  runAutomationChain,
  type AutomationExecutor,
  type AutomationStep,
} from '../workflowAutomation'

describe('configured chains stay configuration', () => {
  it('summary does not claim automatic execution', () => {
    const summary = getAutomationSummary('cadastral')
    expect(summary).not.toMatch(/run automatically/i)
    expect(summary).not.toMatch(/automatically when data is saved/i)
    expect(summary).toMatch(/configuration only/i)
    expect(summary).toMatch(/no automation runner/i)
  })

  it('getters return copies — mutating a result cannot corrupt the registry', () => {
    const first = getAutomationChain('cadastral', 'fieldbook_saved')
    expect(first.length).toBeGreaterThan(0)
    first[0].status = 'completed'

    const second = getAutomationChain('cadastral', 'fieldbook_saved')
    expect(second[0].status).toBe('pending')

    const chains = getAutomationChains('cadastral')
    chains.fieldbook_saved[0].status = 'failed'
    expect(getAutomationChain('cadastral', 'fieldbook_saved')[0].status).toBe('pending')
  })

  it('returns an empty chain for an empty trigger configuration', async () => {
    const execute = jest.fn<ReturnType<AutomationExecutor>, [AutomationStep]>()
    const results = await runAutomationChain('cadastral', 'points_imported', execute)
    expect(results).toEqual([])
    expect(execute).not.toHaveBeenCalled()
  })
})

describe('runAutomationChain runner core', () => {
  it('runs steps sequentially in registered order and records outcomes', async () => {
    const calls: string[] = []
    const execute: AutomationExecutor = async (step) => {
      calls.push(step.id)
      return { status: 'completed', result: `${step.id} done` }
    }

    const results = await runAutomationChain('geodetic', 'fieldbook_saved', execute)

    expect(calls).toEqual(['lsq_adjustment', 'precision_check'])
    expect(results.map(s => s.status)).toEqual(['completed', 'completed'])
    expect(results[0].result).toBe('lsq_adjustment done')
    for (const step of results) {
      expect(step.lastRun).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    }
    // Registry untouched by the run.
    expect(getAutomationChain('geodetic', 'fieldbook_saved')[0].status).toBe('pending')
  })

  it('stops after a blocking failure and skips the rest without calling their executors', async () => {
    const calls: string[] = []
    const execute: AutomationExecutor = async (step) => {
      calls.push(step.id)
      return step.id === 'traverse_adjustment'
        ? { status: 'failed', error: 'closure exploded' }
        : { status: 'completed' }
    }

    const results = await runAutomationChain('cadastral', 'fieldbook_saved', execute)

    expect(calls).toEqual(['traverse_adjustment'])
    expect(results[0]).toMatchObject({ status: 'failed', error: 'closure exploded', blocking: true })
    expect(results.slice(1).every(s => s.status === 'skipped')).toBe(true)
  })

  it('continues after a non-blocking failure', async () => {
    const execute: AutomationExecutor = async (step) =>
      step.id === 'feature_code'
        ? { status: 'failed', error: 'classifier unavailable' }
        : { status: 'completed' }

    const results = await runAutomationChain('topographic', 'fieldbook_saved', execute)

    expect(results[0]).toMatchObject({ id: 'feature_code', status: 'failed', blocking: false })
    expect(results.slice(1).every(s => s.status === 'completed')).toBe(true)
  })

  it('turns an executor throw into a failed step carrying the thrown message', async () => {
    const execute: AutomationExecutor = async () => {
      throw new Error('module exploded')
    }

    const results = await runAutomationChain('geodetic', 'fieldbook_saved', execute)

    expect(results[0]).toMatchObject({ status: 'failed', error: 'module exploded' })
    // Both geodetic fieldbook steps are blocking, so the chain stopped.
    expect(results[1].status).toBe('skipped')
  })

  it('passes copies to executors so a mutating executor cannot corrupt the registry', async () => {
    const execute: AutomationExecutor = async (step) => {
      step.status = 'failed'
      return { status: 'completed' }
    }

    const results = await runAutomationChain('geodetic', 'fieldbook_saved', execute)

    expect(results.every(s => s.status === 'completed')).toBe(true)
    expect(getAutomationChain('geodetic', 'fieldbook_saved')[0].status).toBe('pending')
  })
})
