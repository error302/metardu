/**
 * Portable project package (directive §11.2).
 *
 * A recoverable ZIP that carries the RAW archive (original observations and
 * source files) together with reviewed outputs and a manifest: project,
 * reference and revision, source AND output SHA-256 hashes, engine/criteria
 * versions, limitations and an explicit trust/review state.
 *
 * Reopening validates the manifest and the bytes. It never forges a verified
 * server receipt: a package that travelled by email proves only that its files
 * match the manifest, not that a server acknowledged it. The manifest's trust
 * fields are declarative and are re-labelled as unverified on reopen.
 */

import { createHash } from 'crypto'
import JSZip from 'jszip'

export const PORTABLE_PACKAGE_SCHEMA_VERSION = 1 as const
export const PORTABLE_PACKAGE_TYPE = 'metardu-portable-project' as const
export const PORTABLE_MANIFEST_NAME = 'manifest.json'

export type PortableTrustState = 'unreviewed' | 'internal_review' | 'professional_review' | 'issued'

export interface PortableFileInput {
  /** Relative path inside raw/ or outputs/. Must not escape the archive. */
  name: string
  bytes: Uint8Array | Buffer
}

export interface PortableSourceFile extends PortableFileInput {
  kind: 'observation' | 'source' | 'control' | 'photo' | 'note'
}

export interface PortableOutputFile extends PortableFileInput {
  documentType: string
}

export interface PortablePackageInput {
  project: { id: string; name: string; reference?: string | null; revision: string }
  reference: {
    crs?: string | null
    datum?: string | null
    epoch?: string | null
    verticalDatum?: string | null
    gridBasis?: string | null
  }
  engine: { name: string; version: string }
  criteria: { name: string; version: string }
  limitations: string[]
  trust: {
    state: PortableTrustState
    reviewState: 'not_reviewed' | 'in_review' | 'reviewed' | 'approved'
    reviewedBy?: string | null
    reviewedAt?: string | null
  }
  sources: PortableSourceFile[]
  outputs: PortableOutputFile[]
  createdAt?: string
}

export interface PortableFileDigest {
  name: string
  path: string
  bytes: number
  sha256: string
  kind?: string
  documentType?: string
}

export interface PortableManifest {
  schemaVersion: typeof PORTABLE_PACKAGE_SCHEMA_VERSION
  packageType: typeof PORTABLE_PACKAGE_TYPE
  generatedAt: string
  generator: { name: string; version: string }
  project: { id: string; name: string; reference: string | null; revision: string }
  reference: {
    crs: string | null
    datum: string | null
    epoch: string | null
    verticalDatum: string | null
    gridBasis: string | null
  }
  engine: { name: string; version: string }
  criteria: { name: string; version: string }
  limitations: string[]
  trust: {
    state: PortableTrustState
    reviewState: PortablePackageInput['trust']['reviewState']
    reviewedBy: string | null
    reviewedAt: string | null
    /** Declarative only. A local package can never carry a server receipt. */
    serverReceipt: null
    statement: string
  }
  files: {
    sources: PortableFileDigest[]
    outputs: PortableFileDigest[]
  }
}

