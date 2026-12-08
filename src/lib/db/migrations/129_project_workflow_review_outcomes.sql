-- UP: Durable, attributed workflow review outcomes and a one-shot legacy
-- step repair for the non-contiguous registered workflows.
-- Existing applied migrations, projects and quality checks are unchanged.
-- The table stores review decisions only: it never replaces a quality
-- measurement, and a failed acknowledgement never marks a check passed.
CREATE FUNCTION public.workflow_review_project_access(target UUID, require_write BOOLEAN DEFAULT FALSE)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT public.field_observation_project_access(target,require_write)
   AND NOT EXISTS(SELECT 1 FROM public.surveyor_profiles sp
     WHERE sp.user_id::text=NULLIF(current_setting('request.user_id',true),'') AND sp.is_suspended=TRUE);
$$;
REVOKE ALL ON FUNCTION public.workflow_review_project_access(UUID,BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.workflow_review_project_access(UUID,BOOLEAN) TO authenticated;

CREATE TABLE public.project_workflow_review_outcomes (
 id UUID PRIMARY KEY,
 project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
 quality_check_id UUID REFERENCES public.quality_checks(id) ON DELETE SET NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('passed','failed_acknowledged')),
 evidence_fingerprint TEXT NOT NULL CHECK(evidence_fingerprint ~ '^[a-f0-9]{64}$'),
 reviewer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
 acknowledgement_reason TEXT CHECK(acknowledgement_reason IS NULL OR (length(btrim(acknowledgement_reason))>0 AND length(acknowledgement_reason)<=4000)),
 created_at TIMESTAMPTZ NOT NULL DEFAULT transaction_timestamp(),
 -- A pass needs no reason; a failed acknowledgement is recorded with one.
 CHECK((outcome='passed' AND acknowledgement_reason IS NULL)
   OR (outcome='failed_acknowledged' AND acknowledgement_reason IS NOT NULL))
);
CREATE INDEX project_workflow_review_outcome_history
 ON public.project_workflow_review_outcomes(project_id,created_at DESC,id DESC);
ALTER TABLE public.project_workflow_review_outcomes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_workflow_review_outcomes FROM PUBLIC,authenticated;
GRANT SELECT,INSERT ON public.project_workflow_review_outcomes TO authenticated;
-- Existing default ACLs may grant direct runtime DML independently of authenticated.
-- Remove mutation grants only on this new evidence table; preserve its owner and unrelated privileges.
DO $review_acl$
DECLARE runtime_grantee RECORD;
BEGIN
 FOR runtime_grantee IN
   SELECT DISTINCT role.rolname
   FROM pg_class relation
   CROSS JOIN LATERAL aclexplode(COALESCE(relation.relacl,acldefault('r',relation.relowner))) privilege
   JOIN pg_roles role ON role.oid=privilege.grantee
   WHERE relation.oid='public.project_workflow_review_outcomes'::regclass AND privilege.grantee<>relation.relowner
     AND privilege.privilege_type IN ('UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER')
 LOOP
   EXECUTE format('REVOKE UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON TABLE public.project_workflow_review_outcomes FROM %I',runtime_grantee.rolname);
 END LOOP;
END
$review_acl$;
CREATE POLICY workflow_review_outcome_read ON public.project_workflow_review_outcomes FOR SELECT TO authenticated
 USING(public.workflow_review_project_access(project_id,FALSE));
CREATE POLICY workflow_review_outcome_create ON public.project_workflow_review_outcomes FOR INSERT TO authenticated WITH CHECK(
 reviewer_id::text=NULLIF(current_setting('request.user_id',true),'') AND created_at=transaction_timestamp()
 AND public.workflow_review_project_access(project_id,TRUE));
CREATE FUNCTION public.reject_workflow_review_outcome_mutation()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN RAISE EXCEPTION 'Workflow review outcomes are append-only; record a new attributed decision.' USING ERRCODE='42501'; END;
$$;
REVOKE ALL ON FUNCTION public.reject_workflow_review_outcome_mutation() FROM PUBLIC;
CREATE TRIGGER workflow_review_outcome_immutable BEFORE UPDATE OR DELETE ON public.project_workflow_review_outcomes
 FOR EACH ROW EXECUTE FUNCTION public.reject_workflow_review_outcome_mutation();

-- One-shot legacy step repair (idempotent by construction).
-- 1. The five workflows whose registered sequence jumps 4 → 6 never had a
--    step 5: every stored 5 there came from +1 arithmetic after Review, and
--    means the project reached Submission. Cadastral and topographic keep
--    their valid step 5 (Plans / Review). Unknown survey types are NOT
--    relabelled: an uninterpretable type stays exactly as stored.
UPDATE public.projects
   SET workflow_step = 6,
       workflow_max_unlocked = GREATEST(COALESCE(workflow_max_unlocked,0),6),
       updated_at = NOW()
 WHERE survey_type IN ('engineering','construction','geodetic','drone','deformation')
   AND workflow_step = 5;
-- 2. Enforce a coherent stored relationship: max unlocked stays inside the
--    1..6 registered range and never sits below the current step. A high
--    unlocked value alone does not admit submission; admission is decided
--    from evidence in the application gate.
UPDATE public.projects
   SET workflow_max_unlocked = LEAST(
         GREATEST(COALESCE(workflow_max_unlocked,workflow_step,1),COALESCE(workflow_step,1)),
         6)
 WHERE COALESCE(workflow_max_unlocked,-1) > 6
    OR COALESCE(workflow_max_unlocked,-1) < COALESCE(workflow_step,1);
-- DOWN: Retain review evidence; an older app may ignore the additive
-- table/functions, and the step repair is forward-only.
DO $$ BEGIN RAISE EXCEPTION '129 retains workflow review evidence. Use a forward correction.'; END $$;
