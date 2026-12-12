/**
 * ─────────────────────────────────────────────────────────────────────────────
 * General-purpose rate limiter for METARDU API routes.
 *
 * Distinction from loginLimiter.ts:
 *   • This module enforces per-IP request quotas (e.g., "max 60 req/min").
 *   • loginLimiter.ts handles login brute-force protection — it tracks
 *     failed attempts per email+IP and issues account lockouts.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Rate limiter for METARDU API routes.
 *
 * Uses Upstash Redis when UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
 * are set (required in production — serverless functions don't share memory).
 *
 * Falls back to in-memory for local development only.
 * To set up: https://upstash.com → create Redis DB → copy REST URL & token.
 * Add to Vercel: Settings → Environment Variables.
 */
import { logger } from '@/lib/logger'

// ─── Upstash implementation (production) ─────────────────────────────────────

async function upstashRateLimit(
  identifier: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; remaining: number }> {
  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) {
    throw new Error('UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set')
  }
  const windowSec = Math.ceil(windowMs / 1000)
  const key = `metardu_rl:${identifier}`

  const res = await fetch(`${url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify([
      ['INCR', key],
      ['EXPIRE', key, windowSec],
    ]),
  })

  const data = await res.json() as Array<{ result?: number }>
  const count: number = data[0]?.result ?? 1
  const remaining = Math.max(0, maxRequests - count)
  return { allowed: count <= maxRequests, remaining }
}

// ─── In-memory fallback ──────────────────────────────────────────────────────
// NOTE (2026-08-30): METARDU's production topology is a SINGLE app container
// (docker-compose, no replicas), so the in-process counter IS authoritative.
// The previous behavior failed OPEN in production whenever Upstash env vars
// were absent — which left every rate limit in the security remediation
// (H-12 OSM auth throttling, M-01 middleware quotas, M-08 payments limiting,
// H-08-adjacent login throttling) completely inert while logging an error
// per request. In-memory is now used with a one-time warning. Multi-instance
// deployments MUST set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
// (each instance keeps its own counter, multiplying the effective limit).

let _warnedInMemoryFallback = false

function warnOnceInMemoryFallback(): void {
  if (_warnedInMemoryFallback) return
  _warnedInMemoryFallback = true
  logger.warn(
    '[rate-limit] UPSTASH_REDIS_REST_URL/TOKEN not set — using the in-process ' +
    'limiter. This is correct for the current single-container production ' +
    'deployment; set the Upstash env vars before scaling to multiple app ' +
    'replicas or serverless functions.'
  )
}

const _devStore = new Map<string, { count: number; resetTime: number }>()

// MEMORY: the store is keyed by client IP on a public site, so without
// eviction every scanner IP is a permanent entry and the map grows without
// bound (observed: multi-day RSS growth on production). Two guards:
//   1. a periodic sweep deletes expired entries, and
//   2. a hard cap evicts the OLDEST entries once exceeded, so even a flood
//      of unique IPs cannot grow the store past a fixed budget.
const RATE_STORE_MAX_ENTRIES = 10_000
const RATE_STORE_SWEEP_INTERVAL_MS = 5 * 60 * 1000

let _sweepTimer: ReturnType<typeof setInterval> | null = null

function ensureRateStoreSweep(): void {
  if (_sweepTimer) return
  _sweepTimer = setInterval(() => {
    const now = Date.now()
    for (const [key, record] of _devStore) {
      if (now > record.resetTime) _devStore.delete(key)
    }
  }, RATE_STORE_SWEEP_INTERVAL_MS)
  // The timer must never hold the process open on its own.
  _sweepTimer.unref?.()
}

function evictOldestIfOverCap(): void {
  let overflow = _devStore.size - RATE_STORE_MAX_ENTRIES
  if (overflow <= 0) return
  for (const key of _devStore.keys()) {
    if (overflow-- <= 0) break
    _devStore.delete(key)
  }
}

function inMemoryRateLimit(
  identifier: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; remaining: number } {
  ensureRateStoreSweep()
  evictOldestIfOverCap()
  const now = Date.now()
  const record = _devStore.get(identifier)

  if (!record || now > record.resetTime) {
    _devStore.set(identifier, { count: 1, resetTime: now + windowMs })
    return { allowed: true, remaining: maxRequests - 1 }
  }

  if (record.count >= maxRequests) {
    return { allowed: false, remaining: 0 }
  }

  record.count++
  return { allowed: true, remaining: maxRequests - record.count }
}

// ─── Public API ───────────────────────────────────────────────────────────────

// Rate limit categories — referenced by middleware.ts to pick the right
// quota per route family. Values are { max, windowMs }.
//
// AUDIT FIX (2026-07-05): These exports were referenced by middleware.ts
// since 2026-05-29 (commit 39158da) but never actually defined here. The
// middleware silently threw TypeError: Cannot read properties of
// undefined (reading api) on every API request, which was masked
// because:
//   1. tsconfig.json include only covered src/**/*.ts — middleware.ts
//      at the project root was never type-checked by tsc --noEmit.
//   2. next build uses webpack, which does not do strict typechecking.
//
// The fix: define the exports AND add middleware.ts to tsconfig include.
export type RateLimitCategory =
  | 'api'
  | 'auth'
  | 'submission'
  | 'upload'
  | 'mpesa'
  | 'export'

export const RATE_LIMITS: Record<RateLimitCategory, { max: number; windowMs: number }> = {
  // Default for all /api/* routes — 120 req/min per IP
  api: { max: 120, windowMs: 60_000 },
  // Auth routes (login, register, password reset) — tighter to slow brute force
  auth: { max: 20, windowMs: 60_000 },
  // Submission/NLIMS export — heavy work, 10/min
  submission: { max: 10, windowMs: 60_000 },
  // File uploads — 20/min (each upload is a separate request)
  upload: { max: 20, windowMs: 60_000 },
  // M-Pesa STK push initiation — 10/min (Safaricom also rate-limits server-side)
  mpesa: { max: 10, windowMs: 60_000 },
  // Export endpoints (DXF/Shapefile/PDF generation) — 30/min
  export: { max: 30, windowMs: 60_000 },
}

export async function rateLimit(
  identifier: string,
  maxRequests = 60,
  windowMs = 60000
): Promise<{ allowed: boolean; remaining: number }> {
  if (
    process.env.UPSTASH_REDIS_REST_URL &&
    process.env.UPSTASH_REDIS_REST_TOKEN
  ) {
    return await upstashRateLimit(identifier, maxRequests, windowMs)
  }

  if (process.env.NODE_ENV === 'production') {
    // SECURITY (2026-08-30): previously this branch FAILED OPEN (allowed the
    // request) — see the fallback note above for why in-memory is correct
    // for the current single-container deployment.
    warnOnceInMemoryFallback()
    return Promise.resolve(inMemoryRateLimit(identifier, maxRequests, windowMs))
  }

  return Promise.resolve(inMemoryRateLimit(identifier, maxRequests, windowMs))
}

/**
 * Whether this deployment's origin accepts traffic only through Cloudflare
 * (origin locked to Cloudflare's published IP ranges), making
 * `CF-Connecting-IP` trustworthy.
 *
 * Config: `METARDU_TRUST_CF_CONNECTING_IP=true`.
 *
 * Default is `false` (fail safe): `CF-Connecting-IP` is an ordinary request
 * header that any client can set when it can reach the origin directly, so it
 * is ignored unless the operator has explicitly confirmed the Cloudflare-only
 * topology. When it is ignored, identity falls back to the rightmost
 * X-Forwarded-For hop / X-Real-IP, which are only authoritative behind the
 * appending reverse proxy (the documented production topology). Do not enable
 * this on a directly reachable origin.
 */
export function trustsCloudflareConnectingIp(): boolean {
  return process.env.METARDU_TRUST_CF_CONNECTING_IP === 'true'
}

export function getClientIdentifier(request: Request): string {
  // SECURITY (audit H-08, 2026-08-30): derive identity from the RIGHTMOST
  // X-Forwarded-For hop (the one our own reverse proxy appended). The FIRST
  // XFF entry is client-controlled behind an appending proxy — trusting it
  // let attackers rotate a fake IP per request to defeat every rate limit
  // keyed on this value.
  //
  // CF-Connecting-IP is only trusted when the origin is configured as
  // Cloudflare-only (see trustsCloudflareConnectingIp). Otherwise an attacker
  // could set it directly and rotate identities per request.
  if (trustsCloudflareConnectingIp()) {
    const cfIp = request.headers.get('cf-connecting-ip')
    if (cfIp) return cfIp.trim()
  }

  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) {
    const hops = forwarded.split(',').map((h) => h.trim()).filter(Boolean)
    if (hops.length > 0) return hops[hops.length - 1]
  }

  return request.headers.get('x-real-ip')?.trim() || 'unknown'
}

/** Isolate per-operation quotas while retaining one budget across resource IDs.
 * Framework params take precedence over heuristic path normalization. Query
 * strings and percent-encoding cannot create a fresh operation counter.
 */
export function getOperationRateLimitIdentifier(request: Request, params?: Record<string, string | string[]>): string {
  const segments = new URL(request.url).pathname.split('/').filter(Boolean).map(segment => {
    try { return decodeURIComponent(segment) } catch { return segment }
  })
  const values = Object.values(params ?? {})
  for (const value of values) {
    if (!Array.isArray(value) || value.length === 0) continue
    for (let i = 0; i <= segments.length - value.length; i++) {
      if (value.every((part, offset) => segments[i + offset] === part)) { segments.splice(i, value.length, '[id]'); break }
    }
  }
  const identifiers = new Set(values.filter((value): value is string => typeof value === 'string'))
  const operation = '/' + segments.map(segment => identifiers.has(segment)
    || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)
    || /^c[a-z0-9]{24,}$/i.test(segment) ? '[id]' : segment).join('/')
  return `operation:${request.method.toUpperCase()}:${operation}:${getClientIdentifier(request)}`
}
