import { getFieldSession as openFieldSession } from '../fieldSession'
import { useInstrumentStore } from '@/stores/instrumentStore'
import { getObservations, saveObservation,supersedeObservation,syncObservations,type OfflineObservation } from '@/lib/offline/fieldBookDB'
import { observationDeliveryHash,type FieldObservationDeliveryReceipt } from '../observationReceipt'

jest.mock('@/lib/offline/fieldBookDB', () => ({
  saveObservation: jest.fn(),
  getObservations: jest.fn().mockResolvedValue([]),
  supersedeObservation: jest.fn(),
  syncObservations: jest.fn().mockResolvedValue({ synced: 0, failed: 0 }),
}))

const OWNER_ID = '11111111-1111-4111-8111-111111111111'
// Every in-scope caller passes the signed-in owner; the wrapper keeps the
// existing per-test project ids readable.
const getFieldSession = (projectId: string, surveyType: 'engineering' = 'engineering') => openFieldSession(projectId, surveyType, OWNER_ID)

const saveObservationMock = jest.mocked(saveObservation)
const getObservationsMock = jest.mocked(getObservations)
const supersedeObservationMock = jest.mocked(supersedeObservation)

const latestPoint = {
  id: 'instrument-reading-1',
  pointName: 'GNSS-01',
  latitude: -1.2864,
  longitude: 36.8172,
  elevation: 1684.2,
  timestamp: new Date('2026-10-12T08:00:00.000Z'),
  source: 'nmea' as const,
  quality: 4,
  satellites: 18,
  hdop: 0.8,
}
const PROJECT_CRS = 'EPSG:32737'
const MISMATCHED_PROJECT_CRS = 'EPSG:32637'

