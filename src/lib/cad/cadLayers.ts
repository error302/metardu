/**
 * METARDU CAD Layer Management
 *
 * Professional surveying CAD layer system. Every drawable element (beacon,
 * boundary, annotation) belongs to a layer. Layers control visibility,
 * locking, draw order, colour, line weight and line type, and support
 * feature classification (standard / annotation / survey-control /
 * reference / qc).
 *
 * Per AGENTS.md Phase 1: Layer groups, visibility and locking, layer
 * ordering, styles and symbology, line weights and line types, feature
 * classification, annotation layers, survey control layers, reference
 * layers, quality-control layers, reusable company layer templates.
 */

export type CADLayerType =
  | 'standard'      // regular drawing geometry
  | 'annotation'    // text, dimensions, notes
  | 'survey-control' // survey monuments / control points
  | 'reference'     // xrefs, base maps, underlays
  | 'qc'            // quality-control overlays, validation highlights

export type CADLineWeight =
  | 0.05 | 0.09 | 0.13 | 0.18 | 0.25 | 0.35 | 0.5 | 0.7 | 1.0 | 1.4 | 2.0

export type CADLineType = 'CONTINUOUS' | 'DASHED' | 'DOTTED' | 'CENTER' | 'PHANTOM'

export interface CADLayer {
  id: string
  name: string
  type: CADLayerType
  visible: boolean
  locked: boolean
  /** Draw order — lower numbers render first (bottom). */
  order: number
  /** Layer colour (hex). */
  color: string
  /** Line weight in millimetres. */
  lineWeight: CADLineWeight
  /** Line type. */
  lineType: CADLineType
  /** User-facing classification hint. */
  description?: string
  /** Whether this is a system layer that cannot be deleted. */
  system?: boolean
}

export interface CADLayerTemplate {
  id: string
  name: string
  /** Company / jurisdiction this template belongs to. */
  company?: string
  version: number
  layers: Omit<CADLayer, 'id'>[]
  createdAt: string
  updatedAt: string
}

/** Default system layers for a new CAD document. These mirror common
 * surveying office layer conventions and are always present. */
export const DEFAULT_LAYERS: Omit<CADLayer, 'id'>[] = [
  {
    name: '0',
    type: 'standard',
    visible: true,
    locked: false,
    order: 0,
    color: '#FFFFFF',
    lineWeight: 0.25,
    lineType: 'CONTINUOUS',
    description: 'Default layer — all new geometry unless another layer is active',
    system: true,
  },
  {
    name: 'BEACONS',
    type: 'survey-control',
    visible: true,
    locked: false,
    order: 10,
    color: '#06B6D4',
    lineWeight: 0.35,
    lineType: 'CONTINUOUS',
    description: 'Survey monuments and control points',
    system: true,
  },
  {
    name: 'BOUNDARIES',
    type: 'standard',
    visible: true,
    locked: false,
    order: 20,
    color: '#FFFFFF',
    lineWeight: 0.35,
    lineType: 'CONTINUOUS',
    description: 'Parcel and boundary lines',
    system: true,
  },
  {
    name: 'ANNOTATIONS',
    type: 'annotation',
    visible: true,
    locked: false,
    order: 30,
    color: '#7EB6F5',
    lineWeight: 0.18,
    lineType: 'CONTINUOUS',
    description: 'Text annotations, labels and notes',
    system: true,
  },
  {
    name: 'REFERENCE',
    type: 'reference',
    visible: true,
    locked: false,
    order: 40,
    color: '#4E4841',
    lineWeight: 0.18,
    lineType: 'DASHED',
    description: 'Reference layers, base maps and underlays',
    system: true,
  },
  {
    name: 'QC',
    type: 'qc',
    visible: true,
    locked: false,
    order: 50,
    color: '#F98C7C',
    lineWeight: 0.5,
    lineType: 'DASHED',
    description: 'Quality-control overlays and validation highlights',
    system: true,
  },
]

/** Generate a stable layer id. */
export function layerId(name: string): string {
  return `layer-${name.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`
}

