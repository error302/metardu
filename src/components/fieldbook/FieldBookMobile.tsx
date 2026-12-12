'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { Wifi, WifiOff, CloudUpload, CheckCircle, Image as ImageIcon } from 'lucide-react';
import { offlineStorage, type FieldObservation } from '@/lib/mobile/offlineStorage'
import { syncService } from '@/lib/mobile/syncService'
import { prepareCapturedPhotoData } from '@/lib/mobile/capturedPhotoData'
import { QuickAddModal, type QuickAddObservation } from './QuickAddModal';
import type { CapturedBeaconPhoto } from './BeaconPhotoCapture'
import { logger } from '@/lib/logger'
import { LegacyDeviceRecovery } from './LegacyDeviceRecovery'

interface FieldBookMobileProps {
  projectId: string;
  surveyType: string;
  surveyorId: string;
}

export function FieldBookMobile(props: FieldBookMobileProps) {
  const session = useSession()
  const ownerId = session.data?.user.id
  if (session.status === 'loading') return <p role="status">Checking your account…</p>
  if (session.status !== 'authenticated' || !ownerId) return <p>Sign in to access this account’s device readings. <Link href="/login?next=%2Ffieldbook">Sign in</Link></p>
  return <OwnedFieldBookMobile key={`${ownerId}:${props.projectId}`} projectId={props.projectId} ownerId={ownerId} />
}

function OwnedFieldBookMobile({ projectId, ownerId }: { projectId: string; ownerId: string }) {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine);
  const [observations, setObservations] = useState<SavedFieldObservation[]>([]);
  const [photoCounts, setPhotoCounts] = useState<Record<string, number>>({});
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<{ synced: number; failed: number } | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null)

  const loadObservations = useCallback(async () => {
    const obs = await offlineStorage.getFieldObservations(projectId, ownerId)
    const saved = obs.filter((record): record is SavedFieldObservation => typeof record.id === 'string' && typeof record.timestamp === 'number')
      .sort((a, b) => b.timestamp - a.timestamp)
    setObservations(saved)
    const [photos, stats] = await Promise.all([
      offlineStorage.getProjectPhotos(projectId, ownerId),
      offlineStorage.getStorageStats(ownerId),
    ])
    const counts: Record<string, number> = {}
    for (const photo of photos) {
      if (!photo.observationClientId) continue
      counts[photo.observationClientId] = (counts[photo.observationClientId] ?? 0) + 1
    }
    setPhotoCounts(counts)
    setPendingCount(stats.pendingSync + stats.failedSync)
  }, [projectId, ownerId]);

  useEffect(() => {
    loadObservations();
  }, [projectId, loadObservations]);

  useEffect(() => {
    const handleOnline = () => setOnline(true)
    const handleOffline = () => setOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    syncService.startAutoSync()
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      syncService.stopAutoSync()
    }
  }, []);

  const handleSync = useCallback(async () => {
    if (!online || syncing) return;
    
    setSyncing(true);
    setSyncResult(null);
    
    try {
      const result = await syncService.forceSync()
      setSyncResult({ synced: result.synced, failed: result.failed });
      if (result.synced > 0) setLastSync(new Date());
      setSyncMessage(syncService.getSyncStatus().message)
      await loadObservations();
    } catch (err) {
      logger.error('Sync failed:', { error: err });
      setSyncMessage('Delivery could not complete. Your saved device readings were retained.')
    } finally {
      setSyncing(false);
    }
  }, [online, syncing, loadObservations]);

  const handleAddObservation = async (obs: QuickAddObservation, photos: CapturedBeaconPhoto[]) => {
    const id = crypto.randomUUID()
    const newObs: FieldObservation = {
      id,
      ownerId,
      projectId,
      surveyType: 'traverse',
      observationSource: 'manual',
      pointName: obs.station_to,
      pointId: obs.station_to,
      observationType: 'total_station',
      backsight: obs.station_from,
      foresight: obs.station_to,
      horizontalAngle: obs.horizontal_angle,
      verticalAngle: obs.vertical_angle,
      slopeDistance: obs.slope_distance,
      instrumentHeight: obs.instrument_height,
      rodHeight: obs.target_height,
      notes: obs.remarks || undefined,
    }
    const photoData = await prepareCapturedPhotoData(photos, projectId, {
      pointId: obs.station_to,
      pointName: obs.station_to,
      observationClientId: id,
    })

    await offlineStorage.saveFieldObservationWithPhotos(newObs, photoData)
    setShowAddModal(false);
    setSyncResult(null)
    setSyncMessage('Saved on this device. Server delivery is pending.')
    try {
      if (online) await syncService.syncPending()
      await loadObservations()
      setSyncMessage(syncService.getSyncStatus().message ?? 'Delivery attempted. Check the pending count for retained records.')
    } catch {
      setSyncMessage('Saved on this device. Delivery or queue refresh could not complete; the device record was retained.')
    }
  };

  const unsyncedCount = pendingCount;
  // One status line, most recent outcome first: banners must not stack into a wall of text.
  const statusSummary = syncMessage
    ? `${syncMessage}${syncResult ? ` · ${syncResult.synced} delivered, ${syncResult.failed} retained.` : ''}`
    : syncResult
      ? syncResult.failed === 0
        ? `Delivery complete: ${syncResult.synced} field item${syncResult.synced === 1 ? '' : 's'} sent.`
        : `${syncResult.synced} field item${syncResult.synced === 1 ? '' : 's'} sent; ${syncResult.failed} retained on this device for retry.`
      : unsyncedCount > 0
        ? `${unsyncedCount} reading${unsyncedCount === 1 ? '' : 's'} saved on this device await delivery. Manual Sync retries up to 20 at a time.`
        : null;

  return (
    <div className="flex h-[100dvh] flex-col bg-gray-50">
      {statusSummary && <p role="status" className="shrink-0 px-4 py-2 text-sm text-gray-700">{statusSummary}</p>}
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-2">
          {online ? (
            <>
              <Wifi className="w-5 h-5 text-green-600" />
              <span className="text-sm font-medium text-green-700">Online</span>
            </>
          ) : (
            <>
              <WifiOff className="w-5 h-5 text-gray-400" />
              <span className="text-sm font-medium text-gray-500">Offline</span>
            </>
          )}
        </div>
        
        <div className="flex items-center gap-3">
          {lastSync && (
            <span className="text-xs text-gray-500">
              Last delivery: {lastSync.toLocaleTimeString()}
            </span>
          )}
          
          <button
            onClick={handleSync}
            disabled={!online || syncing || unsyncedCount === 0}
            className={[
              'flex min-h-11 items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors',
              online && !syncing && unsyncedCount > 0
                ? 'bg-blue-600 text-white hover:bg-blue-700'
                : 'bg-gray-200 text-gray-400 cursor-not-allowed',
            ].join(' ')}
          >
            {syncing ? (
              <>
                <CloudUpload className="w-4 h-4 animate-pulse" />
                Syncing...
              </>
            ) : (
              <>
                <CloudUpload className="w-4 h-4" />
                Sync ({unsyncedCount})
              </>
            )}
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        {projectId && <div className="mb-4"><LegacyDeviceRecovery actorId={ownerId} projectId={projectId} onRefresh={loadObservations} /></div>}
        {observations.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-500">
            <p className="text-lg font-medium">No observations yet</p>
            <p className="text-sm">Tap the + button to add your first observation</p>
          </div>
        ) : (
          <div className="space-y-2">
            {observations.map((obs, idx) => (
              <ObservationCard 
                key={obs.id} 
                observation={obs} 
                index={observations.length - idx}
                photoCount={photoCounts[obs.id] ?? 0}
              />
            ))}
          </div>
        )}
      </div>

      <div className="sticky bottom-0 border-t bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <button
          onClick={() => setShowAddModal(true)}
          className="flex w-full min-h-14 items-center justify-center gap-2 rounded-lg bg-blue-600 py-4 text-lg font-semibold text-white active:bg-blue-700"
        >
          <span className="text-2xl">+</span>
          Add Observation
        </button>
      </div>

      {showAddModal && (
        <QuickAddModal
          onAdd={handleAddObservation}
          onClose={() => setShowAddModal(false)}
        />
      )}
    </div>
  );
}

