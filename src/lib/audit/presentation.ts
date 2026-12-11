/**
 * Presentation helpers for the audit trail.
 *
 * Kept pure so the page stays a thin data loader and the formatting rules
 * (readable action names, resource labels, detail flattening, filter parsing)
 * are unit-tested without a database or a session.
 */

export type AuditTone = 'create' | 'update' | 'delete' | 'security' | 'access' | 'neutral'

export interface AuditActionMeta {
  label: string
  tone: AuditTone
}

const ACTION_LABELS: Record<string, string> = {
  create: 'Created',
  insert: 'Created',
  update: 'Updated',
  patch: 'Updated',
  edit: 'Updated',
  delete: 'Deleted',
  remove: 'Deleted',
  login: 'Signed in',
  signin: 'Signed in',
  logout: 'Signed out',
  signout: 'Signed out',
  auth: 'Authentication',
  export: 'Exported',
  download: 'Downloaded',
  import: 'Imported',
  upload: 'Uploaded',
  approve: 'Approved',
  reject: 'Rejected',
  suspend: 'Suspended',
  verify: 'Verified',
  grant: 'Granted access',
  revoke: 'Revoked access',
  view: 'Viewed',
  read: 'Viewed',
}

/** `road_field_plan` / `roadFieldPlan` → `Road field plan`. */
export function humanizeToken(value: string): string {
  const words = String(value ?? '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
  if (!words) return 'Unknown'
  // Sentence case, but keep all-caps acronyms (GPS, IP, RTK) intact.
  const normalised = words
    .split(' ')
    .map((word) => (word.length > 1 && word === word.toUpperCase() ? word : word.toLowerCase()))
    .join(' ')
  return normalised.charAt(0).toUpperCase() + normalised.slice(1)
}

export function auditActionMeta(action: string | null | undefined): AuditActionMeta {
  const key = String(action ?? '').trim().toLowerCase()
  if (!key) return { label: 'Activity', tone: 'neutral' }

  const tone: AuditTone =
    /^(create|insert)/.test(key) ? 'create'
      : /^(update|patch|edit)/.test(key) ? 'update'
        : /^(delete|remove|reject|revoke)/.test(key) ? 'delete'
          : /^(login|logout|signin|signout|auth)/.test(key) ? 'security'
            : /^(approve|verify|grant|suspend)/.test(key) ? 'access'
              : 'neutral'

  return { label: ACTION_LABELS[key] ?? humanizeToken(key), tone }
}

const RESOURCE_LABELS: Record<string, string> = {
  users: 'Account',
  user: 'Account',
  projects: 'Project',
  project: 'Project',
  survey_points: 'Survey point',
  control_point: 'Control point',
  fieldbook_entries: 'Fieldbook entry',
  payment_history: 'Payment',
  user_subscriptions: 'Subscription',
  white_label_configs: 'White-label settings',
  password_reset_tokens: 'Password reset',
  audit_logs: 'Audit record',
  project_members: 'Project member',
}

function singularize(word: string): string {
  if (/ies$/i.test(word)) return word.slice(0, -3) + 'y'
  if (/(ses|xes|ches|shes)$/i.test(word)) return word.slice(0, -2)
  if (/s$/i.test(word) && !/(ss|us|is)$/i.test(word)) return word.slice(0, -1)
  return word
}

/** Readable entity name for a stored table/resource identifier. */
export function auditResourceLabel(table: string | null | undefined): string {
  const key = String(table ?? '').trim().toLowerCase()
  if (!key) return 'System'
  if (RESOURCE_LABELS[key]) return RESOURCE_LABELS[key]
  const words = humanizeToken(key).split(' ')
  words[words.length - 1] = singularize(words[words.length - 1])
  return words.join(' ')
}

export interface AuditDetailEntry {
  key: string
  label: string
  value: string
  /** True when the stored value was an object/array (rendered monospaced). */
  isComplex: boolean
}

const MAX_DETAIL_LENGTH = 300

/**
 * Flatten stored JSONB details into readable key/value rows. Nested values
 * are summarised (array length, JSON text) rather than dumped raw, and the
 * user agent is pushed last because it is noise for most entries.
 */
export function auditDetails(details: unknown): AuditDetailEntry[] {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return []

  const entries: AuditDetailEntry[] = []
  for (const [key, raw] of Object.entries(details as Record<string, unknown>)) {
    if (raw === null || raw === undefined || raw === '') continue
    let value: string
    let isComplex = false
    if (typeof raw === 'string') value = raw
    else if (typeof raw === 'number' || typeof raw === 'boolean') value = String(raw)
    else if (Array.isArray(raw)) {
      value = `${raw.length} item${raw.length === 1 ? '' : 's'}`
      isComplex = true
    } else {
      value = JSON.stringify(raw)
      isComplex = true
    }
    if (value.length > MAX_DETAIL_LENGTH) value = value.slice(0, MAX_DETAIL_LENGTH - 1) + '…'
    entries.push({ key, label: humanizeToken(key), value, isComplex })
  }

  return entries.sort((a, b) => Number(a.key === 'user_agent') - Number(b.key === 'user_agent'))
}

export const AUDIT_PAGE_SIZE = 50

export interface AuditFilterValues {
  action: string
  table: string
  from: string
  to: string
}

export interface AuditFilters extends AuditFilterValues {
  page: number
  pageSize: number
  offset: number
}

type RawParams = Record<string, string | string[] | undefined>

const firstValue = (value: string | string[] | undefined): string =>
  (Array.isArray(value) ? value[0] : value) ?? ''

const cleanToken = (value: string): string => value.trim().slice(0, 80)
const isIsoDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value)

/** Validate and normalise URL filters; unusable values are dropped, not guessed. */
export function parseAuditFilters(input: RawParams): AuditFilters {
  const action = cleanToken(firstValue(input.action))
  const table = cleanToken(firstValue(input.table))
  const fromRaw = cleanToken(firstValue(input.from))
  const toRaw = cleanToken(firstValue(input.to))
  const from = isIsoDate(fromRaw) ? fromRaw : ''
  const to = isIsoDate(toRaw) ? toRaw : ''
  // An inverted range is a user mistake: swap it instead of returning nothing.
  const [start, end] = from && to && from > to ? [to, from] : [from, to]
  const requestedPage = parseInt(cleanToken(firstValue(input.page)) || '1', 10)
  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 10_000) : 1

  return {
    action,
    table,
    from: start,
    to: end,
    page,
    pageSize: AUDIT_PAGE_SIZE,
    offset: (page - 1) * AUDIT_PAGE_SIZE,
  }
}

/** Link back to the trail with the same filters and another page. */
export function auditHref(values: Partial<AuditFilterValues> & { page?: number }): string {
  const params = new URLSearchParams()
  if (values.action) params.set('action', values.action)
  if (values.table) params.set('table', values.table)
  if (values.from) params.set('from', values.from)
  if (values.to) params.set('to', values.to)
  if (values.page && values.page > 1) params.set('page', String(values.page))
  const query = params.toString()
  return query ? `/audit-logs?${query}` : '/audit-logs'
}

/** Deterministic UTC timestamp so server rendering cannot depend on host TZ. */
export function formatAuditTimestamp(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return 'Unknown time'
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  }).format(date)
}

/** Coarse age for scanning a long trail; exact time stays available. */
export function auditAge(value: string | Date, now: number = Date.now()): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const seconds = Math.max(0, Math.floor((now - date.getTime()) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} d ago`
  const months = Math.floor(days / 30)
  return months < 12 ? `${months} mo ago` : `${Math.floor(months / 12)} y ago`
}
