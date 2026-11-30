-- Member Account Types, Per-Type Permissions, and Participant-Only Event Visibility

-- 1. Add account_type to profiles and squadron_members, and member_types JSONB to squadrons
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS account_type text NOT NULL DEFAULT 'other';

ALTER TABLE public.squadron_members
  ADD COLUMN IF NOT EXISTS account_type text NOT NULL DEFAULT 'other';

ALTER TABLE public.squadrons
  ADD COLUMN IF NOT EXISTS member_types jsonb NOT NULL DEFAULT '[
    {"id":"cadet","label":"Cadet","canViewRoster":true,"canViewChain":true,"isSystem":true},
    {"id":"senior","label":"Senior Member","canViewRoster":true,"canViewChain":true,"isSystem":true},
    {"id":"other","label":"Other","canViewRoster":false,"canViewChain":false,"isSystem":true}
  ]'::jsonb;

-- 2. Helper function to infer CAP account type from email, full_name, and optional rank
CREATE OR REPLACE FUNCTION public.infer_cap_account_type(
  p_email text,
  p_full_name text,
  p_rank text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_email text := lower(coalesce(p_email, ''));
  v_domain text := split_part(v_email, '@', 2);
  v_name text := trim(coalesce(p_full_name, ''));
  v_rank text := trim(coalesce(p_rank, ''));
  v_combined text := trim(v_rank || ' ' || v_name);
BEGIN
  -- Cadet detection: C/<rank> anywhere in name/rank, Cadet rank prefix, or cadet email domain
  IF v_combined ~* '(^|\s|,)c/\s*(cadet|ab|amn|a1c|sra|ssgt|tsgt|msgt|smsgt|cmsgt|2d\s*lt|2nd\s*lt|1st\s*lt|capt|maj|lt\s*col|col)(\s|$|,)'
     OR v_combined ~* '(^|\s)c/[a-z0-9]+'
     OR v_rank ~* '^cadet$'
     OR v_name ~* '^cadet\s+'
     OR v_domain LIKE '%cadet%'
  THEN
    RETURN 'cadet';
  END IF;

  -- Senior member detection: no C/ in name/rank, and has a recognized CAP senior rank
  IF v_combined ~* '(^|\s|,)(2d\s*lt|2nd\s*lt|second\s*lieutenant|1st\s*lt|first\s*lieutenant|capt|captain|maj\s*gen|major\s*general|brig\s*gen|brigadier\s*general|lt\s*col|lieutenant\s*colonel|maj|major|col|colonel|cmsgt|chief\s*master\s*sergeant|smsgt|senior\s*master\s*sergeant|msgt|master\s*sergeant|tsgt|technical\s*sergeant|ssgt|staff\s*sergeant|sfo|senior\s*flight\s*officer|tfo|technical\s*flight\s*officer|fo|flight\s*officer|sm|senior\s*member)(\s|$|,)'
  THEN
    RETURN 'senior';
  END IF;

  RETURN 'other';
END;
$$;

-- 3. Update handle_new_user trigger function so new signups automatically get their inferred account_type
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name text;
  v_rank text;
  v_account_type text;
BEGIN
  v_full_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    NEW.email
  );
  v_rank := NEW.raw_user_meta_data->>'rank';
  v_account_type := public.infer_cap_account_type(NEW.email, v_full_name, v_rank);

  INSERT INTO public.profiles (id, email, full_name, rank, account_type)
  VALUES (
    NEW.id,
    NEW.email,
    v_full_name,
    v_rank,
    v_account_type
  )
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    account_type = CASE
      WHEN public.profiles.account_type IS NULL OR public.profiles.account_type = 'other'
        THEN EXCLUDED.account_type
      ELSE public.profiles.account_type
    END,
    last_logged_in = timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

-- 4. Backfill existing profiles and squadron_members using infer_cap_account_type
UPDATE public.profiles
SET account_type = CASE
  WHEN id = '00000000-0000-0000-0000-000000123456'::uuid THEN 'senior'
  ELSE public.infer_cap_account_type(email, full_name, rank)
END;

