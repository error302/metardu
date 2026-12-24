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

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/shared/PageHeader'
import { useTr } from '@/lib/i18n/client'
import { downloadCSV, toCSV } from '@/lib/export/helpers'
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

const RULE_CATEGORY_KEYS: Record<string, string> = {
  'cadastral.duplicate.exact_polygon': 'duplicateGeometry',
  'cadastral.duplicate.near_polygon': 'nearDuplicateGeometry',
  'cadastral.duplicate.parcel_number': 'duplicateParcelNumber',
  'cadastral.duplicate.near_identifier': 'similarIdentifier',
  'cadastral.duplicate.point': 'duplicatePoint',
  'cadastral.topology.sliver_gap': 'sliverGap',
  'cadastral.topology.overlap': 'interiorOverlap',
  'cadastral.register.missing_number': 'missingParcelNumber',
  'cadastral.geometry.degenerate': 'degenerateRing',
}

type Translator = ReturnType<typeof useTr>

function severityColor(severity: string): string {
  return severity === 'blocking' ? 'var(--error)' : 'var(--warning)'
}

function severityBadge(severity: string, tr: Translator) {
  return (
    <Badge
      variant={severity === 'blocking' ? 'destructive' : 'secondary'}
      className="font-mono text-[10px] uppercase tracking-[0.06em]"
    >
      {severity === 'blocking'
        ? tr('reconciliation.severities.critical')
        : tr('reconciliation.severities.advisory')}
    </Badge>
  )
}

function statusBadge(status: string, tr: Translator) {
  const variants: Record<string, string> = {
    open: 'bg-[color-mix(in_srgb,var(--warning)_15%,transparent)] text-[var(--warning)]',
    reviewed: 'bg-[color-mix(in_srgb,var(--success)_15%,transparent)] text-[var(--success)]',
    waived: 'bg-[color-mix(in_srgb,var(--text-muted)_15%,transparent)] text-[var(--text-muted)]',
    not_evaluated: 'bg-[color-mix(in_srgb,var(--text-muted)_10%,transparent)] text-[var(--text-muted)]',
  }
  return (
    <Badge variant="secondary" className={`font-mono text-[10px] uppercase tracking-[0.06em] ${variants[status] ?? ''}`}>
      {tr(`reconciliation.statusLabels.${status}`)}
    </Badge>
  )
}

function ruleCategory(ruleCode: string, tr: Translator): string {
  const key = RULE_CATEGORY_KEYS[ruleCode]
  return key ? tr(`reconciliation.ruleCategories.${key}`) : ruleCode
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
  /** When the route already supplies a page header, skip the inner title block. */
  embedded?: boolean
}

