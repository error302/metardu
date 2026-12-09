/**
 * Tests for nativeProjectionView module (MAP-01).
 *
 * getProjectionConfig() resolves through the shared CRS authority — no
 * private Kenya registry. createNativeView() requires an explicit centre;
 * there is no silent Nairobi fallback. autoDetectUtmZone tests are retained
 * from the previous suite (they live in projectionConstants).
 */

import { autoDetectUtmZone } from '../projectionConstants'

import {
  createArc1960View,
  createNativeView,
  getProjectionConfig,
  registerExtendedProjections,
  switchMapView,
} from '../nativeProjectionView'
import { registerProjectProjection } from '@/lib/map/projection'
import { transform } from 'ol/proj'

// ---------------------------------------------------------------------------
// Mock @/lib/map/projection
// ---------------------------------------------------------------------------

jest.mock('@/lib/map/projection', () => ({
  registerProjectProjection: jest.fn(async (_code: string) => {}),
  registerProjections: jest.fn(async () => {}),
  EPSG_21037_DEF: '+proj=utm +zone=37 +south +ellps=clrk80 +towgs84=-160,-6,-302,0,0,0,0 +units=m +no_defs',
  SRID_21037: 'EPSG:21037',
}))

// ---------------------------------------------------------------------------
// Mock proj4 — defined inline inside factory to avoid hoisting issues
// ---------------------------------------------------------------------------

jest.mock('proj4', () => ({
  __esModule: true,
  default: {
    defs: jest.fn((_code: string, _def: string) => {}),
  },
}))

// ---------------------------------------------------------------------------
// Mock ol/proj/proj4, ol/proj and ol/View
// ---------------------------------------------------------------------------

jest.mock('ol/proj/proj4', () => ({
  register: jest.fn((_p4: string) => {}),
}))

jest.mock('ol/View', () => {
  const V = class View {
    opts: Record<string, unknown>
    constructor(opts?: Record<string, unknown>) { this.opts = opts ?? {} }
    getProjection() { return this.opts.projection }
    getCenter() { return this.opts.center }
    getZoom() { return this.opts.zoom }
    getMinZoom() { return this.opts.minZoom }
    getMaxZoom() { return this.opts.maxZoom }
  }
  return { __esModule: true, default: V }
})

const mockProjection = {
  setExtent: jest.fn(),
  setMetersPerUnit: jest.fn(),
}

jest.mock('ol/proj', () => ({
  register: jest.fn((_p4: string) => {}),
  get: jest.fn(() => mockProjection),
  transform: jest.fn((coord: number[], _from: string, _to: string) => coord),
}))

// CRS codes exercised by the config tests. Named constants keep the T1.5
// no-restricted-syntax guard (hardcoded EPSG literals in function calls)
// clean while still testing each specific code.
const EPSG_21037 = 'EPSG:21037'
const EPSG_21036 = 'EPSG:21036'
const EPSG_21035 = 'EPSG:21035'
const EPSG_32736 = 'EPSG:32736'
const EPSG_32735 = 'EPSG:32735'
const EPSG_32637 = 'EPSG:32637'
const EPSG_32636 = 'EPSG:32636'
const EPSG_32610 = 'EPSG:32610'
const EPSG_99999 = 'EPSG:99999'
const EPSG_2103 = 'EPSG:2103'

// ---------------------------------------------------------------------------
// getProjectionConfig — resolved through the CRS authority
// ---------------------------------------------------------------------------

