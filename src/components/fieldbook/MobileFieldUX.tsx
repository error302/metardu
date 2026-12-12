/**
 * Mobile field UX enhancements.
 *
 * Addresses the 5 biggest mobile field-work pain points:
 *   1. Haptic feedback on key actions (add reading, delete, save)
 *   2. Voice input for remarks (surveyors in bright sun can't type)
 *   3. Quick-action shortcuts (repeat last, GPS position, timestamp)
 *   4. Sticky computation summary (always visible, not buried)
 *   5. Offline cache indicator (shows how much data is cached locally)
 */

'use client'

import { useEffect, useState, useRef, useCallback } from 'react'
import {
  Mic, MicOff, Copy, MapPin, Clock,
  Wifi, WifiOff, Database,
} from 'lucide-react'

// ─── 1. Haptic Feedback Hook ────────────────────────────────────────────────

/**
 * Trigger device vibration for haptic feedback.
 * Falls back silently on devices without vibration support.
 *
 * Patterns:
 *   - 'light': 10ms (button tap)
 *   - 'medium': 30ms (reading added)
 *   - 'heavy': [50, 30, 50] (error/alert)
 *   - 'success': [10, 30, 10] (save successful)
 */
export function useHaptics() {
  return useCallback((pattern: 'light' | 'medium' | 'heavy' | 'success' = 'light') => {
    if (typeof navigator === 'undefined' || !navigator.vibrate) return

    const patterns: Record<string, number | number[]> = {
      light: 10,
      medium: 30,
      heavy: [50, 30, 50],
      success: [10, 30, 10],
    }

    try {
      navigator.vibrate(patterns[pattern])
    } catch {
      // Vibration not supported — silent fallback
    }
  }, [])
}

// ─── 2. Voice Input Component ───────────────────────────────────────────────

// Web Speech API types (not in standard TS lib) — structural declarations
// live in src/types/web-api.d.ts.

interface VoiceInputProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
}

/**
 * Text input with voice-to-text for remarks.
 *
 * Uses the Web Speech API (available in Chrome/Edge/Safari).
 * The surveyor taps the mic icon, speaks, and the text is transcribed
 * into the input field. Critical for field work in bright sunlight
 * where typing on a small screen is difficult.
 */
export function VoiceInput({ value, onChange, placeholder = 'Tap mic to speak...', className = '' }: VoiceInputProps) {
  const [listening, setListening] = useState(false)
  const [supported, setSupported] = useState(false)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const haptics = useHaptics()

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SpeechRecognition = window.SpeechRecognition ?? window.webkitSpeechRecognition
      if (SpeechRecognition) {
        setSupported(true)
        const recognition = new SpeechRecognition()
        recognition.continuous = false
        recognition.interimResults = false
        recognition.lang = 'en-US'

        recognition.onresult = (event: SpeechRecognitionEventLike) => {
          const transcript = event.results[0][0].transcript
          onChange(value ? `${value} ${transcript}` : transcript)
          haptics('success')
        }

        recognition.onerror = () => {
          setListening(false)
          haptics('heavy')
        }

        recognition.onend = () => {
          setListening(false)
        }

        recognitionRef.current = recognition
      }
    }

    return () => {
      if (recognitionRef.current) {
        try { recognitionRef.current.stop() } catch {}
      }
    }
  }, [value, onChange, haptics])

  const toggleListening = () => {
    if (!supported || !recognitionRef.current) return

    if (listening) {
      recognitionRef.current.stop()
      setListening(false)
    } else {
      try {
        recognitionRef.current.start()
        setListening(true)
        haptics('medium')
      } catch {
        setListening(false)
      }
    }
  }

  return (
    <div className={`relative ${className}`}>
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-h-11 w-full pl-3 pr-12 py-2 text-base md:text-sm bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
      />
      {supported && (
        <button
          onClick={toggleListening}
          className={`absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full flex items-center justify-center transition-all motion-reduce:animate-none ${
            listening
              ? 'bg-red-500 text-white animate-pulse'
              : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)] hover:text-[var(--accent)]'
          }`}
          aria-label={listening ? 'Stop voice input' : 'Start voice input'}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
      )}
    </div>
  )
}

