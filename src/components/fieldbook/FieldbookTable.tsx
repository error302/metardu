'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { Trash2, Download, CheckCircle, Camera, FileSpreadsheet } from 'lucide-react';
import { VirtualizedTable, type ColumnDef } from '@/components/shared/VirtualizedTable';
import { BulkActionToolbar, type BulkAction } from '@/components/shared/BulkActionToolbar';
import { Badge } from '@/components/ui/badge';
import styles from './FieldbookTable.module.css';

/* ------------------------------------------------------------------ */
/*  Fieldbook observation row type                                     */
/* ------------------------------------------------------------------ */

export type ObservationStatus = 'draft' | 'verified' | 'flagged' | 'deleted';

/**
 * Delivery state of a row. Separate from the review status: a row can be
 * saved locally and still need review, or delivered and later superseded.
 */
export type ObservationSyncState = 'pending' | 'saved-local' | 'delivered';

/** Review state of a row. Rejection/supersession never deletes the record. */
export type ObservationReviewState = 'review-required' | 'rejected' | 'superseded';

export interface FieldbookObservation {
  id: string;
  station: string;
  target: string;
  angle: string;
  distance: string;
  height: string;
  remarks: string;
  photos: number;
  status: ObservationStatus;
  /** Optional: where the row is in the local-save / cloud-delivery journey. */
  syncState?: ObservationSyncState;
  /** Optional: review outcome. A rejected or superseded row stays visible. */
  reviewState?: ObservationReviewState;
  /** Why the row was rejected. Shown with the rejected state, never hidden. */
  rejectedReason?: string;
  /** Revision or row that replaced this one. */
  supersededBy?: string;
  /** Optional timestamp of the last local save or delivery. */
  savedAt?: string;
}

/* ------------------------------------------------------------------ */
/*  Status helpers                                                     */
/* ------------------------------------------------------------------ */

type RowStateTone = 'pending' | 'saved' | 'delivered' | 'review' | 'rejected' | 'superseded';

interface RowState {
  key: string;
  label: string;
  detail?: string;
  tone: RowStateTone;
  /** Text glyph, so the state never depends on colour alone. */
  glyph: string;
}

const TONE_CLASS: Record<RowStateTone, string> = {
  pending: styles.statePending,
  saved: styles.stateSaved,
  delivered: styles.stateDelivered,
  review: styles.stateReview,
  rejected: styles.stateRejected,
  superseded: styles.stateSuperseded,
};

const CARD_TONE_CLASS: Record<RowStateTone, string> = {
  pending: styles.cardPending,
  saved: styles.cardSaved,
  delivered: styles.cardDelivered,
  review: styles.cardReview,
  rejected: styles.cardRejected,
  superseded: styles.cardSuperseded,
};

/**
 * Explicit, text-first row states. Delivery and review are reported
 * separately; a rejected or superseded record is never hidden.
 */
export function describeRowStates(obs: FieldbookObservation): RowState[] {
  const states: RowState[] = [];

  if (obs.reviewState === 'rejected' || (obs.status === 'flagged' && obs.rejectedReason)) {
    states.push({
      key: 'review',
      label: 'Rejected',
      detail: obs.rejectedReason || 'Reason not recorded',
      tone: 'rejected',
      glyph: '✕',
    });
  } else if (obs.reviewState === 'superseded' || obs.supersededBy) {
    states.push({
      key: 'review',
      label: 'Superseded',
      detail: obs.supersededBy ? `by ${obs.supersededBy}` : undefined,
      tone: 'superseded',
      glyph: '↻',
    });
  } else if (obs.reviewState === 'review-required' || obs.status === 'flagged') {
    states.push({
      key: 'review',
      label: 'Review required',
      detail: obs.rejectedReason,
      tone: 'review',
      glyph: '!',
    });
  }

  if (obs.syncState === 'pending') {
    states.push({ key: 'sync', label: 'Pending sync', tone: 'pending', glyph: '…' });
  } else if (obs.syncState === 'saved-local') {
    states.push({ key: 'sync', label: 'Saved locally', tone: 'saved', glyph: '▣' });
  } else if (obs.syncState === 'delivered') {
    states.push({ key: 'sync', label: 'Delivered', tone: 'delivered', glyph: '✓' });
  }

  if (states.length === 0) {
    if (obs.status === 'verified') states.push({ key: 'status', label: 'Verified', tone: 'delivered', glyph: '✓' });
    else if (obs.status === 'deleted') states.push({ key: 'status', label: 'Deleted', tone: 'rejected', glyph: '×' });
    else states.push({ key: 'status', label: 'Draft', tone: 'pending', glyph: '○' });
  }

  return states;
}

