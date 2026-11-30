-- Add Promotion Permission, Cadet Officer UOD & Monthly Uniform Schedule RPC, and Promotion Request Types

ALTER TABLE public.squadron_members
  ADD COLUMN IF NOT EXISTS can_manage_promotions boolean NOT NULL DEFAULT false;

ALTER TABLE public.squadron_cadet_progress
  ADD COLUMN IF NOT EXISTS request_type text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS requested_at timestamptz;

CREATE OR REPLACE FUNCTION public.is_cadet_officer_of_squadron(_squadron_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.squadron_members sm
    LEFT JOIN public.profiles p ON p.id = sm.user_id
    WHERE sm.squadron_id = _squadron_id
      AND sm.user_id = auth.uid()
      AND (
        COALESCE(sm.full_name, '') ~* '(^|\s|,)c/\s*(2d\s*lt|2nd\s*lt|1st\s*lt|capt|maj|lt\s*col|col)(\s|$|,)'
        OR COALESCE(sm.rank, '') ~* '^\s*c/\s*(2d\s*lt|2nd\s*lt|1st\s*lt|capt|maj|lt\s*col|col)\s*$'
        OR COALESCE(p.full_name, '') ~* '(^|\s|,)c/\s*(2d\s*lt|2nd\s*lt|1st\s*lt|capt|maj|lt\s*col|col)(\s|$|,)'
        OR COALESCE(p.rank, '') ~* '^\s*c/\s*(2d\s*lt|2nd\s*lt|1st\s*lt|capt|maj|lt\s*col|col)\s*$'
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_squadron_events(target_squadron_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin_of_squadron(target_squadron_id)
    OR public.is_cadet_officer_of_squadron(target_squadron_id)
    OR public.is_dev_user()
    OR EXISTS (
      SELECT 1
      FROM public.squadron_members sm
      WHERE sm.squadron_id = target_squadron_id
        AND sm.user_id = auth.uid()
        AND sm.can_create_events = true
    );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_squadron_promotions(_squadron_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin_of_squadron(_squadron_id)
    OR public.is_dev_user()
    OR EXISTS (
      SELECT 1
      FROM public.squadron_members sm
      WHERE sm.squadron_id = _squadron_id
        AND sm.user_id = auth.uid()
        AND sm.can_manage_promotions = true
    );
$$;

CREATE OR REPLACE FUNCTION public.update_squadron_meeting_briefing(
  _squadron_id uuid,
  _briefing jsonb
)
RETURNS public.squadrons
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  updated_row public.squadrons;
BEGIN
  IF NOT (
    public.is_admin_of_squadron(_squadron_id)
    OR public.can_manage_squadron_events(_squadron_id)
    OR public.is_cadet_officer_of_squadron(_squadron_id)
    OR public.is_dev_user()
  ) THEN
    RAISE EXCEPTION 'Not authorized to update squadron meeting schedule and uniform plan.';
  END IF;

  UPDATE public.squadrons
  SET next_meeting_briefing = COALESCE(_briefing, '{}'::jsonb)
  WHERE id = _squadron_id
  RETURNING * INTO updated_row;

  RETURN updated_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_cadet_officer_of_squadron(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_squadron_promotions(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_squadron_meeting_briefing(uuid, jsonb) TO authenticated;

DROP POLICY IF EXISTS "Cadets or admins can insert cadet progress" ON public.squadron_cadet_progress;
DROP POLICY IF EXISTS "Cadets or promotion managers can insert cadet progress" ON public.squadron_cadet_progress;
CREATE POLICY "Cadets or promotion managers can insert cadet progress" ON public.squadron_cadet_progress
  FOR INSERT WITH CHECK (
    (auth.uid() = user_id AND public.is_member_of_squadron(squadron_id))
    OR public.can_manage_squadron_promotions(squadron_id)
  );

DROP POLICY IF EXISTS "Cadets or admins can update cadet progress" ON public.squadron_cadet_progress;
DROP POLICY IF EXISTS "Cadets or promotion managers can update cadet progress" ON public.squadron_cadet_progress;
CREATE POLICY "Cadets or promotion managers can update cadet progress" ON public.squadron_cadet_progress
  FOR UPDATE USING (
    auth.uid() = user_id OR public.can_manage_squadron_promotions(squadron_id)
  )
  WITH CHECK (
    auth.uid() = user_id OR public.can_manage_squadron_promotions(squadron_id)
  );
