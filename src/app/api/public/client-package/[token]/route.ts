import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { downloadFile } from '@/lib/storage'
import { verifyClientPackageToken } from '@/lib/deliverables/packageShare'

export const dynamic = 'force-dynamic'

/**
 * Public client download for a signed, expiring package link. The token names
 * the exact stored ZIP and its SHA-256: the route serves those verified bytes
 * or nothing. A wrong, tampered, or expired token is indistinguishable from a
 * missing package.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params
  const payload = verifyClientPackageToken(token)
  if (!payload) {
    return NextResponse.json(
      { error: 'This link is invalid or has expired. Ask the surveyor who sent it for a fresh package.' },
      { status: 404, headers: { 'Cache-Control': 'private, no-store' } },
    )
  }

  let stored: Buffer
  try {
    stored = await downloadFile(payload.path)
  } catch {
    return NextResponse.json(
      { error: 'The package files are temporarily unavailable. Try again shortly; the link itself is still valid.' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
    )
  }

  const { createHash } = await import('node:crypto')
  if (createHash('sha256').update(stored).digest('hex') !== payload.sha256) {
    return NextResponse.json(
      { error: 'The stored package no longer matches the issued record. Ask the surveyor to issue a fresh package.' },
      { status: 409, headers: { 'Cache-Control': 'private, no-store' } },
    )
  }

  return new NextResponse(new Uint8Array(stored), {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${payload.ref}.zip"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  })
}
