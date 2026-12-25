// Audit trail: readable activity for the signed-in surveyor, and the whole
// organization trail for admins. RLS remains the authority on what a caller
// can actually read (self policy for ordinary users); this page only decides
// what to ask for and how to present it.

import { Fragment } from 'react'
import { getServerSession } from 'next-auth'
import Link from 'next/link'
import { Activity, ArrowLeft, ArrowRight, Clock, Filter, MapPin, ShieldCheck, UserRound } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { db, setCurrentUserId } from '@/lib/db'
import {
  auditActionMeta,
  auditAge,
  auditDetails,
  auditHref,
  auditResourceLabel,
  formatAuditTimestamp,
  parseAuditFilters,
  type AuditTone,
} from '@/lib/audit/presentation'
import { getServerTranslator } from '@/lib/i18n/server'

interface AuditLogRow {
  id: string
  user_id: string | null
  user_email: string | null
  action: string | null
  table_name: string | null
  record_id: string | null
  details: unknown
  ip_address: string | null
  created_at: string | Date
}

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const TONE_CLASSES: Record<AuditTone, string> = {
  create: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  update: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  delete: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
  security: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  access: 'border-orange-500/40 bg-orange-500/10 text-orange-300',
  neutral: 'border-[var(--border-color)] bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
}

