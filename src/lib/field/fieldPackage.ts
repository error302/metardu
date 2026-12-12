/**
 * Complete end-of-job field package produced on the device.
 *
 * This is a recovery and handover artifact, not a summary PDF: it contains the
 * raw observations (including supersession and delivery state), reduced
 * coordinates, station setup and notes, project/reference metadata, explicit
 * checks, and a manifest with SHA-256 hashes for every file.
 *
 * It is owner-scoped and fail-closed: a row attributed to another account (or
 * an unattributed legacy row) is refused rather than silently exported.
 */
import { canonicalJson } from '@/lib/provenance/canonicalJson'
import { sha256Hex } from '@/lib/crypto/sha256'
import { hasAcknowledgedFieldObservation } from './observationReceipt'
import { getObservations, listUnattributedObservations, type OfflineObservation } from '@/lib/offline/fieldBookDB'
import type { StationSetup } from './fieldSession'

export interface FieldPackageReference {
  projectName?: string
  horizontalCrs?: string
  geographicCrs?: string
  verticalDatum?: string
  jurisdiction?: string
  [key: string]: unknown
}

export type FieldPackageCheckStatus = 'pass' | 'fail' | 'not_evaluated'

export interface FieldPackageCheck {
  id: string
  status: FieldPackageCheckStatus
  detail?: string
}

export interface FieldPackageInput {
  projectId: string
  ownerId: string
  reference: FieldPackageReference
  setup: StationSetup | null
  observations: OfflineObservation[]
  notes?: string
  /** Caller-supplied checks (independent control, closure, CRS confirmation…). */
  checks?: FieldPackageCheck[]
  /** Ownerless rows seen on the device but deliberately excluded for review. */
  unattributedCount?: number
  /** Fixed value keeps the package reproducible in tests and re-exports. */
  generatedAt?: string
}

export interface FieldPackageFile {
  name: string
  mediaType: string
  content: string
  sha256: string
  bytes: number
}

export interface FieldPackageManifest {
  protocol: 'metardu-field-package-v1'
  hashAlgorithm: 'sha256'
  projectId: string
  ownerId: string
  generatedAt: string
  reference: FieldPackageReference
  counts: {
    observations: number
    superseded: number
    acknowledged: number
    pendingDelivery: number
    coordinates: number
    notes: number
    checks: number
    files: number
  }
  checks: Pick<FieldPackageCheck, 'id' | 'status'>[]
  files: Array<{ name: string; sha256: string; bytes: number }>
  limitations: string[]
}

export interface FieldPackage {
  files: FieldPackageFile[]
  manifest: FieldPackageManifest
}

function textBytes(value: string): number {
  return new TextEncoder().encode(value).length
}

async function packageFile(name: string, mediaType: string, content: string): Promise<FieldPackageFile> {
  return { name, mediaType, content, sha256: await sha256Hex(content), bytes: textBytes(content) }
}

function csvCell(value: unknown): string {
  if (value === undefined || value === null) return ''
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function coordinateCount(observation: OfflineObservation): boolean {
  const projected = finite(observation.easting) !== undefined && finite(observation.northing) !== undefined
  const geographic = finite(observation.latitude) !== undefined && finite(observation.longitude) !== undefined
  return projected || geographic
}

function hasHalfCoordinate(observation: OfflineObservation): boolean {
  const eastingOnly = (finite(observation.easting) === undefined) !== (finite(observation.northing) === undefined)
  const latitudeOnly = (finite(observation.latitude) === undefined) !== (finite(observation.longitude) === undefined)
  return eastingOnly || latitudeOnly
}

function compareObservations(left: OfflineObservation, right: OfflineObservation): number {
  return left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id)
}

/**
 * Build the package. Hashing uses the exact file text, so a consumer can
 * re-verify every entry in the manifest byte for byte.
 */
