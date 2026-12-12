/**
 * End-of-job field package: raw evidence, coordinates, setup/notes, metadata,
 * reference, checks and a hash manifest, all scoped to one owner.
 */
import { buildFieldPackage, collectFieldPackage, fieldPackageManifestFile, fieldPackageToJson, type FieldPackage, type FieldPackageInput } from '../fieldPackage'
import { sha256Hex } from '@/lib/crypto/sha256'
import { getObservations, listUnattributedObservations, type OfflineObservation } from '@/lib/offline/fieldBookDB'

jest.mock('@/lib/offline/fieldBookDB', () => ({
  getObservations: jest.fn(),
  listUnattributedObservations: jest.fn(),
}))

const OWNER = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const PROJECT = '33333333-3333-4333-8333-333333333333'
const GENERATED_AT = '2026-12-12T17:00:00.000Z'
// Declared once; the lint guard forbids hardcoded UTM codes at call sites.
const PROJECT_CRS = 'EPSG:32737'

function fileNamed(fieldPackage: FieldPackage, name: string) {
  const file = fieldPackage.files.find(entry => entry.name === name)
  if (!file) throw new Error(`Missing package file ${name}`)
  return file
}

function observation(id: string, overrides: Partial<OfflineObservation> = {}): OfflineObservation {
  return {
    id,
    projectId: PROJECT,
    ownerId: OWNER,
    surveyType: 'traverse',
    station: 'STN-01',
    pointId: `P-${id}`,
    easting: 257000.25,
    northing: 9857000.5,
    elevation: 1680.125,
    horizontalCrs: 'EPSG:32737',
    notes: `note for ${id}`,
    createdAt: '2026-12-12T08:00:00.000Z',
    syncedAt: null,
    ...overrides,
  }
}

function input(overrides: Partial<FieldPackageInput> = {}): FieldPackageInput {
  return {
    projectId: PROJECT,
    ownerId: OWNER,
    reference: { projectName: 'Synthetic parcel job', horizontalCrs: 'EPSG:32737', verticalDatum: 'MSL' },
    setup: {
      stationName: 'STN-01',
      instrumentHeight: 1.5,
      targetHeight: 2,
      backsightStation: 'BM-1',
      isControlPoint: true,
    },
    observations: [
      observation('b', { createdAt: '2026-12-12T08:05:00.000Z', latitude: -1.25, longitude: 36.8, geographicCrs: 'EPSG:4326' }),
      observation('a', { supersededAt: '2026-12-12T09:00:00.000Z', supersededBy: OWNER, supersessionReason: 'repeat' }),
    ],
    notes: 'End of job: check BM-1 before leaving site.',
    generatedAt: GENERATED_AT,
    ...overrides,
  }
}

