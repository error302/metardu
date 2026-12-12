/**
 * CSP regression tests.
 *
 * 'unsafe-inline' in script-src is a documented residual risk (see csp.ts):
 * adding a nonce would make CSP3 ignore it and block the root layout's
 * non-nonced inline scripts. These tests pin the parts we can enforce:
 * no 'unsafe-eval' in production, a locked-down object/base/frame policy, and
 * a fresh nonce per call.
 */
import { generateNonce, getCspHeaders } from '../csp'

function scriptSrc(policy: string): string {
  return policy.split('; ').find(directive => directive.startsWith('script-src')) ?? ''
}

describe('getCspHeaders', () => {
  const originalEnv = process.env.NODE_ENV

  afterEach(() => {
    Object.assign(process.env, { NODE_ENV: originalEnv })
  })

  it('does not allow unsafe-eval in production', () => {
    Object.assign(process.env, { NODE_ENV: 'production' })
    const policy = getCspHeaders('nonce')['Content-Security-Policy']

    expect(scriptSrc(policy)).not.toContain("'unsafe-eval'")
  })

  it('allows unsafe-eval only in development (HMR)', () => {
    Object.assign(process.env, { NODE_ENV: 'development' })
    const policy = getCspHeaders('nonce')['Content-Security-Policy']

    expect(scriptSrc(policy)).toContain("'unsafe-eval'")
  })

  it('keeps the hardened directives', () => {
    const policy = getCspHeaders('nonce')['Content-Security-Policy']

    expect(policy).toContain("default-src 'self'")
    expect(policy).toContain("object-src 'none'")
    expect(policy).toContain("base-uri 'self'")
    expect(policy).toContain("frame-ancestors 'none'")
    expect(policy).toContain('upgrade-insecure-requests')
  })
})

describe('generateNonce', () => {
  it('returns a fresh non-empty value per call', () => {
    const first = generateNonce()
    const second = generateNonce()

    expect(first).not.toHaveLength(0)
    expect(first).not.toBe(second)
  })
})