export async function buildFieldPackage(input: FieldPackageInput): Promise<FieldPackage> {
  const ownerId = input.ownerId?.trim()
  const projectId = input.projectId?.trim()
  if (!ownerId) throw new Error('A field package requires the signed-in owner.')
  if (!projectId) throw new Error('A field package requires a project.')

  const observations = [...input.observations].sort(compareObservations)
  for (const observation of observations) {
    if (!observation.ownerId?.trim()) {
      throw new Error(`Field package refused: observation ${observation.id} has no recorded owner; review it as a legacy capture first.`)
    }
    if (observation.ownerId !== ownerId) {
      throw new Error(`Field package refused: observation ${observation.id} belongs to another account.`)
    }
  }

  const acknowledged = await Promise.all(observations.map(hasAcknowledgedFieldObservation))
  const superseded = observations.filter(observation => observation.supersededAt).length
  const acknowledgedCount = acknowledged.filter(Boolean).length
  const coordinates = observations.filter(coordinateCount).length
  const notes = observations.filter(observation => typeof observation.notes === 'string' && observation.notes.trim()).length
  const generatedAt = input.generatedAt ?? new Date().toISOString()
  if (!Number.isFinite(Date.parse(generatedAt))) throw new Error('A field package requires a valid generation timestamp.')

  const checks: FieldPackageCheck[] = [
    {
      id: 'owner-scope',
      status: 'pass',
      detail: `All ${observations.length} observations belong to the signed-in owner.`,
    },
    {
      id: 'coordinate-pair',
      status: observations.some(hasHalfCoordinate) ? 'fail' : 'pass',
      detail: observations.some(hasHalfCoordinate)
        ? 'At least one observation has only half a coordinate pair; it is retained raw but cannot be reduced.'
        : 'Every coordinate is a complete easting/northing or latitude/longitude pair.',
    },
    {
      id: 'duplicate-point-id',
      status: duplicatePointIds(observations).length ? 'fail' : 'pass',
      detail: duplicatePointIds(observations).length
        ? `Repeated point IDs: ${duplicatePointIds(observations).join(', ')}`
        : 'Point IDs are unique in this package.',
    },
    {
      id: 'horizontal-reference',
      status: coordinates === 0 ? 'pass' : input.reference.horizontalCrs || observations.every(observation => observation.horizontalCrs || observation.geographicCrs) ? 'pass' : 'not_evaluated',
      detail: coordinates === 0
        ? 'No reduced coordinates are present.'
        : 'A horizontal reference must be declared before coordinates are used outside this device.',
    },
    {
      id: 'superseded-retained',
      status: superseded ? 'not_evaluated' : 'pass',
      detail: superseded
        ? `${superseded} superseded observation(s) are retained raw but excluded from active work.`
        : 'No observation in this package is superseded.',
    },
    {
      id: 'server-acknowledgement',
      status: acknowledgedCount === observations.length ? 'pass' : 'not_evaluated',
      detail: `${acknowledgedCount} of ${observations.length} observations carry an exact server acknowledgement; the rest are device-only.`,
    },
    {
      id: 'legacy-unattributed',
      status: (input.unattributedCount ?? 0) > 0 ? 'not_evaluated' : 'pass',
      detail: (input.unattributedCount ?? 0) > 0
        ? `${input.unattributedCount} ownerless row(s) remain on the device and require explicit review; they are not in this owned package.`
        : 'No ownerless rows were reported on the device.',
    },
    ...(input.checks ?? []),
  ]

  const rawObservations = await packageFile(
    'raw-observations.json',
    'application/json',
    `${JSON.stringify(observations, null, 2)}\n`,
  )

  const coordinateHeader = 'id,pointId,surveyType,station,easting,northing,elevation,latitude,longitude,horizontalCrs,geographicCrs,verticalDatum,createdAt'
  const coordinateRows = observations.map(observation => [
    observation.id,
    observation.pointId,
    observation.surveyType,
    observation.station,
    finite(observation.easting),
    finite(observation.northing),
    finite(observation.elevation),
    finite(observation.latitude),
    finite(observation.longitude),
    observation.horizontalCrs,
    observation.geographicCrs,
    observation.verticalDatum,
    observation.createdAt,
  ].map(csvCell).join(','))
  const coordinatesFile = await packageFile('coordinates.csv', 'text/csv', `${[coordinateHeader, ...coordinateRows].join('\n')}\n`)

  const setupFile = await packageFile(
    'setup.json',
    'application/json',
    `${JSON.stringify({ setup: input.setup, notes: input.notes?.trim() || null }, null, 2)}\n`,
  )

  const referenceFile = await packageFile(
    'reference.json',
    'application/json',
    `${JSON.stringify(input.reference, null, 2)}\n`,
  )

  const metadataFile = await packageFile(
    'metadata.json',
    'application/json',
    `${JSON.stringify({
      protocol: 'metardu-field-package-v1',
      projectId,
      ownerId,
      generatedAt,
      observationCount: observations.length,
      supersededCount: superseded,
      acknowledgedCount,
      pendingDeliveryCount: observations.length - acknowledgedCount,
      coordinateCount: coordinates,
      noteCount: notes,
      unattributedCount: input.unattributedCount ?? 0,
    }, null, 2)}\n`,
  )

  const checksFile = await packageFile(
    'checks.json',
    'application/json',
    `${JSON.stringify(checks, null, 2)}\n`,
  )

  const files = [rawObservations, coordinatesFile, setupFile, referenceFile, metadataFile, checksFile]
  const limitations = [
    'Browser or device storage can be evicted; this package is a manual backup, not a server receipt.',
    'Observations without an exact acknowledgement are device-only and are not server-verified.',
    'Coordinates are reproduced as recorded; they are not adjusted or independently verified by this export.',
  ]
  if (input.reference.horizontalCrs === undefined) limitations.push('No horizontal CRS is declared; coordinates cannot be interpreted independently.')
  if ((input.unattributedCount ?? 0) > 0) limitations.push('Ownerless legacy rows are excluded and must be reviewed through the legacy recovery path.')

  const manifest: FieldPackageManifest = {
    protocol: 'metardu-field-package-v1',
    hashAlgorithm: 'sha256',
    projectId,
    ownerId,
    generatedAt,
    reference: input.reference,
    counts: {
      observations: observations.length,
      superseded,
      acknowledged: acknowledgedCount,
      pendingDelivery: observations.length - acknowledgedCount,
      coordinates,
      notes,
      checks: checks.length,
      files: files.length,
    },
    checks: checks.map(check => ({ id: check.id, status: check.status })),
    files: files.map(file => ({ name: file.name, sha256: file.sha256, bytes: file.bytes })),
    limitations,
  }

  return { files, manifest }
}