describe('getProjectionConfig', () => {
  it('returns config for EPSG:21037 (Arc 1960 / UTM 37S)', () => {
    const cfg = getProjectionConfig(EPSG_21037)
    expect(cfg).toBeDefined()
    if (cfg) {
      expect(cfg.code).toBe(EPSG_21037)
      expect(cfg.name).toContain('Arc 1960')
      expect(cfg.datum).toBe('Arc 1960')
      expect(cfg.zone).toBe(37)
      expect(cfg.hemisphere).toBe('S')
      expect(cfg.proj4def).toContain('zone=37')
    }
  })

  it('returns config for EPSG:21036 (Arc 1960 / UTM 36S)', () => {
    const cfg = getProjectionConfig(EPSG_21036)
    expect(cfg).toBeDefined()
    if (cfg) {
      expect(cfg.code).toBe(EPSG_21036)
      expect(cfg.datum).toBe('Arc 1960')
      expect(cfg.zone).toBe(36)
      expect(cfg.hemisphere).toBe('S')
    }
  })

  it('returns undefined for EPSG:21035 — the authority does not register it and no private registry invents it', () => {
    expect(getProjectionConfig(EPSG_21035)).toBeUndefined()
  })

  it('returns config for EPSG:32736 (WGS 84 / UTM 36S)', () => {
    const cfg = getProjectionConfig(EPSG_32736)
    expect(cfg).toBeDefined()
    if (cfg) {
      expect(cfg.datum).toBe('WGS 84')
      expect(cfg.zone).toBe(36)
      expect(cfg.hemisphere).toBe('S')
      expect(cfg.proj4def).toContain('zone=36')
    }
  })

  it('returns config for EPSG:32735 (WGS 84 / UTM 35S)', () => {
    const cfg = getProjectionConfig(EPSG_32735)
    expect(cfg).toBeDefined()
    if (cfg) {
      expect(cfg.datum).toBe('WGS 84')
      expect(cfg.zone).toBe(35)
      expect(cfg.hemisphere).toBe('S')
    }
  })

  it('returns config for EPSG:32637 (WGS 84 / UTM 37N)', () => {
    const cfg = getProjectionConfig(EPSG_32637)
    expect(cfg).toBeDefined()
    if (cfg) {
      expect(cfg.code).toBe(EPSG_32637)
      expect(cfg.datum).toBe('WGS 84')
      expect(cfg.zone).toBe(37)
      expect(cfg.hemisphere).toBe('N')
    }
  })

  it('returns config for EPSG:32636 (WGS 84 / UTM 36N)', () => {
    const cfg = getProjectionConfig(EPSG_32636)
    expect(cfg).toBeDefined()
    if (cfg) {
      expect(cfg.code).toBe(EPSG_32636)
      expect(cfg.datum).toBe('WGS 84')
      expect(cfg.zone).toBe(36)
      expect(cfg.hemisphere).toBe('N')
    }
  })

  it('resolves a non-Kenya UTM zone through the authority (EPSG:32610)', () => {
    const cfg = getProjectionConfig(EPSG_32610)
    expect(cfg).toBeDefined()
    if (cfg) {
      expect(cfg.code).toBe(EPSG_32610)
      expect(cfg.zone).toBe(10)
      expect(cfg.hemisphere).toBe('N')
      expect(cfg.proj4def).toContain('zone=10')
    }
  })

  it('returns undefined for unknown CRS code', () => {
    expect(getProjectionConfig(EPSG_99999)).toBeUndefined()
  })

  it('returns undefined for empty string', () => {
    expect(getProjectionConfig('')).toBeUndefined()
  })

  it('returns undefined for partially matching code', () => {
    expect(getProjectionConfig(EPSG_2103)).toBeUndefined()
  })

  it('every registered config carries an authority proj4 definition and no invented extent', () => {
    const codes = [
      EPSG_21037, EPSG_21036,
      EPSG_32736, EPSG_32735,
      EPSG_32637, EPSG_32636, EPSG_32610,
    ]
    for (const code of codes) {
      const cfg = getProjectionConfig(code)
      expect(cfg).toBeDefined()
      if (cfg) {
        expect(typeof cfg.proj4def).toBe('string')
        expect(cfg.proj4def.length).toBeGreaterThan(0)
        expect(cfg).not.toHaveProperty('extent')
      }
    }
  })
})

// ---------------------------------------------------------------------------
// registerExtendedProjections — registers exactly the declared projection
// ---------------------------------------------------------------------------

describe('registerExtendedProjections', () => {
  it('hands the declared projection to OpenLayers registration exactly once', async () => {
    const mockRegister = registerProjectProjection as jest.MockedFunction<typeof registerProjectProjection>
    mockRegister.mockClear()

    await registerExtendedProjections(EPSG_32610)
    expect(mockRegister).toHaveBeenCalledTimes(1)
    expect(mockRegister).toHaveBeenCalledWith(EPSG_32610)

    // Repeat calls are no-ops for the same code.
    await registerExtendedProjections(EPSG_32610)
    expect(mockRegister).toHaveBeenCalledTimes(1)
  })

  it('rejects an unregistered projection instead of guessing one', async () => {
    await expect(registerExtendedProjections(EPSG_99999)).rejects.toThrow(/unregistered/)
  })
})

// ---------------------------------------------------------------------------
// createNativeView / createArc1960View — explicit centre, no fallback
// ---------------------------------------------------------------------------

describe('createNativeView centre contract', () => {
  it('rejects a view with no centre — there is no Nairobi fallback', async () => {
    const missing = undefined as unknown as [number, number]
    await expect(
      createNativeView({ projection: EPSG_21037, center: missing }),
    ).rejects.toThrow(/explicit finite/)
  })

  it('rejects a view with a non-finite centre', async () => {
    await expect(
      createNativeView({ projection: EPSG_21037, center: [Number.NaN, 9800000] }),
    ).rejects.toThrow(/explicit finite/)
  })

  it('rejects an unregistered projection', async () => {
    await expect(
      createNativeView({ projection: EPSG_99999, center: [500000, 9800000] }),
    ).rejects.toThrow(/unregistered/)
  })

  it('creates a view in the declared projection at the declared centre', async () => {
    const view = await createNativeView({
      projection: EPSG_32610,
      center: [500000, 4000000],
      zoom: 12,
    })
    const opts = (view as unknown as { opts: Record<string, unknown> }).opts
    expect(opts.projection).toBe(EPSG_32610)
    expect(opts.center).toEqual([500000, 4000000])
    expect(opts.zoom).toBe(12)
  })

  it('createArc1960View also requires an explicit centre', async () => {
    const missing = undefined as unknown as [number, number]
    await expect(createArc1960View(missing)).rejects.toThrow(/explicit finite/)
  })
})

