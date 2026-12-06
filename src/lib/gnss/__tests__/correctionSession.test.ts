import { getCorrectionSnapshot, useCorrectionSessionStore } from '../correctionSession'

describe('correction session store', () => {
  afterEach(() => useCorrectionSessionStore.getState().stopSession())

  it('reports an inactive session honestly when no app-managed stream exists', () => {
    expect(getCorrectionSnapshot()).toEqual({ active: false, mountpoint: null, ageSeconds: null, stale: false })
  })

  it('computes the age of the newest correction from the session clock', () => {
    const store = useCorrectionSessionStore.getState()
    store.startSession({ caster: 'caster.example', mountpoint: 'RTCM32_TEST' })
    store.recordCorrection()
    const fresh = getCorrectionSnapshot()
    expect(fresh.active).toBe(true)
    expect(fresh.mountpoint).toBe('RTCM32_TEST')
    expect(fresh.ageSeconds).not.toBeNull()
    expect(fresh.stale).toBe(false)

    const later = getCorrectionSnapshot(Date.now() + 25_000)
    expect(later.ageSeconds).toBeGreaterThanOrEqual(25)
    expect(later.stale).toBe(true)
  })

  it('marks a started session with no corrections yet as stale', () => {
    useCorrectionSessionStore.getState().startSession({ mountpoint: 'RTCM32_TEST' })
    const snapshot = getCorrectionSnapshot()
    expect(snapshot).toMatchObject({ active: true, mountpoint: 'RTCM32_TEST', ageSeconds: null, stale: true })
  })

  it('stops publishing when the session ends', () => {
    useCorrectionSessionStore.getState().startSession({ mountpoint: 'RTCM32_TEST' })
    useCorrectionSessionStore.getState().recordCorrection()
    useCorrectionSessionStore.getState().stopSession()
    expect(getCorrectionSnapshot()).toEqual({ active: false, mountpoint: null, ageSeconds: null, stale: false })
  })
})
