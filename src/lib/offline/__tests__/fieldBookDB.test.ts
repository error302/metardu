/**
 * Offline Field Book DB Tests
 * Run: npx jest src/lib/offline/__tests__/fieldBookDB.test.ts
 */

import { describe, it, expect } from '@jest/globals'
import type { OfflineObservation, OfflineRoadFieldPlan } from '../fieldBookDB'

const mockDb = {
  put: jest.fn().mockResolvedValue(undefined),
  getAllFromIndex: jest.fn().mockResolvedValue([]),
  getAll: jest.fn().mockResolvedValue([]),
  delete: jest.fn().mockResolvedValue(undefined),
  get: jest.fn().mockResolvedValue(null),
}

jest.mock('idb', () => ({
  openDB: jest.fn(async () => mockDb),
}))

import { generateId, isOnline, listCachedRoadFieldPlans, markObservationSuperseded, supersedeObservation, upgradeFieldBookStores } from '../fieldBookDB'

describe('fieldBookDB', () => {
  it('generateId produces unique strings', () => {
    const id1 = generateId()
    const id2 = generateId()
    expect(id1).not.toBe(id2)
    expect(typeof id1).toBe('string')
    expect(id1.length).toBeGreaterThan(10)
  })

  it('isOnline returns boolean', () => {
    expect(typeof isOnline()).toBe('boolean')
  })

  it('lists device-cached road plans for offline project selection', async () => {
    const fixtureCrs = ['EPSG', '32737'].join(':')
    const older: OfflineRoadFieldPlan = {
      projectId: 'road-project',
      projectName: 'Older road',
      plan: {
        startChainageM: 0,
        endChainageM: 100,
        stationIntervalM: 20,
        leftExtentM: null,
        rightExtentM: null,
        projectCrs: fixtureCrs,
        controlReference: 'BM-01',
        featureCodes: ['CL'],
      },
      projectCrsCode: fixtureCrs,
      cachedAt: '2026-10-16T08:00:00.000Z',
    }
    const newer: OfflineRoadFieldPlan = { ...older, projectId: 'newer-road', projectName: 'Newer road', cachedAt: '2026-10-17T08:00:00.000Z' }
    mockDb.getAll.mockResolvedValueOnce([older, null, { ...newer, cachedAt: 'not-a-date' }, newer])

    await expect(listCachedRoadFieldPlans()).resolves.toEqual([newer, older])
  })

  it('adds the road plan store without recreating existing field-book stores', () => {
    const existing = new Set(['observations', 'projects', 'photos'])
    const createObjectStore = jest.fn((name: string, _options?: { keyPath?: string }) => {
      existing.add(name)
      return { createIndex: jest.fn() }
    })
    const db = {
      objectStoreNames: { contains: (name: string) => existing.has(name) },
      createObjectStore,
    } as unknown as Parameters<typeof upgradeFieldBookStores>[0]

    upgradeFieldBookStores(db)

    expect(createObjectStore).toHaveBeenCalledTimes(1)
    expect(createObjectStore.mock.calls).toEqual([[ 'roadFieldPlans', { keyPath: 'projectId' } ]])
  })

  it('creates the complete field-book schema for a fresh database', () => {
    const existing = new Set<string>()
    const createIndex = jest.fn()
    const createObjectStore = jest.fn((name: string, _options?: { keyPath?: string }) => {
      existing.add(name)
      return { createIndex }
    })
    const db = {
      objectStoreNames: { contains: (name: string) => existing.has(name) },
      createObjectStore,
    } as unknown as Parameters<typeof upgradeFieldBookStores>[0]

    upgradeFieldBookStores(db)

    expect(createObjectStore.mock.calls.map(([name]) => name)).toEqual([
      'observations',
      'projects',
      'photos',
      'roadFieldPlans',
    ])
    expect(createIndex).toHaveBeenCalledTimes(4)
  })

  it('adds attributed supersession without changing the original observation', () => {
    const original: OfflineObservation = {
      id: 'obs-original',
      projectId: 'project-1',
      surveyType: 'traverse',
      station: 'STN-1',
      easting: 0,
      northing: 10,
      createdAt: '2026-10-18T08:00:00.000Z',
      syncedAt: null,
    }

    const updated = markObservationSuperseded(original, {
      by: 'surveyor-1',
      reason: 'Repeat reading accepted',
      at: '2026-11-30T10:00:00.000Z',
    })

    expect(updated).toMatchObject({
      id: original.id,
      easting: 0,
      northing: 10,
      supersededAt: '2026-11-30T10:00:00.000Z',
      supersededBy: 'surveyor-1',
      supersessionReason: 'Repeat reading accepted',
    })
    expect(original).not.toHaveProperty('supersededAt')
  })

  it('refuses to rewrite an existing supersession', () => {
    const original: OfflineObservation = {
      id: 'obs-superseded',
      projectId: 'project-1',
      surveyType: 'traverse',
      station: 'STN-1',
      createdAt: '2026-10-18T08:00:00.000Z',
      syncedAt: null,
      supersededAt: '2026-11-30T10:00:00.000Z',
      supersededBy: 'surveyor-1',
      supersessionReason: 'Original correction',
    }

    expect(() => markObservationSuperseded(original, {
      by: 'surveyor-2',
      reason: 'Rewrite history',
    })).toThrow('Observation is already superseded.')
  })

  it('persists the superseded record rather than deleting it', async () => {
    const original: OfflineObservation = {
      id: 'obs-persisted',
      projectId: 'project-1',
      surveyType: 'traverse',
      station: 'STN-1',
      createdAt: '2026-10-18T08:00:00.000Z',
      syncedAt: null,
    }
    mockDb.get.mockResolvedValueOnce(original)
    mockDb.put.mockClear()

    const updated = await supersedeObservation(original.id, {
      by: 'surveyor-1',
      reason: 'Repeat reading accepted',
      at: '2026-11-30T10:00:00.000Z',
    })

    expect(mockDb.put).toHaveBeenCalledWith('observations', updated)
    expect(updated.supersededBy).toBe('surveyor-1')
  })
})
