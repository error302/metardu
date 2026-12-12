import { qaOutcomeOf, storedQaResult, type QaResultRow } from '../computationAndQa'

describe('QA outcome model', () => {
  it('never stores a not-evaluated outcome as a pass', () => {
    expect(storedQaResult('NOT_EVALUATED')).toBe('INFO')
    expect(storedQaResult('PASS')).toBe('PASS')
    expect(storedQaResult('FAIL')).toBe('FAIL')
  })

  it('recovers the not-evaluated outcome from the stored details', () => {
    const row = { result: 'INFO', details: { outcome: 'NOT_EVALUATED' } } as Pick<QaResultRow, 'result' | 'details'>
    expect(qaOutcomeOf(row)).toBe('NOT_EVALUATED')
  })

  it('leaves ordinary stored results unchanged', () => {
    expect(qaOutcomeOf({ result: 'PASS', details: {} })).toBe('PASS')
    expect(qaOutcomeOf({ result: 'INFO', details: {} })).toBe('INFO')
  })
})
