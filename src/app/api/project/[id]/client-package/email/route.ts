import { NextResponse } from 'next/server'
import { z } from 'zod'
import { apiHandler } from '@/lib/apiHandler'
import { db } from '@/lib/db'
import { sendEmail } from '@/lib/email'
import { verifyClientPackageToken, CLIENT_PACKAGE_TTL_MS } from '@/lib/deliverables/packageShare'

export const dynamic = 'force-dynamic'

const EmailSchema = z.object({
  recipient: z.string().email('Enter a valid client email address.'),
  /** The share token exactly as issued by the client-package route. */
  token: z.string().min(20).max(4096),
})

function packageEmailHtml(projectName: string, url: string, expiresAt: Date): string {
  const expires = expiresAt.toISOString().slice(0, 10)
  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:12px;padding:28px;">
    <p style="margin:0 0 4px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#71717a;">METARDU</p>
    <h1 style="margin:0 0 12px;font-size:20px;">Survey package: ${projectName}</h1>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;">Your survey package is ready to download:</p>
    <p style="margin:0 0 16px;">
      <a href="${url}" style="display:inline-block;background:#D17B47;color:#000000;text-decoration:none;font-weight:bold;font-size:14px;padding:12px 24px;border-radius:8px;">Download the package (ZIP)</a>
    </p>
    <p style="margin:0 0 16px;font-size:13px;color:#3f3f46;line-height:1.6;">
      This link works until ${expires} and does not need an account. If the button does not work, copy this address into your browser:<br>
      <span style="word-break:break-all;color:#71717a;">${url}</span>
    </p>
    <p style="margin:0 0 8px;font-size:12px;color:#71717a;line-height:1.6;">
      The package carries a computed draft of the survey work. An internal office review is not field verification or professional approval; confirm the documents with your surveyor before relying on them for any statutory purpose.
    </p>
  </div>
</body></html>`
}

/**
 * Send an already-issued package link to the client by email. The token is
 * verified server-side before any mail leaves: a forged or expired token is
 * refused, and the email body never claims more than the package is.
 */
export const POST = apiHandler(
  { auth: true, rateLimit: { max: 20, windowMs: 60_000 } },
  async (req, ctx) => {
    if (!z.string().guid().safeParse(ctx.params.id).success) {
      return NextResponse.json({ error: 'Invalid project.' }, { status: 400 })
    }
    const parsed = EmailSchema.safeParse(ctx.body)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' }, { status: 400 })
    }

    const owner = (await db.query<{ user_id: string | null; name: string | null }>(
      'SELECT user_id, name FROM projects WHERE id = $1 LIMIT 1',
      [ctx.params.id],
    )).rows[0]
    if (!owner || owner.user_id !== ctx.userId) {
      return NextResponse.json({ error: 'Project not found or not shareable by this account.' }, { status: 404 })
    }

    const payload = verifyClientPackageToken(parsed.data.token)
    if (!payload || payload.project !== ctx.params.id) {
      return NextResponse.json(
        { error: 'This package link is no longer valid. Prepare a fresh client package and try again.' },
        { status: 409 },
      )
    }

    const url = `${req.nextUrl.origin}/api/public/client-package/${parsed.data.token}`
    const expiresAt = new Date(payload.exp)
    const result = await sendEmail({
      to: parsed.data.recipient,
      subject: `Survey package: ${owner.name ?? 'your survey'} (link valid until ${expiresAt.toISOString().slice(0, 10)})`,
      html: packageEmailHtml(owner.name ?? 'your survey', url, expiresAt),
      text: `Your METARDU survey package for ${owner.name ?? 'your survey'} is ready: ${url}\n\nThe link works for ${Math.round(CLIENT_PACKAGE_TTL_MS / 86_400_000)} days (until ${expiresAt.toISOString().slice(0, 10)}) and does not need an account.\n\nThe package carries a computed draft of the survey work. An internal office review is not field verification or professional approval; confirm the documents with your surveyor before relying on them for any statutory purpose.`,
      idempotencyKey: `client-package:${payload.sha256}:${parsed.data.recipient.toLowerCase()}`,
    })

    if (!result.success) {
      return NextResponse.json(
        { error: 'The email service is not available right now. The link itself is still valid — copy it and send it directly, or retry later.' },
        { status: 502 },
      )
    }

    return NextResponse.json(
      { data: { sent: true, recipient: parsed.data.recipient, expiresAt: expiresAt.toISOString() } },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  },
)
