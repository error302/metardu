'use client'

/**
 * DeliverStagePanel — Statutory deliverable generation, exports, and submission packages.
 *
 * Blueprint reference:
 *   §5.6 Deliver — deliverables, deed plans, statutory workbooks, multi-format exports
 *   §15 Deliverable system
 */

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { Package, FileText, Download, FileCode, Layers, ExternalLink, Printer, History, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import FormC22Generator from '@/components/workspace/FormC22Generator'
import { trackClientPackageEmailSent, trackClientPackagePrepared, trackExportSucceeded } from '@/lib/analytics/events'

type ExportFormat = 'dxf' | 'geojson' | 'csv' | 'landxml'

/** Formats whose draft copy can carry an in-file draft watermark. */
const DRAFTABLE_FORMATS: ExportFormat[] = ['dxf', 'landxml', 'geojson']

interface ExportBlocker {
  id: string
  message: string
}

interface ExportStatus {
  tone: 'blocked' | 'error'
  format: ExportFormat
  message: string
  blockers: ExportBlocker[]
}

const registerResponseSchema = z.object({ data: z.object({ deliverables: z.array(z.object({
  id: z.string().min(1), project_id: z.string().min(1), document_type: z.string().min(1),
  title: z.string().nullable(), source_revision: z.string().nullable(),
  current_revision: z.number().int().positive(),
  status: z.enum(['DRAFT', 'IN_REVIEW', 'APPROVED', 'SUPERSEDED', 'VOID']),
})) }) })
type RegisterItem = z.infer<typeof registerResponseSchema>['data']['deliverables'][number]

interface Props {
  projectId: string
  projectName: string
}

export default function DeliverStagePanel({ projectId, projectName }: Props) {
  const [downloading, setDownloading] = useState<string | null>(null)
  const [exportStatus, setExportStatus] = useState<ExportStatus | null>(null)
  const [register, setRegister] = useState<{ projectId: string; items: RegisterItem[] } | null>(null)
  const [readError, setReadError] = useState<{ projectId: string; message: string } | null>(null)
  const [loadingProject, setLoadingProject] = useState<string | null>(null)
  const requestRef = useRef<AbortController | null>(null)
  const activeProjectRef = useRef(projectId)
  activeProjectRef.current = projectId
  const hasLoaded = register?.projectId === projectId
  const deliverables = hasLoaded ? register.items : []
  const registerError = readError?.projectId === projectId ? readError.message : null
  const loadingRegister = loadingProject === projectId
  const approvalKnown = hasLoaded && !registerError
  const hasApprovedPlan = approvalKnown && deliverables.some(item => item.document_type === 'deed_plan' && item.status === 'APPROVED')

  /**
   * The document register (blueprint §15). Every export issued from this stage
   * is recorded with its source revision, revision number and content hash, so
   * the panel can show what has actually been issued instead of assuming a
   * download produced a deliverable.
   */
  const fetchRegister = useCallback(async () => {
    if (activeProjectRef.current !== projectId) return
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    try {
      setLoadingProject(projectId)
      const res = await fetch(`/api/project/${projectId}/deliverables`, { signal: controller.signal })
      if (!res.ok) throw new Error('Deliverable register unavailable')
      const json = registerResponseSchema.parse(await res.json())
      if (json.data.deliverables.some(item => item.project_id !== projectId)) throw new Error('Register belongs to another project')
      if (controller.signal.aborted) return
      setRegister({ projectId, items: json.data.deliverables })
      setReadError(null)
    } catch {
      if (!controller.signal.aborted) setReadError({ projectId, message: 'Document register could not be loaded. Approval status is not confirmed. Try again; your saved records have not changed.' })
    } finally {
      if (!controller.signal.aborted) setLoadingProject(null)
    }
  }, [projectId])

  useEffect(() => {
    fetchRegister()
    return () => { requestRef.current?.abort() }
  }, [fetchRegister])

  /**
   * Export one artifact. A final export is refused while any gate is
   * incomplete (SW-006); the refusal names the blockers instead of failing
   * silently, and a watermarked draft working copy stays available.
   */
  const handleExport = async (format: ExportFormat, mode: 'final' | 'draft' = 'final') => {
    try {
      setDownloading(format)
      setExportStatus(null)
      const query = mode === 'draft' ? `format=${format}&draft=1` : `format=${format}`
      const res = await fetch(`/api/project/${projectId}/export?${query}`)
      if (!res.ok) {
        const body = await res.json().catch(() => null) as {
          error?: string
          code?: string
          blockers?: ExportBlocker[]
        } | null
        if (body?.code === 'EXPORT_NOT_READY') {
          setExportStatus({
            tone: 'blocked',
            format,
            message: body.error ?? 'The export is blocked until the current evidence passes every required gate.',
            blockers: Array.isArray(body.blockers) ? body.blockers : [],
          })
          return
        }
        throw new Error(body?.error ?? `Export failed for format ${format}`)
      }
      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${mode === 'draft' ? 'DRAFT_' : ''}${projectName.toLowerCase().replace(/\s+/g, '_')}.${format === 'landxml' ? 'xml' : format}`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(url)
      // Measure the issued export — success-only, emitted once the response has
      // become a download, with its format and mode (workflow measurement 2026-12-18).
      trackExportSucceeded({ projectId, format, mode })
      if (mode === 'final') {
        // The server registered this revision; show what is now on record.
        await fetchRegister()
      }
    } catch (err: unknown) {
      setExportStatus({
        tone: 'error',
        format,
        message: err instanceof Error ? err.message : 'Export failed',
        blockers: [],
      })
    } finally {
      setDownloading(null)
    }
  }

  return (
    <div className="space-y-5">
      {/* Document register (blueprint §15): what has actually been issued */}
      <div className="p-4 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-[var(--accent)]" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Document register
            </h3>
          </div>
          <button
            onClick={fetchRegister}
            aria-label="Refresh document register"
            disabled={loadingRegister}
            className="text-[11px] text-[var(--text-muted)] hover:text-white underline"
          >
            Refresh
          </button>
        </div>
        {registerError && <div role="alert" className="space-y-2 text-xs text-amber-400">
          <p>{registerError}</p>
          {hasLoaded && <p>Showing the last loaded records below.</p>}
          <button onClick={fetchRegister} disabled={loadingRegister} className="text-[var(--accent)] underline disabled:opacity-50">Retry document register</button>
        </div>}
        {loadingRegister && !hasLoaded ? <p role="status" className="text-xs text-[var(--text-muted)]">Loading document register…</p>
        : !hasLoaded ? null : deliverables.length === 0 ? (!registerError && (
          <p className="text-[11px] text-[var(--text-muted)]">
            Nothing issued yet. Exports below are recorded here with their revision, source data
            revision and content hash.
          </p>
        )) : (
          <ul className="divide-y divide-[var(--border-color)] text-[11px]">
            {deliverables.map((d) => (
              <li key={d.id} className="py-1.5 flex flex-wrap items-center justify-between gap-3">
                <span className="min-w-0 break-words text-[var(--text-primary)]">
                  {d.title ?? d.document_type}
                  {d.source_revision ? ` · ${d.source_revision}` : ''}
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-[var(--text-muted)]">R{d.current_revision}</span>
                  <span
                    className={`px-1.5 rounded-full border ${
                      d.status === 'APPROVED'
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                        : d.status === 'IN_REVIEW'
                          ? 'bg-blue-500/15 text-blue-400 border-blue-500/30'
                          : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)] border-[var(--border-color)]'
                    }`}
                  >
                    {d.status}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Official Kenya Deed Plan Form No. 4 */}
      <div className="p-4 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Printer className="w-5 h-5 text-[var(--accent)]" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Kenya Deed Plan (Form No. 4)
            </h3>
          </div>
          <span
            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      hasApprovedPlan
                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
            }`}
          >
            {!approvalKnown ? 'APPROVAL NOT CONFIRMED' : hasApprovedPlan
              ? 'APPROVED PLAN ON RECORD'
              : 'NOT YET APPROVED'}
          </span>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          Prepare a draft deed-plan sheet with a title block, coordinate schedule and beacon references. Confirm the project reference, scale and required evidence before professional review.
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Link
            href={`/deed-plan?projectId=${projectId}`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent)] text-black text-xs font-semibold hover:bg-[var(--accent-dim)] transition-colors"
          >
            <FileText className="w-3.5 h-3.5" />
            Generate Deed Plan
          </Link>
          <Link
            href={`/tools/survey-plan-demo?projectId=${projectId}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border-color)] text-xs text-[var(--text-secondary)] hover:text-white hover:bg-white/5 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Preview Sheet Composer
          </Link>
        </div>
      </div>

      {/* Form C.22 Generator */}
      <div className="space-y-2">
        <FormC22Generator projectId={projectId} />
      </div>

      {/* Multi-Format Engineering Exports */}
      <div className="space-y-3">
        <h4 className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
          Project Data Exports
        </h4>
        {exportStatus && (
          <div
            role="alert"
            className={`rounded-xl border p-3 space-y-2 text-xs ${
              exportStatus.tone === 'blocked'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            <p className="flex items-start gap-2 font-semibold">
              <TriangleAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{exportStatus.message}</span>
            </p>
            {exportStatus.blockers.length > 0 && (
              <ul className="list-disc pl-6 space-y-1 text-[11px]">
                {exportStatus.blockers.map(blocker => (
                  <li key={blocker.id}>{blocker.message}</li>
                ))}
              </ul>
            )}
            {exportStatus.tone === 'blocked' && DRAFTABLE_FORMATS.includes(exportStatus.format) && (
              <button
                type="button"
                onClick={() => void handleExport(exportStatus.format, 'draft')}
                disabled={downloading !== null}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border-color)] px-3 py-2 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-white disabled:opacity-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download draft working copy
              </button>
            )}
            {exportStatus.tone === 'blocked' && !DRAFTABLE_FORMATS.includes(exportStatus.format) && (
              <p className="text-[11px]">
                A draft copy of this format cannot carry an in-file draft watermark, so none is offered.
                Use LandXML or DXF for a watermarked working copy, or resolve the blockers to issue the final file.
              </p>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 text-xs">
          <button
            onClick={() => void handleExport('dxf')}
            disabled={downloading !== null}
            className="flex items-center justify-between p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:border-[var(--accent)] transition-colors disabled:opacity-50"
          >
            <div className="flex items-center gap-2">
              <FileCode className="w-4 h-4 text-orange-400" />
              <span className="font-semibold text-[var(--text-primary)]">AutoCAD DXF</span>
            </div>
            <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          </button>

          <button
            onClick={() => void handleExport('landxml')}
            disabled={downloading !== null}
            className="flex items-center justify-between p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:border-[var(--accent)] transition-colors disabled:opacity-50"
          >
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-blue-400" />
              <span className="font-semibold text-[var(--text-primary)]">LandXML 1.2</span>
            </div>
            <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          </button>

          <button
            onClick={() => void handleExport('geojson')}
            disabled={downloading !== null}
            className="flex items-center justify-between p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:border-[var(--accent)] transition-colors disabled:opacity-50"
          >
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-400" />
              <span className="font-semibold text-[var(--text-primary)]">GeoJSON</span>
            </div>
            <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          </button>

          <button
            onClick={() => void handleExport('csv')}
            disabled={downloading !== null}
            className="flex items-center justify-between p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:border-[var(--accent)] transition-colors disabled:opacity-50"
          >
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-cyan-400" />
              <span className="font-semibold text-[var(--text-primary)]">Coordinates CSV</span>
            </div>
            <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          </button>
        </div>
      </div>

      {/* Statutory Submission Package */}
      <div className="pt-2 border-t border-[var(--border-color)]">
        <h4 className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-2">
          Manual Submission Package
        </h4>
        <div className="p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Statutory Submission Package (ZIP)
            </span>
            <p className="text-[11px] text-[var(--text-muted)]">
              Assembles available plans, forms, traverse history, computation sheets, and audit evidence for surveyor review. METARDU does not upload this package to a registry; confirm the current official requirements before filing.
            </p>
          </div>
          <Link
            href={`/tools/statutory-workbook?projectId=${projectId}`}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-color)] text-xs text-[var(--text-secondary)] hover:text-white hover:bg-white/5 transition-colors whitespace-nowrap ml-3"
          >
            Assemble Package
          </Link>
        </div>
      </div>

      <ClientPackageCard projectId={projectId} projectName={projectName} />
    </div>
  )
}

