/**
 * Geometric access-connectivity inspection for cadastral reconciliation.
 *
 * This module answers a narrow geometric question: does a parcel boundary
 * touch an access region (for example a proposed road reserve), and which
 * parcels touch one another? It does NOT infer a right of way, easement,
 * public road status or legal access. A "no direct contact" result is a
 * review flag, not a legal conclusion.
 *
 * All distances are planar working-CRS metres. Inputs are never mutated.
 */

import { SpatialRTree, type SpatialItem } from '@/lib/spatial/spatialIndex'
import { ringsWithinDistance } from './boundaryDistance'
import { ringsBoundingBox, validateRecord, type ValidatedRecord } from './geometryDuplicates'
import type { ParcelSourceRecord, Ring } from './types'

/** One declared access region (for example a road reserve ring). */
export interface AccessRegion {
  id: string
  rings: Ring[]
}

export interface AccessConnectivityOptions {
  /** Boundary distance (m) counted as geometric contact. Default 1e-6 m. */
  adjacencyToleranceM?: number
}

export interface ParcelAccessSummary {
  sourceId: string
  parcelId: string
  parcelNumber: string | null
  /** Access regions whose boundary touches this parcel boundary. */
  directAccessRegionIds: string[]
  /** Other parcels whose boundary touches this parcel boundary. */
  adjacentSourceIds: string[]
  /** True when the parcel or a touching parcel chain touches an access region. */
  connectedToAccess: boolean
}

export interface AccessRegionSummary {
  id: string
  adjacentSourceIds: string[]
}

export interface AccessConnectivityResult {
  parcels: ParcelAccessSummary[]
  /** Touching-parcel groups, each sorted by source id, components sorted deterministically. */
  components: string[][]
  regions: AccessRegionSummary[]
  /** Parcels with no direct boundary contact with any declared access region. */
  withoutDirectAccessSourceIds: string[]
  /** Parcels in a touching-parcel component with no direct contact to any access region. */
  strandedSourceIds: string[]
  accessRegionCount: number
  notEvaluated: Array<{ reason: string; sourceIds: string[] }>
}

const DEFAULT_ADJACENCY_TOLERANCE_M = 1e-6

function normalizeTolerance(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : DEFAULT_ADJACENCY_TOLERANCE_M
}

function boxesWithin(
  a: { minX: number; minY: number; maxX: number; maxY: number },
  b: { minX: number; minY: number; maxX: number; maxY: number },
  tolerance: number,
): boolean {
  return (
    a.minX - tolerance <= b.maxX &&
    a.maxX + tolerance >= b.minX &&
    a.minY - tolerance <= b.maxY &&
    a.maxY + tolerance >= b.minY
  )
}

function sortNotEvaluated(
  entries: Array<{ reason: string; sourceIds: string[] }>,
): Array<{ reason: string; sourceIds: string[] }> {
  return entries.sort((a, b) => {
    const byReason = a.reason.localeCompare(b.reason)
    return byReason !== 0 ? byReason : a.sourceIds.join(',').localeCompare(b.sourceIds.join(','))
  })
}

class DisjointSet {
  private readonly parent: number[]

  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, index) => index)
  }

  find(index: number): number {
    let current = index
    while (this.parent[current] !== current) {
      this.parent[current] = this.parent[this.parent[current]]
      current = this.parent[current]
    }
    return current
  }

  union(a: number, b: number): void {
    const rootA = this.find(a)
    const rootB = this.find(b)
    if (rootA === rootB) return
    if (rootA < rootB) this.parent[rootB] = rootA
    else this.parent[rootA] = rootB
  }
}

