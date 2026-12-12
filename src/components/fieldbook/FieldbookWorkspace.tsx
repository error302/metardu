'use client';

/**
 * FieldbookWorkspace
 * -------------------
 * Method-first desktop fieldbook workspace.
 *
 *   Toolbar (full width): method (book vs point capture), panel toggles
 *   Left (3 cols):        Project & settings sidebar
 *   Center (6 cols):      Data entry table area
 *   Right (3 cols):       Live Computation Panel — real-time results
 *
 * No method is selected by default. When a method is supplied it is
 * authoritative; without one the existing surveyType-driven behaviour is
 * preserved. Panel visibility is remembered per browser.
 *
 * The Live Computation Panel shows survey-type-specific computed results
 * as data is entered, giving instant feedback without needing to
 * click "Compute".
 */

import { useEffect, useState, type ReactNode } from 'react';
import {
  MapPin,
  Ruler,
  Waves,
  Pickaxe,
  CheckCircle2,
  AlertTriangle,
  TrendingUp,
  Crosshair,
  BarChart3,
  Activity,
  Eye,
  EyeOff,
} from 'lucide-react';
import { bearingToString } from '@/lib/engine/angles';
import {
  bookMethods,
  captureMethods,
  getFieldbookMethod,
  type FieldbookMethodDescriptor,
  type FieldbookMethodId,
} from '@/lib/fieldbook/bookMethods';

// ─── Types ──────────────────────────────────────────────────────────────

export type FieldbookType = 'leveling' | 'traverse' | 'control' | 'hydrographic' | 'mining';

interface LiveReadingRow {
  station: string
  bs?: number | null
  is?: number | null
  fs?: number | null
  rise?: number | null
  fall?: number | null
  reducedLevel?: number | null
}
interface LiveLegRow {
  to: string
  from?: string
  easting?: number
  northing?: number
  adjEasting?: number
  adjNorthing?: number
  bearingDMS?: string
}
interface LiveComputedRow {
  pointId?: string
  soundingId?: string
  bearingNum?: number
  depth?: number
  corrected?: number
  computed?: { easting: number; northing: number; elevation?: number | null }
}
interface LiveComputed {
  ok: boolean
  errors?: string[]
  mode?: 'open' | 'closed'
  raw?: { legs: LiveLegRow[] }
  adjusted?: {
    legs: LiveLegRow[]
    linearError: number
    totalDistance: number
    closingErrorE: number
    closingErrorN: number
  }
  calc?: {
    readings: LiveReadingRow[]
    misclosure?: number
    allowableMisclosure?: number
    arithmeticCheck?: boolean
  }
  rows?: LiveComputedRow[]
}

interface LiveComputationPanelProps {
  surveyType: FieldbookType;
  computed: LiveComputed;
  rows: Array<{ id: string; [key: string]: string }>;
  stationInfo?: { name: string; e: string; n: string; z: string };
}

interface FieldbookWorkspaceProps {
  /** Content for the left sidebar */
  sidebar: ReactNode;

  /** Content for the center data entry area */
  dataEntry: ReactNode;

  /** Current survey type */
  surveyType: FieldbookType;

  /** Computed results from the page */
  computed: LiveComputed;

  /** Current rows */
  rows: Array<{ id: string; [key: string]: string }>;

  /** Station info (for control/mining) */
  stationInfo?: { name: string; e: string; n: string; z: string };

  /**
   * Active survey method from the fieldbook registry. Optional: without it
   * the workspace keeps its surveyType-driven behaviour. There is no default
   * method, so levelling is never implied.
   */
  method?: FieldbookMethodId | null;

  /** Called when the surveyor chooses a method in the toolbar. */
  onMethodChange?: (method: FieldbookMethodId) => void;
}

/** Persisted panel preferences. Values are '1' (open) or '0' (closed). */
const COMPUTATION_PANEL_KEY = 'metardu:fieldbook:computation-panel';
const SETTINGS_PANEL_KEY = 'metardu:fieldbook:settings-panel';