describe('field session point capture persistence', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    getObservationsMock.mockResolvedValue([])
    useInstrumentStore.getState().clearPoints()
    useInstrumentStore.getState().addPoint(latestPoint)
  })

  it('does not report a point as captured when offline storage rejects the write', async () => {
    saveObservationMock.mockRejectedValueOnce(new Error('IndexedDB write failed'))
    const session = getFieldSession(`storage-failure-${Date.now()}`, 'engineering')
    session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })

    const result = await session.captureMeasurement({
      pointId: 'RD1',
      projectCrs: PROJECT_CRS,
      notes: 'ROAD_CODE=CL; CHAINAGE_M=0; METARDU_POINT_ID=RD1',
    })

    expect(result).toBeNull()
    expect(session.getSnapshot().measurements).toHaveLength(0)
    expect(session.getSnapshot().pendingSyncCount).toBe(0)
  })

  it('accepts a point only after the local observation write succeeds', async () => {
    saveObservationMock.mockResolvedValueOnce(undefined)
    const projectId = `storage-success-${Date.now()}`
    const session = getFieldSession(projectId, 'engineering')
    session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })

    const result = await session.captureMeasurement({
      pointId: 'RD1',
      projectCrs: PROJECT_CRS,
      notes: 'ROAD_CODE=CL; CHAINAGE_M=0; METARDU_POINT_ID=RD1',
    })

    expect(result?.pointId).toBe('RD1')
    expect(result?.fixQuality).toBe('fixed')
    expect(session.getSnapshot().measurements).toHaveLength(1)
    expect(session.getSnapshot().pendingSyncCount).toBe(1)
    const savedObservation = saveObservationMock.mock.calls[0]?.[0]
    expect(savedObservation?.projectId).toBe(projectId)
    expect(savedObservation?.ownerId).toBe(OWNER_ID)
    expect(savedObservation?.notes).toBe('ROAD_CODE=CL; CHAINAGE_M=0; METARDU_POINT_ID=RD1; INSTRUMENT_READING_ID=instrument-reading-1')
    expect(result?.easting).toBeCloseTo(257110.72, 2)
    expect(result?.northing).toBeCloseTo(9857710.0, 2)
    expect(savedObservation?.easting).toBeCloseTo(257110.72, 2)
    expect(savedObservation?.northing).toBeCloseTo(9857710.0, 2)
  })

  it('keeps GNSS-only coordinates from masquerading as projected easting/northing without a project CRS', async () => {
    saveObservationMock.mockResolvedValueOnce(undefined)
    const session = getFieldSession(`gnss-no-crs-${Date.now()}`, 'engineering')
    session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })

    const result = await session.captureMeasurement({ pointId: 'RD1' })

    expect(result?.latitude).toBe(latestPoint.latitude)
    expect(result?.longitude).toBe(latestPoint.longitude)
    expect(result?.easting).toBeUndefined()
    expect(result?.northing).toBeUndefined()
    expect(saveObservationMock.mock.calls[0]?.[0]?.easting).toBeUndefined()
  })

  it.each([undefined, 0, Number.NaN])('does not capture an NMEA reading with invalid fix quality (%s)', async quality => {
    const session = getFieldSession(`gnss-no-fix-${Date.now()}`, 'engineering')
    session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })

    const result = await session.captureMeasurement({
      pointId: 'RD1',
      projectCrs: PROJECT_CRS,
      reading: { ...latestPoint, id: `no-fix-reading-${String(quality)}`, quality },
    })

    expect(result).toBeNull()
    expect(saveObservationMock).not.toHaveBeenCalled()
  })

  it('does not store GNSS coordinates when the project CRS is display-only', async () => {
    const session = getFieldSession(`gnss-display-crs-${Date.now()}`, 'engineering')
    session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })

    const result = await session.captureMeasurement({ pointId: 'RD1', projectCrs: 'EPSG:3857' })

    expect(result).toBeNull()
    expect(saveObservationMock).not.toHaveBeenCalled()
  })

  it('captures an explicit equator GNSS reading without treating zero as a missing coordinate', async () => {
    saveObservationMock.mockResolvedValueOnce(undefined)
    const projectId = `equator-reading-${Date.now()}`
    const session = getFieldSession(projectId, 'engineering')
    session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })

    const result = await session.captureMeasurement({
      pointId: 'RD1',
      projectCrs: PROJECT_CRS,
      reading: {
        id: 'equator-reading-001',
        pointName: 'EQ-01',
        source: 'nmea',
        timestamp: new Date('2026-10-13T08:00:00.000Z'),
        latitude: 0,
        longitude: 37,
        elevation: 0,
        quality: 4,
      },
    })

    expect(result?.latitude).toBe(0)
    expect(result?.longitude).toBe(37)
    expect(result?.easting).toBeGreaterThan(250_000)
    expect(result?.easting).toBeLessThan(300_000)
    expect(result?.northing).toBeCloseTo(10_000_000, 1)
    expect(result?.elevation).toBe(0)
    expect(saveObservationMock.mock.calls[0]?.[0]?.easting).toBe(result?.easting)
  })

  it('requires total-station coordinates to match the declared project CRS and preserves a zero elevation', async () => {
    const session = getFieldSession(`station-crs-${Date.now()}`, 'engineering')
    session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })
    const reading = {
      id: 'station-reading-001',
      pointName: 'TS-01',
      source: 'gsi' as const,
      timestamp: new Date('2026-10-13T08:00:00.000Z'),
      easting: 500000,
      northing: 9900000,
      elevation: 0,
    }

    const mismatched = await session.captureMeasurement({
      pointId: 'RD1',
      projectCrs: PROJECT_CRS,
      coordinateCrs: MISMATCHED_PROJECT_CRS,
      reading,
    })
    expect(mismatched).toBeNull()
    expect(saveObservationMock).not.toHaveBeenCalled()

    saveObservationMock.mockResolvedValueOnce(undefined)
    const accepted = await session.captureMeasurement({
      pointId: 'RD2',
      projectCrs: PROJECT_CRS,
      coordinateCrs: PROJECT_CRS,
      reading,
    })
    expect(accepted?.instrumentType).toBe('total_station')
    expect(accepted?.latitude).toBeUndefined()
    expect(accepted?.longitude).toBeUndefined()
    expect(accepted?.elevation).toBe(0)
  })

  it('does not save the same instrument reading twice under different point IDs', async () => {
    saveObservationMock.mockResolvedValue(undefined)
    const session = getFieldSession(`duplicate-reading-${Date.now()}`, 'engineering')
    session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })
    const reading = {
      id: 'same-reading-id',
      pointName: 'GNSS-01',
      source: 'nmea' as const,
      timestamp: new Date(),
      latitude: -1.2864,
      longitude: 36.8172,
      elevation: 0,
      quality: 4,
    }

    const first = await session.captureMeasurement({ pointId: 'RD1', reading, projectCrs: PROJECT_CRS })
    const second = await session.captureMeasurement({ pointId: 'RD2', reading, projectCrs: PROJECT_CRS })

    expect(first).not.toBeNull()
    expect(second).toBeNull()
    expect(saveObservationMock).toHaveBeenCalledTimes(1)
  })

  it('keeps NMEA RTK float and differential fixes distinct from RTK fixed', async () => {
    saveObservationMock.mockResolvedValue(undefined)
    const session = getFieldSession(`fix-labels-${Date.now()}`, 'engineering')
    session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })
    const base = {
      pointName: 'GNSS',
      source: 'nmea' as const,
      timestamp: new Date(),
      latitude: -1.2864,
      longitude: 36.8172,
      elevation: 0,
    }

    const rtkFloat = await session.captureMeasurement({
      pointId: 'RD1',
      projectCrs: PROJECT_CRS,
      reading: { ...base, id: 'float-reading', quality: 5 },
    })
    const dgps = await session.captureMeasurement({
      pointId: 'RD2',
      projectCrs: PROJECT_CRS,
      reading: { ...base, id: 'dgps-reading', quality: 2 },
    })

    expect(rtkFloat?.fixQuality).toBe('float')
    expect(dgps?.fixQuality).toBe('dgps')
  })

  it('restores a captured point ID from the offline observation after reload', async () => {
    getObservationsMock.mockResolvedValueOnce([{
      id: 'offline-observation-1',
      projectId: 'resume-project',
      surveyType: 'traverse',
      station: 'STN-01',
      notes: 'ROAD_CODE=CL; CHAINAGE_M=0; METARDU_POINT_ID=RD7',
      createdAt: '2026-10-12T08:00:00.000Z',
      syncedAt: null,
    }])
    const session = getFieldSession('resume-project', 'engineering')

    const loaded = await session.loadMeasurements()

    expect(loaded).toBe(true)
    expect(session.getSnapshot().measurements[0]?.pointId).toBe('RD7')
    expect(session.getSnapshot().pendingSyncCount).toBe(1)
  })

  it('does not restore superseded observations as active measurements', async () => {
    getObservationsMock.mockResolvedValueOnce([{
      id: 'active-observation', projectId: 'resume-filter-project', surveyType: 'traverse', station: 'STN-01', pointId: 'P1', createdAt: '2026-10-12T08:00:00.000Z', syncedAt: null,
    }, {
      id: 'superseded-observation', projectId: 'resume-filter-project', surveyType: 'traverse', station: 'STN-01', pointId: 'P2', createdAt: '2026-10-12T08:01:00.000Z', syncedAt: null,
      supersededAt: '2026-11-30T10:00:00.000Z', supersededBy: 'surveyor-1', supersessionReason: 'Repeat reading accepted',
    }])
    const session = getFieldSession('resume-filter-project', 'engineering')

    await expect(session.loadMeasurements()).resolves.toBe(true)

    expect(session.getSnapshot().measurements.map(measurement => measurement.id)).toEqual(['active-observation'])
  })

  it('supersedes through the session and keeps the change pending for sync', async () => {
    const original: OfflineObservation = {
      id: 'obs-to-supersede', projectId: 'supersede-session-project', surveyType: 'traverse', station: 'STN-01', pointId: 'P1', createdAt: '2026-10-12T08:00:00.000Z', syncedAt: null,
    }
    getObservationsMock.mockResolvedValueOnce([original])
    supersedeObservationMock.mockResolvedValueOnce({
      ...original,
      supersededAt: '2026-11-30T10:00:00.000Z', supersededBy: 'surveyor-1', supersessionReason: 'Repeat reading accepted',
    })
    const session = getFieldSession('supersede-session-project', 'engineering')
    await session.loadMeasurements()

    await session.supersedeMeasurement(original.id, { by: 'surveyor-1', reason: 'Repeat reading accepted', at: '2026-11-30T10:00:00.000Z' })

    expect(supersedeObservationMock).toHaveBeenCalledWith(original.id, { by: 'surveyor-1', reason: 'Repeat reading accepted', at: '2026-11-30T10:00:00.000Z' })
    expect(session.getSnapshot().measurements).toHaveLength(0)
    expect(session.getSnapshot().pendingSyncCount).toBe(1)
  })

  it('does not inherit a station setup persisted by another account', () => {
    const projectId = `shared-device-setup-${Date.now()}`
    const first = getFieldSession(projectId)
    first.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })
    expect(first.getSnapshot().setup?.stationName).toBe('STN-01')

    const second = openFieldSession(projectId, 'engineering', '22222222-2222-4222-8222-222222222222')

    expect(second.getSnapshot().setup).toBeNull()
    expect(localStorage.getItem(`metardu.field.stationSetup.v1:${projectId}`)).toBeNull()
  })

  it('clears the persisted setup on request', () => {
    const projectId = `clear-setup-${Date.now()}`
    const session = getFieldSession(projectId)
    session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })

    session.clearSetup()

    expect(session.getSnapshot().setup).toBeNull()
    expect(localStorage.getItem(`metardu.field.stationSetup.v1:${projectId}`)).toBeNull()
  })

  it('reports a failed local load so the collector can pause capture', async () => {
    getObservationsMock.mockRejectedValueOnce(new Error('IndexedDB read failed'))
    const session = getFieldSession(`load-failure-${Date.now()}`, 'engineering')

    await expect(session.loadMeasurements()).resolves.toBe(false)
  })
  it('uses exact durable project receipts rather than a global sync count',async()=>{
    const projectId=`sync-receipt-${Date.now()}`
    const first:OfflineObservation={id:'first-local',projectId,surveyType:'traverse',station:'STN',pointId:'P1',easting:0,northing:10,elevation:0,createdAt:'2026-10-18T08:00:00Z',syncedAt:null}
    const second:OfflineObservation={...first,id:'second-local',pointId:'P2'}
    const receiptFor=async(row:OfflineObservation):Promise<FieldObservationDeliveryReceipt>=>({ok:true,id:row.id,observationId:'11111111-1111-4111-8111-111111111111',batchId:'22222222-2222-4222-8222-222222222222',inputHash:await observationDeliveryHash(row as unknown as Record<string,unknown>),replayed:false,fieldVerified:false})
    getObservationsMock.mockResolvedValueOnce([first,second])
    const session=getFieldSession(projectId,'engineering');await session.loadMeasurements()
    const foreign={...second,projectId:'different-project'}
    getObservationsMock.mockResolvedValueOnce([{...first,syncedAt:'2026-10-18T09:00:00Z',deliveryReceipt:await receiptFor(first)},second,{...foreign,syncedAt:'2026-10-18T09:00:00Z',deliveryReceipt:await receiptFor(foreign)}])
    jest.mocked(syncObservations).mockResolvedValueOnce({synced:5,failed:1,errors:[],acknowledgedIds:['unrelated']})
    await session.syncNow()
    expect(syncObservations).toHaveBeenCalledWith(projectId,{ownerId:OWNER_ID,retryBlocked:true})
    expect(session.getSnapshot().measurements.map(row=>row.synced)).toEqual([true,false])
    expect(session.getSnapshot().pendingSyncCount).toBe(1)
  })
  it('does not invent delivery or an instrument identity for a legacy stored observation',async()=>{
    getObservationsMock.mockResolvedValueOnce([{id:'legacy',projectId:'legacy-project',surveyType:'traverse',station:'STN',pointId:'P0',easting:0,northing:0,createdAt:'2026-10-18T08:00:00Z',syncedAt:'2026-10-18T09:00:00Z'}])
    const session=getFieldSession('legacy-project','engineering');await session.loadMeasurements()
    expect(session.getSnapshot().measurements[0]).toMatchObject({pointId:'P0',synced:false,instrumentType:null,easting:0,northing:0})
  })
  it('keeps automatic delivery distinct from an explicit retry and exposes a rejection',async()=>{
    const projectId='automatic-delivery-test'
    const session=getFieldSession(projectId,'engineering')
    getObservationsMock.mockResolvedValueOnce([])
    jest.mocked(syncObservations).mockResolvedValueOnce({synced:0,failed:1,errors:['Reading needs review'],acknowledgedIds:[]})
    await session.syncNow({automatic:true})
    expect(syncObservations).toHaveBeenLastCalledWith(projectId,{ownerId:OWNER_ID})
    expect(session.getSnapshot().syncMessage).toBe('Reading needs review')
  })
  it('does not report a point as captured when the durable write hits the storage quota', async () => {
    saveObservationMock.mockRejectedValueOnce(new DOMException('The quota has been exceeded.', 'QuotaExceededError'))
    const session = getFieldSession(`quota-failure-${Date.now()}`)
    session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })

    const result = await session.captureMeasurement({ pointId: 'RD1', projectCrs: PROJECT_CRS })

    expect(result).toBeNull()
    expect(session.getSnapshot().measurements).toHaveLength(0)
    expect(session.getSnapshot().pendingSyncCount).toBe(0)
  })

  it('refuses to persist an observation when no owning account is known', async () => {
    const session = openFieldSession(`unowned-${Date.now()}`, 'engineering')
    session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })

    const result = await session.captureMeasurement({ pointId: 'RD1', projectCrs: PROJECT_CRS })

    expect(result).toBeNull()
    expect(saveObservationMock).not.toHaveBeenCalled()
  })

  it('mints the observation id from the CSPRNG instead of Math.random when available', async () => {
    saveObservationMock.mockResolvedValueOnce(undefined)
    const cryptoObject = globalThis.crypto as Crypto & { randomUUID?: () => string }
    const originalDescriptor = Object.getOwnPropertyDescriptor(cryptoObject, 'randomUUID')
    Object.defineProperty(cryptoObject, 'randomUUID', { value: () => 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', configurable: true })
    const randomSpy = jest.spyOn(Math, 'random')
    try {
      const session = getFieldSession(`csprng-id-${Date.now()}`)
      session.setupStation({ stationName: 'STN-01', instrumentHeight: 1.5, targetHeight: 2, isControlPoint: true })

      const result = await session.captureMeasurement({ pointId: 'RD1', projectCrs: PROJECT_CRS })

      expect(result?.id).toBe('obs-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')
      expect(randomSpy).not.toHaveBeenCalled()
    } finally {
      randomSpy.mockRestore()
      if (originalDescriptor) Object.defineProperty(cryptoObject, 'randomUUID', originalDescriptor)
      else delete (cryptoObject as { randomUUID?: unknown }).randomUUID
    }
  })

  it('retains an unclassified receiver code instead of labelling it a single-position fix',async()=>{
    const session=getFieldSession(`raw-quality-${Date.now()}`,'engineering')
    session.setupStation({stationName:'STN',instrumentHeight:1.5,targetHeight:2,isControlPoint:false})
    const reading={...latestPoint,id:'quality-code-six',quality:6}
    const measurement=await session.captureMeasurement({pointId:'P1',reading})
    expect(measurement?.fixQuality).toBe('code 6')
    expect(saveObservationMock.mock.calls.at(-1)?.[0].fixQuality).toBe(6)
  })
})
