/**
 * Correction-session store (Zustand).
 *
 * The NTRIP client already knew its caster, mountpoint and the age of the
 * newest RTCM message — but that knowledge died inside the connection panel,
 * so a point could be stored as "RTK Fixed" with nothing recording whether
 * live corrections existed at capture. This store publishes the app-managed
 * correction session so any capture path can read it at the moment it stores
 * a point.
 *
 * It deliberately knows nothing about corrections that arrive outside the app
 * (for example a UHF radio link from a local base): a missing session here is
 * recorded as "no app-managed corrections", never as "no corrections".
 */

import { create } from 'zustand'

/** Seconds beyond which an app-managed correction stream counts as stale. */
export const STALE_CORRECTION_SECONDS = 10

/** Throttle so a busy RTCM stream does not re-render subscribers per message. */
const RECORD_THROTTLE_MS = 1000

export interface CorrectionSessionState {
  active: boolean
  caster: string | null
  mountpoint: string | null
  connectedAt: number | null
  lastCorrectionAt: number | null
  startSession: (input: { caster?: string | null; mountpoint?: string | null }) => void
  recordCorrection: () => void
  stopSession: () => void
}

export const useCorrectionSessionStore = create<CorrectionSessionState>()((set, get) => ({
  active: false,
  caster: null,
  mountpoint: null,
  connectedAt: null,
  lastCorrectionAt: null,

  startSession: ({ caster, mountpoint }) => set({
    active: true,
    caster: caster ?? null,
    mountpoint: mountpoint ?? null,
    connectedAt: Date.now(),
    lastCorrectionAt: null,
  }),

  recordCorrection: () => {
    const now = Date.now()
    const { lastCorrectionAt } = get()
    if (lastCorrectionAt !== null && now - lastCorrectionAt < RECORD_THROTTLE_MS) return
    set({ lastCorrectionAt: now })
  },

  stopSession: () => set({
    active: false,
    connectedAt: null,
    lastCorrectionAt: null,
  }),
}))

/** What a capture path needs to know, computed at the moment of reading. */
export interface CorrectionSnapshot {
  /** True when the app manages a live correction session (for example NTRIP). */
  active: boolean
  mountpoint: string | null
  /** Age of the newest correction in seconds; null when none has arrived. */
  ageSeconds: number | null
  stale: boolean
}

/**
 * A capture-time snapshot of the correction session. When no session is
 * active the snapshot says so honestly (`active: false`) instead of guessing
 * about corrections the app cannot see.
 */
export function getCorrectionSnapshot(now: number = Date.now()): CorrectionSnapshot {
  const state = useCorrectionSessionStore.getState()
  if (!state.active) return { active: false, mountpoint: null, ageSeconds: null, stale: false }
  const ageSeconds = state.lastCorrectionAt === null
    ? null
    : Math.max(0, (now - state.lastCorrectionAt) / 1000)
  return {
    active: true,
    mountpoint: state.mountpoint,
    ageSeconds,
    stale: ageSeconds === null || ageSeconds > STALE_CORRECTION_SECONDS,
  }
}
