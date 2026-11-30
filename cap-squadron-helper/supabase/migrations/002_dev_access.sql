-- Dev Access Role & Full-Squadron Access Policies (unlocked via 123456 on sign-in)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
DECLARE
  v_dev_id uuid := '00000000-0000-0000-0000-000000123456';
  v_email text := 'dev@capsquadron.local';
  v_pw text := 'cap-dev-access-123456';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_dev_id) THEN
    INSERT INTO auth.users (
      instance_id,
      id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      raw_app_meta_data,
      raw_user_meta_data,
      created_at,
      updated_at,
      confirmation_token,
      recovery_token,
      email_change_token_new,
      email_change,
      email_change_token_current,
      reauthentication_token
    ) VALUES (
      '00000000-0000-0000-0000-000000000000',
      v_dev_id,
      'authenticated',
      'authenticated',
      v_email,
      crypt(v_pw, gen_salt('bf')),
      now(),
      '{"provider":"email","providers":["email"],"is_dev":true}'::jsonb,
      '{"full_name":"Dev Command","is_dev":true}'::jsonb,
      now(),
      now(),
      '',
      '',
      '',
      '',
      '',
      ''
    );
  ELSE
    UPDATE auth.users
    SET encrypted_password = crypt(v_pw, gen_salt('bf')),
        email_confirmed_at = COALESCE(email_confirmed_at, now()),
        raw_app_meta_data = '{"provider":"email","providers":["email"],"is_dev":true}'::jsonb,
        raw_user_meta_data = '{"full_name":"Dev Command","is_dev":true}'::jsonb,
        updated_at = now()
    WHERE id = v_dev_id;
  END IF;

  INSERT INTO auth.identities (
    id,
    user_id,
    provider_id,
    identity_data,
    provider,
    last_sign_in_at,
    created_at,
    updated_at
  ) VALUES (
    v_dev_id,
    v_dev_id,
    v_email,
    jsonb_build_object('sub', v_dev_id::text, 'email', v_email, 'email_verified', true),
    'email',
    now(),
    now(),
    now()
  )
  ON CONFLICT (provider_id, provider) DO NOTHING;

  INSERT INTO public.profiles (id, email, full_name, rank)
  VALUES (v_dev_id, v_email, 'Dev Command', 'Col')
  ON CONFLICT (id) DO UPDATE
  SET email = EXCLUDED.email,
      full_name = EXCLUDED.full_name;
END $$;

CREATE OR REPLACE FUNCTION public.is_dev_user()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() = '00000000-0000-0000-0000-000000123456'::uuid;
$$;

CREATE OR REPLACE FUNCTION public.is_member_of_squadron(target_squadron_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_dev_user() OR EXISTS (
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
  SELECT public.is_dev_user() OR EXISTS (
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
  SELECT public.is_dev_user() OR EXISTS (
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

DROP POLICY IF EXISTS "Dev user can view all squadrons" ON public.squadrons;
CREATE POLICY "Dev user can view all squadrons" ON public.squadrons
  FOR SELECT USING (public.is_dev_user());

DROP POLICY IF EXISTS "Dev user can view all profiles" ON public.profiles;
CREATE POLICY "Dev user can view all profiles" ON public.profiles
  FOR SELECT USING (public.is_dev_user());

DROP POLICY IF EXISTS "Dev user can view all calendar events" ON public.squadron_calendar_events;
CREATE POLICY "Dev user can view all calendar events" ON public.squadron_calendar_events
  FOR SELECT USING (public.is_dev_user());

DROP POLICY IF EXISTS "Dev user can manage squadron members" ON public.squadron_members;
CREATE POLICY "Dev user can manage squadron members" ON public.squadron_members
  FOR INSERT WITH CHECK (public.is_dev_user());