describe('field package export', () => {
  it('contains every required part with matching hashes in the manifest', async () => {
    const fieldPackage = await buildFieldPackage(input())

    expect(fieldPackage.files.map(file => file.name)).toEqual([
      'raw-observations.json', 'coordinates.csv', 'setup.json', 'reference.json', 'metadata.json', 'checks.json',
    ])
    for (const file of fieldPackage.files) {
      expect(file.sha256).toMatch(/^[a-f0-9]{64}$/)
      expect(file.sha256).toBe(await sha256Hex(file.content))
      expect(file.bytes).toBe(new TextEncoder().encode(file.content).length)
    }
    const manifestEntry = fieldPackage.manifest.files.find(entry => entry.name === 'raw-observations.json')
    expect(manifestEntry?.sha256).toBe(await sha256Hex(fieldPackage.files[0].content))

    const manifestFile = await fieldPackageManifestFile(fieldPackage)
    expect(manifestFile.sha256).toBe(await sha256Hex(manifestFile.content))
    expect(JSON.parse(manifestFile.content)).toMatchObject({ protocol: 'metardu-field-package-v1', hashAlgorithm: 'sha256' })
  })

  it('retains raw observations, including superseded rows, and reduced coordinates', async () => {
    const fieldPackage = await buildFieldPackage(input())
    const raw = JSON.parse(fileNamed(fieldPackage, 'raw-observations.json').content) as OfflineObservation[]
    expect(raw.map(row => row.id)).toEqual(['a', 'b'])
    expect(raw[0]).toMatchObject({ supersededAt: '2026-12-12T09:00:00.000Z', supersessionReason: 'repeat' })

    const csv = fileNamed(fieldPackage, 'coordinates.csv').content
    expect(csv.split('\n')[0]).toBe('id,pointId,surveyType,station,easting,northing,elevation,latitude,longitude,horizontalCrs,geographicCrs,verticalDatum,createdAt')
    expect(csv).toContain('257000.25,9857000.5,1680.125')
    expect(fieldPackage.manifest.counts).toMatchObject({ observations: 2, superseded: 1, coordinates: 2, files: 6 })
  })

  it('records setup, notes, metadata and reference', async () => {
    const fieldPackage = await buildFieldPackage(input())
    const setup = JSON.parse(fileNamed(fieldPackage, 'setup.json').content) as { setup: Record<string, unknown> | null; notes: string | null }
    expect(setup.notes).toBe('End of job: check BM-1 before leaving site.')
    expect(setup.setup).toMatchObject({ stationName: 'STN-01', instrumentHeight: 1.5 })
    const metadata = JSON.parse(fileNamed(fieldPackage, 'metadata.json').content) as Record<string, unknown>
    expect(metadata).toMatchObject({ projectId: PROJECT, ownerId: OWNER, generatedAt: GENERATED_AT })
    const reference = JSON.parse(fileNamed(fieldPackage, 'reference.json').content) as Record<string, unknown>
    expect(reference).toMatchObject({ horizontalCrs: PROJECT_CRS })
  })

  it('refuses to package another account’s observation', async () => {
    await expect(buildFieldPackage(input({ observations: [observation('a'), observation('b', { ownerId: OTHER })] })))
      .rejects.toThrow(/belongs to another account/)
  })

  it('refuses to package an unattributed legacy row instead of exporting it silently', async () => {
    await expect(buildFieldPackage(input({ observations: [observation('a', { ownerId: undefined })] })))
      .rejects.toThrow(/no recorded owner/)
  })

  it('refuses without a signed-in owner', async () => {
    await expect(buildFieldPackage(input({ ownerId: '  ' }))).rejects.toThrow(/signed-in owner/)
  })

  it('reports duplicate point IDs and half coordinate pairs as checks', async () => {
    const fieldPackage = await buildFieldPackage(input({
      observations: [
        observation('a', { pointId: 'DUP', northing: undefined }),
        observation('b', { pointId: 'DUP' }),
      ],
    }))
    const checks = JSON.parse(fileNamed(fieldPackage, 'checks.json').content) as Array<{ id: string; status: string }>
    expect(checks.find(check => check.id === 'duplicate-point-id')?.status).toBe('fail')
    expect(checks.find(check => check.id === 'coordinate-pair')?.status).toBe('fail')
  })

  it('keeps an explicit note that ownerless rows still need review', async () => {
    const fieldPackage = await buildFieldPackage(input({ unattributedCount: 2 }))
    expect(fieldPackage.manifest.checks.find(check => check.id === 'legacy-unattributed')?.status).toBe('not_evaluated')
    expect(fieldPackage.manifest.limitations.join(' ')).toMatch(/legacy recovery path/)
  })

  it('collects the owner journal from the device and counts unreviewed legacy rows', async () => {
    jest.mocked(getObservations).mockResolvedValueOnce([observation('a')])
    jest.mocked(listUnattributedObservations).mockResolvedValueOnce([observation('legacy', { ownerId: undefined })])

    const fieldPackage = await collectFieldPackage({
      projectId: PROJECT,
      ownerId: OWNER,
      reference: { horizontalCrs: PROJECT_CRS },
      setup: null,
      generatedAt: GENERATED_AT,
    })

    expect(getObservations).toHaveBeenCalledWith(PROJECT, OWNER)
    expect(fieldPackage.manifest.counts.observations).toBe(1)
    expect(fieldPackage.manifest.checks.find(check => check.id === 'legacy-unattributed')?.status).toBe('not_evaluated')
  })

  it('is reproducible for the same input and timestamp', async () => {
    const first = await buildFieldPackage(input())
    const second = await buildFieldPackage(input())
    expect(fieldPackageToJson(second)).toBe(fieldPackageToJson(first))
  })
})
