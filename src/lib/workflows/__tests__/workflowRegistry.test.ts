import { getStep, getWorkflow, nextStepIndex, WORKFLOWS } from '../workflowRegistry'

describe('workflowRegistry', () => {
  describe('registry integrity', () => {
    it('registers every survey type with strictly ascending, unique step indexes ending at submission', () => {
      for (const [_type, workflow] of Object.entries(WORKFLOWS)) {
        const indexes = workflow.steps.map(step => step.index)
        for (let i = 1; i < indexes.length; i += 1) {
          expect(indexes[i]).toBeGreaterThan(indexes[i - 1])
        }
        expect(new Set(indexes).size).toBe(indexes.length)
        expect(workflow.steps[workflow.steps.length - 1].id).toBe('submission')
      }
    })
  })

  describe('nextStepIndex (ordered registered steps, no phantom steps)', () => {
    it('advances a non-contiguous workflow from step 4 to its registered step 6', () => {
      // Engineering registers 1,2,3,4,6. The historic +1 arithmetic produced
      // a nonexistent step 5 here.
      expect(nextStepIndex('engineering', 4)).toBe(6)
      expect(nextStepIndex('construction', 4)).toBe(6)
      expect(nextStepIndex('geodetic', 4)).toBe(6)
      expect(nextStepIndex('drone', 4)).toBe(6)
      expect(nextStepIndex('deformation', 4)).toBe(6)
    })

    it('treats a stored sentinel step 5 as sitting before the registered step 6', () => {
      expect(nextStepIndex('engineering', 5)).toBe(6)
    })

    it('returns null after the final registered step', () => {
      expect(nextStepIndex('engineering', 6)).toBeNull()
      expect(nextStepIndex('cadastral', 6)).toBeNull()
    })

    it('keeps cadastral and topographic step 5 valid and advancing normally', () => {
      expect(nextStepIndex('cadastral', 5)).toBe(6)
      expect(nextStepIndex('topographic', 4)).toBe(5)
      expect(nextStepIndex('topographic', 5)).toBe(6)
    })

    it('walks every registered step of every workflow without inventing one', () => {
      for (const [type, workflow] of Object.entries(WORKFLOWS)) {
        const surveyType = type as keyof typeof WORKFLOWS
        let current: number | null = 0
        const visited: number[] = []
        while (current !== null) {
          current = nextStepIndex(surveyType, current)
          if (current !== null) visited.push(current)
        }
        // The walk visits exactly the registered indexes, in order.
        expect(visited).toEqual(workflow.steps.map(step => step.index))
      }
    })
  })

  describe('getStep / getWorkflow', () => {
    it('never returns a step for an unregistered index', () => {
      expect(getStep('engineering', 5)).toBeUndefined()
      expect(getStep('cadastral', 7)).toBeUndefined()
    })

    it('returns the registered workflow unchanged', () => {
      expect(getWorkflow('cadastral').steps).toHaveLength(6)
      expect(getWorkflow('engineering').steps).toHaveLength(5)
    })
  })
})
