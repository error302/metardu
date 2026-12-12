'use client';

/**
 * FieldConnectionBar — top bar showing instrument connection status
 *
 * Shows:
 *   - Instrument connection status, kept separate from internet/sync state:
 *       · neutral "No instrument connected" before any attempt (never an error)
 *       · "Connecting…" while an attempt is in flight
 *       · "Connected · <device>" once the instrument answers
 *       · an actionable "Connection failed — Retry" state after a failed
 *         attempt or a lost connection, opening the existing connect panel
 *   - Fix quality (for GNSS: fixed/float/dgps/single)
 *   - Online/offline sync indicator
 *
 * Designed for field use: large text, high contrast, sunlight-readable.
 */

import { memo } from 'react'
import { Wifi, WifiOff, Bluetooth, Usb, Satellite, CircleAlert, CircleCheck, Loader2, Unplug } from 'lucide-react'
import { useInstrumentStore } from '@/stores/instrumentStore'

interface FieldConnectionBarProps {
  isOnline: boolean
  isSyncing: boolean
  pendingSyncCount: number
  onSyncClick?: () => void
  /** Open the existing Connect Instrument panel (retry / connect). */
  onConnectClick?: () => void
}

const NEUTRAL_CHIP = 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border-[var(--border-color)]'
const ACCENT_CHIP = 'bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--accent)] border-[color-mix(in_srgb,var(--accent)_35%,transparent)]'
const SUCCESS_CHIP = 'bg-[color-mix(in_srgb,var(--success)_10%,transparent)] text-[var(--success)] border-[color-mix(in_srgb,var(--success)_30%,transparent)]'
const WARNING_CHIP = 'bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] text-[var(--warning)] border-[color-mix(in_srgb,var(--warning)_30%,transparent)]'
const ERROR_CHIP = 'bg-[color-mix(in_srgb,var(--error)_10%,transparent)] text-[var(--error)] border-[color-mix(in_srgb,var(--error)_30%,transparent)]'

export const FieldConnectionBar = memo(function FieldConnectionBar({
  isOnline,
  isSyncing,
  pendingSyncCount,
  onSyncClick,
  onConnectClick,
}: FieldConnectionBarProps) {
  const { status, transport, device, instrumentInfo, latestPoint } = useInstrumentStore()

  const isConnected = status === 'connected' || status === 'streaming'
  const isStreaming = status === 'streaming'
  const isPending = status === 'connecting' || status === 'scanning' || status === 'reconnecting'

  // The instrument chip is a button whenever there is something to do:
  // connect for the first time, or retry after a failed attempt.
  const chipActionable = !isConnected && !!onConnectClick

  // A failed attempt or a lost connection is the only error-styled state.
  // A never-connected session stays neutral: nothing has gone wrong yet.
  let chipClass = NEUTRAL_CHIP
  let chipLabel = 'No instrument connected'
  let ChipIcon = Unplug
  if (isConnected) {
    chipClass = SUCCESS_CHIP
    chipLabel = isStreaming ? 'Streaming' : 'Connected'
    ChipIcon = CircleCheck
  } else if (status === 'reconnecting') {
    chipClass = WARNING_CHIP
    chipLabel = 'Reconnecting…'
    ChipIcon = Loader2
  } else if (isPending) {
    chipClass = ACCENT_CHIP
    chipLabel = status === 'scanning' ? 'Scanning…' : 'Connecting…'
    ChipIcon = Loader2
  } else if (status === 'error') {
    chipClass = ERROR_CHIP
    chipLabel = 'Connection failed — Retry'
    ChipIcon = CircleAlert
  }

  const TransportIcon = transport === 'web-bluetooth' ? Bluetooth : transport === 'web-serial' ? Usb : Satellite
  const deviceName = device?.name || instrumentInfo?.model || 'Instrument'

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2">
      {/* Instrument connection status — neutral until an attempt fails */}
      <button
        type="button"
        onClick={chipActionable ? onConnectClick : undefined}
        disabled={!chipActionable}
        aria-live="polite"
        title={chipActionable ? 'Open the instrument connection panel' : undefined}
        className={`flex min-h-11 min-w-0 max-w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium ${chipClass} ${chipActionable ? 'cursor-pointer hover:brightness-110' : 'cursor-default'}`}
      >
        <ChipIcon className={`h-4 w-4 shrink-0 ${isPending ? 'animate-spin' : ''}`} aria-hidden />
        <span className="min-w-0 truncate">
          {isConnected ? `${chipLabel} · ${deviceName}` : chipLabel}
        </span>
      </button>
      {isConnected && (
        <span className="flex items-center gap-1.5 text-sm text-[var(--text-secondary)]">
          <TransportIcon className="w-4 h-4 text-[var(--accent)]" aria-hidden />
          <span className="sr-only">Transport</span>
        </span>
      )}

      {/* GNSS Fix Quality */}
      {isConnected && latestPoint?.source === 'nmea' && (
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
          <span className={`px-2 py-0.5 rounded font-mono text-xs ${
            (latestPoint.quality ?? 0) >= 4
              ? 'bg-[color-mix(in_srgb,var(--success)_20%,transparent)] text-[var(--success)]'
              : (latestPoint.quality ?? 0) >= 2
                ? 'bg-[color-mix(in_srgb,var(--warning)_20%,transparent)] text-[var(--warning)]'
                : 'bg-[color-mix(in_srgb,var(--error)_20%,transparent)] text-[var(--error)]'
          }`}>
            {(latestPoint.quality ?? 0) >= 4 ? 'FIXED' : (latestPoint.quality ?? 0) >= 2 ? 'FLOAT' : 'NO FIX'}
          </span>
          {latestPoint.satellites != null && (
            <span className="text-[var(--text-muted)] font-mono text-xs">
              SAT {latestPoint.satellites}
            </span>
          )}
          {latestPoint.hdop != null && (
            <span className="text-[var(--text-muted)] font-mono text-xs">
              HDOP {latestPoint.hdop.toFixed(1)}
            </span>
          )}
        </div>
      )}

      {/* Spacer */}
      <div className="hidden flex-1 sm:block" />

      {/* Sync Status — internet/sync is a separate concern from the instrument */}
      <button
        onClick={onSyncClick}
        disabled={!isOnline || isSyncing || pendingSyncCount === 0}
        className="ml-auto flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        title={isOnline ? 'Sync now' : 'Offline — will sync when online'}
      >
        {isSyncing ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" aria-hidden />
        ) : isOnline ? (
          <Wifi className="w-3.5 h-3.5 text-[var(--success)]" aria-hidden />
        ) : (
          <WifiOff className="w-3.5 h-3.5 text-[var(--error)]" aria-hidden />
        )}
        <span className={isOnline ? 'text-[var(--text-secondary)]' : 'text-[var(--error)]'}>
          {isSyncing ? 'Syncing…' : isOnline ? 'Online' : 'Offline'}
        </span>
        {pendingSyncCount > 0 && (
          <span className="bg-[color-mix(in_srgb,var(--accent)_20%,transparent)] text-[var(--accent)] px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold">
            {pendingSyncCount}
          </span>
        )}
      </button>
    </div>
  )
})
