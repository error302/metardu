'use client'

/**
 * Cadastral QA/QC Workspace — interactive reconciliation workspace.
 *
 * Composes `runCadastralReconciliation` into a surveyor-facing workspace:
 *   - Dashboard stats (total checked, passed, failed, warnings, unverified,
 *     critical discrepancies, coverage, last validation, tolerances)
 *   - Issue table with filtering by severity, rule category, resolution status
 *   - Issue detail panel with spatial location, expected/observed result,
 *     tolerance, explanation, suggested resolution
 *   - Append-only issue review (review / waive / reopen) via `applyIssueReviews`
 *   - QA/QC report export
 *
 * Everything is a draft for professional review: nothing is renumbered,
 * merged, or rewritten automatically. Blocking issues cannot be waived by
 * default.
 */

import { useCallback, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/shared/PageHeader'
import {
  applyIssueReviews,
  type IssueReviewDecision,
} from '@/lib/cadastral/reconciliation/issueReview'
import {
  runCadastralReconciliation,
  type CadastralScanInput,
  type CadastralScanResult,
} from '@/lib/cadastral/reconciliation/scan'
import {
  DEFAULT_RECONCILIATION_TOLERANCE,
  type DetectionIssue,
  type ParcelSourceRecord,
  type ReconciliationTolerance,
} from '@/lib/cadastral/reconciliation/types'

// ─────────────────────────────────────────────────────────────────────────────
// Demo data (synthetic subdivision — for demonstration only)
// ─────────────────────────────────────────────────────────────────────────────

const DEMO_RECORDS: ParcelSourceRecord[] = [
  {
    sourceId: 'src-parcel-001',
    parcelId: 'pid-001',
    parcelNumber: 'PLOT 1',
    ownerText: 'J. KAMAU',
    blockId: 'BLOCK A',
    rings: [
      [
        [274812.403, 9856214.778],
        [274937.108, 9856220.336],
        [274943.291, 9856098.105],
        [274818.586, 9856092.547],
        [274812.403, 9856214.778],
      ],
    ],
  },
  {
    sourceId: 'src-parcel-002',
    parcelId: 'pid-002',
    parcelNumber: 'PLOT 2',
    ownerText: 'A. ODHIAMBO',
    blockId: 'BLOCK A',
    rings: [
      [
        [274937.108, 9856220.336],
        [275061.813, 9856225.894],
        [275067.926, 9856103.635],
        [274943.291, 9856098.105],
        [274937.108, 9856220.336],
      ],
    ],
  },
  {
    sourceId: 'src-parcel-003',
    parcelId: 'pid-003',
    parcelNumber: 'PLOT 3',
    ownerText: 'J. KAMAU',
    blockId: 'BLOCK A',
    rings: [
      [
        [275061.813, 9856225.894],
        [275186.518, 9856231.452],
        [275192.631, 9856109.193],
        [275067.926, 9856103.635],
        [275061.813, 9856225.894],
      ],
    ],
  },
  // Duplicate parcel number: PLOT 1 again (collision)
  {
    sourceId: 'src-parcel-004',
    parcelId: 'pid-004',
    parcelNumber: 'PLOT 1',
    ownerText: 'DUPLICATE REGISTER',
    blockId: 'BLOCK A',
    rings: [
      [
        [274812.403, 9856214.778],
        [274937.108, 9856220.336],
        [274943.291, 9856098.105],
        [274818.586, 9856092.547],
        [274812.403, 9856214.778],
      ],
    ],
  },
  // Missing parcel number
  {
    sourceId: 'src-parcel-005',
    parcelId: 'pid-005',
    parcelNumber: '',
    ownerText: 'UNNUMBERED',
    blockId: 'BLOCK B',
    rings: [
      [
        [274700.0, 9856100.0],
        [274800.0, 9856100.0],
        [274800.0, 9856000.0],
        [274700.0, 9856000.0],
        [274700.0, 9856100.0],
      ],
    ],
  },
  // Near-duplicate identifier: "PLOT 1A" vs "PLOT 1A " (separator variant)
  {
    sourceId: 'src-parcel-006',
    parcelId: 'pid-006',
    parcelNumber: 'PLOT 1A',
    ownerText: 'S. WAIRIMU',
    blockId: 'BLOCK B',
    rings: [
      [
        [274800.0, 9856100.0],
        [274900.0, 9856100.0],
        [274900.0, 9856000.0],
        [274800.0, 9856000.0],
        [274800.0, 9856100.0],
      ],
    ],
  },
  {
    sourceId: 'src-parcel-007',
    parcelId: 'pid-007',
    parcelNumber: 'PLOT 1A ',
    ownerText: 'S. WAIRIMU (DUP)',
    blockId: 'BLOCK B',
    rings: [
      [
        [274805.0, 9856105.0],
        [274905.0, 9856105.0],
        [274905.0, 9856005.0],
        [274805.0, 9856005.0],
        [274805.0, 9856105.0],
      ],
    ],
  },
]

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

const RULE_CATEGORY_LABELS: Record<string, string> = {
  'cadastral.duplicate.exact_polygon': 'Duplicate Geometry',
  'cadastral.duplicate.near_polygon': 'Near-Duplicate Geometry',
  'cadastral.duplicate.parcel_number': 'Duplicate Parcel Number',
  'cadastral.duplicate.near_identifier': 'Similar Identifier',
  'cadastral.duplicate.point': 'Duplicate Point',
  'cadastral.topology.sliver_gap': 'Sliver Gap',
  'cadastral.topology.overlap': 'Interior Overlap',
  'cadastral.register.missing_number': 'Missing Parcel Number',
  'cadastral.geometry.degenerate': 'Degenerate Ring',
}

function severityColor(severity: string): string {
  return severity === 'blocking' ? 'var(--error)' : 'var(--warning)'
}

function severityBadge(severity: string) {
  return (
    <Badge
      variant={severity === 'blocking' ? 'destructive' : 'secondary'}
      className="font-mono text-[10px] uppercase tracking-[0.06em]"
    >
      {severity === 'blocking' ? 'CRITICAL' : 'ADVISORY'}
    </Badge>
  )
}

function statusBadge(status: string) {
  const variants: Record<string, string> = {
    open: 'bg-[color-mix(in_srgb,var(--warning)_15%,transparent)] text-[var(--warning)]',
    reviewed: 'bg-[color-mix(in_srgb,var(--success)_15%,transparent)] text-[var(--success)]',
    waived: 'bg-[color-mix(in_srgb,var(--text-muted)_15%,transparent)] text-[var(--text-muted)]',
    not_evaluated: 'bg-[color-mix(in_srgb,var(--text-muted)_10%,transparent)] text-[var(--text-muted)]',
  }
  return (
    <Badge variant="secondary" className={`font-mono text-[10px] uppercase tracking-[0.06em] ${variants[status] ?? ''}`}>
      {status.replace('_', ' ').toUpperCase()}
    </Badge>
  )
}

function ruleCategory(ruleCode: string): string {
  return RULE_CATEGORY_LABELS[ruleCode] ?? ruleCode
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

interface ReconciliationDashboardProps {
  /** Input parcel records. Defaults to a synthetic demo subdivision. */
  records?: ParcelSourceRecord[]
  /** Tolerance overrides for the reconciliation scan. */
  tolerance?: Partial<ReconciliationTolerance>
  /** Enforce parcel-number uniqueness per block. */
  scopeByBlock?: boolean
}

export function ReconciliationDashboard({
  records: recordsProp = DEMO_RECORDS,
  tolerance: toleranceProp,
  scopeByBlock = false,
}: ReconciliationDashboardProps) {
  const [records, setRecords] = useState<ParcelSourceRecord[]>(recordsProp)
  const [tolerance, setTolerance] = useState<Partial<ReconciliationTolerance>>(
    toleranceProp ?? {}
  )
  const [scanResult, setScanResult] = useState<CadastralScanResult | null>(null)
  const [reviewedIssues, setReviewedIssues] = useState<DetectionIssue[]>([])
  const [selectedIssue, setSelectedIssue] = useState<DetectionIssue | null>(null)
  const [filterSeverity, setFilterSeverity] = useState<'all' | 'blocking' | 'advisory'>('all')
  const [filterStatus, setFilterStatus] = useState<
    'all' | 'open' | 'reviewed' | 'waived' | 'not_evaluated'
  >('all')
  const [filterRule, setFilterRule] = useState<string>('all')

  const [openReviewDialog, setOpenReviewDialog] = useState(false)
  const [reviewAction, setReviewAction] = useState<'review' | 'waive' | 'reopen'>('review')
  const [reviewReason, setReviewReason] = useState('')

  const runScan = useCallback(() => {
    const input: CadastralScanInput = {
      records,
      tolerance: Object.keys(tolerance).length > 0 ? tolerance : undefined,
      scopeByBlock,
    }
    const result = runCadastralReconciliation(input)
    setScanResult(result)
    setReviewedIssues(result.issues)
  }, [records, tolerance, scopeByBlock])

  // Run scan on mount and whenever inputs change
  useMemo(() => {
    runScan()
  }, [records, JSON.stringify(tolerance), scopeByBlock, runScan])

  const issues = useMemo(() => {
    if (!scanResult) return []
    let filtered = scanResult.issues
    if (filterSeverity !== 'all') {
      filtered = filtered.filter(i => i.severity === filterSeverity)
    }
    if (filterStatus !== 'all') {
      filtered = filtered.filter(i => i.status === filterStatus)
    }
    if (filterRule !== 'all') {
      filtered = filtered.filter(i => i.ruleCode === filterRule)
    }
    return filtered
  }, [scanResult, filterSeverity, filterStatus, filterRule])

  const ruleOptions = useMemo(() => {
    if (!scanResult) return []
    const rules = new Set(scanResult.issues.map(i => i.ruleCode))
    return [...rules].sort()
  }, [scanResult])

  const stats = useMemo(() => {
    if (!scanResult) return null
    const issues = scanResult.issues
    const blocking = issues.filter(i => i.severity === 'blocking' && i.status === 'open').length
    const advisory = issues.filter(i => i.severity === 'advisory' && i.status === 'open').length
    const reviewed = issues.filter(i => i.status === 'reviewed').length
    const waived = issues.filter(i => i.status === 'waived').length
    const total = issues.length
    const notEvaluated = scanResult.notEvaluated.length
    const coverage = total > 0 ? Math.round(((reviewed + waived) / total) * 100) : 100
    return { blocking, advisory, reviewed, waived, total, notEvaluated, coverage }
  }, [scanResult])

  const openReview = (issue: DetectionIssue, action: 'review' | 'waive' | 'reopen') => {
    setSelectedIssue(issue)
    setReviewAction(action)
    setReviewReason('')
    setOpenReviewDialog(true)
  }

  const submitReview = () => {
    if (!selectedIssue) return
    const decision: IssueReviewDecision = {
      issueId: selectedIssue.issueId,
      action: reviewAction,
      reviewer: 'Surveyor (QA/QC workspace)',
      reason: reviewReason.trim() || 'Reviewed in QA/QC workspace',
      decidedAt: new Date().toISOString(),
    }
    const result = applyIssueReviews(reviewedIssues, [decision], {
      allowBlockingWaiver: false,
    })
    setReviewedIssues(result.issues)
    setScanResult(prev =>
      prev
        ? {
            ...prev,
            issues: result.issues,
            byRule: Object.fromEntries(
              Object.entries(prev.byRule).map(([ruleCode, stat]) => [
                ruleCode,
                {
                  issues: result.issues.filter(i => i.ruleCode === ruleCode).length,
                  notEvaluated: stat.notEvaluated,
                },
              ]),
            ),
          }
        : prev
    )
    setOpenReviewDialog(false)
    setSelectedIssue(null)
  }

  const highlightedSourceIds = useMemo(() => {
    if (!selectedIssue) return new Set<string>()
    return new Set(selectedIssue.sourceIds)
  }, [selectedIssue])

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-10">
      <PageHeader
        title="Cadastral QA/QC Workspace"
        subtitle="Project-wide reconciliation validation — duplicates, overlaps, sliver gaps, missing identifiers, and access connectivity. All results are drafts for professional review; nothing is renumbered or merged automatically."
        reference="§5.3 §5.9 cadastral reconciliation · working-CRS metres · Web Mercator never used for authoritative area"
        badge="QA/QC"
      />

      {/* Demo notice */}
      <div className="mb-6 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
        Showing a synthetic demo subdivision (7 parcels) with deliberately introduced defects:
        duplicate parcel number (PLOT 1), missing parcel number, separator-variant identifier
        (PLOT 1A / "PLOT 1A "), and shared boundaries between adjacent plots. Replace `records`
        with real project data to validate a live job.
      </div>

      {/* ───── Dashboard stats ───── */}
      <div className="grid md:grid-cols-3 gap-4 mb-6">
        <Card>
          <div className="card-body p-4">
            <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1">Total features checked</div>
            <div className="font-display text-2xl text-[var(--text-primary)]">{records.length}</div>
          </div>
        </Card>
        <Card>
          <div className="card-body p-4">
            <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1">Passed (no open issues)</div>
            <div className="font-display text-2xl text-[var(--success)]">
              {stats ? Math.max(0, records.length - stats.total) : '—'}
            </div>
          </div>
        </Card>
        <Card>
          <div className="card-body p-4">
            <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1">Failed / open issues</div>
            <div className="font-display text-2xl text-[var(--error)]">{stats?.total ?? '—'}</div>
          </div>
        </Card>
        <Card>
          <div className="card-body p-4">
            <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1">Critical (blocking, open)</div>
            <div className="font-display text-2xl text-[var(--error)]">{stats?.blocking ?? '—'}</div>
          </div>
        </Card>
        <Card>
          <div className="card-body p-4">
            <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1">Warnings (advisory, open)</div>
            <div className="font-display text-2xl text-[var(--warning)]">{stats?.advisory ?? '—'}</div>
          </div>
        </Card>
        <Card>
          <div className="card-body p-4">
            <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1">Unverified / not evaluated</div>
            <div className="font-display text-2xl text-[var(--text-muted)]">{stats?.notEvaluated ?? '—'}</div>
          </div>
        </Card>
      </div>

      {/* ───── Scan controls ───── */}
      <Card className="mb-6">
        <div className="card-body p-4">
          <div className="flex flex-wrap items-center gap-4 mb-4">
            <Button onClick={runScan} className="btn-primary">
              Re-run validation
            </Button>
            <Button variant="outline" size="sm" onClick={() => setTolerance({})}>
              Reset tolerances
            </Button>
            <Badge variant="secondary" className="font-mono text-[10px]">
              Tolerances: {JSON.stringify(tolerance ?? DEFAULT_RECONCILIATION_TOLERANCE)}
            </Badge>
          </div>
          <div className="grid md:grid-cols-3 gap-4 text-xs">
            <div>
              <div className="font-mono text-[var(--text-muted)] mb-1">Near-dup area ratio</div>
              <div className="font-mono text-[var(--text-primary)]">
                {(tolerance.nearDuplicateAreaRatio ?? DEFAULT_RECONCILIATION_TOLERANCE.nearDuplicateAreaRatio).toFixed(3)}
              </div>
            </div>
            <div>
              <div className="font-mono text-[var(--text-muted)] mb-1">Near-dup boundary dist (m)</div>
              <div className="font-mono text-[var(--text-primary)]">
                {(tolerance.nearDuplicateBoundaryDistanceM ?? DEFAULT_RECONCILIATION_TOLERANCE.nearDuplicateBoundaryDistanceM).toFixed(3)}
              </div>
            </div>
            <div>
              <div className="font-mono text-[var(--text-muted)] mb-1">Sliver gap max width (m)</div>
              <div className="font-mono text-[var(--text-primary)]">
                {(tolerance.sliverGapMaxWidthM ?? DEFAULT_RECONCILIATION_TOLERANCE.sliverGapMaxWidthM).toFixed(3)}
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* ───── Issue table ───── */}
      <Card>
        <div className="card-header flex items-center justify-between">
          <div className="flex flex-col">
            <span className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase">Validation issues</span>
            <span className="font-semibold text-[var(--text-primary)]">{issues.length} of {scanResult?.issues.length ?? 0} displayed</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Select
              value={filterSeverity}
              onValueChange={v => setFilterSeverity(v as 'all' | 'blocking' | 'advisory')}
            >
              <SelectTrigger className="w-48 text-xs">
                <SelectValue placeholder="Severity" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All severities</SelectItem>
                <SelectItem value="blocking">Blocking (critical)</SelectItem>
                <SelectItem value="advisory">Advisory</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filterStatus}
              onValueChange={v => setFilterStatus(v as 'all' | 'open' | 'reviewed' | 'waived' | 'not_evaluated')}
            >
              <SelectTrigger className="w-48 text-xs">
                <SelectValue placeholder="Resolution status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="open">Open</SelectItem>
                <SelectItem value="reviewed">Reviewed</SelectItem>
                <SelectItem value="waived">Waived</SelectItem>
                <SelectItem value="not_evaluated">Not evaluated</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filterRule}
              onValueChange={v => setFilterRule(v)}
            >
              <SelectTrigger className="w-64 text-xs">
                <SelectValue placeholder="Rule category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {ruleOptions.map(rule => (
                  <SelectItem key={rule} value={rule}>
                    {ruleCategory(rule)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="card-body overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-20">Issue ID</TableHead>
                <TableHead className="w-24">Category</TableHead>
                <TableHead className="w-16">Severity</TableHead>
                <TableHead className="w-16">Status</TableHead>
                <TableHead>Affected features</TableHead>
                <TableHead className="w-48">Message</TableHead>
                <TableHead className="w-20">Resolution</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {issues.map(issue => (
                <TableRow
                  key={issue.issueId}
                  className="cursor-pointer hover:bg-[color-mix(in_srgb,var(--accent)_8%,transparent)]"
                  onClick={() => setSelectedIssue(issue)}
                >
                  <TableCell className="font-mono text-xs text-[var(--text-muted)] truncate max-w-[120px]">
                    {issue.issueId}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-[var(--text-primary)] truncate max-w-[140px]">
                    {ruleCategory(issue.ruleCode)}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {severityBadge(issue.severity)}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {statusBadge(issue.status)}
                  </TableCell>
                  <TableCell className="font-mono text-xs truncate max-w-[160px]">
                    {issue.sourceIds.join(', ')}
                  </TableCell>
                  <TableCell className="text-xs text-[var(--text-primary)] truncate max-w-[260px]">
                    {issue.message}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {issue.status === 'open' ? (
                      <Button size="sm" onClick={(e) => { e.stopPropagation(); openReview(issue, 'review') }} variant="outline">
                        Review
                      </Button>
                    ) : (
                      issue.status === 'waived' ? (
                        <Button size="sm" onClick={(e) => { e.stopPropagation(); openReview(issue, 'reopen') }} variant="outline">
                          Reopen
                        </Button>
                      ) : (
                        <span className="text-[var(--text-muted)]">—</span>
                      )
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {issues.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8 text-[var(--text-muted)]">
                    No issues match the current filters.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* ───── Issue detail panel ───── */}
      <IssueDetailPanel
        issue={selectedIssue}
        openReviewDialog={openReviewDialog}
        setOpenReviewDialog={setOpenReviewDialog}
        reviewAction={reviewAction}
        setReviewAction={setReviewAction}
        reviewReason={reviewReason}
        setReviewReason={setReviewReason}
        onSubmit={submitReview}
        onClose={() => setSelectedIssue(null)}
      />

      {/* ───── QA/QC report summary ───── */}
      <Card className="mt-6">
        <div className="card-body p-4">
          <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-3">QA/QC report summary</div>
          <div className="grid md:grid-cols-3 gap-4">
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase mb-1">Validation coverage</div>
              <div className="font-display text-xl text-[var(--text-primary)]">{stats?.coverage ?? '—'}%</div>
              <div className="text-xs text-[var(--text-muted)] mt-1">
                {stats?.reviewed ?? 0} reviewed + {stats?.waived ?? 0} waived of {stats?.total ?? 0} total
              </div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase mb-1">Open blocking issues</div>
              <div className={`font-display text-xl ${stats?.blocking ?? 0 > 0 ? 'text-[var(--error)]' : 'text-[var(--success)]'}`}>
                {stats?.blocking ?? '—'}
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-1">
                {stats?.blocking ?? 0 > 0 ? 'Draft deliverables blocked — correct source and re-scan' : 'No open blocking issues'}
              </div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase mb-1">Last validation</div>
              <div className="font-mono text-sm text-[var(--text-primary)]">Just now</div>
              <div className="text-xs text-[var(--text-muted)] mt-1">Scan re-run on input change</div>
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            <Button variant="outline" size="sm">
              Export QA/QC report (JSON)
            </Button>
            <Button variant="outline" size="sm">
              Export issue register (CSV)
            </Button>
          </div>
        </div>
      </Card>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Issue detail panel (extracted to keep JSX parsing simple)
// ─────────────────────────────────────────────────────────────────────────────

interface IssueDetailPanelProps {
  issue: DetectionIssue | null
  openReviewDialog: boolean
  setOpenReviewDialog: (open: boolean) => void
  reviewAction: 'review' | 'waive' | 'reopen'
  setReviewAction: (action: 'review' | 'waive' | 'reopen') => void
  reviewReason: string
  setReviewReason: (reason: string) => void
  onSubmit: () => void
  onClose: () => void
}

function IssueDetailPanel({
  issue,
  openReviewDialog,
  setOpenReviewDialog,
  reviewAction,
  setReviewAction,
  reviewReason,
  setReviewReason,
  onSubmit,
  onClose,
}: IssueDetailPanelProps) {
  if (!issue) return null

  const isOpen = openReviewDialog || !!issue

  return (
    <Dialog open={isOpen} onOpenChange={open => {
      if (!open) { onClose(); setOpenReviewDialog(false) }
    }}>
      <DialogContent className="max-w-2xl p-6">
        <DialogHeader>
          <DialogTitle>Issue detail: {ruleCategory(issue.ruleCode)}</DialogTitle>
          <DialogDescription>{issue.message}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 mb-6">
          <div className="grid md:grid-cols-2 gap-4">
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-1">Rule</div>
              <div className="text-sm font-mono text-[var(--text-primary)]">{issue.ruleCode}</div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-1">Version</div>
              <div className="text-sm font-mono text-[var(--text-primary)]">{issue.ruleVersion}</div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-1">Severity</div>
              <div className={`text-sm font-mono font-bold ${severityColor(issue.severity)}`}>
                {issue.severity}
              </div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-1">Status</div>
              <div className="text-sm font-mono text-[var(--text-primary)]">{issue.status}</div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-1">Affected features</div>
              <div className="text-sm font-mono text-[var(--text-primary)] truncate max-w-[200px]">
                {issue.sourceIds.join(', ')}
              </div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-1">Observed result</div>
              <div className="text-sm font-mono text-[var(--text-primary)]">Defect detected — see metrics below</div>
            </div>
          </div>

          {issue.metrics && (
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-2">Measured values</div>
              <div className="grid sm:grid-cols-2 gap-2 text-xs font-mono text-[var(--text-primary)]">
                {Object.entries(issue.metrics).map(([key, value]) => {
                  const num = typeof value === 'number' ? value : Number(value)
                  return (
                    <div key={key} className="flex justify-between border-b border-[var(--border-color)] pb-1">
                      <span className="text-[var(--text-muted)]">{key}</span>
                      <span className="font-mono">{Number.isFinite(num) ? num.toFixed(3) : String(value)}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <div className="mb-6">
            <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-2">Suggested resolution</div>
            <div className="p-3 rounded bg-[color-mix(in_srgb,var(--info)_10%,transparent)] border border-[color-mix(in_srgb,var(--info)_30%,transparent)] text-sm text-[var(--text-primary)]">
              {issue.nextAction}
            </div>
          </div>

          {openReviewDialog && (
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-2">Reviewer decision</div>
              <Select value={reviewAction} onValueChange={setReviewAction}>
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder={reviewAction} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="review">Mark as reviewed (advisory only)</SelectItem>
                  <SelectItem value="waive">Waive (advisory only; blocking not allowed)</SelectItem>
                  <SelectItem value="reopen">Reopen (clear decision)</SelectItem>
                </SelectContent>
              </Select>
              <Input
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
                placeholder="Reason for decision…"
                className="mb-3"
                disabled={reviewAction === 'reopen'}
              />
              <div className="text-xs text-[var(--text-muted)]">
                Blocking (critical) issues cannot be waived without an explicit override —
                correct the source geometry and re-run the scan instead.
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          {openReviewDialog ? (
            <>
              <Button variant="outline" onClick={() => { setOpenReviewDialog(false); onClose() }}>
                Cancel
              </Button>
              <Button onClick={onSubmit} disabled={!reviewReason.trim() && reviewAction !== 'reopen'}>
                Apply decision
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setOpenReviewDialog(true)}>
                Review / waive issue
              </Button>
              {issue.severity === 'blocking' && (
                <Button variant="destructive" onClick={() => setOpenReviewDialog(true)}>
                  Waive blocking issue (requires override)
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