export interface ReopenedPortablePackage {
  /** True only when the manifest is valid and every listed byte matches its hash. */
  valid: boolean
  manifest: PortableManifest | null
  sources: Array<{ digest: PortableFileDigest; bytes: Buffer }>
  outputs: Array<{ digest: PortableFileDigest; bytes: Buffer }>
  errors: string[]
  warnings: string[]
  /**
   * The receipt state after reopen. Always `{ verified: false }` for a local
   * package: there is no server round-trip, so no receipt can be verified.
   */
  serverReceipt: { verified: false; reason: string }
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

const SAFE_ENTRY = /^(?!.*(?:^|[\\/])\.\.(?:[\\/]|$))[A-Za-z0-9._\-/ ]+$/

function assertSafeEntry(name: string): void {
  if (!name || name.length > 200 || name.startsWith('/') || name.includes('\\') || !SAFE_ENTRY.test(name)) {
    throw new Error(`Unsafe package entry name: '${name}'. Use a relative path without '..' or backslashes.`)
  }
}

function toBuffer(bytes: Uint8Array | Buffer): Buffer {
  return Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
}

function digest(name: string, prefix: 'raw' | 'outputs', bytes: Buffer, extra: Partial<PortableFileDigest>): PortableFileDigest {
  return { name, path: `${prefix}/${name}`, bytes: bytes.byteLength, sha256: sha256Hex(bytes), ...extra }
}

/** Build the manifest and package bytes. Throws on an unsafe or duplicate entry. */
export async function buildPortableProjectPackage(input: PortablePackageInput): Promise<{ zip: Buffer; manifest: PortableManifest }> {
  if (!input.project.id || !input.project.revision) throw new Error('A portable package needs a project id and revision.')
  if (input.limitations.length === 0) throw new Error('A portable package must state its limitations (use an explicit "none recorded" entry if none are known).')

  const seen = new Set<string>()
  const sources = input.sources.map((file) => {
    assertSafeEntry(file.name)
    if (seen.has(`raw/${file.name}`)) throw new Error(`Duplicate source entry: ${file.name}`)
    seen.add(`raw/${file.name}`)
    return { file, bytes: toBuffer(file.bytes), digest: digest(file.name, 'raw', toBuffer(file.bytes), { kind: file.kind }) }
  })
  const outputs = input.outputs.map((file) => {
    assertSafeEntry(file.name)
    if (seen.has(`outputs/${file.name}`)) throw new Error(`Duplicate output entry: ${file.name}`)
    seen.add(`outputs/${file.name}`)
    return { file, bytes: toBuffer(file.bytes), digest: digest(file.name, 'outputs', toBuffer(file.bytes), { documentType: file.documentType }) }
  })

  const manifest: PortableManifest = {
    schemaVersion: PORTABLE_PACKAGE_SCHEMA_VERSION,
    packageType: PORTABLE_PACKAGE_TYPE,
    generatedAt: input.createdAt ?? new Date().toISOString(),
    generator: { name: 'METARDU', version: 'portable-package/1' },
    project: {
      id: input.project.id,
      name: input.project.name,
      reference: input.project.reference ?? null,
      revision: input.project.revision,
    },
    reference: {
      crs: input.reference.crs ?? null,
      datum: input.reference.datum ?? null,
      epoch: input.reference.epoch ?? null,
      verticalDatum: input.reference.verticalDatum ?? null,
      gridBasis: input.reference.gridBasis ?? null,
    },
    engine: input.engine,
    criteria: input.criteria,
    limitations: [...input.limitations],
    trust: {
      state: input.trust.state,
      reviewState: input.trust.reviewState,
      reviewedBy: input.trust.reviewedBy ?? null,
      reviewedAt: input.trust.reviewedAt ?? null,
      serverReceipt: null,
      statement:
        'This package was created locally. Its manifest proves file integrity only; it is not a server receipt, professional approval or field verification.',
    },
    files: {
      sources: sources.map((entry) => entry.digest),
      outputs: outputs.map((entry) => entry.digest),
    },
  }

  const zip = new JSZip()
  zip.file(PORTABLE_MANIFEST_NAME, JSON.stringify(manifest, null, 2))
  sources.forEach((entry) => zip.file(entry.digest.path, entry.bytes))
  outputs.forEach((entry) => zip.file(entry.digest.path, entry.bytes))
  const zipBytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  return { zip: Buffer.from(zipBytes), manifest }
}

const TRUST_STATES: ReadonlySet<string> = new Set(['unreviewed', 'internal_review', 'professional_review', 'issued'])

function validateManifest(value: unknown): string[] {
  const errors: string[] = []
  if (!value || typeof value !== 'object') return ['manifest.json is not an object.']
  const manifest = value as Partial<PortableManifest>
  if (manifest.schemaVersion !== PORTABLE_PACKAGE_SCHEMA_VERSION) errors.push(`Unsupported manifest schemaVersion: ${String(manifest.schemaVersion)}.`)
  if (manifest.packageType !== PORTABLE_PACKAGE_TYPE) errors.push(`Not a METARDU portable project package (packageType: ${String(manifest.packageType)}).`)
  if (!manifest.project || typeof manifest.project.id !== 'string' || typeof manifest.project.revision !== 'string') errors.push('Manifest project id/revision is missing.')
  if (!manifest.reference || typeof manifest.reference !== 'object') errors.push('Manifest reference is missing.')
  if (!manifest.engine || typeof manifest.engine.version !== 'string') errors.push('Manifest engine version is missing.')
  if (!manifest.criteria || typeof manifest.criteria.version !== 'string') errors.push('Manifest criteria version is missing.')
  if (!Array.isArray(manifest.limitations)) errors.push('Manifest limitations are missing.')
  if (!manifest.trust || !TRUST_STATES.has(manifest.trust.state)) errors.push('Manifest trust state is missing or unknown.')
  if (!manifest.files || !Array.isArray(manifest.files.sources) || !Array.isArray(manifest.files.outputs)) errors.push('Manifest file digests are missing.')
  return errors
}

function isDigest(value: unknown): value is PortableFileDigest {
  if (!value || typeof value !== 'object') return false
  const digest = value as Partial<PortableFileDigest>
  return typeof digest.name === 'string' && typeof digest.path === 'string' &&
    typeof digest.bytes === 'number' && typeof digest.sha256 === 'string' && /^[a-f0-9]{64}$/.test(digest.sha256)
}

/**
 * Reopen and validate a package. Never throws for a bad package: it returns
 * `valid: false` with the exact errors, so a caller cannot mistake a damaged
 * archive for a verified one.
 */
export async function reopenPortableProjectPackage(data: Uint8Array | ArrayBuffer): Promise<ReopenedPortablePackage> {
  const result: ReopenedPortablePackage = {
    valid: false,
    manifest: null,
    sources: [],
    outputs: [],
    errors: [],
    warnings: [],
    serverReceipt: {
      verified: false,
      reason: 'A locally reopened package carries no server receipt. Server acknowledgement must be checked against the originating server.',
    },
  }

  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(data instanceof ArrayBuffer ? new Uint8Array(data) : data)
  } catch (error) {
    result.errors.push(`The package is not a readable ZIP: ${error instanceof Error ? error.message : 'invalid archive'}.`)
    return result
  }