function StatusBadge({ status }: { status: ObservationStatus }) {
  const map: Record<ObservationStatus, { label: string; glyph: string; className: string }> = {
    draft: {
      label: 'Draft',
      glyph: '○',
      className: 'bg-zinc-700/50 text-zinc-300 border-zinc-600',
    },
    verified: {
      label: 'Verified',
      glyph: '✓',
      className: 'bg-emerald-900/40 text-emerald-400 border-emerald-700',
    },
    flagged: {
      label: 'Flagged',
      glyph: '!',
      className: 'bg-amber-900/40 text-amber-400 border-amber-700',
    },
    deleted: {
      label: 'Deleted',
      glyph: '×',
      className: 'bg-red-900/40 text-red-400 border-red-700',
    },
  };
  const cfg = map[status];
  return (
    <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${cfg.className}`}>
      <span aria-hidden="true">{cfg.glyph}</span>
      {cfg.label}
    </Badge>
  );
}

/* ------------------------------------------------------------------ */
/*  CSV export helper                                                  */
/* ------------------------------------------------------------------ */

function exportObservationsAsCSV(obs: FieldbookObservation[], filename = 'fieldbook-export.csv') {
  const header = 'Station,Target,Angle,Distance,Height,Remarks,Photos,Status';
  const rows = obs.map((o) =>
    [
      o.station,
      o.target,
      o.angle,
      o.distance,
      o.height,
      `"${o.remarks.replace(/"/g, '""')}"`,
      o.photos,
      o.status,
    ].join(','),
  );
  const csv = [header, ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/* ------------------------------------------------------------------ */
/*  Column definitions                                                 */
/* ------------------------------------------------------------------ */

function useFieldbookColumns(): ColumnDef<FieldbookObservation>[] {
  return useMemo(
    () => [
      {
        key: 'station',
        header: 'Station',
        width: 100,
        render: (row) => (
          <span className="font-mono text-[var(--accent)] font-medium">{row.station}</span>
        ),
      },
      {
        key: 'target',
        header: 'Target',
        width: 100,
        render: (row) => <span className="font-mono">{row.target}</span>,
      },
      {
        key: 'angle',
        header: 'Angle',
        width: 120,
        align: 'right',
        render: (row) => <span className="font-mono text-sm">{row.angle}</span>,
      },
      {
        key: 'distance',
        header: 'Distance (m)',
        width: 110,
        align: 'right',
        render: (row) => <span className="font-mono text-sm">{row.distance}</span>,
      },
      {
        key: 'height',
        header: 'Height (m)',
        width: 100,
        align: 'right',
        render: (row) => <span className="font-mono text-sm">{row.height}</span>,
      },
      {
        key: 'remarks',
        header: 'Remarks',
        width: 180,
        render: (row) => (
          <span className="text-[var(--text-muted)] truncate block max-w-[170px]">
            {row.remarks || '—'}
          </span>
        ),
      },
      {
        key: 'photos',
        header: 'Photos',
        width: 70,
        align: 'center',
        render: (row) =>
          row.photos > 0 ? (
            <span className="inline-flex items-center gap-1 text-[var(--accent)]">
              <Camera className="h-3 w-3" />
              {row.photos}
            </span>
          ) : (
            <span className="text-[var(--text-muted)]">—</span>
          ),
      },
      {
        key: 'status',
        header: 'Status',
        width: 90,
        align: 'center',
        render: (row) => <StatusBadge status={row.status} />,
      },
    ],
    [],
  );
}

/* ------------------------------------------------------------------ */
/*  Props                                                              */
/* ------------------------------------------------------------------ */

export interface FieldbookTableProps {
  /** Array of fieldbook observations */
  observations: FieldbookObservation[];
  /** Callback when observations change (after bulk actions) */
  onObservationsChange: (observations: FieldbookObservation[]) => void;
  /** Height of the table viewport (default 500) */
  tableHeight?: number;
  /** Callback when a row is clicked */
  onRowClick?: (obs: FieldbookObservation, index: number) => void;
  /** Optional class */
  className?: string;
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export function FieldbookTable({
  observations,
  onObservationsChange,
  tableHeight = 500,
  onRowClick,
  className,
}: FieldbookTableProps) {
  const columns = useFieldbookColumns();
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());

  /* ---- Derived ---- */
  const activeObservations = useMemo(
    () => observations.filter((o) => o.status !== 'deleted'),
    [observations],
  );

  const selectedCount = selectedRows.size;
  const totalCount = activeObservations.length;

  /* ---- Bulk actions ---- */
  const handleDeleteSelected = useCallback(async () => {
    const updated = observations.map((obs, idx) =>
      selectedRows.has(idx) ? { ...obs, status: 'deleted' as ObservationStatus } : obs,
    );
    onObservationsChange(updated);
    setSelectedRows(new Set());
  }, [observations, selectedRows, onObservationsChange]);

  const handleExportSelected = useCallback(async () => {
    const selectedObs = activeObservations.filter((_, idx) => selectedRows.has(idx));
    if (selectedObs.length === 0) return;
    exportObservationsAsCSV(selectedObs);
    setSelectedRows(new Set());
  }, [activeObservations, selectedRows]);

  const handleVerifySelected = useCallback(async () => {
    const updated = observations.map((obs, idx) =>
      selectedRows.has(idx) && obs.status !== 'deleted'
        ? { ...obs, status: 'verified' as ObservationStatus }
        : obs,
    );
    onObservationsChange(updated);
    setSelectedRows(new Set());
  }, [observations, selectedRows, onObservationsChange]);

  const bulkActions: BulkAction[] = useMemo(
    () => [
      {
        label: 'Delete',
        icon: Trash2,
        variant: 'danger',
        onClick: handleDeleteSelected,
      },
      {
        label: 'Export CSV',
        icon: Download,
        variant: 'default',
        onClick: handleExportSelected,
      },
      {
        label: 'Mark Verified',
        icon: CheckCircle,
        variant: 'default',
        onClick: handleVerifySelected,
      },
    ],
    [handleDeleteSelected, handleExportSelected, handleVerifySelected],
  );

  /* ---- Summary counts ---- */
  const statusCounts = useMemo(() => {
    const counts: Record<ObservationStatus, number> = { draft: 0, verified: 0, flagged: 0, deleted: 0 };
    for (const o of observations) counts[o.status]++;
    return counts;
  }, [observations]);

  const stateCounts = useMemo(() => {
    let pendingSync = 0;
    let delivered = 0;
    let reviewRequired = 0;
    let rejected = 0;
    let superseded = 0;
    for (const o of activeObservations) {
      if (o.syncState === 'pending') pendingSync++;
      if (o.syncState === 'delivered') delivered++;
      if (o.reviewState === 'rejected' || (o.status === 'flagged' && o.rejectedReason)) rejected++;
      else if (o.reviewState === 'superseded' || o.supersededBy) superseded++;
      else if (o.reviewState === 'review-required' || o.status === 'flagged') reviewRequired++;
    }
    return { pendingSync, delivered, reviewRequired, rejected, superseded };
  }, [activeObservations]);

  const toggleRow = useCallback((index: number) => {
    setSelectedRows((previous) => {
      const next = new Set(previous);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }, []);

  const summaryBar = (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)] ${styles.summaryBar}`}
      role="group"
      aria-label="Observation summary"
    >
      <div className="flex items-center gap-1.5">
        <FileSpreadsheet className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
        <span className="font-medium text-[var(--text-primary)]">
          {activeObservations.length}
        </span>{' '}
        observations
      </div>
      <span className="text-[var(--border-color)]" aria-hidden="true">|</span>
      <span>
        <span className="text-emerald-400">{statusCounts.verified}</span> verified
      </span>
      <span>
        <span className="text-zinc-400">{statusCounts.draft}</span> draft
      </span>
      <span>
        <span className="text-amber-400">{statusCounts.flagged}</span> flagged
      </span>
      {stateCounts.reviewRequired > 0 && (
        <span><span className="text-amber-300">{stateCounts.reviewRequired}</span> review required</span>
      )}
      {stateCounts.rejected > 0 && (
        <span><span className="text-red-400">{stateCounts.rejected}</span> rejected</span>
      )}
      {stateCounts.superseded > 0 && (
        <span><span className="text-zinc-300">{stateCounts.superseded}</span> superseded</span>
      )}
      {stateCounts.pendingSync > 0 && (
        <span><span className="text-amber-300">{stateCounts.pendingSync}</span> pending sync</span>
      )}
      {stateCounts.delivered > 0 && (
        <span><span className="text-emerald-400">{stateCounts.delivered}</span> delivered</span>
      )}
      {statusCounts.deleted > 0 && (
        <span>
          <span className="text-red-400">{statusCounts.deleted}</span> deleted
        </span>
      )}
    </div>
  );

  return (
    <div className={`flex min-w-0 flex-col gap-3 ${className ?? ''}`}>
      {/* Screen reader live region for row count updates */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {activeObservations.length} observations displayed
      </div>

      {/* Phone: one readable record per row. No horizontal scroll. */}
      <div className={`md:hidden ${styles.mobileList}`} data-testid="fieldbook-mobile-list">
        {summaryBar}
        {activeObservations.length === 0 ? (
          <p className={styles.mobileEmpty}>No observations recorded yet</p>
        ) : (
          <ul className={styles.mobileCards} aria-label="Fieldbook observation records">
            {activeObservations.map((obs, index) => {
              const states = describeRowStates(obs);
              const tone = states[0]?.tone ?? 'pending';
              return (
                <li
                  key={obs.id}
                  className={`${styles.mobileCard} ${CARD_TONE_CLASS[tone]}`}
                  data-state={tone}
                >
                  <div className={styles.mobileCardHeader}>
                    <div className="min-w-0">
                      <span className={styles.mobileIndex}>#{index + 1}</span>
                      <h3 className={styles.mobileStation}>{obs.station || 'No station'}</h3>
                      {obs.target && <p className={styles.mobileTarget}>Target {obs.target}</p>}
                    </div>
                    <label className={styles.mobileSelect}>
                      <input
                        type="checkbox"
                        checked={selectedRows.has(index)}
                        onChange={() => toggleRow(index)}
                        aria-label={`Select observation ${obs.station || index + 1}`}
                      />
                    </label>
                  </div>

                  <dl className={styles.mobileValues}>
                    <div>
                      <dt>Angle</dt>
                      <dd>{obs.angle || '—'}</dd>
                    </div>
                    <div>
                      <dt>Distance (m)</dt>
                      <dd>{obs.distance || '—'}</dd>
                    </div>
                    <div>
                      <dt>Height (m)</dt>
                      <dd>{obs.height || '—'}</dd>
                    </div>
                    <div>
                      <dt>Photos</dt>
                      <dd>{obs.photos > 0 ? obs.photos : '—'}</dd>
                    </div>
                  </dl>

                  {obs.remarks && <p className={styles.mobileRemarks}>{obs.remarks}</p>}

                  <ul className={styles.stateList} aria-label={`State for ${obs.station || index + 1}`}>
                    {states.map((state) => (
                      <li key={`${obs.id}-${state.key}`} className={`${styles.stateLine} ${TONE_CLASS[state.tone]}`}>
                        <span aria-hidden="true" className={styles.stateGlyph}>{state.glyph}</span>
                        <span>
                          <span className={styles.stateLabel}>{state.label}</span>
                          {state.detail && <span className={styles.stateDetail}> — {state.detail}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {onRowClick && (
                    <div className={styles.mobileActions}>
                      <button
                        type="button"
                        className={styles.mobileAction}
                        onClick={() => onRowClick(obs, index)}
                      >
                        Open record
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Tablet/desktop: keep the dense table. */}
      <div className="hidden md:block">{summaryBar}</div>
      <div
        className="hidden min-w-0 md:flex md:flex-col md:gap-3"
        role="table"
        aria-label="Fieldbook observations table"
        aria-rowcount={activeObservations.length}
        aria-colcount={columns.length + (selectedRows.size > 0 ? 1 : 0)}
      >
        <VirtualizedTable<FieldbookObservation>
          rows={activeObservations}
          columns={columns}
          tableHeight={tableHeight}
          selectable
          selectedRows={selectedRows}
          onSelectionChange={setSelectedRows}
          onRowClick={onRowClick}
          rowKey={(row) => row.id}
          emptyMessage="No observations recorded yet"
          aria-label="Observation data rows"
        />
      </div>

      {/* Bulk action toolbar (appears when rows are selected) */}
      <BulkActionToolbar
        selectedCount={selectedCount}
        totalCount={totalCount}
        actions={bulkActions}
        onClearSelection={() => setSelectedRows(new Set())}
      />
    </div>
  );
}

export default FieldbookTable;