function readStoredPanel(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch {
    // Storage can be unavailable (private mode, quota); the default stands.
  }
  return fallback;
}

function writeStoredPanel(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // Remembering a preference is optional; never block the workspace.
  }
}

/** Book methods that map onto the existing live-computation survey types. */
const METHOD_SURVEY_TYPE: Partial<Record<FieldbookMethodId, FieldbookType>> = {
  leveling: 'leveling',
  traverse: 'traverse',
  control: 'control',
};

/** Static class names: Tailwind cannot see a computed `lg:col-span-${n}`. */
const CENTER_SPAN: Record<number, string> = {
  6: 'lg:col-span-6',
  9: 'lg:col-span-9',
  12: 'lg:col-span-12',
};

// ─── Helper: format number safely ───────────────────────────────────────

function fmt(val: number | undefined | null, decimals = 4): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(decimals);
}

// ─── Live Computation Panel Sections ────────────────────────────────────

function LevelingLivePanel({ computed }: { computed: LiveComputed }) {
  if (!computed?.ok) {
    return (
      <div className="p-3 bg-red-500/5 border border-red-500/20 rounded-lg text-xs text-red-400">
        <div className="flex items-center gap-1.5 font-semibold mb-1">
          <AlertTriangle className="w-3.5 h-3.5" />
          Calculation Errors
        </div>
        {computed?.errors?.map((e: string, i: number) => (
          <div key={i} className="ml-4 list-item text-red-400/80">{e}</div>
        )) ?? <div className="text-[var(--text-muted)]">Enter data to see results</div>}
      </div>
    );
  }

  const calc = computed.calc;
  const lastReading = calc?.readings?.[calc.readings.length - 1];
  const setups = calc?.readings?.filter((r: LiveReadingRow) => r.station !== 'BM').length ?? 0;

  return (
    <div className="space-y-3">
      {/* Status */}
      <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
        <span className="text-xs font-semibold text-emerald-400">Valid computation</span>
      </div>

      {/* Key metrics */}
      <div className="grid grid-cols-1 gap-2">
        <MetricCard
          icon={<TrendingUp className="w-3.5 h-3.5 text-[var(--accent)]" />}
          label="Current RL"
          value={fmt(lastReading?.reducedLevel)}
          unit="m"
        />
        <MetricCard
          icon={<Ruler className="w-3.5 h-3.5 text-[var(--accent)]" />}
          label="Misclosure"
          value={fmt(calc?.misclosure)}
          unit="m"
          status={Math.abs(calc?.misclosure ?? 0) <= (calc?.allowableMisclosure ?? 0) ? 'pass' : 'fail'}
        />
        <MetricCard
          icon={<BarChart3 className="w-3.5 h-3.5 text-[var(--accent)]" />}
          label="Allowable"
          value={`\u00B1${fmt(calc?.allowableMisclosure)}`}
          unit="m"
        />
        <MetricCard
          icon={<Activity className="w-3.5 h-3.5 text-[var(--accent)]" />}
          label="Setups"
          value={String(setups)}
          unit="stations"
        />
      </div>

      {/* Arithmetic check */}
      <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]">
        <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold mb-1">
          Arithmetic Check
        </div>
        <div className={`font-mono text-sm font-bold ${calc?.arithmeticCheck ? 'text-emerald-400' : 'text-red-400'}`}>
          {calc?.arithmeticCheck ? 'PASS' : 'FAIL'}
        </div>
      </div>

      {/* RL History Mini-Chart */}
      {calc && calc.readings.length > 1 && (
        <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold mb-2">
            RL Profile
          </div>
          <div className="flex items-end gap-0.5 h-16">
            {calc.readings
              .filter((r: LiveReadingRow) => r.station !== 'BM')
              .map((r: LiveReadingRow, i: number) => {
                const rl = r.reducedLevel ?? 0;
                const allRLs = calc.readings
                  .filter((rr: LiveReadingRow) => rr.station !== 'BM')
                  .map((rr: LiveReadingRow) => rr.reducedLevel ?? 0);
                const min = Math.min(...allRLs);
                const max = Math.max(...allRLs);
                const range = max - min || 1;
                const height = ((rl - min) / range) * 100;
                return (
                  <div
                    key={i}
                    className="flex-1 bg-[color-mix(in_srgb,var(--accent)_60%,transparent)] rounded-t-sm min-w-[4px] transition-all"
                    style={{ height: `${Math.max(4, height)}%` }}
                    title={`${r.station}: ${fmt(rl)} m`}
                  />
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}

function TraverseLivePanel({ computed }: { computed: LiveComputed }) {
  if (!computed?.ok) {
    return (
      <div className="p-3 bg-red-500/5 border border-red-500/20 rounded-lg text-xs text-red-400">
        <div className="flex items-center gap-1.5 font-semibold mb-1">
          <AlertTriangle className="w-3.5 h-3.5" />
          Calculation Errors
        </div>
        {computed?.errors?.map((e: string, i: number) => (
          <div key={i} className="ml-4 list-item text-red-400/80">{e}</div>
        )) ?? <div className="text-[var(--text-muted)]">Enter data to see results</div>}
      </div>
    );
  }

  const isOpen = computed.mode === 'open';
  const legs = isOpen ? computed.raw?.legs : computed.adjusted?.legs;
  const lastLeg = legs?.[legs.length - 1];

  return (
    <div className="space-y-3">
      {isOpen && (
        <div className="p-3 bg-amber-500/5 border border-amber-500/20 rounded-lg text-xs text-amber-400">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="w-3.5 h-3.5" />
            Open Traverse
          </div>
          <p className="mt-1 text-amber-400/70">No closing check. Not recommended for legal surveys (Reg 67).</p>
        </div>
      )}

      {!isOpen && computed.adjusted && (
        <>
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-semibold text-emerald-400">Adjusted</span>
          </div>

          <div className="grid grid-cols-1 gap-2">
            <MetricCard
              icon={<Ruler className="w-3.5 h-3.5 text-[var(--accent)]" />}
              label="Linear Error"
              value={fmt(computed.adjusted.linearError)}
              unit="m"
            />
            <MetricCard
              icon={<Crosshair className="w-3.5 h-3.5 text-[var(--accent)]" />}
              label="Precision Ratio"
              value={`1 : ${Math.max(1, Math.round(Number(computed.adjusted.totalDistance) / Math.max(1e-12, Number(computed.adjusted.linearError)))).toLocaleString()}`}
              status={Number(computed.adjusted.linearError) / Math.max(1, Number(computed.adjusted.totalDistance)) < 1 / 5000 ? 'pass' : 'fail'}
            />
            <MetricCard
              icon={<MapPin className="w-3.5 h-3.5 text-[var(--accent)]" />}
              label="Closing Error E"
              value={fmt(computed.adjusted.closingErrorE)}
              unit="m"
            />
            <MetricCard
              icon={<MapPin className="w-3.5 h-3.5 text-[var(--accent)]" />}
              label="Closing Error N"
              value={fmt(computed.adjusted.closingErrorN)}
              unit="m"
            />
          </div>
        </>
      )}

      {/* Last point coordinates */}
      {lastLeg && (
        <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold mb-2">
            Latest Coordinates
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-muted)]">Station</span>
              <span className="font-mono text-[var(--text-primary)]">{lastLeg.to || '—'}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-muted)]">Easting</span>
              <span className="font-mono text-[var(--accent)]">{fmt(lastLeg.easting ?? lastLeg.adjEasting)}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-muted)]">Northing</span>
              <span className="font-mono text-[var(--accent)]">{fmt(lastLeg.northing ?? lastLeg.adjNorthing)}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-muted)]">Bearing</span>
              <span className="font-mono text-[var(--text-secondary)]">{lastLeg.bearingDMS || '—'}</span>
            </div>
          </div>
        </div>
      )}

      {/* Coordinate table */}
      {legs && legs.length > 0 && (
        <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold mb-2">
            All Points
          </div>
          <div className="max-h-48 overflow-y-auto custom-scrollbar space-y-1">
            {legs.map((leg: LiveLegRow, i: number) => (
              <div key={i} className="flex items-center gap-2 text-[10px] py-1 border-b border-[color-mix(in_srgb,var(--border-color)_50%,transparent)] last:border-0">
                <span className="w-16 text-[var(--text-primary)] font-semibold truncate">{leg.to || '—'}</span>
                <span className="flex-1 font-mono text-[var(--accent)]">{fmt(leg.easting ?? leg.adjEasting)}</span>
                <span className="flex-1 font-mono text-[var(--accent)]">{fmt(leg.northing ?? leg.adjNorthing)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ControlLivePanel({ computed, stationInfo }: { computed: LiveComputed; stationInfo?: { name: string; e: string; n: string; z: string } }) {
  if (!computed?.ok) {
    return (
      <div className="p-3 bg-red-500/5 border border-red-500/20 rounded-lg text-xs text-red-400">
        <div className="flex items-center gap-1.5 font-semibold mb-1">
          <AlertTriangle className="w-3.5 h-3.5" />
          Calculation Errors
        </div>
        {computed?.errors?.map((e: string, i: number) => (
          <div key={i} className="ml-4 list-item text-red-400/80">{e}</div>
        )) ?? <div className="text-[var(--text-muted)]">Enter station & data to compute</div>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
        <span className="text-xs font-semibold text-emerald-400">All points computed</span>
      </div>

      {/* Station info */}
      {stationInfo && (
        <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold mb-1">
            Instrument Station
          </div>
          <div className="text-sm font-semibold text-[var(--accent)]">{stationInfo.name || '—'}</div>
          <div className="text-xs text-[var(--text-secondary)] font-mono mt-0.5">
            E: {stationInfo.e || '—'}  N: {stationInfo.n || '—'}  RL: {stationInfo.z || '—'}
          </div>
        </div>
      )}

      {/* Computed coordinates for each radiation */}
      <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]">
        <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold mb-2">
          Radiated Points
        </div>
        <div className="max-h-64 overflow-y-auto custom-scrollbar space-y-2">
          {computed.rows?.map((row: LiveComputedRow, i: number) => (
            <div
              key={i}
              className="p-2 rounded-lg bg-[color-mix(in_srgb,var(--bg-primary)_50%,transparent)] border border-[color-mix(in_srgb,var(--border-color)_50%,transparent)]"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--accent)]">{row.pointId || `P${i + 1}`}</span>
                {row.bearingNum != null && (
                  <span className="text-[10px] font-mono text-[var(--text-muted)]">
                    {bearingToString(row.bearingNum)}
                  </span>
                )}
              </div>
              {row.computed ? (
                <div className="grid grid-cols-3 gap-1 mt-1">
                  <div>
                    <div className="text-[8px] text-[var(--text-muted)] uppercase">E</div>
                    <div className="text-[10px] font-mono text-[var(--text-primary)]">{fmt(row.computed.easting)}</div>
                  </div>
                  <div>
                    <div className="text-[8px] text-[var(--text-muted)] uppercase">N</div>
                    <div className="text-[10px] font-mono text-[var(--text-primary)]">{fmt(row.computed.northing)}</div>
                  </div>
                  <div>
                    <div className="text-[8px] text-[var(--text-muted)] uppercase">RL</div>
                    <div className="text-[10px] font-mono text-[var(--text-primary)]">{fmt(row.computed.elevation)}</div>
                  </div>
                </div>
              ) : (
                <div className="text-[10px] text-[var(--text-muted)] mt-1">Incomplete data</div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function HydroLivePanel({ computed }: { computed: LiveComputed }) {
  if (!computed?.ok) {
    return (
      <div className="p-3 bg-red-500/5 border border-red-500/20 rounded-lg text-xs text-red-400">
        <div className="flex items-center gap-1.5 font-semibold mb-1">
          <AlertTriangle className="w-3.5 h-3.5" />
          Calculation Errors
        </div>
        {computed?.errors?.map((e: string, i: number) => (
          <div key={i} className="ml-4 list-item text-red-400/80">{e}</div>
        )) ?? <div className="text-[var(--text-muted)]">Enter sounding data</div>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
        <span className="text-xs font-semibold text-emerald-400">All soundings processed</span>
      </div>

      <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]">
        <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold mb-2">
          Reduced Depths (Tide Corrected)
        </div>
        <div className="max-h-64 overflow-y-auto custom-scrollbar space-y-1">
          {computed.rows?.map((row: LiveComputedRow, i: number) => (
            <div key={i} className="flex items-center justify-between text-xs py-1 border-b border-[color-mix(in_srgb,var(--border-color)_50%,transparent)] last:border-0">
              <span className="text-[var(--text-primary)] font-semibold">{row.soundingId || `S${i + 1}`}</span>
              <div className="flex items-center gap-3">
                <span className="text-[var(--text-muted)]">Raw: <span className="font-mono">{row.depth}</span></span>
                <span className="text-[var(--accent)] font-mono font-semibold">
                  {row.corrected != null ? fmt(row.corrected) : '—'} m
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function MiningLivePanel({ computed, stationInfo }: { computed: LiveComputed; stationInfo?: { name: string; e: string; n: string; z: string } }) {
  if (!computed?.ok) {
    return (
      <div className="p-3 bg-red-500/5 border border-red-500/20 rounded-lg text-xs text-red-400">
        <div className="flex items-center gap-1.5 font-semibold mb-1">
          <AlertTriangle className="w-3.5 h-3.5" />
          Calculation Errors
        </div>
        {computed?.errors?.map((e: string, i: number) => (
          <div key={i} className="ml-4 list-item text-red-400/80">{e}</div>
        )) ?? <div className="text-[var(--text-muted)]">Enter station & data to compute</div>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
        <span className="text-xs font-semibold text-emerald-400">All points computed</span>
      </div>

      {stationInfo && (
        <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold mb-1">
            Mining Station
          </div>
          <div className="text-sm font-semibold text-[var(--accent)]">{stationInfo.name || '—'}</div>
          <div className="text-xs text-[var(--text-secondary)] font-mono mt-0.5">
            E: {stationInfo.e || '—'}  N: {stationInfo.n || '—'}  RL: {stationInfo.z || '—'}
          </div>
        </div>
      )}

      <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]">
        <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold mb-2">
          Computed Points
        </div>
        <div className="max-h-64 overflow-y-auto custom-scrollbar space-y-2">
          {computed.rows?.map((row: LiveComputedRow, i: number) => (
            <div
              key={i}
              className="p-2 rounded-lg bg-[color-mix(in_srgb,var(--bg-primary)_50%,transparent)] border border-[color-mix(in_srgb,var(--border-color)_50%,transparent)]"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--accent)]">{row.pointId || `P${i + 1}`}</span>
                {row.bearingNum != null && (
                  <span className="text-[10px] font-mono text-[var(--text-muted)]">
                    {bearingToString(row.bearingNum)}
                  </span>
                )}
              </div>
              {row.computed ? (
                <div className="grid grid-cols-3 gap-1 mt-1">
                  <div>
                    <div className="text-[8px] text-[var(--text-muted)] uppercase">E</div>
                    <div className="text-[10px] font-mono text-[var(--text-primary)]">{fmt(row.computed.easting)}</div>
                  </div>
                  <div>
                    <div className="text-[8px] text-[var(--text-muted)] uppercase">N</div>
                    <div className="text-[10px] font-mono text-[var(--text-primary)]">{fmt(row.computed.northing)}</div>
                  </div>
                  <div>
                    <div className="text-[8px] text-[var(--text-muted)] uppercase">RL</div>
                    <div className="text-[10px] font-mono text-[var(--text-primary)]">{fmt(row.computed.elevation)}</div>
                  </div>
                </div>
              ) : (
                <div className="text-[10px] text-[var(--text-muted)] mt-1">Incomplete data</div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Metric Card ────────────────────────────────────────────────────────

function MetricCard({
  icon,
  label,
  value,
  unit,
  status,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  unit?: string;
  status?: 'pass' | 'fail';
}) {
  return (
    <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]">
      <div className="flex items-center gap-1.5 mb-1">
        {icon}
        <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">{label}</span>
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className={[
          'font-mono text-sm font-bold',
          status === 'pass' ? 'text-emerald-400' : status === 'fail' ? 'text-red-400' : 'text-[var(--text-primary)]',
        ].join(' ')}>
          {value}
        </span>
        {unit && <span className="text-[10px] text-[var(--text-muted)]">{unit}</span>}
      </div>
    </div>
  );
}

// ─── Live Computation Panel (router) ────────────────────────────────────

function LiveComputationPanel({ surveyType, computed, rows, stationInfo }: LiveComputationPanelProps) {
  const surveyIcon = {
    leveling: <Ruler className="w-4 h-4" />,
    traverse: <Crosshair className="w-4 h-4" />,
    control: <MapPin className="w-4 h-4" />,
    hydrographic: <Waves className="w-4 h-4" />,
    mining: <Pickaxe className="w-4 h-4" />,
  }[surveyType];

  const surveyLabel = {
    leveling: 'Leveling',
    traverse: 'Traverse',
    control: 'Control',
    hydrographic: 'Hydrographic',
    mining: 'Mining',
  }[surveyType];

  return (
    <div className="space-y-3">
      {/* Panel header */}
      <div className="flex items-center gap-2 px-1">
        <div className="text-[var(--accent)]">{surveyIcon}</div>
        <div>
          <h3 className="text-sm font-bold text-[var(--text-primary)]">Live Computation</h3>
          <p className="text-[10px] text-[var(--text-muted)]">{surveyLabel} results</p>
        </div>
        <div className="ml-auto flex items-center gap-1 text-[10px] text-emerald-400">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          Live
        </div>
      </div>

      {/* Data count */}
      <div className="px-3 py-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs">
        <span className="text-[var(--text-muted)]">Readings: </span>
        <span className="font-mono font-semibold text-[var(--text-primary)]">{rows.length}</span>
      </div>

      {/* Type-specific panels */}
      {surveyType === 'leveling' && <LevelingLivePanel computed={computed} />}
      {surveyType === 'traverse' && <TraverseLivePanel computed={computed} />}
      {surveyType === 'control' && <ControlLivePanel computed={computed} stationInfo={stationInfo} />}
      {surveyType === 'hydrographic' && <HydroLivePanel computed={computed} />}
      {surveyType === 'mining' && <MiningLivePanel computed={computed} stationInfo={stationInfo} />}
    </div>
  );
}

// ─── Method strip ──────────────────────────────────────────────────────

function MethodGroup({
  label,
  methods,
  activeMethod,
  onMethodChange,
}: {
  label: string;
  methods: FieldbookMethodDescriptor[];
  activeMethod: FieldbookMethodId | null | undefined;
  onMethodChange?: (method: FieldbookMethodId) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1 flex-wrap">
      <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold mr-0.5">
        {label}
      </span>
      {methods.map((method) => {
        const active = activeMethod === method.id;
        return (
          <button
            key={method.id}
            type="button"
            aria-pressed={active}
            disabled={!onMethodChange}
            onClick={() => onMethodChange?.(method.id)}
            title={`${method.purpose} ${method.instruction}`}
            className={[
              'px-2 py-1 rounded text-[11px] font-medium border transition-colors',
              active
                ? 'bg-[color-mix(in_srgb,var(--accent)_15%,transparent)] border-[color-mix(in_srgb,var(--accent)_45%,transparent)] text-[var(--accent)]'
                : 'bg-[var(--bg-secondary)] border-[var(--border-color)] text-[var(--text-secondary)] hover:border-[color-mix(in_srgb,var(--accent)_35%,transparent)]',
              !onMethodChange ? 'opacity-60 cursor-not-allowed' : '',
            ].join(' ')}
          >
            {method.shortLabel}
          </button>
        );
      })}
    </div>
  );
}

function MethodStrip({
  method,
  onMethodChange,
}: {
  method?: FieldbookMethodId | null;
  onMethodChange?: (method: FieldbookMethodId) => void;
}) {
  const active = getFieldbookMethod(method);
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[11px] font-bold text-[var(--text-primary)]">Method</span>
        {active ? (
          <span className="text-[10px] text-[var(--accent)] font-semibold">
            {active.label} · {active.family === 'book' ? 'Book' : 'Point capture'}
          </span>
        ) : (
          <span className="text-[10px] text-[var(--text-muted)]">
            Choose a method — nothing is assumed
          </span>
        )}
      </div>
      <div className="flex items-center gap-x-4 gap-y-1 flex-wrap mt-1">
        <MethodGroup label="Book" methods={bookMethods()} activeMethod={method} onMethodChange={onMethodChange} />
        <MethodGroup label="Point capture" methods={captureMethods()} activeMethod={method} onMethodChange={onMethodChange} />
      </div>
      {active && (
        <p className="text-[10px] text-[var(--text-muted)] mt-1 leading-snug">{active.instruction}</p>
      )}
    </div>
  );
}

// ─── Panel states ──────────────────────────────────────────────────────

function CaptureMethodPanel({ method }: { method: FieldbookMethodDescriptor }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 px-1">
        <Crosshair className="w-4 h-4 text-[var(--accent)]" />
        <div>
          <h3 className="text-sm font-bold text-[var(--text-primary)]">Point capture</h3>
          <p className="text-[10px] text-[var(--text-muted)]">{method.label}</p>
        </div>
      </div>
      <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs text-[var(--text-secondary)]">
        <p className="font-semibold text-[var(--text-primary)]">{method.purpose}</p>
        <p className="mt-1 leading-relaxed">{method.instruction}</p>
      </div>
      <p className="px-1 text-[10px] text-[var(--text-muted)] leading-relaxed">
        Observations are saved to the journal ({method.capture}). This method has no closure
        computation, so no levelling result is shown.
      </p>
    </div>
  );
}

function PanelEmptyState({ method }: { method?: FieldbookMethodDescriptor }) {
  return (
    <div className="space-y-2 px-1" role="status">
      <h3 className="text-sm font-bold text-[var(--text-primary)]">No readings yet</h3>
      <p className="text-xs text-[var(--text-muted)] leading-relaxed">
        {method
          ? method.instruction
          : 'Choose a method, then enter the first observation. Nothing is assumed from the previous book.'}
      </p>
    </div>
  );
}

function PanelPendingState() {
  return (
    <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs text-[var(--text-muted)]" role="status">
      No computation result yet. Enter complete observations to see the live check.
    </div>
  );
}

// ─── Main Component ─────────────────────────────────────────────────────

export function FieldbookWorkspace({
  sidebar,
  dataEntry,
  surveyType,
  computed,
  rows,
  stationInfo,
  method,
  onMethodChange,
}: FieldbookWorkspaceProps) {
  const [panelVisible, setPanelVisible] = useState(true);
  const [sidebarVisible, setSidebarVisible] = useState(true);

  // Preferences are read after mount so server and client markup agree.
  useEffect(() => {
    setPanelVisible(readStoredPanel(COMPUTATION_PANEL_KEY, true));
    setSidebarVisible(readStoredPanel(SETTINGS_PANEL_KEY, true));
  }, []);

  const togglePanel = () => {
    setPanelVisible((visible) => {
      const next = !visible;
      writeStoredPanel(COMPUTATION_PANEL_KEY, next);
      return next;
    });
  };

  const toggleSidebar = () => {
    setSidebarVisible((visible) => {
      const next = !visible;
      writeStoredPanel(SETTINGS_PANEL_KEY, next);
      return next;
    });
  };

  const activeMethod = getFieldbookMethod(method);
  const methodSurveyType = method ? METHOD_SURVEY_TYPE[method] : undefined;
  const effectiveSurveyType = methodSurveyType ?? surveyType;
  const isCapture = activeMethod?.family === 'capture';
  const centerSpan = 12 - (sidebarVisible ? 3 : 0) - (panelVisible ? 3 : 0);
  const hasResult = computed.ok || (computed.errors?.length ?? 0) > 0;

  return (
    <div className="grid lg:grid-cols-12 gap-4 lg:gap-6">
      {/* Compact toolbar — method first, then panel controls */}
      <div className="lg:col-span-12 flex items-start gap-3 flex-wrap rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] px-3 py-2">
        <MethodStrip method={method} onMethodChange={onMethodChange} />
        <div className="flex items-center gap-1.5 shrink-0" role="toolbar" aria-label="Workspace panels">
          <button
            type="button"
            onClick={toggleSidebar}
            aria-expanded={sidebarVisible}
            aria-controls="fieldbook-settings-panel"
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:border-[color-mix(in_srgb,var(--accent)_40%,transparent)] transition-colors"
            title={sidebarVisible ? 'Hide settings panel' : 'Show settings panel'}
          >
            {sidebarVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>Settings</span>
          </button>
          <button
            type="button"
            onClick={togglePanel}
            aria-expanded={panelVisible}
            aria-controls="fieldbook-computation-panel"
            className="hidden lg:flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:border-[color-mix(in_srgb,var(--accent)_40%,transparent)] transition-colors"
            title={panelVisible ? 'Hide computation panel' : 'Show computation panel'}
          >
            {panelVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>Computation</span>
          </button>
        </div>
      </div>

      {/* Left sidebar — Project & settings */}
      {sidebarVisible && (
        <div id="fieldbook-settings-panel" className="lg:col-span-3 space-y-4">
          {sidebar}
        </div>
      )}

      {/* Center — Data entry table */}
      <div
        id="fieldbook-data-entry"
        className={['transition-all duration-300 min-w-0', CENTER_SPAN[centerSpan] ?? 'lg:col-span-6'].join(' ')}
      >
        {dataEntry}
      </div>

      {/* Right — Live Computation Panel */}
      {panelVisible && (
        <div id="fieldbook-computation-panel" className="lg:col-span-3 hidden lg:block">
          <div className="sticky top-4">
            <div className="bg-[var(--bg-card)] rounded-xl border border-[var(--border-color)] p-4 shadow-sm">
              {isCapture && activeMethod ? (
                <CaptureMethodPanel method={activeMethod} />
              ) : rows.length === 0 ? (
                <PanelEmptyState method={activeMethod} />
              ) : !hasResult ? (
                <PanelPendingState />
              ) : (
                <LiveComputationPanel
                  surveyType={effectiveSurveyType}
                  computed={computed}
                  rows={rows}
                  stationInfo={stationInfo}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Re-export the Live Computation Panel for standalone usage
export { LiveComputationPanel };
