/**
 * Signed client-package share links.
 *
 * A client receives a download link that works for seven days without an
 * account. The token is an HMAC-signed payload naming the exact stored
 * package (project, reference, storage path, SHA-256) so the download route
 * can verify it serves the bytes the surveyor actually issued — not whatever
 * the project produces on the day the client clicks. Nothing here grants
 * access to any other project or path.
 */

import { createHmac, timingSafeEqual } from 'crypto'

export const CLIENT_PACKAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const PATH_PREFIX = 'client-packages/'

export interface ClientPackagePayload {
  v: 1
  /** Project the package belongs to. */
  project: string
  /** Package reference (also the issued filename stem). */
  ref: string
  /** Storage path of the exact ZIP that was issued. */
  path: string
  /** SHA-256 of the stored ZIP; verified on every download. */
  sha256: string
  /** Expiry, epoch milliseconds. */
  exp: number
}

function signingSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET
  if (!secret || secret.length < 32) {
    throw new Error('AUTH_SECRET or NEXTAUTH_SECRET must contain at least 32 characters to sign client package links.')
  }
  return secret
}

function sign(value: string): Buffer {
  return createHmac('sha256', signingSecret()).update(value).digest()
}

function basePayloadShape(payload: Partial<ClientPackagePayload>): payload is ClientPackagePayload {
  return payload.v === 1
    && typeof payload.project === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.project)
    && typeof payload.ref === 'string'
    && /^[A-Za-z0-9_-]{1,80}$/.test(payload.ref)
    && typeof payload.path === 'string'
    && payload.path.startsWith(PATH_PREFIX)
    && !payload.path.includes('..')
    && typeof payload.sha256 === 'string'
    && /^[a-f0-9]{64}$/.test(payload.sha256)
    && typeof payload.exp === 'number'
    && Number.isFinite(payload.exp)
}

export function createClientPackageToken(
  input: { projectId: string; ref: string; path: string; sha256: string },
  ttlMs: number = CLIENT_PACKAGE_TTL_MS,
): { token: string; expiresAt: number } {
  const exp = Date.now() + ttlMs
  const payload: ClientPackagePayload = {
    v: 1,
    project: input.projectId,
    ref: input.ref,
    path: input.path,
    sha256: input.sha256,
    exp,
  }
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return { token: `${encoded}.${sign(encoded).toString('base64url')}`, expiresAt: exp }
}

/** Verify a share link without disclosing anything about other packages. */
export function verifyClientPackageToken(token: string): ClientPackagePayload | null {
  if (!token || token.length > 4096) return null
  const [encoded, signature, extra] = token.split('.')
  if (!encoded || !signature || extra !== undefined) return null

  try {
    const supplied = Buffer.from(signature, 'base64url')
    const expected = sign(encoded)
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null

    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<ClientPackagePayload>
    if (!basePayloadShape(payload)) return null
    if (payload.exp <= Date.now()) return null
    return payload
  } catch {
    return null
  }
}
