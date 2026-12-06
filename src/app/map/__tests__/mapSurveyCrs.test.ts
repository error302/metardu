import { resolveAutoSurveyCrs, resolveMapSurveyCrs, suggestSurveyCrsForLocation } from '../mapSurveyCrs'

const ARC_1960_UTM_36S = 'EPSG:21036'
const ARC_1960_UTM_37S = 'EPSG:21037'
const DISPLAY_CRS = 'EPSG:3857'
const WGS84_UTM_36S = 'EPSG:32736'
const WGS84_UTM_37S = 'EPSG:32737'
const UNKNOWN_CRS = 'EPSG:999999'

describe('resolveMapSurveyCrs', () => {
  it('uses the saved project CRS regardless of the display projection', () => {
    expect(resolveMapSurveyCrs({
      projectId: 'project-1',
      declaredProjectCrs: ARC_1960_UTM_36S,
      selectedUnlinkedSurveyCrs: DISPLAY_CRS,
    })).toBe(ARC_1960_UTM_36S)
  })

  it('does not borrow the display projection when a linked project has no declared CRS', () => {
    expect(resolveMapSurveyCrs({
      projectId: 'project-1',
      declaredProjectCrs: null,
      selectedUnlinkedSurveyCrs: WGS84_UTM_37S,
    })).toBeNull()
  })

  it('requires an explicit projected map grid for an unlinked map', () => {
    expect(resolveMapSurveyCrs({
      projectId: null,
      declaredProjectCrs: null,
      selectedUnlinkedSurveyCrs: DISPLAY_CRS,
    })).toBeNull()

    expect(resolveMapSurveyCrs({
      projectId: null,
      declaredProjectCrs: null,
      selectedUnlinkedSurveyCrs: WGS84_UTM_37S,
    })).toBe(WGS84_UTM_37S)
  })

  it('rejects unknown and display-only project CRS values', () => {
    expect(() => resolveMapSurveyCrs({
      projectId: 'project-1',
      declaredProjectCrs: DISPLAY_CRS,
      selectedUnlinkedSurveyCrs: WGS84_UTM_37S,
    })).toThrow(/display projection/i)

    expect(() => resolveMapSurveyCrs({
      projectId: null,
      declaredProjectCrs: null,
      selectedUnlinkedSurveyCrs: UNKNOWN_CRS,
    })).toThrow(/not registered/i)
  })
})

describe('location-derived survey grid', () => {
  it('suggests the Kenyan Arc 1960 grid at the surveyor location in the report', () => {
    // Likoni / Mombasa, the position shown in the map status strip.
    expect(suggestSurveyCrsForLocation({ lat: -4.082687, lon: 39.659603 })).toBe(ARC_1960_UTM_37S)
  })

  it('uses zone 36S in western Kenya and keeps the national grid north of the equator', () => {
    expect(suggestSurveyCrsForLocation({ lat: -0.0917, lon: 34.7679 })).toBe(ARC_1960_UTM_36S)
    expect(suggestSurveyCrsForLocation({ lat: 4.5, lon: 36.5 })).toBe(ARC_1960_UTM_37S)
  })

  it('falls back to WGS 84 UTM 36S/37S outside Kenya, but never guesses elsewhere', () => {
    expect(suggestSurveyCrsForLocation({ lat: -18.9, lon: 31.0 })).toBe(WGS84_UTM_36S)
    // 25 E is UTM zone 35, which this map does not offer as a survey grid.
    expect(suggestSurveyCrsForLocation({ lat: -28.5, lon: 25.0 })).toBeNull()
    expect(suggestSurveyCrsForLocation({ lat: 51.5, lon: -0.12 })).toBeNull()
  })

  it('rejects missing or invalid positions', () => {
    expect(suggestSurveyCrsForLocation(null)).toBeNull()
    expect(suggestSurveyCrsForLocation({ lat: Number.NaN, lon: 39.6 })).toBeNull()
    expect(suggestSurveyCrsForLocation({ lat: -4, lon: 181 })).toBeNull()
  })

  it('applies the inferred grid only to an unlinked map without a manual choice', () => {
    const location = { lat: -4.082687, lon: 39.659603 }
    const input = { currentCrs: DISPLAY_CRS, location }
    expect(resolveAutoSurveyCrs({ ...input, projectId: null, manuallySelected: false })).toBe(ARC_1960_UTM_37S)
    expect(resolveAutoSurveyCrs({ ...input, projectId: 'p1', manuallySelected: false })).toBeNull()
    expect(resolveAutoSurveyCrs({ ...input, projectId: null, manuallySelected: true })).toBeNull()
    expect(resolveAutoSurveyCrs({
      projectId: null,
      manuallySelected: false,
      currentCrs: ARC_1960_UTM_37S,
      location,
    })).toBeNull()
  })
})
