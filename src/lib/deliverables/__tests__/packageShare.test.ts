import { createClientPackageToken, verifyClientPackageToken } from '../packageShare'

const originalAuthSecret = process.env.AUTH_SECRET
const originalNextAuthSecret = process.env.NEXTAUTH_SECRET

beforeAll(() => {
  process.env.AUTH_SECRET = 'test-secret-with-at-least-thirty-two-characters'
  delete process.env.NEXTAUTH_SECRET
})

afterAll(() => {
  if (originalAuthSecret === undefined) delete process.env.AUTH_SECRET
  else process.env.AUTH_SECRET = originalAuthSecret
  if (originalNextAuthSecret === undefined) delete process.env.NEXTAUTH_SECRET
  else process.env.NEXTAUTH_SECRET = originalNextAuthSecret
})

const base = {
  projectId: '22222222-2222-4222-8222-222222222222',
  ref: 'PKG-20261201_001031',
  path: 'client-packages/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/abc-PKG.zip',
  sha256: 'a'.repeat(64),
}

describe('client package share tokens', () => {
  it('round-trips a signed link and reports its expiry', () => {
    const { token, expiresAt } = createClientPackageToken(base)
    const payload = verifyClientPackageToken(token)
    expect(payload).not.toBeNull()
    expect(payload).toMatchObject({
      v: 1,
      project: base.projectId,
      ref: base.ref,
      path: base.path,
      sha256: base.sha256,
    })
    expect(Math.abs((payload?.exp ?? 0) - expiresAt)).toBeLessThanOrEqual(1)
  })

  it('refuses tampered payloads, foreign signatures and split tokens', () => {
    const { token } = createClientPackageToken(base)
    const [encoded, signature] = token.split('.')
    const forgedPayload = Buffer.from(JSON.stringify({ ...base, ref: 'PKG-OTHER' })).toString('base64url')
    expect(verifyClientPackageToken(`${forgedPayload}.${signature}`)).toBeNull()
    expect(verifyClientPackageToken(`${encoded}.${signature}.extra`)).toBeNull()
    expect(verifyClientPackageToken('not-a-token')).toBeNull()
    expect(verifyClientPackageToken('')).toBeNull()
  })

  it('refuses an expired link rather than serving stale bytes', () => {
    const { token } = createClientPackageToken(base, -1000)
    expect(verifyClientPackageToken(token)).toBeNull()
  })

  it('refuses payloads that point outside the client-package namespace', () => {
    const token = createClientPackageToken({ ...base, path: 'uploads/somebody-else/file.zip' }).token
    expect(verifyClientPackageToken(token)).toBeNull()
    const traversal = createClientPackageToken({ ...base, path: 'client-packages/../../etc/pkg.zip' }).token
    expect(verifyClientPackageToken(traversal)).toBeNull()
  })

  it('refuses payloads with malformed identifiers', () => {
    expect(verifyClientPackageToken(createClientPackageToken({ ...base, projectId: 'not-a-uuid' }).token)).toBeNull()
    expect(verifyClientPackageToken(createClientPackageToken({ ...base, sha256: 'short' }).token)).toBeNull()
    expect(verifyClientPackageToken(createClientPackageToken({ ...base, ref: 'bad ref with spaces' }).token)).toBeNull()
  })
})