export function analyzeAccessConnectivity(
  records: ParcelSourceRecord[],
  accessRegions: AccessRegion[],
  options: AccessConnectivityOptions = {},
): AccessConnectivityResult {
  const tolerance = normalizeTolerance(options.adjacencyToleranceM)
  const notEvaluated: Array<{ reason: string; sourceIds: string[] }> = []

  const validParcels: ValidatedRecord[] = []
  for (const record of records ?? []) {
    const outcome = validateRecord(record)
    if (outcome.ok) {
      validParcels.push(outcome.value)
    } else {
      notEvaluated.push({
        reason: outcome.reason,
        sourceIds: [typeof record?.sourceId === 'string' && record.sourceId ? record.sourceId : '(missing sourceId)'],
      })
    }
  }

  const validRegions: Array<{ id: string; canonicalRings: Ring[] }> = []
  for (const region of accessRegions ?? []) {
    const id = typeof region?.id === 'string' && region.id.length > 0 ? region.id : '(missing region id)'
    const outcome = validateRecord({
      sourceId: id,
      parcelId: id,
      parcelNumber: null,
      rings: region?.rings ?? [],
    })
    if (outcome.ok) {
      validRegions.push({ id, canonicalRings: outcome.value.canonicalRings })
    } else {
      notEvaluated.push({
        reason: `access region ${id}: ${outcome.reason}`,
        sourceIds: [id],
      })
    }
  }

  const boxes = validParcels.map(entry => ringsBoundingBox(entry.canonicalRings))
  const regionBoxes = validRegions.map(region => ringsBoundingBox(region.canonicalRings))

  // Touching-parcel graph (undirected), built through the spatial index.
  const tree = new SpatialRTree<number>()
  const items: SpatialItem<number>[] = validParcels.map((_, index) => ({
    minX: boxes[index].minX,
    minY: boxes[index].minY,
    maxX: boxes[index].maxX,
    maxY: boxes[index].maxY,
    data: index,
  }))
  tree.load(items)

  const adjacency: Array<Set<number>> = validParcels.map(() => new Set<number>())
  const sets = new DisjointSet(validParcels.length)

  for (let index = 0; index < validParcels.length; index++) {
    const a = validParcels[index]
    const candidates = tree.search({
      minX: boxes[index].minX - tolerance,
      minY: boxes[index].minY - tolerance,
      maxX: boxes[index].maxX + tolerance,
      maxY: boxes[index].maxY + tolerance,
    })
    for (const candidate of candidates) {
      if (candidate.data <= index) continue
      const b = validParcels[candidate.data]
      if (a.record.parcelId && b.record.parcelId && a.record.parcelId === b.record.parcelId) {
        continue
      }
      if (!boxesWithin(boxes[index], boxes[candidate.data], tolerance)) continue
      if (!ringsWithinDistance(a.canonicalRings, b.canonicalRings, tolerance)) continue
      adjacency[index].add(candidate.data)
      adjacency[candidate.data].add(index)
      sets.union(index, candidate.data)
    }
  }

  // Direct contact with declared access regions.
  const directRegions: Array<Set<string>> = validParcels.map(() => new Set<string>())
  const regionAdjacency: Array<Set<number>> = validRegions.map(() => new Set<number>())

  for (let regionIndex = 0; regionIndex < validRegions.length; regionIndex++) {
    const region = validRegions[regionIndex]
    for (let parcelIndex = 0; parcelIndex < validParcels.length; parcelIndex++) {
      if (!boxesWithin(boxes[parcelIndex], regionBoxes[regionIndex], tolerance)) continue
      if (
        !ringsWithinDistance(
          validParcels[parcelIndex].canonicalRings,
          region.canonicalRings,
          tolerance,
        )
      ) {
        continue
      }
      directRegions[parcelIndex].add(region.id)
      regionAdjacency[regionIndex].add(parcelIndex)
    }
  }

  // Component membership and whether any member directly touches an access region.
  const componentMembers = new Map<number, number[]>()
  for (let index = 0; index < validParcels.length; index++) {
    const root = sets.find(index)
    const bucket = componentMembers.get(root)
    if (bucket) bucket.push(index)
    else componentMembers.set(root, [index])
  }

  const componentHasAccess = new Map<number, boolean>()
  for (const [root, members] of componentMembers) {
    componentHasAccess.set(root, members.some(index => directRegions[index].size > 0))
  }

  const parcels: ParcelAccessSummary[] = validParcels
    .map((entry, index) => {
      const root = sets.find(index)
      const adjacentSourceIds = [...adjacency[index]]
        .map(other => validParcels[other].record.sourceId)
        .sort()
      return {
        sourceId: entry.record.sourceId,
        parcelId: entry.record.parcelId,
        parcelNumber: entry.record.parcelNumber ?? null,
        directAccessRegionIds: [...directRegions[index]].sort(),
        adjacentSourceIds,
        connectedToAccess: componentHasAccess.get(root) === true,
      }
    })
    .sort((a, b) => a.sourceId.localeCompare(b.sourceId))

  const components = [...componentMembers.values()]
    .map(members => members.map(index => validParcels[index].record.sourceId).sort())
    .sort((a, b) => a.join('\u0000').localeCompare(b.join('\u0000')))

  const regions: AccessRegionSummary[] = validRegions
    .map((region, regionIndex) => ({
      id: region.id,
      adjacentSourceIds: [...regionAdjacency[regionIndex]]
        .map(index => validParcels[index].record.sourceId)
        .sort(),
    }))
    .sort((a, b) => a.id.localeCompare(b.id))

  const withoutDirectAccessSourceIds = parcels
    .filter(parcel => parcel.directAccessRegionIds.length === 0)
    .map(parcel => parcel.sourceId)
    .sort()

  const strandedSourceIds = validParcels
    .filter((_, index) => componentHasAccess.get(sets.find(index)) !== true)
    .map(entry => entry.record.sourceId)
    .sort()

  return {
    parcels,
    components,
    regions,
    withoutDirectAccessSourceIds,
    strandedSourceIds,
    accessRegionCount: validRegions.length,
    notEvaluated: sortNotEvaluated(notEvaluated),
  }
}
