/**
 * Tests for rateLimit — middleware-level rate limiting.
 *
 * Tests cover:
 *   - RATE_LIMITS constant structure (the export that was missing and
 *     broke every API request from 2026-05-29 to 2026-07-05)
 *   - RateLimitCategory type
 *   - In-memory rate limit counter (no env vars = in-memory fallback)
 *   - getClientIdentifier (X-Forwarded-For parsing)
 */

import { rateLimit, getClientIdentifier, getOperationRateLimitIdentifier, RATE_LIMITS, type RateLimitCategory } from '../rateLimit'

const ORIGINAL_UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL
const ORIGINAL_UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN

test('operation identity keeps static long route names distinct and normalizes framework slugs and catch-all paths', () => {
  const req = (path: string) => new Request(`http://localhost${path}`, { method: 'POST', headers: { 'x-real-ip': '192.0.2.1' } })
  expect(getOperationRateLimitIdentifier(req('/api/engineering/long-vertical-curve-design')))
    .not.toBe(getOperationRateLimitIdentifier(req('/api/engineering/long-drainage-pipe-design')))
  expect(getOperationRateLimitIdentifier(req('/api/projects/short-a/compute'), { id: 'short-a' }))
    .toBe(getOperationRateLimitIdentifier(req('/api/projects/short-b/compute'), { id: 'short-b' }))
  expect(getOperationRateLimitIdentifier(req('/api/files/folder/drawing/prepare'), { path: ['folder', 'drawing'] }))
    .toBe(getOperationRateLimitIdentifier(req('/api/files/other/deep/folder/prepare'), { path: ['other', 'deep', 'folder'] }))
})

beforeEach(() => {
  delete process.env.UPSTASH_REDIS_REST_URL
  delete process.env.UPSTASH_REDIS_REST_TOKEN
})

