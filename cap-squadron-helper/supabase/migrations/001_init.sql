-- CAP Squadron Helper Database Schema & RLS Policies

-- 1. Profiles table
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  full_name text,
  first_name text,
  last_name text,
  rank text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  last_logged_in timestamptz DEFAULT timezone('utc'::text, now())
);

-- 2. Squadrons table
CREATE TABLE IF NOT EXISTS public.squadrons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  charter_number text UNIQUE,
  region text,
  wing text,
  state text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  invite_code text UNIQUE,
  join_code text UNIQUE,
  code text UNIQUE,
  chain_of_command jsonb DEFAULT '[]'::jsonb,
  chain_connections jsonb DEFAULT '[]'::jsonb
);

-- 3. Squadron members table
CREATE TABLE IF NOT EXISTS public.squadron_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squadron_id uuid NOT NULL REFERENCES public.squadrons(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text DEFAULT 'member',
  can_create_events boolean NOT NULL DEFAULT false,
  full_name text,
  email text,
  rank text,
  joined_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (squadron_id, user_id)
);

-- 4. Squadron stream posts
CREATE TABLE IF NOT EXISTS public.squadron_stream_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squadron_id uuid NOT NULL REFERENCES public.squadrons(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Squadron attendance events
CREATE TABLE IF NOT EXISTS public.squadron_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squadron_id uuid NOT NULL REFERENCES public.squadrons(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  event_date text NOT NULL,
  event_time text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Squadron event RSVP responses
CREATE TABLE IF NOT EXISTS public.squadron_event_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.squadron_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'na',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id)
);

