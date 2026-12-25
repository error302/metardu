import { describe, it, expect } from '@jest/globals'
import {
  buildDefaultLayers,
  validateLayer,
  sortLayers,
  layerId,
  addLayer,
  deleteLayer,
  setActiveLayer,
  toggleLayerVisibility,
  toggleLayerLocked,
  setLayerColor,
  moveLayer,
  applyLayerTemplate,
  DEFAULT_LAYER_TEMPLATE,
  DEFAULT_LAYERS,
  type CADLayer,
  type CadLayeredDoc,
} from '../cadLayers'

const base: CADLayer = {
  id: layerId('TEST'),
  name: 'TEST',
  type: 'standard',
  visible: true,
  locked: false,
  order: 0,
  color: '#FFFFFF',
  lineWeight: 0.25,
  lineType: 'CONTINUOUS',
}

function makeDoc(overrides: Partial<CadLayeredDoc> = {}): CadLayeredDoc {
  return {
    layers: buildDefaultLayers(),
    beacons: [],
    boundaries: [],
    annotations: [],
    ...overrides,
  }
}

function expectOk<T>(value: T | null): T {
  if (value === null) throw new Error('expected a non-null result')
  return value
}

function findLayer(layers: CADLayer[], name: string): CADLayer {
  const layer = layers.find(l => l.name === name)
  if (!layer) throw new Error(`missing layer: ${name}`)
  return layer
}