// ─── 3. Quick Action Bar ────────────────────────────────────────────────────

interface QuickActionBarProps {
  onRepeatLast: () => void
  onGPSPosition: () => void
  onTimestamp: () => void
  hasLastReading: boolean
}

/**
 * Quick-action shortcuts for field work.
 *
 * Appears as a horizontal bar above the reading cards on mobile.
 * - Repeat Last: duplicates the last reading (common in traverse work)
 * - GPS: injects current GPS position as a reading
 * - Time: inserts current timestamp into remarks
 *
 * Each action has haptic feedback for eyes-free operation.
 */
export function QuickActionBar({ onRepeatLast, onGPSPosition, onTimestamp, hasLastReading }: QuickActionBarProps) {
  const haptics = useHaptics()

  return (
    <div className="flex gap-2 px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-[color-mix(in_srgb,var(--bg-secondary)_50%,transparent)] border-b border-[var(--border-color)]">
      <button
        onClick={() => { haptics('medium'); onRepeatLast() }}
        disabled={!hasLastReading}
        className="flex-1 min-h-11 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[var(--bg-tertiary)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] disabled:opacity-30 transition active:scale-95"
      >
        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
        Repeat
      </button>
      <button
        onClick={() => { haptics('medium'); onGPSPosition() }}
        className="flex-1 min-h-11 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[var(--bg-tertiary)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] transition active:scale-95"
      >
        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
        GPS
      </button>
      <button
        onClick={() => { haptics('light'); onTimestamp() }}
        className="flex-1 min-h-11 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[var(--bg-tertiary)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] transition active:scale-95"
      >
        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
        Time
      </button>
    </div>
  )
}

// ─── 4. Sticky Computation Summary ──────────────────────────────────────────

interface StickySummaryProps {
  /** Primary value to show (e.g., "1:5000" or "PASS") */
  primary: string
  /** Label for the primary value */
  primaryLabel: string
  /** Whether the primary value is good (green) or bad (red) */
  primaryGood: boolean
  /** Secondary value (e.g., misclosure) */
  secondary?: string
  secondaryLabel?: string
  /** Number of readings */
  readingCount: number
}

/**
 * Sticky computation summary that stays visible at the top of the mobile
 * field book. Shows the most important QC metric at a glance.
 *
 * Before: surveyor had to scroll down past cards to see if their traverse
 * was closing. Now: the precision ratio is always visible.
 */
export function StickySummary({ primary, primaryLabel, primaryGood, secondary, secondaryLabel, readingCount }: StickySummaryProps) {
  return (
    <div
      className="sticky top-[var(--fieldbook-sticky-top,5.5rem)] z-10 mx-4 my-2 scroll-mt-[var(--fieldbook-sticky-top,5.5rem)]"
      role="status"
      aria-label={`${primaryLabel}: ${primary}`}
    >
      <div className="flex min-h-11 items-center justify-between gap-2 bg-[var(--bg-card)] rounded-xl border border-[var(--border-color)] shadow-sm px-3 py-2">
        {/* Primary metric */}
        <div className="flex items-center gap-2">
          <div
            className={`w-2 h-2 shrink-0 rounded-full ${primaryGood ? 'bg-emerald-400' : 'bg-red-400'} animate-pulse motion-reduce:animate-none`}
            aria-hidden="true"
          />
          <div>
            <div className={`text-sm font-bold font-mono ${primaryGood ? 'text-emerald-400' : 'text-red-400'}`}>
              {primary}
            </div>
            <div className="text-[9px] text-[var(--text-muted)] uppercase tracking-wider">
              {primaryLabel}
            </div>
          </div>
        </div>

        {/* Secondary metric */}
        {secondary && (
          <div className="text-right">
            <div className="text-xs font-mono text-[var(--text-primary)]">{secondary}</div>
            <div className="text-[9px] text-[var(--text-muted)] uppercase tracking-wider">
              {secondaryLabel}
            </div>
          </div>
        )}

        {/* Reading count */}
        <div className="text-right">
          <div className="text-xs font-mono text-[var(--text-primary)]">{readingCount}</div>
          <div className="text-[9px] text-[var(--text-muted)] uppercase tracking-wider">Readings</div>
        </div>
      </div>
    </div>
  )
}