-- 7. Squadron calendar events
CREATE TABLE IF NOT EXISTS public.squadron_calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squadron_id uuid NOT NULL REFERENCES public.squadrons(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  event_date text NOT NULL,
  event_time text NOT NULL,
  location text DEFAULT ''::text,
  description text DEFAULT ''::text,
  invited_user_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  attendance_event_id uuid REFERENCES public.squadron_events(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Helper functions
CREATE OR REPLACE FUNCTION public.is_member_of_squadron(target_squadron_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.squadron_members
    WHERE squadron_id = target_squadron_id
      AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin_of_squadron(target_squadron_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.squadron_members
    WHERE squadron_id = target_squadron_id
      AND user_id = auth.uid()
      AND role = 'admin'
  ) OR EXISTS (
    SELECT 1
    FROM public.squadrons
    WHERE id = target_squadron_id
      AND created_by = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_squadron_events(target_squadron_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.squadron_members
    WHERE squadron_id = target_squadron_id
      AND user_id = auth.uid()
      AND (role = 'admin' OR can_create_events = true)
  ) OR EXISTS (
    SELECT 1
    FROM public.squadrons
    WHERE id = target_squadron_id
      AND created_by = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.get_squadron_roster(target_squadron_id uuid)
RETURNS TABLE(membership_id uuid, user_id uuid, role text, full_name text, email text, rank text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    m.id AS membership_id,
    m.user_id,
    m.role,
    COALESCE(m.full_name, p.full_name) AS full_name,
    COALESCE(m.email, p.email) AS email,
    COALESCE(m.rank, p.rank) AS rank
  FROM public.squadron_members m
  LEFT JOIN public.profiles p ON m.user_id = p.id
  WHERE m.squadron_id = target_squadron_id;
$$;

-- Trigger to auto-generate 6-char join/invite code
CREATE OR REPLACE FUNCTION public.generate_invite_code()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  generated text := '';
  i integer;
BEGIN
  IF NEW.join_code IS NULL AND NEW.code IS NULL AND NEW.invite_code IS NULL THEN
    FOR i IN 1..6 LOOP
      generated := generated || substr(chars, floor(random() * length(chars) + 1)::int, 1);
    END LOOP;
    NEW.join_code := generated;
    NEW.invite_code := generated;
    NEW.code := generated;
  ELSE
    generated := COALESCE(NEW.join_code, NEW.code, NEW.invite_code);
    IF NEW.join_code IS NULL THEN NEW.join_code := generated; END IF;
    IF NEW.invite_code IS NULL THEN NEW.invite_code := generated; END IF;
    IF NEW.code IS NULL THEN NEW.code := generated; END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_invite_code ON public.squadrons;
CREATE TRIGGER set_invite_code
  BEFORE INSERT ON public.squadrons
  FOR EACH ROW
  EXECUTE FUNCTION public.generate_invite_code();

-- Auto-create profile row on user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', NEW.email)
  )
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    last_logged_in = timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Enable RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squadrons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squadron_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squadron_stream_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squadron_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squadron_event_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squadron_calendar_events ENABLE ROW LEVEL SECURITY;

-- Profiles RLS
CREATE POLICY "Users can view own profile" ON public.profiles
  FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users can view profiles of squadron co-members" ON public.profiles
  FOR SELECT USING (
    id = auth.uid() OR EXISTS (
      SELECT 1 FROM public.squadron_members m1
      JOIN public.squadron_members m2 ON m1.squadron_id = m2.squadron_id
      WHERE m1.user_id = auth.uid() AND m2.user_id = profiles.id
    )
  );
CREATE POLICY "Users can insert own profile" ON public.profiles
  FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "Users can update own profile" ON public.profiles
  FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Users can delete own profile" ON public.profiles
  FOR DELETE USING (auth.uid() = id);

-- Squadrons RLS
CREATE POLICY "Anyone authenticated can find a squadron by join code" ON public.squadrons
  FOR SELECT USING (
    auth.uid() IS NOT NULL AND (invite_code IS NOT NULL OR join_code IS NOT NULL OR code IS NOT NULL)
  );
CREATE POLICY "Members and creators can view their squadrons" ON public.squadrons
  FOR SELECT USING (
    created_by = auth.uid() OR public.is_member_of_squadron(id)
  );
CREATE POLICY "Users can create squadrons" ON public.squadrons
  FOR INSERT WITH CHECK (auth.uid() = created_by);
CREATE POLICY "Admins can update squadron" ON public.squadrons
  FOR UPDATE USING (public.is_admin_of_squadron(id));
CREATE POLICY "Admins can delete squadron" ON public.squadrons
  FOR DELETE USING (public.is_admin_of_squadron(id));

-- Squadron members RLS
CREATE POLICY "Members can view squadron roster" ON public.squadron_members
  FOR SELECT USING (auth.uid() = user_id OR public.is_member_of_squadron(squadron_id));
CREATE POLICY "Users can insert themselves into squadron" ON public.squadron_members
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Admins can update squadron members" ON public.squadron_members
  FOR UPDATE USING (public.is_admin_of_squadron(squadron_id))
  WITH CHECK (public.is_admin_of_squadron(squadron_id));
CREATE POLICY "Members can leave or admins can remove" ON public.squadron_members
  FOR DELETE USING (auth.uid() = user_id OR public.is_admin_of_squadron(squadron_id));

-- Stream posts RLS
CREATE POLICY "Members can view squadron stream posts" ON public.squadron_stream_posts
  FOR SELECT USING (public.is_member_of_squadron(squadron_id));
CREATE POLICY "Members can create squadron stream posts" ON public.squadron_stream_posts
  FOR INSERT WITH CHECK (auth.uid() = author_id AND public.is_member_of_squadron(squadron_id));
CREATE POLICY "Admins or authors can delete stream posts" ON public.squadron_stream_posts
  FOR DELETE USING (auth.uid() = author_id OR public.is_admin_of_squadron(squadron_id));

-- Squadron events (attendance) RLS
CREATE POLICY "Squadron members can view events" ON public.squadron_events
  FOR SELECT USING (public.is_member_of_squadron(squadron_id));
CREATE POLICY "Admins and permitted members can create events" ON public.squadron_events
  FOR INSERT WITH CHECK (public.can_manage_squadron_events(squadron_id));
CREATE POLICY "Admins or creators can update events" ON public.squadron_events
  FOR UPDATE USING (created_by = auth.uid() OR public.is_admin_of_squadron(squadron_id));
CREATE POLICY "Admins or creators can delete events" ON public.squadron_events
  FOR DELETE USING (created_by = auth.uid() OR public.is_admin_of_squadron(squadron_id));

-- Event responses RLS
CREATE POLICY "Squadron members can view event responses" ON public.squadron_event_responses
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.squadron_events se
      WHERE se.id = squadron_event_responses.event_id
        AND public.is_member_of_squadron(se.squadron_id)
    )
  );
CREATE POLICY "Event creators and admins can insert invites" ON public.squadron_event_responses
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.squadron_events se
      WHERE se.id = squadron_event_responses.event_id
        AND public.can_manage_squadron_events(se.squadron_id)
    )
  );
CREATE POLICY "Invited users or admins can update RSVP" ON public.squadron_event_responses
  FOR UPDATE USING (
    user_id = auth.uid() OR EXISTS (
      SELECT 1 FROM public.squadron_events se
      WHERE se.id = squadron_event_responses.event_id
        AND public.is_admin_of_squadron(se.squadron_id)
    )
  )
  WITH CHECK (
    user_id = auth.uid() OR EXISTS (
      SELECT 1 FROM public.squadron_events se
      WHERE se.id = squadron_event_responses.event_id
        AND public.is_admin_of_squadron(se.squadron_id)
    )
  );
CREATE POLICY "Creators or admins can delete invites" ON public.squadron_event_responses
  FOR DELETE USING (
    EXISTS (
      SELECT 1 FROM public.squadron_events se
      WHERE se.id = squadron_event_responses.event_id
        AND (se.created_by = auth.uid() OR public.is_admin_of_squadron(se.squadron_id))
    )
  );

-- Calendar events RLS
CREATE POLICY "Creators and invited users can view calendar events" ON public.squadron_calendar_events
  FOR SELECT USING (created_by = auth.uid() OR auth.uid() = ANY (invited_user_ids));
CREATE POLICY "Authorized users can create calendar events" ON public.squadron_calendar_events
  FOR INSERT WITH CHECK (public.can_manage_squadron_events(squadron_id));
CREATE POLICY "Authorized users can update calendar events" ON public.squadron_calendar_events
  FOR UPDATE USING (created_by = auth.uid() OR public.is_admin_of_squadron(squadron_id));
CREATE POLICY "Authorized users can delete calendar events" ON public.squadron_calendar_events
  FOR DELETE USING (created_by = auth.uid() OR public.is_admin_of_squadron(squadron_id));

-- Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.squadron_stream_posts;
ALTER PUBLICATION supabase_realtime ADD TABLE public.squadron_calendar_events;
ALTER PUBLICATION supabase_realtime ADD TABLE public.squadron_event_responses;