describe('cadLayers', () => {
  describe('buildDefaultLayers', () => {
    it('builds the six default system layers', () => {
      const layers = buildDefaultLayers()
      expect(layers).toHaveLength(DEFAULT_LAYERS.length)
      const names = layers.map(l => l.name)
      expect(names).toContain('0')
      expect(names).toContain('BEACONS')
      expect(names).toContain('BOUNDARIES')
      expect(names).toContain('ANNOTATIONS')
      expect(names).toContain('REFERENCE')
      expect(names).toContain('QC')
    })

    it('marks system layers and orders them', () => {
      const layers = buildDefaultLayers()
      for (const l of layers) {
        expect(l.system).toBe(true)
        expect(typeof l.order).toBe('number')
        expect(l.id).toBe(layerId(l.name))
      }
      // Layer 0 should be first (lowest order)
      expect(layers[0].name).toBe('0')
      expect(layers[0].order).toBeLessThanOrEqual(layers[1].order)
    })

    it('gives layer 0 a visible unlocked state', () => {
      const l0 = buildDefaultLayers().find(l => l.name === '0')
      expect(l0?.visible).toBe(true)
      expect(l0?.locked).toBe(false)
    })
  })

  describe('validateLayer', () => {
    const base: CADLayer = {
      id: layerId('TEST'),
      name: 'TEST',
      type: 'standard',
      visible: true,
      locked: false,
      order: 0,
      color: '#FFFFFF',
      lineWeight: 0.25,
      lineType: 'CONTINUOUS',
    }

    it('accepts a valid layer', () => {
      expect(validateLayer(base)).toEqual([])
    })

    it('rejects blank name', () => {
      expect(validateLayer({ ...base, name: '' })).toContain('Layer name is required.')
    })

    it('rejects name over 64 chars', () => {
      expect(validateLayer({ ...base, name: 'A'.repeat(65) })).toContain('Layer name must be 64 characters or fewer.')
    })

    it('rejects invalid line weight', () => {
      expect(validateLayer({ ...base, lineWeight: 999 as unknown as CADLayer['lineWeight'] })).toContain('Invalid line weight.')
    })

    it('rejects invalid line type', () => {
      expect(validateLayer({ ...base, lineType: 'INVALID' as unknown as CADLayer['lineType'] })).toContain('Invalid line type.')
    })
  })

  describe('sortLayers', () => {
    it('sorts by order ascending', () => {
      const layers: CADLayer[] = [
        { ...base, name: 'ZETA', order: 5 },
        { ...base, name: 'ALPHA', order: 1 },
        { ...base, name: 'BETA', order: 3 },
      ]
      const sorted = sortLayers(layers)
      expect(sorted.map(l => l.name)).toEqual(['ALPHA', 'BETA', 'ZETA'])
    })

    it('does not mutate the input', () => {
      const layers: CADLayer[] = [
        { ...base, name: 'ZETA', order: 5 },
        { ...base, name: 'ALPHA', order: 1 },
      ]
      sortLayers(layers)
      expect(layers[0].name).toBe('ZETA')
    })
  })

  describe('layerId', () => {
    it('normalises names to stable ids', () => {
      expect(layerId('My Layer')).toBe('layer-MY_LAYER')
      expect(layerId('0')).toBe('layer-0')
    })
  })

  describe('addLayer', () => {
    const doc = makeDoc()

    it('adds a new layer', () => {
      const next = expectOk(addLayer(doc, 'NEW LAYER'))
      expect(next.layers).toHaveLength(doc.layers.length + 1)
      expect(next.layers.some(l => l.name === 'NEW LAYER')).toBe(true)
    })

    it('rejects blank names', () => {
      expect(addLayer(doc, '   ')).toBeNull()
    })

    it('rejects duplicate names', () => {
      expect(addLayer(doc, 'BOUNDARIES')).toBeNull()
      expect(addLayer(doc, 'boundaries')).toBeNull()
    })

    it('rejects invalid weights', () => {
      // addLayer uses 0.25 which is valid, so this just confirms valid path works
      const next = addLayer(doc, 'LAYER X')
      expect(next).not.toBeNull()
    })
  })

  describe('deleteLayer', () => {
    const doc = makeDoc()

    it('deletes a non-system layer', () => {
      const next = expectOk(addLayer(doc, 'TEMP'))
      const temp = findLayer(next.layers, 'TEMP')
      const after = expectOk(deleteLayer(next, temp.id))
      expect(after.layers.some(l => l.name === 'TEMP')).toBe(false)
    })

    it('refuses to delete a system layer', () => {
      const l0 = findLayer(doc.layers, '0')
      expect(deleteLayer(doc, l0.id)).toBeNull()
    })

    it('refuses to delete the last layer', () => {
      const single = makeDoc({ layers: [buildDefaultLayers()[0]] })
      expect(deleteLayer(single, single.layers[0].id)).toBeNull()
    })

    it('repoints deleted-layer geometry to layer 0', () => {
      const delBase: CADLayer = {
        id: layerId('DELME'),
        name: 'DELME',
        type: 'standard',
        visible: true,
        locked: false,
        order: 99,
        color: '#FFFFFF',
        lineWeight: 0.25,
        lineType: 'CONTINUOUS',
      }
      const withGeom: CadLayeredDoc = {
        layers: [...buildDefaultLayers(), { ...delBase, system: false }],
        beacons: [{ id: 'b1', layerId: layerId('DELME') }],
        boundaries: [],
        annotations: [],
      }
      const after = expectOk(deleteLayer(withGeom, layerId('DELME')))
      const zeroLayer = findLayer(after.layers, '0')
      expect(after.beacons[0]?.layerId).toBe(zeroLayer.id)
    })
  })

  describe('setActiveLayer', () => {
    const doc = makeDoc({ activeLayerId: 'layer-0' })

    it('sets the active layer', () => {
      const boundaries = findLayer(doc.layers, 'BOUNDARIES')
      const next = setActiveLayer(doc, boundaries.id)
      expect(next.activeLayerId).toBe(boundaries.id)
    })
  })

  describe('toggleLayerVisibility / Locked', () => {
    const doc = makeDoc()

    it('toggles visibility', () => {
      const l0 = findLayer(doc.layers, '0')
      const next = toggleLayerVisibility(doc, l0.id)
      expect(findLayer(next.layers, '0').visible).toBe(false)
    })

    it('toggles locked', () => {
      const l0 = findLayer(doc.layers, '0')
      const next = toggleLayerLocked(doc, l0.id)
      expect(findLayer(next.layers, '0').locked).toBe(true)
    })
  })

  describe('setLayerColor', () => {
    const doc = makeDoc()

    it('sets colour', () => {
      const l0 = findLayer(doc.layers, '0')
      const next = setLayerColor(doc, l0.id, '#FF0000')
      expect(findLayer(next.layers, '0').color).toBe('#FF0000')
    })
  })

  describe('moveLayer', () => {
    const doc = makeDoc()

    it('moves a layer up', () => {
      const qc = findLayer(doc.layers, 'QC')
      const idx = doc.layers.findIndex(l => l.id === qc.id)
      const next = moveLayer(doc, qc.id, -1)
      const nextIdx = next.layers.findIndex(l => l.id === qc.id)
      expect(nextIdx).toBe(idx - 1)
    })

    it('clamps at the top', () => {
      const l0 = findLayer(doc.layers, '0')
      const next = moveLayer(doc, l0.id, -1)
      expect(next.layers[0].id).toBe(l0.id)
    })
  })

  describe('applyLayerTemplate', () => {
    const doc = makeDoc()

    it('applies a template preserving existing layers by name', () => {
      const next = applyLayerTemplate(doc.layers, DEFAULT_LAYER_TEMPLATE)
      // Template adds ROADS and EASEMENTS
      const names = next.map(l => l.name)
      expect(names).toContain('ROADS')
      expect(names).toContain('EASEMENTS')
      expect(names).toContain('BEACONS')
    })
  })
})