  const manifestEntry = zip.file(PORTABLE_MANIFEST_NAME)
  if (!manifestEntry) {
    result.errors.push(`The package has no ${PORTABLE_MANIFEST_NAME}.`)
    return result
  }

  let manifest: PortableManifest
  try {
    manifest = JSON.parse(await manifestEntry.async('string')) as PortableManifest
  } catch (error) {
    result.errors.push(`manifest.json is not valid JSON: ${error instanceof Error ? error.message : 'parse failed'}.`)
    return result
  }
  result.manifest = manifest

  const shapeErrors = validateManifest(manifest)
  result.errors.push(...shapeErrors)

  // A local package can never prove a server receipt. If a manifest claims one,
  // it is discarded, not trusted.
  if ((manifest.trust as { serverReceipt?: unknown })?.serverReceipt) {
    result.warnings.push('The manifest claims a server receipt. A reopened local package cannot verify it, so it was discarded.')
  }
  if (manifest.trust?.statement) result.warnings.push(`Manifest trust statement: ${manifest.trust.statement}`)

  const readGroup = async (
    digests: PortableFileDigest[],
    target: ReopenedPortablePackage['sources'],
  ): Promise<void> => {
    for (const digest of digests) {
      if (!isDigest(digest)) {
        result.errors.push('A file digest in the manifest is malformed.')
        continue
      }
      const entry = zip.file(digest.path)
      if (!entry) {
        result.errors.push(`Manifest lists ${digest.path} but the archive does not contain it.`)
        continue
      }
      const bytes = Buffer.from(await entry.async('uint8array'))
      if (bytes.byteLength !== digest.bytes) {
        result.errors.push(`${digest.path} is ${bytes.byteLength} bytes but the manifest records ${digest.bytes}.`)
        continue
      }
      if (sha256Hex(bytes) !== digest.sha256) {
        result.errors.push(`${digest.path} does not match its recorded SHA-256 (the file was modified or corrupted).`)
        continue
      }
      target.push({ digest, bytes })
    }
  }

  if (Array.isArray(manifest.files?.sources)) await readGroup(manifest.files.sources, result.sources)
  if (Array.isArray(manifest.files?.outputs)) await readGroup(manifest.files.outputs, result.outputs)

  const listed = new Set([
    ...(Array.isArray(manifest.files?.sources) ? manifest.files.sources.map((d) => d.path) : []),
    ...(Array.isArray(manifest.files?.outputs) ? manifest.files.outputs.map((d) => d.path) : []),
  ])
  for (const name of Object.keys(zip.files)) {
    if (zip.files[name].dir || name === PORTABLE_MANIFEST_NAME) continue
    if (!listed.has(name)) result.warnings.push(`${name} is in the archive but not the manifest; it was not imported.`)
  }

  result.valid = result.errors.length === 0
  return result
}
