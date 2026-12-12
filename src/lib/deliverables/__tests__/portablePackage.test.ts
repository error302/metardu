import JSZip from 'jszip'
import {
  buildPortableProjectPackage,
  PORTABLE_MANIFEST_NAME,
  reopenPortableProjectPackage,
  sha256Hex,
  type PortablePackageInput,
} from '@/lib/deliverables/portablePackage'

const encoder = new TextEncoder()

function input(overrides: Partial<PortablePackageInput> = {}): PortablePackageInput {
  return {
    project: { id: '11111111-1111-4111-8111-111111111111', name: 'Synthetic Parcel', reference: 'MET-REF-1', revision: 'R03' },
    reference: { crs: 'EPSG:4326', datum: 'Arc 1960', epoch: '2024.0', verticalDatum: 'MSL Kenya', gridBasis: 'grid' },
    engine: { name: 'traverse', version: '3.2.1' },
    criteria: { name: 'Survey Regulations 1994', version: '2026-01' },
    limitations: ['Synthetic fixture; no field occupation.'],
    trust: { state: 'internal_review', reviewState: 'in_review', reviewedBy: 'surveyor@example.test', reviewedAt: '2026-12-01T00:00:00.000Z' },
    sources: [
      { name: 'observations.raw', kind: 'observation', bytes: encoder.encode('STN A 90 10.000') },
      { name: 'control.csv', kind: 'control', bytes: encoder.encode('P1,500000,9900000') },
    ],
    outputs: [
      { name: 'coordinate_schedule.csv', documentType: 'coordinate_schedule', bytes: encoder.encode('point_name,easting\nP1,500000') },
    ],
    createdAt: '2026-12-12T00:00:00.000Z',
    ...overrides,
  }
}

describe('portable project package', () => {
  it('exports and reopens with every hash validated', async () => {
    const { zip, manifest } = await buildPortableProjectPackage(input())
    const reopened = await reopenPortableProjectPackage(zip)

    expect(reopened.errors).toEqual([])
    expect(reopened.valid).toBe(true)
    expect(reopened.manifest?.project).toEqual({ id: '11111111-1111-4111-8111-111111111111', name: 'Synthetic Parcel', reference: 'MET-REF-1', revision: 'R03' })
    expect(reopened.manifest?.reference.crs).toBe('EPSG:4326')
    expect(reopened.manifest?.engine).toEqual({ name: 'traverse', version: '3.2.1' })
    expect(reopened.manifest?.criteria).toEqual({ name: 'Survey Regulations 1994', version: '2026-01' })
    expect(reopened.manifest?.limitations).toEqual(['Synthetic fixture; no field occupation.'])

    // Source AND output hashes are present and match the raw bytes.
    expect(manifest.files.sources.map((f) => f.path)).toEqual(['raw/observations.raw', 'raw/control.csv'])
    expect(manifest.files.outputs.map((f) => f.path)).toEqual(['outputs/coordinate_schedule.csv'])
    expect(reopened.sources.find((f) => f.digest.path === 'raw/observations.raw')?.bytes.toString()).toBe('STN A 90 10.000')
    expect(reopened.outputs[0].digest.sha256).toBe(sha256Hex(encoder.encode('point_name,easting\nP1,500000')))
  })

  it('never forges a verified server receipt on reopen', async () => {
    const { zip } = await buildPortableProjectPackage(input())
    const reopened = await reopenPortableProjectPackage(zip)
    expect(reopened.serverReceipt.verified).toBe(false)
    expect(reopened.serverReceipt.reason).toMatch(/no server receipt/i)
    expect(reopened.manifest?.trust.serverReceipt).toBeNull()
  })

  it('discards a manifest that claims a server receipt', async () => {
    const { zip, manifest } = await buildPortableProjectPackage(input())
    const tampered: unknown = JSON.parse(JSON.stringify(manifest))
    ;(tampered as { trust: Record<string, unknown> }).trust.serverReceipt = { verified: true, id: 'forged' }
    const rewritten = new JSZip()
    const original = await JSZip.loadAsync(zip)
    for (const name of Object.keys(original.files)) {
      if (original.files[name].dir) continue
      rewritten.file(name, name === PORTABLE_MANIFEST_NAME
        ? JSON.stringify(tampered)
        : await original.files[name].async('uint8array'))
    }
    const reopened = await reopenPortableProjectPackage(await rewritten.generateAsync({ type: 'uint8array' }))
    expect(reopened.warnings.join(' ')).toMatch(/claims a server receipt/i)
    expect(reopened.serverReceipt.verified).toBe(false)
  })

  it('detects a modified output file', async () => {
    const { zip } = await buildPortableProjectPackage(input())
    const original = await JSZip.loadAsync(zip)
    const rewritten = new JSZip()
    for (const name of Object.keys(original.files)) {
      if (original.files[name].dir) continue
      rewritten.file(name, name === 'outputs/coordinate_schedule.csv'
        ? Buffer.from('point_name,easting\nP1,999999')
        : await original.files[name].async('uint8array'))
    }
    const reopened = await reopenPortableProjectPackage(await rewritten.generateAsync({ type: 'uint8array' }))
    expect(reopened.valid).toBe(false)
    expect(reopened.errors.join(' ')).toMatch(/does not match its recorded SHA-256/i)
  })

  it('detects a missing manifest entry and an unlisted archive entry', async () => {
    const { zip } = await buildPortableProjectPackage(input())
    const original = await JSZip.loadAsync(zip)
    const rewritten = new JSZip()
    for (const name of Object.keys(original.files)) {
      if (original.files[name].dir || name === 'raw/control.csv') continue
      rewritten.file(name, await original.files[name].async('uint8array'))
    }
    rewritten.file('raw/extra.bin', Buffer.from('not in manifest'))
    const reopened = await reopenPortableProjectPackage(await rewritten.generateAsync({ type: 'uint8array' }))
    expect(reopened.valid).toBe(false)
    expect(reopened.errors.join(' ')).toMatch(/does not contain it/i)
    expect(reopened.warnings.join(' ')).toMatch(/not the manifest/i)
  })

  it('rejects unsafe paths and a package without stated limitations', async () => {
    await expect(buildPortableProjectPackage(input({ sources: [{ name: '../escape.txt', kind: 'source', bytes: encoder.encode('x') }] })))
      .rejects.toThrow(/Unsafe package entry name/)
    await expect(buildPortableProjectPackage(input({ limitations: [] })))
      .rejects.toThrow(/must state its limitations/)
  })

  it('rejects a ZIP without a manifest', async () => {
    const zip = new JSZip()
    zip.file('raw/observations.raw', Buffer.from('x'))
    const reopened = await reopenPortableProjectPackage(await zip.generateAsync({ type: 'uint8array' }))
    expect(reopened.valid).toBe(false)
    expect(reopened.errors.join(' ')).toMatch(/no manifest\.json/i)
  })
})