type SavedFieldObservation = FieldObservation & { id: string; timestamp: number; synced?: boolean }

function ObservationCard({ observation, index, photoCount }: { observation: SavedFieldObservation; index: number; photoCount: number }) {
  return (
    <div className="bg-white rounded-lg p-4 shadow-sm border">
      <div className="flex items-center justify-between mb-2">
        <span className="font-mono font-bold text-lg">
          {observation.backsight || '—'} → {observation.foresight || observation.pointName}
        </span>
        <span className="text-xs text-gray-500">#{index}</span>
      </div>
      
      {!observation.ownerId && observation.deliveryReceipt?.legacyRecoveryReview && <p className="mb-2 text-xs text-amber-700">Capture author unknown · recovery reviewed</p>}
      <div className="grid grid-cols-3 gap-2 text-sm">
        <div>
          <span className="text-gray-500">HA</span>
          <span className="font-mono ml-1">{observation.horizontalAngle?.toFixed(4) ?? '—'}°</span>
        </div>
        <div>
          <span className="text-gray-500">VA</span>
          <span className="font-mono ml-1">{observation.verticalAngle?.toFixed(4) ?? '—'}°</span>
        </div>
        <div>
          <span className="text-gray-500">Dist</span>
          <span className="font-mono ml-1">{observation.slopeDistance?.toFixed(3) ?? '—'}m</span>
        </div>
      </div>
      
      <div className="flex items-center justify-between mt-2 text-xs">
        <span className="text-gray-400">
          {new Date(observation.timestamp).toLocaleTimeString()}
        </span>
        {observation.synced ? (
          <span className="text-green-600 flex items-center gap-1">
            <CheckCircle className="w-3 h-3" />
            Synced
          </span>
        ) : (
          <span className="text-yellow-600">Pending sync</span>
        )}
      </div>
      
      {observation.notes && (
        <p className="mt-2 text-sm text-gray-600 italic">{observation.notes}</p>
      )}
      {photoCount > 0 && (
        <p className="mt-2 flex items-center gap-1 text-xs text-gray-500">
          <ImageIcon aria-hidden="true" className="w-3 h-3" /> {photoCount} original field photo{photoCount === 1 ? '' : 's'} attached
        </p>
      )}
    </div>
  );
}