const clientPackageResponseSchema = z.object({ data: z.object({
  url: z.string().url(), expiresAt: z.string(), ref: z.string(),
}) })

/**
 * Client package handover: assemble the QA-gated package, then hand the
 * client a signed link by email or WhatsApp. The link works for seven days
 * without an account and carries the exact stored ZIP (SHA-256-verified on
 * every download), never a re-computed draft.
 */
function ClientPackageCard({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [preparing, setPreparing] = useState(false)
  const [issuing, setIssuing] = useState(false)
  const [issue, setIssue] = useState<{ url: string; expiresAt: string; ref: string } | null>(null)
  const [recipient, setRecipient] = useState('')
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null)

  const prepare = async () => {
    setPreparing(true); setIssuing(true); setMessage(null)
    try {
      const res = await fetch(`/api/project/${projectId}/client-package`, { method: 'POST' })
      const body = await res.json() as unknown
      if (!res.ok) {
        const detail = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
          ? body.error
          : 'The client package could not be prepared.'
        const blockers = body && typeof body === 'object' && 'blockers' in body && Array.isArray(body.blockers)
          ? ` Blockers: ${body.blockers.join(' ')}`
          : ''
        throw new Error(`${detail}${blockers}`)
      }
      const parsed = clientPackageResponseSchema.parse(body)
      setIssue(parsed.data)
      // Measure the prepared handover — success-only, emitted only after a
      // signed download link was received and validated (workflow measurement
      // 2026-12-18).
      trackClientPackagePrepared(projectId)
    } catch (err: unknown) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'The client package could not be prepared.' })
    } finally {
      setPreparing(false); setIssuing(false)
    }
  }

  const sendEmail = async () => {
    if (!issue) return
    const token = issue.url.split('/api/public/client-package/')[1]
    if (!token) { setMessage({ tone: 'error', text: 'The issued link is missing its share token.' }); return }
    setSending(true); setMessage(null)
    try {
      const res = await fetch(`/api/project/${projectId}/client-package/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient: recipient.trim(), token }),
      })
      const body = await res.json() as unknown
      if (!res.ok) {
        throw new Error(body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
          ? body.error
          : 'The email could not be sent.')
      }
      // Measure the delivered handover — success-only, emitted only after the
      // mail endpoint accepted the request (workflow measurement 2026-12-18).
      trackClientPackageEmailSent(projectId)
      setMessage({ tone: 'info', text: `Sent to ${recipient.trim()}. The link expires on ${issue.expiresAt.slice(0, 10)}.` })
      setRecipient('')
    } catch (err: unknown) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'The email could not be sent.' })
    } finally {
      setSending(false)
    }
  }

  const shareText = issue
    ? `Survey package for ${projectName}: download it here (link valid until ${issue.expiresAt.slice(0, 10)}): ${issue.url}`
    : ''

  return (
    <div className="pt-2 border-t border-[var(--border-color)]">
      <h4 className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-2">
        Send to client
      </h4>
      <div className="p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] space-y-3">
        <p className="text-[11px] text-[var(--text-muted)]">
          Assembles the QA-gated package and issues a signed download link that works for 7 days without an account. The link carries the exact issued ZIP; the package is a computed draft unless its plan shows APPROVED in the register above.
        </p>
        {!issue ? (
          <button
            onClick={() => void prepare()}
            disabled={preparing}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-black transition-colors hover:bg-[var(--accent-dim)] disabled:opacity-50"
          >
            <Package className="h-4 w-4" aria-hidden="true" />
            {preparing ? 'Preparing package…' : 'Prepare client package'}
          </button>
        ) : (
          <>
            <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-3 space-y-2">
              <p className="text-[11px] text-[var(--text-secondary)]">
                Package <span className="font-mono">{issue.ref}</span> · link expires {issue.expiresAt.slice(0, 10)}
              </p>
              <p className="break-all font-mono text-[10px] text-[var(--text-muted)]">{issue.url}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => { void navigator.clipboard.writeText(issue.url).then(() => setMessage({ tone: 'info', text: 'Link copied.' })) }}
                  className="min-h-11 rounded-lg border border-[var(--border-color)] px-3 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)]"
                >
                  Copy link
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border-color)] px-3 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)]"
                >
                  Share on WhatsApp
                </a>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="email"
                value={recipient}
                onChange={(event) => setRecipient(event.target.value)}
                placeholder="client@example.com"
                aria-label="Client email address"
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 text-sm text-[var(--text-primary)]"
              />
              <button
                type="button"
                onClick={() => void sendEmail()}
                disabled={sending || !recipient.trim()}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-black transition-colors hover:bg-[var(--accent-dim)] disabled:opacity-50"
              >
                {sending ? 'Sending…' : 'Send by email'}
              </button>
            </div>
          </>
        )}
        {issuing && !preparing && <p role="status" className="text-[11px] text-[var(--text-muted)]">Assembling and storing the package…</p>}
        {message && (
          <p role={message.tone === 'error' ? 'alert' : 'status'} className={`text-[11px] ${message.tone === 'error' ? 'text-rose-400' : 'text-emerald-400'}`}>
            {message.text}
          </p>
        )}
      </div>
    </div>
  )
}