// ─── 5. Offline Cache Indicator ─────────────────────────────────────────────

interface OfflineIndicatorProps {
  online: boolean
  cachedReadings: number
  pendingSync: number
  lastSync?: string | null
  /** Optional: readings already acknowledged by the server. */
  deliveredCount?: number
  /** Optional: instrument state, shown only when an instrument is in use. */
  instrumentLabel?: string
  /** Optional: project/book revision, shown only when there is one. */
  revision?: string
  /** Optional: live-collaboration state; omitted when not in use. */
  collaboration?: string
}

/**
 * Separates local save from cloud sync. The network state is shown only when
 * it matters (offline, or work is waiting), so there is no permanent generic
 * connection badge when everything is delivered.
 *
 * Gives the surveyor confidence that their data is safe even when offline.
 */
export function OfflineCacheIndicator({
  online,
  cachedReadings,
  pendingSync,
  lastSync,
  deliveredCount = 0,
  instrumentLabel,
  revision,
  collaboration,
}: OfflineIndicatorProps) {
  const [expanded, setExpanded] = useState(false)
  const showNetworkState = !online || pendingSync > 0

  return (
    <div className="px-4 py-1.5">
      <button
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className="w-full min-h-11 flex items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]"
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <Database className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{cachedReadings} saved on this device</span>
          {pendingSync > 0 && (
            <span className="text-amber-400">· {pendingSync} pending sync</span>
          )}
          {deliveredCount > 0 && (
            <span className="text-emerald-400">· {deliveredCount} delivered</span>
          )}
        </span>
        {showNetworkState && (
          online ? (
            <span className="flex shrink-0 items-center gap-1 text-amber-300">
              <Wifi className="w-3 h-3" aria-hidden="true" /> Ready to sync
            </span>
          ) : (
            <span className="flex shrink-0 items-center gap-1 text-amber-400">
              <WifiOff className="w-3 h-3" aria-hidden="true" /> Offline
            </span>
          )
        )}
      </button>

      {expanded && (
        <dl className="mt-1 ml-5 space-y-0.5 text-[9px] text-[var(--text-muted)]">
          <div className="flex gap-1">
            <dt className="font-semibold">Local save:</dt>
            <dd>{cachedReadings} record{cachedReadings === 1 ? '' : 's'} on this device</dd>
          </div>
          <div className="flex gap-1">
            <dt className="font-semibold">Cloud sync:</dt>
            <dd>
              {pendingSync > 0
                ? `${pendingSync} waiting`
                : deliveredCount > 0
                  ? `${deliveredCount} delivered`
                  : 'nothing waiting'}
            </dd>
          </div>
          {lastSync && (
            <div className="flex gap-1">
              <dt className="font-semibold">Last sync:</dt>
              <dd>{new Date(lastSync).toLocaleString()}</dd>
            </div>
          )}
          {instrumentLabel && (
            <div className="flex gap-1">
              <dt className="font-semibold">Instrument:</dt>
              <dd>{instrumentLabel}</dd>
            </div>
          )}
          {revision && (
            <div className="flex gap-1">
              <dt className="font-semibold">Revision:</dt>
              <dd>{revision}</dd>
            </div>
          )}
          {collaboration && (
            <div className="flex gap-1">
              <dt className="font-semibold">Collaboration:</dt>
              <dd>{collaboration}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  )
}