export type FieldPackageCollectionInput = Omit<FieldPackageInput, 'observations' | 'unattributedCount'>

/**
 * Read the signed-in owner's journal from this device and build the package.
 * Ownerless rows are counted for the review check but never included.
 */
export async function collectFieldPackage(input: FieldPackageCollectionInput): Promise<FieldPackage> {
  const observations = await getObservations(input.projectId, input.ownerId)
  const unattributed = await listUnattributedObservations()
  return buildFieldPackage({ ...input, observations, unattributedCount: unattributed.length })
}

function duplicatePointIds(observations: OfflineObservation[]): string[] {
  const seen = new Map<string, number>()
  for (const observation of observations) {
    const pointId = observation.pointId?.trim()
    if (!pointId) continue
    seen.set(pointId, (seen.get(pointId) ?? 0) + 1)
  }
  return [...seen.entries()].filter(([, count]) => count > 1).map(([pointId]) => pointId).sort()
}

/**
 * Serialize the manifest as a file. Its digest is computed over the manifest
 * text; the manifest itself cannot list its own hash without becoming
 * circular, so consumers verify it from this returned entry.
 */
export async function fieldPackageManifestFile(fieldPackage: FieldPackage): Promise<FieldPackageFile> {
  const content = `${JSON.stringify(fieldPackage.manifest, null, 2)}\n`
  return { name: 'manifest.json', mediaType: 'application/json', content, sha256: await sha256Hex(content), bytes: textBytes(content) }
}

/** One portable JSON document containing the manifest and every file. */
export function fieldPackageToJson(fieldPackage: FieldPackage): string {
  return canonicalJson({ manifest: fieldPackage.manifest, files: fieldPackage.files })
}