/** Build the default layer set for a new document. */
export function buildDefaultLayers(): CADLayer[] {
  return DEFAULT_LAYERS.map(l => ({
    ...l,
    id: layerId(l.name),
  }))
}

/** Validate a layer configuration. Returns an array of problem messages
 * (empty when valid). */
export function validateLayer(layer: CADLayer): string[] {
  const problems: string[] = []
  if (!layer.name || !layer.name.trim()) problems.push('Layer name is required.')
  if (layer.name.length > 64) problems.push('Layer name must be 64 characters or fewer.')
  if (!Number.isFinite(layer.order)) problems.push('Layer order must be a number.')
  const validWeights: Set<CADLineWeight> = new Set([
    0.05, 0.09, 0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1.0, 1.4, 2.0,
  ])
  if (!validWeights.has(layer.lineWeight)) problems.push('Invalid line weight.')
  const validTypes: Set<CADLineType> = new Set([
    'CONTINUOUS', 'DASHED', 'DOTTED', 'CENTER', 'PHANTOM',
  ])
  if (!validTypes.has(layer.lineType)) problems.push('Invalid line type.')
  return problems
}

/** Sort layers by draw order (ascending), then by name for stable output. */
export function sortLayers(layers: readonly CADLayer[]): CADLayer[] {
  return [...layers].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
}

/** Default layer template pack for a Kenyan cadastral survey office. */
export const DEFAULT_LAYER_TEMPLATE: CADLayerTemplate = {
  id: 'template-ke-cadastral-v1',
  name: 'Kenya Cadastral (Cap 299)',
  company: 'METARDU',
  version: 1,
  layers: [
    { name: '0', type: 'standard', visible: true, locked: false, order: 0, color: '#FFFFFF', lineWeight: 0.25, lineType: 'CONTINUOUS', description: 'Default layer' },
    { name: 'BEACONS', type: 'survey-control', visible: true, locked: false, order: 10, color: '#06B6D4', lineWeight: 0.35, lineType: 'CONTINUOUS', description: 'Survey monuments and control points' },
    { name: 'BOUNDARIES', type: 'standard', visible: true, locked: false, order: 20, color: '#FFFFFF', lineWeight: 0.35, lineType: 'CONTINUOUS', description: 'Parcel and boundary lines' },
    { name: 'ROADS', type: 'standard', visible: true, locked: false, order: 25, color: '#475569', lineWeight: 0.5, lineType: 'CONTINUOUS', description: 'Road reserves and centre lines' },
    { name: 'EASEMENTS', type: 'standard', visible: true, locked: false, order: 28, color: '#F0B65C', lineWeight: 0.25, lineType: 'DASHED', description: 'Easements and rights-of-way' },
    { name: 'ANNOTATIONS', type: 'annotation', visible: true, locked: false, order: 30, color: '#7EB6F5', lineWeight: 0.18, lineType: 'CONTINUOUS', description: 'Text annotations, labels and notes' },
    { name: 'REFERENCE', type: 'reference', visible: true, locked: false, order: 40, color: '#4E4841', lineWeight: 0.18, lineType: 'DASHED', description: 'Reference layers, base maps and underlays' },
    { name: 'QC', type: 'qc', visible: true, locked: false, order: 50, color: '#F98C7C', lineWeight: 0.5, lineType: 'DASHED', description: 'Quality-control overlays and validation highlights' },
  ],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
}

/** Apply a layer template to a document, replacing its layers while
 * preserving any geometry that references layers kept by name. */
export function applyLayerTemplate(
  layers: CADLayer[],
  template: CADLayerTemplate,
): CADLayer[] {
  const byName = new Map(layers.map(l => [l.name, l]))
  return template.layers.map(tl => {
    const existing = byName.get(tl.name)
    if (existing) return { ...existing, ...tl }
    return { ...tl, id: layerId(tl.name) }
  })
}

/** A document shape that carries layers plus geometry referencing them.
 * Kept structural (not importing from CADEditor) to avoid a circular import. */
export interface CadLayeredDoc {
  layers: CADLayer[]
  activeLayerId?: string
  beacons: Array<{ id: string; layerId?: string }>
  boundaries: Array<{ id: string; layerId?: string }>
  annotations: Array<{ id: string; layerId?: string }>
}

