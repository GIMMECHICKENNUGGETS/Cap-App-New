-- Add UOD / Squadron Operational Briefing, Cadet Promotions Tracker, and Squadron Resource Links

ALTER TABLE public.squadrons
  ADD COLUMN IF NOT EXISTS next_meeting_briefing jsonb NOT NULL DEFAULT '{
    "meetingDate": "",
    "meetingTime": "18:30 - 20:30",
    "location": "Squadron Headquarters",
    "cadetUniform": "ABU (Airman Battle Uniform)",
    "seniorUniform": "Corporate Working Uniform / Polo",
    "focusTopic": "Leadership & Aerospace Night",
    "safetyNote": "Bring CAPID, hydration source, and notebook."
  }'::jsonb;

CREATE TABLE IF NOT EXISTS public.squadron_cadet_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squadron_id uuid NOT NULL REFERENCES public.squadrons(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  current_grade text NOT NULL DEFAULT 'Cadet',
  next_achievement text NOT NULL DEFAULT 'Achievement 1 (Curry)',
  leadership_done boolean NOT NULL DEFAULT false,
  aerospace_done boolean NOT NULL DEFAULT false,
  fitness_done boolean NOT NULL DEFAULT false,
  character_done boolean NOT NULL DEFAULT false,
  drill_done boolean NOT NULL DEFAULT false,
  ready_for_review boolean NOT NULL DEFAULT false,
  testing_officer_notes text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (squadron_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.squadron_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squadron_id uuid NOT NULL REFERENCES public.squadrons(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  url text NOT NULL,
  category text NOT NULL DEFAULT 'Regulations',
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.squadron_cadet_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squadron_resources ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Squadron members can view cadet progress" ON public.squadron_cadet_progress;
CREATE POLICY "Squadron members can view cadet progress" ON public.squadron_cadet_progress
  FOR SELECT USING (
    auth.uid() = user_id OR public.is_member_of_squadron(squadron_id)
  );

DROP POLICY IF EXISTS "Cadets or admins can insert cadet progress" ON public.squadron_cadet_progress;
CREATE POLICY "Cadets or admins can insert cadet progress" ON public.squadron_cadet_progress
  FOR INSERT WITH CHECK (
    (auth.uid() = user_id AND public.is_member_of_squadron(squadron_id))
    OR public.is_admin_of_squadron(squadron_id)
  );

DROP POLICY IF EXISTS "Cadets or admins can update cadet progress" ON public.squadron_cadet_progress;
CREATE POLICY "Cadets or admins can update cadet progress" ON public.squadron_cadet_progress
  FOR UPDATE USING (
    auth.uid() = user_id OR public.is_admin_of_squadron(squadron_id)
  )
  WITH CHECK (
    auth.uid() = user_id OR public.is_admin_of_squadron(squadron_id)
  );

DROP POLICY IF EXISTS "Admins can delete cadet progress" ON public.squadron_cadet_progress;
CREATE POLICY "Admins can delete cadet progress" ON public.squadron_cadet_progress
  FOR DELETE USING (public.is_admin_of_squadron(squadron_id));

DROP POLICY IF EXISTS "Squadron members can view squadron resources" ON public.squadron_resources;
CREATE POLICY "Squadron members can view squadron resources" ON public.squadron_resources
  FOR SELECT USING (public.is_member_of_squadron(squadron_id));

DROP POLICY IF EXISTS "Admins and event managers can create squadron resources" ON public.squadron_resources;
CREATE POLICY "Admins and event managers can create squadron resources" ON public.squadron_resources
  FOR INSERT WITH CHECK (
    public.is_admin_of_squadron(squadron_id)
    OR public.can_manage_squadron_events(squadron_id)
  );

DROP POLICY IF EXISTS "Admins or creators can update squadron resources" ON public.squadron_resources;
CREATE POLICY "Admins or creators can update squadron resources" ON public.squadron_resources
  FOR UPDATE USING (
    created_by = auth.uid() OR public.is_admin_of_squadron(squadron_id)
  );

DROP POLICY IF EXISTS "Admins or creators can delete squadron resources" ON public.squadron_resources;
CREATE POLICY "Admins or creators can delete squadron resources" ON public.squadron_resources
  FOR DELETE USING (
    created_by = auth.uid() OR public.is_admin_of_squadron(squadron_id)
  );
