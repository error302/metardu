import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createHash } from 'node:crypto'
import { apiHandler } from '@/lib/apiHandler'
import { db } from '@/lib/db'
import { uploadFile } from '@/lib/storage'
import { registerDeliverable } from '@/lib/deliverables/deliverableRegister'
import { assembleSubmissionPackage } from '@/lib/submission/assembleSubmission'
import { createClientPackageToken } from '@/lib/deliverables/packageShare'

export const dynamic = 'force-dynamic'

/**
 * Assemble, store and register the client-ready package, then return a
 * signed download link valid for seven days. The QA gate is not bypassed: a
 * package that fails the blockers is not issued to a client at all.
 */
export const POST = apiHandler(
  { auth: true, rateLimit: { max: 10, windowMs: 60_000 } },
  async (req, ctx) => {
    if (!z.string().guid().safeParse(ctx.params.id).success) {
      return NextResponse.json({ error: 'Invalid project.' }, { status: 400 })
    }
    const owner = (await db.query<{ user_id: string | null }>(
      'SELECT user_id FROM projects WHERE id = $1 LIMIT 1',
      [ctx.params.id],
    )).rows[0]
    if (!owner || owner.user_id !== ctx.userId) {
      return NextResponse.json({ error: 'Project not found or not shareable by this account.' }, { status: 404 })
    }

    const { zipBuffer, ref, qa } = await assembleSubmissionPackage(ctx.params.id)
    if (!qa.passed) {
      return NextResponse.json(
        {
          error: 'The package cannot be issued to a client until the QA blockers are resolved.',
          blockers: qa.blockers.map((blocker) => blocker.message),
          warnings: qa.warnings.map((warning) => warning.message),
        },
        { status: 422 },
      )
    }

    const contentSha256 = createHash('sha256').update(zipBuffer).digest('hex')
    const storagePath = await uploadFile(
      zipBuffer,
      `${ref}.zip`,
      'application/zip',
      `client-packages/${ctx.userId}/${ctx.params.id}`,
    )

    const { token, expiresAt } = createClientPackageToken({
      projectId: ctx.params.id,
      ref,
      path: storagePath,
      sha256: contentSha256,
    })

    await registerDeliverable({
      projectId: ctx.params.id,
      documentType: 'submission_package',
      content: zipBuffer,
      storagePath,
      title: `${ref} client package (7-day link)`,
      generator: 'client-package-share',
      generatorVersion: '1.0',
      userId: ctx.userId,
      manifest: {
        package_ref: ref,
        content_sha256: contentSha256,
        share: { expires_at: new Date(expiresAt).toISOString(), transport: 'signed_link' },
        qa: { passed: true, warnings: qa.warnings.map((warning) => warning.message) },
      },
    })

    const url = `${req.nextUrl.origin}/api/public/client-package/${token}`
    return NextResponse.json(
      { data: { url, expiresAt: new Date(expiresAt).toISOString(), ref } },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  },
)
