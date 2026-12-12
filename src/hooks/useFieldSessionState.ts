/**
 * useFieldSessionState — React hook that subscribes to FieldSession state
 *
 * Uses useSyncExternalStore for React 18+ concurrent-safe subscription.
 *
 * `ownerId` is the signed-in account. It is part of the session identity so
 * two accounts on one shared device never share measurements, and capture is
 * refused when it is absent.
 */

import { useSyncExternalStore } from 'react'
import { getFieldSession, type FieldSessionState, type SurveyType } from '@/lib/field/fieldSession'

export function useFieldSessionState(projectId: string, surveyType: SurveyType = 'cadastral', ownerId?: string): FieldSessionState {
  const session = getFieldSession(projectId, surveyType, ownerId)
  return useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot)
}

/**
 * Get the session instance itself (for calling methods like setupStation, captureMeasurement).
 */
export function useFieldSession(projectId: string, surveyType: SurveyType = 'cadastral', ownerId?: string) {
  return getFieldSession(projectId, surveyType, ownerId)
}
