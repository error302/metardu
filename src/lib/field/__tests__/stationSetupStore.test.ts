/**
 * Station setup must survive reload/restart for the same owner and must never
 * be inherited by a different account sharing the device.
 */
import { clearStationSetup, loadStationSetup, saveStationSetup } from '../stationSetupStore'
import type { StationSetup } from '../fieldSession'

const OWNER_A = '11111111-1111-4111-8111-111111111111'
const OWNER_B = '22222222-2222-4222-8222-222222222222'
const PROJECT = '33333333-3333-4333-8333-333333333333'

const setup: StationSetup = {
  stationName: 'STN-01',
  instrumentHeight: 1.512,
  targetHeight: 2.0,
  backsightStation: 'BM-14',
  backsightBearing: { deg: 123, min: 45, sec: 6 },
  temperature: 24.5,
  pressure: 880,
  isControlPoint: true,
  easting: 257110.72,
  northing: 9857710.0,
  elevation: 1684.2,
}

beforeEach(() => localStorage.clear())

describe('owner-scoped station setup persistence', () => {
  it('restores the exact setup after a reload or restart for the same owner', () => {
    saveStationSetup(OWNER_A, PROJECT, setup)

    // The store keeps no module state: this read is what a fresh page load does.
    expect(loadStationSetup(OWNER_A, PROJECT)).toEqual(setup)
  })

  it('clears a stale setup instead of handing it to a different owner', () => {
    saveStationSetup(OWNER_A, PROJECT, setup)

    expect(loadStationSetup(OWNER_B, PROJECT)).toBeNull()
    // The stale record was removed, not merely hidden.
    expect(localStorage.getItem(`metardu.field.stationSetup.v1:${PROJECT}`)).toBeNull()
    // Owner A also no longer sees a setup that was cleared for B.
    expect(loadStationSetup(OWNER_A, PROJECT)).toBeNull()
  })

  it('does not read or write without a signed-in owner', () => {
    saveStationSetup(undefined, PROJECT, setup)
    expect(localStorage.length).toBe(0)
    expect(loadStationSetup(undefined, PROJECT)).toBeNull()
  })

  it('keeps setups for different projects independent', () => {
    const otherProject = '44444444-4444-4444-8444-444444444444'
    saveStationSetup(OWNER_A, PROJECT, setup)
    saveStationSetup(OWNER_A, otherProject, { ...setup, stationName: 'STN-99' })

    expect(loadStationSetup(OWNER_A, PROJECT)?.stationName).toBe('STN-01')
    expect(loadStationSetup(OWNER_A, otherProject)?.stationName).toBe('STN-99')
  })

  it("clears only the matching owner and leaves another account's record intact", () => {
    saveStationSetup(OWNER_A, PROJECT, setup)

    clearStationSetup(OWNER_B, PROJECT)
    expect(loadStationSetup(OWNER_A, PROJECT)).toEqual(setup)

    clearStationSetup(OWNER_A, PROJECT)
    expect(loadStationSetup(OWNER_A, PROJECT)).toBeNull()
  })

  it('drops a malformed record rather than restoring partial state', () => {
    localStorage.setItem(`metardu.field.stationSetup.v1:${PROJECT}`, JSON.stringify({ version: 1, ownerId: OWNER_A, projectId: PROJECT, setup: { stationName: 'STN' } }))

    expect(loadStationSetup(OWNER_A, PROJECT)).toBeNull()
    expect(localStorage.getItem(`metardu.field.stationSetup.v1:${PROJECT}`)).toBeNull()
  })
})