UPDATE public.squadron_members sm
SET account_type = public.infer_cap_account_type(
  COALESCE(sm.email, p.email),
  COALESCE(sm.full_name, p.full_name),
  COALESCE(sm.rank, p.rank)
)
FROM public.profiles p
WHERE sm.user_id = p.id;

UPDATE public.squadrons
SET member_types = '[
  {"id":"cadet","label":"Cadet","canViewRoster":true,"canViewChain":true,"isSystem":true},
  {"id":"senior","label":"Senior Member","canViewRoster":true,"canViewChain":true,"isSystem":true},
  {"id":"other","label":"Other","canViewRoster":false,"canViewChain":false,"isSystem":true}
]'::jsonb
WHERE member_types IS NULL OR jsonb_typeof(member_types) <> 'array' OR jsonb_array_length(member_types) = 0;

-- 5. Enforce strict participant-only event visibility & attendance request permissions
CREATE OR REPLACE FUNCTION public.is_participant_in_attendance_event(target_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_dev_user()
  OR EXISTS (
    SELECT 1
    FROM public.squadron_event_responses ser
    WHERE ser.event_id = target_event_id
      AND ser.user_id = auth.uid()
  )
  OR EXISTS (
    SELECT 1
    FROM public.squadron_calendar_events sce
    WHERE sce.attendance_event_id = target_event_id
      AND auth.uid() = ANY (sce.invited_user_ids)
  )
  OR (
    NOT EXISTS (
      SELECT 1
      FROM public.squadron_event_responses ser2
      WHERE ser2.event_id = target_event_id
    )
    AND EXISTS (
      SELECT 1
      FROM public.squadron_events se
      WHERE se.id = target_event_id
        AND se.created_by = auth.uid()
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_invited_to_calendar_event(
  target_squadron_id uuid,
  target_event_name text,
  target_event_time text
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.squadron_calendar_events sce
    WHERE sce.squadron_id = target_squadron_id
      AND sce.name = target_event_name
      AND sce.event_time = target_event_time
      AND auth.uid() = ANY (sce.invited_user_ids)
  );
$$;

DROP POLICY IF EXISTS "Creators and invited users can view calendar events" ON public.squadron_calendar_events;
DROP POLICY IF EXISTS "Invited participants can view calendar events" ON public.squadron_calendar_events;
CREATE POLICY "Invited participants can view calendar events" ON public.squadron_calendar_events
  FOR SELECT USING (
    public.is_dev_user() OR (auth.uid() = ANY (invited_user_ids))
  );

DROP POLICY IF EXISTS "Authorized users can update calendar events" ON public.squadron_calendar_events;
CREATE POLICY "Authorized users can update calendar events" ON public.squadron_calendar_events
  FOR UPDATE USING (
    created_by = auth.uid()
    OR public.is_admin_of_squadron(squadron_id)
    OR (auth.uid() = ANY (invited_user_ids))
  );

DROP POLICY IF EXISTS "Squadron members can view events" ON public.squadron_events;
DROP POLICY IF EXISTS "Event participants can view events" ON public.squadron_events;
CREATE POLICY "Event participants can view events" ON public.squadron_events
  FOR SELECT USING (
    public.is_participant_in_attendance_event(id)
  );

DROP POLICY IF EXISTS "Admins and permitted members can create events" ON public.squadron_events;
CREATE POLICY "Admins and permitted members can create events" ON public.squadron_events
  FOR INSERT WITH CHECK (
    public.can_manage_squadron_events(squadron_id)
    OR public.is_invited_to_calendar_event(squadron_id, name, event_time)
  );

DROP POLICY IF EXISTS "Squadron members can view event responses" ON public.squadron_event_responses;
DROP POLICY IF EXISTS "Event participants can view event responses" ON public.squadron_event_responses;
CREATE POLICY "Event participants can view event responses" ON public.squadron_event_responses
  FOR SELECT USING (
    public.is_participant_in_attendance_event(event_id)
  );

DROP POLICY IF EXISTS "Event creators and admins can insert invites" ON public.squadron_event_responses;
CREATE POLICY "Event creators and admins can insert invites" ON public.squadron_event_responses
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.squadron_events se
      WHERE se.id = squadron_event_responses.event_id
        AND (
          public.can_manage_squadron_events(se.squadron_id)
          OR se.created_by = auth.uid()
        )
    )
  );
