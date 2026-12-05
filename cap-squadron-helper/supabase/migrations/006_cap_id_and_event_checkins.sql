-- 006_cap_id_and_event_checkins.sql
-- Adds CAP ID (cap_id) to profiles & squadron_members, updates new-user trigger,
-- provides set_my_cap_id RPC, and creates squadron_event_checkins for Event Dashboard CAPID sign-in.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS cap_id text;

ALTER TABLE public.squadron_members
  ADD COLUMN IF NOT EXISTS cap_id text;

UPDATE public.profiles
SET cap_id = '999999'
WHERE id = '00000000-0000-0000-0000-000000123456'::uuid
  AND (cap_id IS NULL OR trim(cap_id) = '');

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_full_name text;
  v_rank text;
  v_cap_id text;
  v_account_type text;
BEGIN
  v_full_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    NEW.email
  );
  v_rank := NEW.raw_user_meta_data->>'rank';
  v_cap_id := NULLIF(regexp_replace(COALESCE(NEW.raw_user_meta_data->>'cap_id', ''), '[^0-9]', '', 'g'), '');
  v_account_type := public.infer_cap_account_type(NEW.email, v_full_name, v_rank);

  INSERT INTO public.profiles (id, email, full_name, rank, account_type, cap_id)
  VALUES (
    NEW.id,
    NEW.email,
    v_full_name,
    v_rank,
    v_account_type,
    v_cap_id
  )
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    cap_id = COALESCE(EXCLUDED.cap_id, public.profiles.cap_id),
    account_type = CASE
      WHEN public.profiles.account_type IS NULL OR public.profiles.account_type = 'other'
        THEN EXCLUDED.account_type
      ELSE public.profiles.account_type
    END,
    last_logged_in = timezone('utc'::text, now());
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_my_cap_id(_cap_id text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_clean text;
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated.';
  END IF;

  v_clean := regexp_replace(COALESCE(_cap_id, ''), '[^0-9]', '', 'g');
  IF length(v_clean) < 5 OR length(v_clean) > 8 THEN
    RAISE EXCEPTION 'Please enter a valid 6-digit CAP ID.';
  END IF;

  UPDATE public.profiles
  SET cap_id = v_clean
  WHERE id = v_uid;

  UPDATE public.squadron_members
  SET cap_id = v_clean
  WHERE user_id = v_uid;

  RETURN v_clean;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.set_my_cap_id(text) TO authenticated;

CREATE TABLE IF NOT EXISTS public.squadron_event_checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squadron_id uuid NOT NULL REFERENCES public.squadrons(id) ON DELETE CASCADE,
  calendar_event_id uuid NOT NULL REFERENCES public.squadron_calendar_events(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  cap_id text NOT NULL,
  member_name text NOT NULL,
  checked_in_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  checked_in_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  notes text DEFAULT ''::text,
  UNIQUE (calendar_event_id, cap_id)
);

CREATE INDEX IF NOT EXISTS idx_squadron_event_checkins_event
  ON public.squadron_event_checkins(calendar_event_id);

CREATE INDEX IF NOT EXISTS idx_squadron_event_checkins_squadron
  ON public.squadron_event_checkins(squadron_id);

ALTER TABLE public.squadron_event_checkins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Squadron members can view event checkins" ON public.squadron_event_checkins;
CREATE POLICY "Squadron members can view event checkins"
  ON public.squadron_event_checkins
  FOR SELECT
  USING (
    public.is_dev_user()
    OR public.is_member_of_squadron(squadron_id)
  );

DROP POLICY IF EXISTS "Event managers or self can insert event checkins" ON public.squadron_event_checkins;
CREATE POLICY "Event managers or self can insert event checkins"
  ON public.squadron_event_checkins
  FOR INSERT
  WITH CHECK (
    public.is_dev_user()
    OR public.can_manage_squadron_events(squadron_id)
    OR EXISTS (
      SELECT 1
      FROM public.squadron_calendar_events sce
      WHERE sce.id = calendar_event_id
        AND sce.created_by = auth.uid()
    )
    OR (
      user_id = auth.uid()
      AND EXISTS (
        SELECT 1
        FROM public.squadron_calendar_events sce
        WHERE sce.id = calendar_event_id
          AND auth.uid() = ANY (sce.invited_user_ids)
      )
    )
  );

DROP POLICY IF EXISTS "Event managers can update event checkins" ON public.squadron_event_checkins;
CREATE POLICY "Event managers can update event checkins"
  ON public.squadron_event_checkins
  FOR UPDATE
  USING (
    public.is_dev_user()
    OR public.can_manage_squadron_events(squadron_id)
    OR EXISTS (
      SELECT 1
      FROM public.squadron_calendar_events sce
      WHERE sce.id = calendar_event_id
        AND sce.created_by = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Event managers or self can delete event checkins" ON public.squadron_event_checkins;
CREATE POLICY "Event managers or self can delete event checkins"
  ON public.squadron_event_checkins
  FOR DELETE
  USING (
    public.is_dev_user()
    OR public.can_manage_squadron_events(squadron_id)
    OR user_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.squadron_calendar_events sce
      WHERE sce.id = calendar_event_id
        AND sce.created_by = auth.uid()
    )
  );