export default async function AuditLogsPage({ searchParams }: Props) {
  const t = await getServerTranslator()
  const params = await searchParams
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-8">
        Please <Link href="/login" className="text-[var(--accent)] underline">log in</Link> to view audit logs.
      </div>
    )
  }

  setCurrentUserId(String(session.user.id))

  const filters = parseAuditFilters(params)
  const role = String(session.user.role ?? '')
  const isAdmin = role === 'admin' || role === 'super_admin'

  // Parameterised, RLS-respecting query. Ordinary users are always scoped to
  // their own rows even if they craft the URL by hand.
  const conditions: string[] = []
  const values: unknown[] = []
  const push = (sql: (index: number) => string, value: unknown) => {
    values.push(value)
    conditions.push(sql(values.length))
  }
  if (!isAdmin) push((i) => `al.user_id = $${i}::uuid`, session.user.id)
  if (filters.action) push((i) => `al.action = $${i}`, filters.action)
  if (filters.table) push((i) => `al.table_name = $${i}`, filters.table)
  if (filters.from) push((i) => `al.created_at >= $${i}::date`, filters.from)
  if (filters.to) push((i) => `al.created_at < ($${i}::date + interval '1 day')`, filters.to)
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

  let rows: AuditLogRow[] = []
  let total = 0
  let actions: string[] = []
  let tables: string[] = []
  let dbError = false

  try {
    const [countResult, dataResult, actionResult, tableResult] = await Promise.all([
      db.query<{ total: string }>(`SELECT COUNT(*) AS total FROM audit_logs al ${where}`, values),
      db.query<AuditLogRow>(
        `SELECT al.id, al.user_id, u.email AS user_email, al.action, al.table_name,
                al.record_id, al.details, al.ip_address, al.created_at
           FROM audit_logs al
           LEFT JOIN users u ON u.id = al.user_id
           ${where}
          ORDER BY al.created_at DESC, al.id DESC
          LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, filters.pageSize, filters.offset],
      ),
      db.query<{ action: string }>('SELECT DISTINCT action FROM audit_logs WHERE action IS NOT NULL ORDER BY action LIMIT 200'),
      db.query<{ table_name: string }>('SELECT DISTINCT table_name FROM audit_logs WHERE table_name IS NOT NULL ORDER BY table_name LIMIT 200'),
    ])
    total = parseInt(countResult.rows[0]?.total ?? '0', 10) || 0
    rows = dataResult.rows
    actions = actionResult.rows.map((row) => row.action)
    tables = tableResult.rows.map((row) => row.table_name)
  } catch {
    dbError = true
  }

  const hasFilters = Boolean(filters.action || filters.table || filters.from || filters.to)
  const firstShown = total === 0 ? 0 : filters.offset + 1
  const lastShown = Math.min(filters.offset + rows.length, total)

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Activity className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
{t('ui.auditTrail')}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {isAdmin
              ? 'Every recorded action across the platform, newest first.'
              : 'Every recorded action on your account, newest first.'}
          </p>
        </div>
        {isAdmin && (
          <Link href="/admin" className="text-sm text-[var(--accent)] hover:underline">
            Back to admin
          </Link>
        )}
      </div>

      <form method="get" action="/audit-logs" className="mt-5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          <Filter className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
          Filter
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Action
            <select
              name="action"
              defaultValue={filters.action}
              className="mt-1 min-h-11 w-full rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 text-sm text-[var(--text-primary)]"
            >
              <option value="">All actions</option>
              {actions.map((action) => (
                <option key={action} value={action}>{auditActionMeta(action).label} ({action})</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Resource
            <select
              name="table"
              defaultValue={filters.table}
              className="mt-1 min-h-11 w-full rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 text-sm text-[var(--text-primary)]"
            >
              <option value="">All resources</option>
              {tables.map((table) => (
                <option key={table} value={table}>{auditResourceLabel(table)} ({table})</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            From
            <input
              type="date"
              name="from"
              defaultValue={filters.from}
              className="mt-1 min-h-11 w-full rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 text-sm text-[var(--text-primary)]"
            />
          </label>
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            To
            <input
              type="date"
              name="to"
              defaultValue={filters.to}
              className="mt-1 min-h-11 w-full rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 text-sm text-[var(--text-primary)]"
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" className="min-h-11 flex-1 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-black">
              Apply
            </button>
            {hasFilters && (
              <Link href="/audit-logs" className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border-color)] px-3 text-sm text-[var(--text-secondary)]">
                Clear
              </Link>
            )}
          </div>
        </div>
      </form>

      {dbError ? (
        <div className="mt-4 p-4 rounded-lg border border-amber-500/30 bg-amber-500/5 text-amber-400 text-sm">
          Unable to load audit logs. The database may be temporarily unavailable.
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-[var(--border-color)] p-8 text-center text-[var(--text-muted)]">
          {hasFilters ? 'No audit entries match these filters.' : 'No audit entries have been recorded yet.'}
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
            <span>Showing {firstShown}–{lastShown} of {total}</span>
            <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden="true" /> Times are UTC</span>
          </div>

          <ol className="mt-2 divide-y divide-[var(--border-color)] rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)]">
            {rows.map((row) => {
              const meta = auditActionMeta(row.action)
              const details = auditDetails(row.details)
              const timestamp = new Date(row.created_at)
              const exact = formatAuditTimestamp(row.created_at)
              return (
                <li key={row.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${TONE_CLASSES[meta.tone]}`}>
                      {meta.label}
                    </span>
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      {auditResourceLabel(row.table_name)}
                    </span>
                    <time
                      className="ml-auto text-xs text-[var(--text-muted)]"
                      dateTime={Number.isNaN(timestamp.getTime()) ? undefined : timestamp.toISOString()}
                      title={exact}
                    >
                      {auditAge(row.created_at)} · {exact}
                    </time>
                  </div>

                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                    {isAdmin && row.user_email && (
                      <span className="inline-flex items-center gap-1"><UserRound className="h-3.5 w-3.5" aria-hidden="true" /> {row.user_email}</span>
                    )}
                    {row.ip_address && (
                      <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden="true" /> {row.ip_address}</span>
                    )}
                    {row.record_id && <span>Ref {String(row.record_id).slice(0, 8)}</span>}
                    {!isAdmin && (
                      <span className="inline-flex items-center gap-1"><ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Your account</span>
                    )}
                  </div>

                  {details.length > 0 && (
                    <details className="mt-2 group">
                      <summary className="cursor-pointer select-none text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                        Details ({details.length})
                      </summary>
                      <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[minmax(7rem,auto)_1fr]">
                        {details.map((detail) => (
                          <Fragment key={detail.key}>
                            <dt className="text-[var(--text-muted)]">{detail.label}</dt>
                            <dd className={`text-[var(--text-primary)] ${detail.isComplex ? 'break-all font-mono text-[11px]' : 'break-words'}`}>
                              {detail.value}
                            </dd>
                          </Fragment>
                        ))}
                      </dl>
                    </details>
                  )}
                </li>
              )
            })}
          </ol>

          <nav className="mt-4 flex items-center justify-between gap-2" aria-label={t('ui.auditTrailPages')}>
            {filters.page > 1 ? (
              <Link href={auditHref({ ...filters, page: filters.page - 1 })} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border-color)] px-3 text-sm text-[var(--text-secondary)]">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Newer
              </Link>
            ) : <span />}
            <span className="text-xs text-[var(--text-muted)]">Page {filters.page}</span>
            {filters.offset + rows.length < total ? (
              <Link href={auditHref({ ...filters, page: filters.page + 1 })} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border-color)] px-3 text-sm text-[var(--text-secondary)]">
                Older <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : <span />}
          </nav>
        </>
      )}
    </div>
  )
}
