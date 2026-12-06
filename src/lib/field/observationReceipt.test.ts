import {
  hasAcknowledgedFieldObservation,
  observationDeliveryHash,
  offlineObservationSource,
  type FieldObservationDeliveryReceipt,
} from './observationReceipt'

const original = {
  id: 'obs-device-01',
  projectId: '22222222-2222-4222-8222-222222222222',
  surveyType: 'traverse',
  station: 'STN-1',
  easting: 0,
  northing: 10,
  createdAt: '2026-10-18T08:00:00.000Z',
  syncedAt: '2026-10-18T09:00:00.000Z',
}

const supersession = {
  supersededAt: '2026-11-30T10:00:00.000Z',
  supersededBy: '11111111-1111-4111-8111-111111111111',
  supersessionReason: 'Repeat reading accepted for office review',
}

async function receiptFor(row: Record<string, unknown>, includeSupersession = false): Promise<FieldObservationDeliveryReceipt> {
  return {
    ok: true,
    id: String(row.id),
    observationId: '33333333-3333-4333-8333-333333333333',
    batchId: '44444444-4444-4444-8444-444444444444',
    inputHash: await observationDeliveryHash(row),
    replayed: false,
    fieldVerified: false,
    ...(includeSupersession ? {
      supersession: {
        at: supersession.supersededAt,
        by: supersession.supersededBy,
        reason: supersession.supersessionReason,
      },
    } : {}),
  }
}

describe('observation supersession receipts', () => {
  it('keeps supersession metadata outside the immutable raw observation hash', async () => {
    const superseded = { ...original, ...supersession }

    expect(offlineObservationSource(superseded)).not.toHaveProperty('supersededAt')
    expect(offlineObservationSource(superseded)).not.toHaveProperty('supersededBy')
    expect(offlineObservationSource(superseded)).not.toHaveProperty('supersessionReason')
    await expect(observationDeliveryHash(superseded)).resolves.toBe(await observationDeliveryHash(original))
  })

  it('requires the exact supersession to be acknowledged as well as the raw capture', async () => {
    const superseded = { ...original, ...supersession }
    const originalReceipt = await receiptFor(original)

    await expect(hasAcknowledgedFieldObservation({ ...superseded, deliveryReceipt: originalReceipt })).resolves.toBe(false)

    const supersessionReceipt = await receiptFor(original, true)
    await expect(hasAcknowledgedFieldObservation({ ...superseded, deliveryReceipt: supersessionReceipt })).resolves.toBe(true)

    const changed = { ...superseded, supersessionReason: 'A different later correction' }
    await expect(hasAcknowledgedFieldObservation({ ...changed, deliveryReceipt: supersessionReceipt })).resolves.toBe(false)
  })
})