export function ReconciliationDashboard({
  records: recordsProp = DEMO_RECORDS,
  tolerance: toleranceProp,
  scopeByBlock = false,
  embedded = false,
}: ReconciliationDashboardProps) {
  const tr = useTr()
  const [records] = useState<ParcelSourceRecord[]>(recordsProp)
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
  useEffect(() => {
    runScan()
  }, [runScan])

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

  // Exports are snapshots of this browser review, not an approved legal survey.
  const exportReport = () => {
    if (!scanResult) return
    const payload = {
      document: 'metardu.cadastral-reconciliation.draft',
      status: 'draft_for_professional_review',
      source: recordsProp === DEMO_RECORDS ? 'synthetic_demo' : 'supplied_records',
      generatedAt: new Date().toISOString(),
      recordCount: records.length,
      tolerance: { ...DEFAULT_RECONCILIATION_TOLERANCE, ...tolerance },
      scopeByBlock,
      issues: scanResult.issues,
      notEvaluated: scanResult.notEvaluated,
      byRule: scanResult.byRule,
      summary: stats,
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'cadastral-reconciliation-draft.json'
    link.click()
    URL.revokeObjectURL(url)
  }

  const exportRegister = () => {
    if (!scanResult) return
    const rows = scanResult.issues.map(issue => [
      issue.issueId, issue.ruleCode, issue.severity, issue.status,
      issue.sourceIds.join('; '), issue.message, issue.nextAction,
    ])
    for (const entry of scanResult.notEvaluated) {
      rows.push(['', entry.ruleCode, '', 'not_evaluated', entry.sourceIds.join('; '), entry.reason, ''])
    }
    downloadCSV(toCSV(
      ['Issue ID', 'Rule', 'Severity', 'Status', 'Source IDs', 'Message', 'Next action'],
      rows,
    ), 'cadastral-issue-register-draft.csv')
  }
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

  return (
    <div className={embedded ? undefined : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-10'}>
      {!embedded && (
        <PageHeader
          title={tr('reconciliation.title')}
          subtitle={tr('reconciliation.subtitle')}
          reference={tr('reconciliation.reference')}
          badge="QA/QC"
        />
      )}

      {/* Demo notice */}
      <div className="mb-6 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
        {tr('reconciliation.demoNotice')}
      </div>

      {/* ───── Dashboard stats ───── */}
      <div className="grid md:grid-cols-3 gap-4 mb-6">
        <Card>
          <div className="card-body p-4">
            <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1">{tr('reconciliation.totalFeatures')}</div>
            <div className="font-display text-2xl text-[var(--text-primary)]">{records.length}</div>
          </div>
        </Card>
        <Card>
          <div className="card-body p-4">
            <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1">{tr('reconciliation.passed')}</div>
            <div className="font-display text-2xl text-[var(--success)]">
              {stats ? Math.max(0, records.length - stats.total) : '—'}
            </div>
          </div>
        </Card>
        <Card>
          <div className="card-body p-4">
            <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1">{tr('reconciliation.failed')}</div>
            <div className="font-display text-2xl text-[var(--error)]">{stats?.total ?? '—'}</div>
          </div>
        </Card>
        <Card>
          <div className="card-body p-4">
            <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1">{tr('reconciliation.criticalOpen')}</div>
            <div className="font-display text-2xl text-[var(--error)]">{stats?.blocking ?? '—'}</div>
          </div>
        </Card>
        <Card>
          <div className="card-body p-4">
            <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1">{tr('reconciliation.warningsOpen')}</div>
            <div className="font-display text-2xl text-[var(--warning)]">{stats?.advisory ?? '—'}</div>
          </div>
        </Card>
        <Card>
          <div className="card-body p-4">
            <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-1">{tr('reconciliation.unverified')}</div>
            <div className="font-display text-2xl text-[var(--text-muted)]">{stats?.notEvaluated ?? '—'}</div>
          </div>
        </Card>
      </div>

      {/* ───── Scan controls ───── */}
      <Card className="mb-6">
        <div className="card-body p-4">
          <div className="flex flex-wrap items-center gap-4 mb-4">
            <Button onClick={runScan} className="btn-primary">
              {tr('reconciliation.rerun')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setTolerance({})}>
              {tr('reconciliation.resetTolerances')}
            </Button>
            <Badge variant="secondary" className="font-mono text-[10px]">
              {tr('reconciliation.tolerances', { values: JSON.stringify(tolerance ?? DEFAULT_RECONCILIATION_TOLERANCE) })}
            </Badge>
          </div>
          <div className="grid md:grid-cols-3 gap-4 text-xs">
            <div>
              <div className="font-mono text-[var(--text-muted)] mb-1">{tr('reconciliation.nearDupAreaRatio')}</div>
              <div className="font-mono text-[var(--text-primary)]">
                {(tolerance.nearDuplicateAreaRatio ?? DEFAULT_RECONCILIATION_TOLERANCE.nearDuplicateAreaRatio).toFixed(3)}
              </div>
            </div>
            <div>
              <div className="font-mono text-[var(--text-muted)] mb-1">{tr('reconciliation.nearDupBoundaryDist')}</div>
              <div className="font-mono text-[var(--text-primary)]">
                {(tolerance.nearDuplicateBoundaryDistanceM ?? DEFAULT_RECONCILIATION_TOLERANCE.nearDuplicateBoundaryDistanceM).toFixed(3)}
              </div>
            </div>
            <div>
              <div className="font-mono text-[var(--text-muted)] mb-1">{tr('reconciliation.sliverGapMaxWidth')}</div>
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
            <span className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase">{tr('reconciliation.validationIssues')}</span>
            <span className="font-semibold text-[var(--text-primary)]">{tr('reconciliation.displayedCount', { shown: issues.length, total: scanResult?.issues.length ?? 0 })}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Select
              value={filterSeverity}
              onValueChange={v => setFilterSeverity(v as 'all' | 'blocking' | 'advisory')}
            >
              <SelectTrigger aria-label={tr('reconciliation.severityPlaceholder')} className="w-48 text-xs">
                <SelectValue placeholder={tr('reconciliation.severityPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr('reconciliation.allSeverities')}</SelectItem>
                <SelectItem value="blocking">{tr('reconciliation.blockingCritical')}</SelectItem>
                <SelectItem value="advisory">{tr('reconciliation.advisory')}</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filterStatus}
              onValueChange={v => setFilterStatus(v as 'all' | 'open' | 'reviewed' | 'waived' | 'not_evaluated')}
            >
              <SelectTrigger aria-label={tr('reconciliation.resolutionStatus')} className="w-48 text-xs">
                <SelectValue placeholder={tr('reconciliation.resolutionStatus')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr('reconciliation.all')}</SelectItem>
                <SelectItem value="open">{tr('reconciliation.open')}</SelectItem>
                <SelectItem value="reviewed">{tr('reconciliation.reviewed')}</SelectItem>
                <SelectItem value="waived">{tr('reconciliation.waived')}</SelectItem>
                <SelectItem value="not_evaluated">{tr('reconciliation.notEvaluated')}</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filterRule}
              onValueChange={v => setFilterRule(v)}
            >
              <SelectTrigger aria-label={tr('reconciliation.ruleCategoryPlaceholder')} className="w-64 text-xs">
                <SelectValue placeholder={tr('reconciliation.ruleCategoryPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr('reconciliation.allCategories')}</SelectItem>
                {ruleOptions.map(rule => (
                  <SelectItem key={rule} value={rule}>
                    {ruleCategory(rule, tr)}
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
                <TableHead className="w-20">{tr('reconciliation.headIssueId')}</TableHead>
                <TableHead className="w-24">{tr('reconciliation.headCategory')}</TableHead>
                <TableHead className="w-16">{tr('reconciliation.headSeverity')}</TableHead>
                <TableHead className="w-16">{tr('reconciliation.headStatus')}</TableHead>
                <TableHead>{tr('reconciliation.headAffected')}</TableHead>
                <TableHead className="w-48">{tr('reconciliation.headMessage')}</TableHead>
                <TableHead className="w-20">{tr('reconciliation.headResolution')}</TableHead>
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
                    {ruleCategory(issue.ruleCode, tr)}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {severityBadge(issue.severity, tr)}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {statusBadge(issue.status, tr)}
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
                        {tr('reconciliation.review')}
                      </Button>
                    ) : (
                      issue.status === 'waived' ? (
                        <Button size="sm" onClick={(e) => { e.stopPropagation(); openReview(issue, 'reopen') }} variant="outline">
                          {tr('reconciliation.reopen')}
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
                    {tr('reconciliation.noFilterMatch')}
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
          <div className="font-mono text-[10px] text-[var(--text-muted)] tracking-[0.06em] uppercase mb-3">{tr('reconciliation.reportSummary')}</div>
          <div className="grid md:grid-cols-3 gap-4">
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase mb-1">{tr('reconciliation.validationCoverage')}</div>
              <div className="font-display text-xl text-[var(--text-primary)]">{stats?.coverage ?? '—'}%</div>
              <div className="text-xs text-[var(--text-muted)] mt-1">
                {tr('reconciliation.coverageDetail', {
                  reviewed: stats?.reviewed ?? 0,
                  waived: stats?.waived ?? 0,
                  total: stats?.total ?? 0,
                })}
              </div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase mb-1">{tr('reconciliation.openBlocking')}</div>
              <div className={`font-display text-xl ${stats?.blocking ?? 0 > 0 ? 'text-[var(--error)]' : 'text-[var(--success)]'}`}>
                {stats?.blocking ?? '—'}
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-1">
                {stats?.blocking ?? 0 > 0 ? tr('reconciliation.blockingBlocked') : tr('reconciliation.noOpenBlocking')}
              </div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase mb-1">{tr('reconciliation.lastValidation')}</div>
              <div className="font-mono text-sm text-[var(--text-primary)]">{tr('reconciliation.justNow')}</div>
              <div className="text-xs text-[var(--text-muted)] mt-1">{tr('reconciliation.rerunOnChange')}</div>
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            <Button variant="outline" size="sm" disabled={!scanResult} onClick={exportReport}>
              {tr('reconciliation.exportReport')}
            </Button>
            <Button variant="outline" size="sm" disabled={!scanResult} onClick={exportRegister}>
              {tr('reconciliation.exportRegister')}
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
  const tr = useTr()
  if (!issue) return null

  const isOpen = openReviewDialog || !!issue

  return (
    <Dialog open={isOpen} onOpenChange={open => {
      if (!open) { onClose(); setOpenReviewDialog(false) }
    }}>
      <DialogContent className="max-w-2xl p-6">
        <DialogHeader>
          <DialogTitle>{tr('reconciliation.issueDetail', { category: ruleCategory(issue.ruleCode, tr) })}</DialogTitle>
          <DialogDescription>{issue.message}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 mb-6">
          <div className="grid md:grid-cols-2 gap-4">
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-1">{tr('reconciliation.rule')}</div>
              <div className="text-sm font-mono text-[var(--text-primary)]">{issue.ruleCode}</div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-1">{tr('reconciliation.version')}</div>
              <div className="text-sm font-mono text-[var(--text-primary)]">{issue.ruleVersion}</div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-1">{tr('reconciliation.headSeverity')}</div>
              <div className={`text-sm font-mono font-bold ${severityColor(issue.severity)}`}>
                {issue.severity}
              </div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-1">{tr('reconciliation.status')}</div>
              <div className="text-sm font-mono text-[var(--text-primary)]">{issue.status}</div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-1">{tr('reconciliation.affectedFeatures')}</div>
              <div className="text-sm font-mono text-[var(--text-primary)] truncate max-w-[200px]">
                {issue.sourceIds.join(', ')}
              </div>
            </div>
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-1">{tr('reconciliation.observedResult')}</div>
              <div className="text-sm font-mono text-[var(--text-primary)]">{tr('reconciliation.defectDetected')}</div>
            </div>
          </div>

          {issue.metrics && (
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-2">{tr('reconciliation.measuredValues')}</div>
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
            <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-2">{tr('reconciliation.suggestedResolution')}</div>
            <div className="p-3 rounded bg-[color-mix(in_srgb,var(--info)_10%,transparent)] border border-[color-mix(in_srgb,var(--info)_30%,transparent)] text-sm text-[var(--text-primary)]">
              {issue.nextAction}
            </div>
          </div>

          {openReviewDialog && (
            <div className="p-3 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)]">
              <div className="font-mono text-[9px] text-[var(--text-muted)] uppercase tracking-wider mb-2">{tr('reconciliation.reviewerDecision')}</div>
              <Select value={reviewAction} onValueChange={setReviewAction}>
                <SelectTrigger className="text-xs" aria-label={tr('reconciliation.reviewerDecision')}>
                  <SelectValue placeholder={reviewAction} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="review">{tr('reconciliation.markReviewed')}</SelectItem>
                  <SelectItem value="waive">{tr('reconciliation.waiveOption')}</SelectItem>
                  <SelectItem value="reopen">{tr('reconciliation.reopenOption')}</SelectItem>
                </SelectContent>
              </Select>
              <Input
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
                placeholder={tr('reconciliation.reasonPlaceholder')}
                className="mb-3"
                disabled={reviewAction === 'reopen'}
              />
              <div className="text-xs text-[var(--text-muted)]">
                {tr('reconciliation.blockingWaiverNote')}
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          {openReviewDialog ? (
            <>
              <Button variant="outline" onClick={() => { setOpenReviewDialog(false); onClose() }}>
                {tr('common.cancel')}
              </Button>
              <Button onClick={onSubmit} disabled={!reviewReason.trim() && reviewAction !== 'reopen'}>
                {tr('reconciliation.applyDecision')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setOpenReviewDialog(true)}>
                {tr('reconciliation.reviewWaiveIssue')}
              </Button>
              {issue.severity === 'blocking' && (
                <Button variant="destructive" onClick={() => setOpenReviewDialog(true)}>
                  {tr('reconciliation.waiveBlockingIssue')}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