afterAll(() => {
  if (ORIGINAL_UPSTASH_URL !== undefined) process.env.UPSTASH_REDIS_REST_URL = ORIGINAL_UPSTASH_URL
  if (ORIGINAL_UPSTASH_TOKEN !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = ORIGINAL_UPSTASH_TOKEN
})

describe('RATE_LIMITS (the export that was missing for 6 weeks)', () => {
  it('is a Record<RateLimitCategory, {max, windowMs}>', () => {
    expect(RATE_LIMITS).toBeDefined()
    expect(typeof RATE_LIMITS).toBe('object')
  })

  it('includes the api category (default for /api/* routes)', () => {
    expect(RATE_LIMITS.api).toBeDefined()
    expect(typeof RATE_LIMITS.api.max).toBe('number')
    expect(typeof RATE_LIMITS.api.windowMs).toBe('number')
  })

  it('includes all 6 categories referenced by middleware.ts', () => {
    const requiredCategories: RateLimitCategory[] = [
      'api', 'auth', 'submission', 'upload', 'mpesa', 'export',
    ]
    for (const cat of requiredCategories) {
      expect(RATE_LIMITS[cat]).toBeDefined()
      expect(RATE_LIMITS[cat].max).toBeGreaterThan(0)
      expect(RATE_LIMITS[cat].windowMs).toBeGreaterThan(0)
    }
  })

  it('auth has a tighter limit than api (slows brute-force attempts)', () => {
    expect(RATE_LIMITS.auth.max).toBeLessThan(RATE_LIMITS.api.max)
  })

  it('submission/mpesa/upload have tighter limits than api (heavy work)', () => {
    expect(RATE_LIMITS.submission.max).toBeLessThanOrEqual(RATE_LIMITS.api.max)
    expect(RATE_LIMITS.mpesa.max).toBeLessThanOrEqual(RATE_LIMITS.api.max)
    expect(RATE_LIMITS.upload.max).toBeLessThanOrEqual(RATE_LIMITS.api.max)
  })

  it('all windows are in milliseconds', () => {
    for (const cat of Object.keys(RATE_LIMITS) as RateLimitCategory[]) {
      const w = RATE_LIMITS[cat].windowMs
      expect(w).toBeGreaterThanOrEqual(1000)
      expect(w).toBeLessThanOrEqual(60 * 60 * 1000)
    }
  })
})

describe('rateLimit (in-memory implementation)', () => {
  it('allows the first request', async () => {
    const r = await rateLimit('test-allow-first', 5, 60000)
    expect(r.allowed).toBe(true)
    expect(r.remaining).toBe(4)
  })

  it('counts down the remaining quota', async () => {
    const id = 'test-countdown'
    await rateLimit(id, 5, 60000)
    await rateLimit(id, 5, 60000)
    const r = await rateLimit(id, 5, 60000)
    expect(r.allowed).toBe(true)
    expect(r.remaining).toBe(2)
  })

  it('blocks requests after the quota is exhausted', async () => {
    const id = 'test-block'
    for (let i = 0; i < 5; i++) {
      await rateLimit(id, 5, 60000)
    }
    const r = await rateLimit(id, 5, 60000)
    expect(r.allowed).toBe(false)
    expect(r.remaining).toBe(0)
  })

  it('uses separate counters per identifier', async () => {
    await rateLimit('ip-A', 3, 60000)
    await rateLimit('ip-A', 3, 60000)
    const r = await rateLimit('ip-B', 3, 60000)
    expect(r.allowed).toBe(true)
    expect(r.remaining).toBe(2)
  })

  it('accepts default parameters (60 req/min)', async () => {
    const r = await rateLimit('test-defaults')
    expect(r.allowed).toBe(true)
  })
})

describe('getClientIdentifier', () => {
  // SECURITY (audit H-08, 2026-08-30): the identifier now comes from the
  // RIGHTMOST X-Forwarded-For hop (the one appended by our own reverse
  // proxy) — the first entry is client-controlled behind an appending proxy
  // and let attackers rotate fake IPs to defeat rate limits.
  it('extracts the LAST (proxy-appended) IP from X-Forwarded-For', () => {
    const req = new Request('https://example.com', {
      headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' },
    })
    expect(getClientIdentifier(req)).toBe('5.6.7.8')
  })

  it('ignores CF-Connecting-IP by default (origin is not configured as Cloudflare-only)', () => {
    delete process.env.METARDU_TRUST_CF_CONNECTING_IP
    const req = new Request('https://example.com', {
      headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8', 'cf-connecting-ip': '9.9.9.9' },
    })
    // Fail safe: a client-supplied CF header must not become the limiter key.
    expect(getClientIdentifier(req)).toBe('5.6.7.8')
  })

  it('uses CF-Connecting-IP when the origin is configured as Cloudflare-only', () => {
    process.env.METARDU_TRUST_CF_CONNECTING_IP = 'true'
    try {
      const req = new Request('https://example.com', {
        headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8', 'cf-connecting-ip': ' 9.9.9.9 ' },
      })
      expect(getClientIdentifier(req)).toBe('9.9.9.9')
    } finally {
      delete process.env.METARDU_TRUST_CF_CONNECTING_IP
    }
  })

  it('does not trust CF-Connecting-IP when it is merely "1" or another value', () => {
    process.env.METARDU_TRUST_CF_CONNECTING_IP = '1'
    try {
      const req = new Request('https://example.com', {
        headers: { 'x-forwarded-for': '1.2.3.4', 'cf-connecting-ip': '9.9.9.9' },
      })
      expect(getClientIdentifier(req)).toBe('1.2.3.4')
    } finally {
      delete process.env.METARDU_TRUST_CF_CONNECTING_IP
    }
  })

  it('handles a single IP in X-Forwarded-For', () => {
    const req = new Request('https://example.com', {
      headers: { 'x-forwarded-for': '1.2.3.4' },
    })
    expect(getClientIdentifier(req)).toBe('1.2.3.4')
  })

  it('trims whitespace around IPs', () => {
    const req = new Request('https://example.com', {
      headers: { 'x-forwarded-for': '  1.2.3.4  , 5.6.7.8  ' },
    })
    expect(getClientIdentifier(req)).toBe('5.6.7.8')
  })

  it('falls back to x-real-ip when X-Forwarded-For is missing', () => {
    const req = new Request('https://example.com', {
      headers: { 'x-real-ip': '4.3.2.1' },
    })
    expect(getClientIdentifier(req)).toBe('4.3.2.1')
  })

  it('returns "unknown" when X-Forwarded-For is missing', () => {
    const req = new Request('https://example.com')
    expect(getClientIdentifier(req)).toBe('unknown')
  })

  it('returns "unknown" when X-Forwarded-For is empty', () => {
    const req = new Request('https://example.com', {
      headers: { 'x-forwarded-for': '' },
    })
    expect(getClientIdentifier(req)).toBe('unknown')
  })
})
