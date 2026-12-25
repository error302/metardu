import { openDB, type IDBPDatabase } from 'idb'
import type { QueuedMutation } from '@/lib/api/offline-queue'
import type { MetarduOfflineDB } from './db'
import type { METARDUDB } from './offlineDatabase'

interface OfflineDatabaseSchema extends MetarduOfflineDB, METARDUDB {
  mutations: {
    key: string
    value: QueuedMutation
    indexes: { createdAt: number }
  }
}

let connection: Promise<IDBPDatabase<OfflineDatabaseSchema>> | undefined

export function openOfflineDatabase(): Promise<IDBPDatabase<OfflineDatabaseSchema>> {
  if (connection) return connection

  const pending = openDB<OfflineDatabaseSchema>('metardu-offline', 4, {
    upgrade(db, _oldVersion, _newVersion, tx) {
      // Historical clients opened this same database at versions 1, 2 and 3
      // with different store families. Presence, rather than version, decides
      // what is missing. Existing stores, rows, keys and indexes are retained.
      const observations = db.objectStoreNames.contains('observations')
        ? tx.objectStore('observations') : db.createObjectStore('observations', { keyPath: 'id' })
      if (!observations.indexNames.contains('by-survey')) observations.createIndex('by-survey', 'surveyId')
      if (!observations.indexNames.contains('by-project')) observations.createIndex('by-project', 'projectId')
      if (!observations.indexNames.contains('by-synced')) observations.createIndex('by-synced', 'synced')
      if (!observations.indexNames.contains('by-created')) observations.createIndex('by-created', 'createdAt')

      if (!db.objectStoreNames.contains('stations')) {
        const store = db.createObjectStore('stations', { keyPath: 'id' })
        store.createIndex('by-survey', 'surveyId')
        store.createIndex('by-synced', 'synced')
      }
      if (!db.objectStoreNames.contains('cache')) {
        db.createObjectStore('cache', { keyPath: 'projectId' }).createIndex('by-expiry', 'expiresAt')
      }
      if (!db.objectStoreNames.contains('media')) {
        const store = db.createObjectStore('media', { keyPath: 'id' })
        store.createIndex('by-observation', 'observationId')
        store.createIndex('by-synced', 'synced')
      }
      if (!db.objectStoreNames.contains('syncQueue')) {
        const store = db.createObjectStore('syncQueue', { keyPath: 'id' })
        store.createIndex('by-priority', ['priority', 'createdAt'])
        store.createIndex('by-entity', 'entity')
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' })
      if (!db.objectStoreNames.contains('sync_queue')) {
        const store = db.createObjectStore('sync_queue', { keyPath: 'id', autoIncrement: true })
        store.createIndex('by-project', 'projectId')
        store.createIndex('by-timestamp', 'timestamp')
      }
      for (const name of ['survey_points', 'traverse_obs', 'leveling_obs'] as const) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' }).createIndex('by-project', 'project_id')
        }
      }
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('fieldbooks')) db.createObjectStore('fieldbooks', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('conflicts')) db.createObjectStore('conflicts', { keyPath: 'id', autoIncrement: true })
      if (!db.objectStoreNames.contains('mutations')) {
        db.createObjectStore('mutations', { keyPath: 'id' }).createIndex('createdAt', 'createdAt')
      }
    },
    blocking(_current, _next, event) {
      ;(event.target as IDBDatabase).close()
      if (connection === pending) connection = undefined
    },
    terminated() {
      if (connection === pending) connection = undefined
    },
  }).catch(error => {
    if (connection === pending) connection = undefined
    throw error
  })
  connection = pending
  return pending
}
