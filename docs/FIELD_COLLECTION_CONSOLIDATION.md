# Field collection consolidation and release checks

## Field routes and receiver

- /field redirects to /field/collect/points. The existing point form, CSV preview, instrument import, auxiliary field tabs and project guards now live under the collection route. /field/collect continues to offer the station-based collector and a link to the point workspace.
- /field/gnss uses the shared instrument connection panel and reads fixes from instrumentStore. BLE status and callback teardown use the active shared connection. Physical receiver verification is pending.
- NTRIPClientPanel remains unmounted. Its RTCM callback counts received corrections but does not forward them to the active receiver. A mount requires a verified receiver write path and capture evidence that distinguishes reception from delivery to the receiver.

## IndexedDB compatibility and recovery

- The production build retains its existing openers. Only a build explicitly opting into NEXT_PUBLIC_METARDU_OFFLINE_V4=1 uses the shared version 4 opener. The upgrade creates missing stores in the same transaction and preserves existing stores, keys, payloads, and account attribution. Historical versions had conflicting store families. The dormant HTTP mutation queue's legacy store is retained in the schema and is not replayed by the upgrade.
- The metardu-fieldbook and MetarduFieldDB capture stores and their recovery paths remain in service. Their photos, source revisions, delivery leases, and acknowledgements need a reviewed mapping before any cross-database cutover. No store is retired. A real device export was unavailable for inventory or interrupted-copy rehearsal.
- Legacy releases with lower explicit database versions require a browser rollback compatibility plan after version 4 has been opened. Verify cold reopen, two tabs, account switching, interrupted migration, and owner-scoped recovery on a physical field device before promotion. Keep a recoverable device export and prove the rollback path.
