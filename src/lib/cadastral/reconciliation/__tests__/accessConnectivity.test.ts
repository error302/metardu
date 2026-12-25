import { analyzeAccessConnectivity, type AccessRegion } from '../accessConnectivity'
import type { ParcelSourceRecord, Ring } from '../types'

function rect(x0: number, y0: number, x1: number, y1: number): Ring {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ]
}

function record(sourceId: string, rings: Ring[]): ParcelSourceRecord {
  return {
    sourceId,
    parcelId: `parcel-${sourceId}`,
    parcelNumber: sourceId,
    rings,
  }
}

function road(y0: number, y1: number): AccessRegion {
  return { id: 'ROAD', rings: [rect(0, y0, 60, y1)] }
}

describe('analyzeAccessConnectivity', () => {
  // Road strip between y=80 and y=90. Bottom row touches it at y=80, top row
  // touches it at y=90. BACK touches BOTTOM1 only, ISLAND touches nothing.
  const records = [
    record('BOTTOM1', [rect(0, 60, 30, 80)]),
    record('BOTTOM2', [rect(30, 60, 60, 80)]),
    record('TOP1', [rect(0, 90, 30, 110)]),
    record('TOP2', [rect(30, 90, 60, 110)]),
    record('BACK', [rect(0, 30, 30, 60)]),
    record('ISLAND', [rect(200, 200, 220, 220)]),
  ]

  it('reports direct access only for parcels whose boundary touches the access region', () => {
    const result = analyzeAccessConnectivity(records, [road(80, 90)])
    expect(result.accessRegionCount).toBe(1)
    expect([...result.withoutDirectAccessSourceIds]).toEqual(['BACK', 'ISLAND'])
    expect([...result.strandedSourceIds]).toEqual(['ISLAND'])
    const byId = Object.fromEntries(result.parcels.map(parcel => [parcel.sourceId, parcel]))
    expect(byId.BOTTOM1.directAccessRegionIds).toEqual(['ROAD'])
    expect(byId.TOP1.directAccessRegionIds).toEqual(['ROAD'])
    expect(byId.BACK.directAccessRegionIds).toEqual([])
    expect(byId.BACK.connectedToAccess).toBe(true)
    expect(byId.ISLAND.connectedToAccess).toBe(false)
    expect(byId.BOTTOM1.adjacentSourceIds).toEqual(['BACK', 'BOTTOM2'])
    expect(result.regions[0].adjacentSourceIds).toEqual(['BOTTOM1', 'BOTTOM2', 'TOP1', 'TOP2'])
  })

  it('groups touching parcels into deterministic components', () => {
    const result = analyzeAccessConnectivity(records, [road(80, 90)])
    expect(result.components).toEqual([
      ['BACK', 'BOTTOM1', 'BOTTOM2'],
      ['ISLAND'],
      ['TOP1', 'TOP2'],
    ])
  })

  it('does not treat a narrow gap as contact under the default tolerance', () => {
    const gapRecords = [
      record('LOT', [rect(0, 60, 30, 80)]),
      record('BEHIND', [rect(0, 30, 30, 59.98)]),
    ]
    const result = analyzeAccessConnectivity(gapRecords, [road(80, 90)])
    expect(result.components).toHaveLength(2)
    expect(result.withoutDirectAccessSourceIds).toEqual(['BEHIND'])
    expect(result.strandedSourceIds).toEqual(['BEHIND'])
  })

  it('does not infer legal access when no access region is supplied', () => {
    const result = analyzeAccessConnectivity(records.slice(0, 1), [])
    expect(result.accessRegionCount).toBe(0)
    expect(result.withoutDirectAccessSourceIds).toEqual(['BOTTOM1'])
    expect(result.strandedSourceIds).toEqual(['BOTTOM1'])
  })

  it('reports invalid parcels and invalid access regions as not evaluated', () => {
    const result = analyzeAccessConnectivity(
      [record('BROKEN', [[[0, 0], [0, 0], [0, 0]]])],
      [{ id: 'BAD_ROAD', rings: [] }],
    )
    expect(result.parcels).toEqual([])
    expect(result.notEvaluated.map(entry => entry.sourceIds[0]).sort()).toEqual([
      'BAD_ROAD',
      'BROKEN',
    ])
  })

  it('does not mutate inputs', () => {
    const before = JSON.stringify(records)
    analyzeAccessConnectivity(records, [road(80, 90)])
    expect(JSON.stringify(records)).toBe(before)
  })
})