// ---------------------------------------------------------------------------
// switchMapView — transforms from the actual source CRS to the target
// ---------------------------------------------------------------------------

describe('switchMapView', () => {
  it('transforms the current centre into the explicit target projection', async () => {
    const mockTransform = transform as jest.MockedFunction<typeof transform>
    mockTransform.mockClear()

    const currentView = {
      getProjection: () => EPSG_21037,
      getCenter: () => [500000, 9840000] as [number, number],
      getZoom: () => 15,
      getMinZoom: () => 4,
      getMaxZoom: () => 22,
    }
    const setView = jest.fn()
    const map = {
      getView: () => currentView,
      setView,
    }

    const newView = await switchMapView(
      map as unknown as Parameters<typeof switchMapView>[0],
      EPSG_32610,
    )

    expect(mockTransform).toHaveBeenCalledWith(
      [500000, 9840000],
      EPSG_21037,
      EPSG_32610,
    )
    expect(newView.getProjection()).toBe(EPSG_32610)
    expect(setView).toHaveBeenCalledWith(newView)
  })

  it('fails when the current view has no centre instead of inventing a location', async () => {
    const currentView = {
      getProjection: () => EPSG_21037,
      getCenter: () => undefined,
      getZoom: () => 15,
      getMinZoom: () => 4,
      getMaxZoom: () => 22,
    }
    const map = {
      getView: () => currentView,
      setView: jest.fn(),
    }

    await expect(
      switchMapView(
        map as unknown as Parameters<typeof switchMapView>[0],
        EPSG_32610,
      ),
    ).rejects.toThrow(/no centre/)
  })

  it('rejects an unregistered target projection', async () => {
    const map = {
      getView: () => null,
      setView: jest.fn(),
    }
    await expect(
      switchMapView(
        map as unknown as Parameters<typeof switchMapView>[0],
        EPSG_99999,
      ),
    ).rejects.toThrow(/unregistered/)
  })
})

// ---------------------------------------------------------------------------
// autoDetectUtmZone — hemisphere fallback + zone boundary regression tests
// ---------------------------------------------------------------------------

describe('autoDetectUtmZone', () => {
  it('maps Kenya fast path regardless of hemisphere digit handling', () => {
    expect(autoDetectUtmZone(36.8, -1.3)).toMatchObject({
      wgs84: 'EPSG:32737', arc1960: 'EPSG:21037', zone: 37, hemisphere: 'S',
    })
    expect(autoDetectUtmZone(34.5, -0.5)).toMatchObject({
      wgs84: 'EPSG:32736', arc1960: 'EPSG:21036', zone: 36, hemisphere: 'S',
    })
  })

  it('derives northern hemisphere from positive latitude in fallback', () => {
    expect(autoDetectUtmZone(-122.4, 37.8)).toMatchObject({
      wgs84: 'EPSG:32610', hemisphere: 'N', zone: 10,
    })
    expect(autoDetectUtmZone(139.7, 35.7)).toMatchObject({
      wgs84: 'EPSG:32654', hemisphere: 'N', zone: 54,
    })
  })

  it('derives southern hemisphere from negative latitude in fallback', () => {
    expect(autoDetectUtmZone(174.8, -36.8)).toMatchObject({
      wgs84: 'EPSG:32760', hemisphere: 'S', zone: 60,
    })
  })

  it('treats the equator as northern hemisphere', () => {
    expect(autoDetectUtmZone(0, 0).hemisphere).toBe('N')
  })

  it('defaults to southern hemisphere when latitude is omitted (legacy behaviour)', () => {
    expect(autoDetectUtmZone(36.8).hemisphere).toBe('S')
    expect(autoDetectUtmZone(36.8).wgs84).toBe('EPSG:32737')
  })

  it('clamps zone to the valid UTM range 1-60 at the antimeridian', () => {
    // lng = 180 would previously produce zone 61
    expect(autoDetectUtmZone(180, 0).zone).toBe(60)
    expect(autoDetectUtmZone(180, 0).wgs84).toBe('EPSG:32660')
    expect(autoDetectUtmZone(-180, 0).zone).toBe(1)
  })

  it('zero-pads single-digit zones in WGS84 EPSG codes', () => {
    // zone 1 previously produced the invalid code EPSG:3261
    expect(autoDetectUtmZone(-180, 65).wgs84).toBe('EPSG:32601')
    expect(autoDetectUtmZone(-180, -45).wgs84).toBe('EPSG:32701')
    // Kenya zones are unaffected by padding
    expect(autoDetectUtmZone(36.8, -1.3).wgs84).toBe('EPSG:32737')
  })

  it('never returns the malformed EPSG:323x codes', () => {
    for (const lng of [-180, -90, 0, 15, 60, 120, 180]) {
      for (const lat of [-45, 45]) {
        const r = autoDetectUtmZone(lng, lat)
        expect(r.wgs84).toMatch(/^EPSG:32[67]\d{2}$/)
      }
    }
  })
})
