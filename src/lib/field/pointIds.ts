const POINT_ID_MARKER = /(?:^|;\s*)METARDU_POINT_ID=([^;\s]+)/i
const FEATURE_CODE_MARKER = /(?:^|;\s*)CODE=([A-Za-z0-9_.-]{1,32})/i
const QUALITY_MARKER = /(?:^|;\s*)QC=([A-Za-z0-9_.-]{1,32})/i
const ROAD_CODE_MARKER = /(?:^|;\s*)ROAD_CODE=([A-Za-z0-9_.-]{1,32})/i
/** Field codes are a small controlled vocabulary; anything else is rejected. */
const FEATURE_CODE_SHAPE = /^[A-Za-z][A-Za-z0-9_]{0,31}$/

export function appendFieldPointId(notes: string | undefined, pointId: string): string {
  const baseNotes = (notes ?? '')
    .replace(/(?:^|;\s*)METARDU_POINT_ID=[^;]*/i, '')
    .replace(/^\s*;\s*|;\s*$/g, '')
    .trim()

  return baseNotes
    ? `${baseNotes}; METARDU_POINT_ID=${pointId}`
    : `METARDU_POINT_ID=${pointId}`
}

export function readFieldPointId(notes: string | undefined): string {
  return notes?.match(POINT_ID_MARKER)?.[1] ?? ''
}

/**
 * Write the feature code into the notes as a stable, parseable token.
 *
 * The code used to be stored as bare free text ("TREE"), which nothing could
 * read back reliably — so captured codes never reached the DXF/field-to-finish
 * pipeline. `CODE=` keeps it machine-readable without a schema change.
 */
export function appendFieldPointCode(notes: string | undefined, code: string | undefined): string {
  const baseNotes = (notes ?? '')
    .replace(/(?:^|;\s*)CODE=[^;]*/i, '')
    .replace(/^\s*;\s*|;\s*$/g, '')
    .trim()
  const trimmed = code?.trim()
  if (!trimmed || !FEATURE_CODE_SHAPE.test(trimmed)) return baseNotes
  const normalised = trimmed.toUpperCase()
  return baseNotes ? `CODE=${normalised}; ${baseNotes}` : `CODE=${normalised}`
}

/**
 * Read the feature code back from notes.
 *
 * Falls back to the road-plan token so points captured by the road workflow
 * (which has used ROAD_CODE= since the start) read back the same way.
 */
export function readFieldPointCode(notes: string | undefined): string {
  return (notes?.match(FEATURE_CODE_MARKER)?.[1] ?? notes?.match(ROAD_CODE_MARKER)?.[1] ?? '').toUpperCase()
}

/**
 * Record the fix verdict (RTK Fixed, DGPS, autonomous…) with the point.
 *
 * Stored as a token rather than prose so the office can report on how each
 * point was fixed without parsing free text.
 */
export function appendFieldQualityToken(notes: string | undefined, token: string | undefined): string {
  const baseNotes = (notes ?? '')
    .replace(/(?:^|;\s*)QC=[^;]*/i, '')
    .replace(/^\s*;\s*|;\s*$/g, '')
    .trim()
  const trimmed = token?.trim()
  if (!trimmed || !FEATURE_CODE_SHAPE.test(trimmed)) return baseNotes
  const normalised = trimmed.toUpperCase()
  return baseNotes ? `QC=${normalised}; ${baseNotes}` : `QC=${normalised}`
}

/** Read the recorded fix verdict, or an empty string when none was stored. */
export function readFieldQuality(notes: string | undefined): string {
  return (notes?.match(QUALITY_MARKER)?.[1] ?? '').toUpperCase()
}

const CORRECTION_MARKER = /(?:^|;\s*)CORR=([A-Za-z0-9_.-]{1,64})/i
const CORRECTION_AGE_MARKER = /(?:^|;\s*)CORR_AGE=([0-9]{1,5})/i

function appendToken(notes: string | undefined, removal: RegExp, token: string): string {
  const baseNotes = (notes ?? '')
    .replace(removal, '')
    .replace(/^\s*;\s*|;\s*$/g, '')
    .trim()
  return baseNotes ? `${token}; ${baseNotes}` : token
}

/**
 * Record which app-managed correction source fed the rover at capture
 * (`CORR=<mountpoint>`), or `CORR=NONE` when no app-managed session existed —
 * corrections from a radio base are real but invisible to the app, so the
 * office can tell the two cases apart instead of guessing.
 */
export function appendFieldCorrectionToken(notes: string | undefined, mountpoint: string | null | undefined): string {
  const safeMountpoint = (mountpoint ?? '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 64)
  const token = safeMountpoint ? `CORR=${safeMountpoint}` : 'CORR=NONE'
  return appendToken(notes, /(?:^|;\s*)CORR=[^;]*/i, token)
}

/** Read the recorded correction source, or an empty string when none was stored. */
export function readFieldCorrection(notes: string | undefined): string {
  return (notes?.match(CORRECTION_MARKER)?.[1] ?? '').toUpperCase()
}

/**
 * Record the age of the newest correction in whole seconds at capture
 * (`CORR_AGE=<n>`); omitted when the session never delivered a correction.
 */
export function appendFieldCorrectionAge(notes: string | undefined, ageSeconds: number | null | undefined): string {
  if (ageSeconds === null || ageSeconds === undefined || !Number.isFinite(ageSeconds) || ageSeconds < 0) return notes ?? ''
  const token = `CORR_AGE=${Math.min(99999, Math.round(ageSeconds))}`
  return appendToken(notes, /(?:^|;\s*)CORR_AGE=[^;]*/i, token)
}

/** Read the recorded correction age in seconds, or null when none was stored. */
export function readFieldCorrectionAge(notes: string | undefined): number | null {
  const raw = notes?.match(CORRECTION_AGE_MARKER)?.[1]
  return raw === undefined ? null : Number(raw)
}

export function nextFieldPointNumber(pointIdPrefix: string, pointIds: string[]): number {
  const escapedPrefix = pointIdPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pointPattern = new RegExp(`^${escapedPrefix}(\\d+)$`, 'i')
  const highestStoredNumber = pointIds.reduce((highest, pointId) => {
    const match = pointId.match(pointPattern)
    return match ? Math.max(highest, Number(match[1])) : highest
  }, 0)

  // Legacy local observations did not persist point IDs. Counting them avoids
  // reusing the early sequence even when their original labels are unavailable.
  return Math.max(highestStoredNumber, pointIds.length) + 1
}