/** Set the active layer on a document. */
export function setActiveLayer<Doc extends CadLayeredDoc>(doc: Doc, layerId: string | undefined): Doc {
  return { ...doc, activeLayerId: layerId }
}

/** Toggle visibility of a layer. */
export function toggleLayerVisibility<Doc extends CadLayeredDoc>(doc: Doc, layerId: string): Doc {
  return {
    ...doc,
    layers: doc.layers.map(l => l.id === layerId ? { ...l, visible: !l.visible } : l),
  }
}

/** Toggle lock of a layer. */
export function toggleLayerLocked<Doc extends CadLayeredDoc>(doc: Doc, layerId: string): Doc {
  return {
    ...doc,
    layers: doc.layers.map(l => l.id === layerId ? { ...l, locked: !l.locked } : l),
  }
}

/** Set the colour of a layer. */
export function setLayerColor<Doc extends CadLayeredDoc>(doc: Doc, layerId: string, color: string): Doc {
  return {
    ...doc,
    layers: doc.layers.map(l => l.id === layerId ? { ...l, color } : l),
  }
}

/** Move a layer up (delta -1) or down (delta +1) in draw order. */
export function moveLayer<Doc extends CadLayeredDoc>(doc: Doc, layerId: string, delta: number): Doc {
  const layers = [...doc.layers]
  const idx = layers.findIndex(l => l.id === layerId)
  if (idx < 0) return doc
  const target = idx + delta
  if (target < 0 || target >= layers.length) return doc
  const [moved] = layers.splice(idx, 1)
  layers.splice(target, 0, { ...moved, order: target })
  layers.forEach((l, i) => { l.order = i })
  return { ...doc, layers: sortLayers(layers) }
}

/** Add a new layer to a document. Returns null if the name is blank,
 * duplicate, or invalid. */
export function addLayer<Doc extends CadLayeredDoc>(doc: Doc, name: string): Doc | null {
  const trimmed = name.trim()
  if (!trimmed) return null
  if (doc.layers.some(l => l.name.toLowerCase() === trimmed.toLowerCase())) return null
  const problems = validateLayer({
    id: layerId(trimmed),
    name: trimmed,
    type: 'standard',
    visible: true,
    locked: false,
    order: doc.layers.length,
    color: '#FFFFFF',
    lineWeight: 0.25,
    lineType: 'CONTINUOUS',
  })
  if (problems.length) return null
  const next: CADLayer = {
    id: layerId(trimmed),
    name: trimmed,
    type: 'standard',
    visible: true,
    locked: false,
    order: doc.layers.length,
    color: '#FFFFFF',
    lineWeight: 0.25,
    lineType: 'CONTINUOUS',
  }
  return { ...doc, layers: sortLayers([...doc.layers, next]) }
}

/** Delete a layer. Refuses system layers and the last remaining layer.
 * Geometry on the deleted layer is repointed to layer '0'. */
export function deleteLayer<Doc extends CadLayeredDoc>(doc: Doc, layerId: string): Doc | null {
  const layer = doc.layers.find(l => l.id === layerId)
  if (!layer || layer.system) return null
  if (doc.layers.length <= 1) return null
  const nextLayers = doc.layers.filter(l => l.id !== layerId)
  let nextActive = doc.activeLayerId
  if (nextActive === layerId) {
    nextActive = nextLayers[0]?.id
  }
  const zeroLayer = nextLayers.find(l => l.name === '0') ?? nextLayers[0]
  const zeroId = zeroLayer?.id
  return {
    ...doc,
    layers: sortLayers(nextLayers),
    activeLayerId: nextActive,
    beacons: doc.beacons.map(b => b.layerId === layerId ? { ...b, layerId: zeroId } : b),
    boundaries: doc.boundaries.map(b => b.layerId === layerId ? { ...b, layerId: zeroId } : b),
    annotations: doc.annotations.map(a => a.layerId === layerId ? { ...a, layerId: zeroId } : a),
  }
}
