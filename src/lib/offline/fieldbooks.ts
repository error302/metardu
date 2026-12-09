import { getDB } from './syncQueue'
import type { SavedFieldbook } from '@/app/fieldbook/types'

export async function saveFieldbookOffline(fieldbook: Record<string, unknown>): Promise<void> {
  const db = await getDB()
  await db.put('fieldbooks', fieldbook)
}

/**
 * Offline fieldbooks for one project AND one account (SW-008).
 *
 * `ownerId` is mandatory: on a shared device, an unscoped read would hand
 * one surveyor's books to whoever signs in next. Callers without a confirmed
 * account must show no offline books at all. Books saved without a
 * `user_id` belong to no account and are therefore never returned here;
 * the recovery inventory handles those explicitly.
 */
export async function getOfflineFieldbooks(projectId: string, type: string | undefined, ownerId: string): Promise<SavedFieldbook[]> {
  if (!projectId || !ownerId) return []
  const db = await getDB()
  const all = await db.getAll('fieldbooks')
  return all
    .filter((fb: Record<string, unknown>) => {
      if (fb.user_id !== ownerId) return false
      if (fb.project_id !== projectId) return false
      if (type && fb.type !== type) return false
      return true
    })
    .sort((a: Record<string, unknown>, b: Record<string, unknown>) => String(b.updated_at ?? b.created_at ?? '').localeCompare(String(a.updated_at ?? a.created_at ?? '')))
    .map(value => ({ ...value, _origin: 'device' })) as SavedFieldbook[]
}
