-- UP: Durable idempotency receipts for queued field writes (SW-008).
-- One row per (actor, client entry id). The response is the exact committed
-- result; a replay with the same payload returns it instead of writing again.
-- Receipts are append-only evidence and cascade with their account.
CREATE TABLE public.sync_receipts (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL CHECK (entry_id ~ '^[A-Za-z0-9._:-]{8,200}$'),
  payload_hash TEXT NOT NULL CHECK (payload_hash ~ '^[a-f0-9]{64}$'),
  response JSONB NOT NULL CHECK (jsonb_typeof(response) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, entry_id)
);
ALTER TABLE public.sync_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sync_receipts FROM PUBLIC, authenticated;
GRANT SELECT, INSERT ON public.sync_receipts TO authenticated;
CREATE POLICY sync_receipt_owner_read ON public.sync_receipts FOR SELECT TO authenticated
  USING (user_id::text = NULLIF(current_setting('request.user_id', true), ''));
CREATE POLICY sync_receipt_owner_append ON public.sync_receipts FOR INSERT TO authenticated
  WITH CHECK (user_id::text = NULLIF(current_setting('request.user_id', true), ''));
CREATE FUNCTION public.reject_sync_receipt_update() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN RAISE EXCEPTION 'Sync receipts are immutable.' USING ERRCODE='42501'; END;
$$;
REVOKE ALL ON FUNCTION public.reject_sync_receipt_update() FROM PUBLIC;
CREATE TRIGGER sync_receipt_immutable BEFORE UPDATE ON public.sync_receipts
  FOR EACH ROW EXECUTE FUNCTION public.reject_sync_receipt_update();
-- Supports a later, separately reviewed retention job; receipts are small but
-- unbounded without one.
CREATE INDEX sync_receipts_created ON public.sync_receipts(created_at);

-- DOWN: preserve committed sync receipts; roll back application code instead.
DO $$ BEGIN RAISE EXCEPTION '130 requires a reviewed forward correction; preserve sync receipts.'; END $$;
