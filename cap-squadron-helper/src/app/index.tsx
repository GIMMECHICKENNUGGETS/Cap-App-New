import { User } from '@supabase/supabase-js';
import * as AuthSession from 'expo-auth-session';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedButton } from '@/components/AnimatedButton';
import { CapEmblemLogo } from '@/components/CapEmblemLogo';
import { FadeUp, SkeletonBlock, SkeletonStack } from '@/components/ui/primitives';
import {
  readPendingCapId,
  writePendingCapId,
} from '@/components/CapIdRequiredModalHost';
import {
  DEFAULT_MEMBER_TYPES,
  formatCapMemberName,
  inferCapAccountType,
  isValidCapId,
  sanitizeCapIdInput,
} from '@/lib/capFormat';
import { copyJoinCode, showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import {
  DEV_SECRET_SEQUENCE,
  DEV_USER_EMAIL,
  DEV_USER_PASSWORD,
  isDevAccessUser,
  RADIUS,
  SHADOW,
  SPACE,
  THEME,
  TYPE,
} from '@/lib/theme';
import { Squadron } from '@/types/squadron';

WebBrowser.maybeCompleteAuthSession();

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const getSquadronJoinCode = (s?: Squadron | null) =>
  s?.join_code || s?.code || s?.invite_code || '';

export default function HomeScreen() {
  const router = useRouter();
  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'signin' | 'register'>('signin');
  const [signupCapId, setSignupCapId] = useState('');
  const [signupFullName, setSignupFullName] = useState('');
  const [authEmailInput, setAuthEmailInput] = useState('');
  const [authPasswordInput, setAuthPasswordInput] = useState('');
  const [authSuccessNotice, setAuthSuccessNotice] = useState<string | null>(null);

  const [squadrons, setSquadrons] = useState<Squadron[]>([]);
  const [loadingSquadrons, setLoadingSquadrons] = useState(false);
  const [unitSearch, setUnitSearch] = useState('');

  const [joinModalVisible, setJoinModalVisible] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joining, setJoining] = useState(false);

  const [createModalVisible, setCreateModalVisible] = useState(false);
  const [newName, setNewName] = useState('');
  const [newWing, setNewWing] = useState('');
  const [newCharter, setNewCharter] = useState('');
  const [creating, setCreating] = useState(false);

  const keyBufferRef = useRef('');
  const devUnlockingRef = useRef(false);

  const isDevUser = isDevAccessUser(user);

  const syncProfile = useCallback(async (u: User) => {
    if (!u) return;
    try {
      const rawName =
        u.user_metadata?.full_name || u.user_metadata?.name || u.email || 'Cadet / Member';
      const rawRank = u.user_metadata?.rank || null;
      const formatted = formatCapMemberName(rawName, rawRank);
      const inferredType = isDevAccessUser(u)
        ? 'senior'
        : inferCapAccountType(u.email, rawName, rawRank);

      const { data: existingProfile } = await supabase
        .from('profiles')
        .select('account_type, full_name, rank, cap_id')
        .eq('id', u.id)
        .maybeSingle();

      const pendingCapId = readPendingCapId();
      const metaCapId = sanitizeCapIdInput(u.user_metadata?.cap_id);
      const resolvedCapId =
        sanitizeCapIdInput(existingProfile?.cap_id) ||
        (isValidCapId(pendingCapId) ? pendingCapId : '') ||
        (isValidCapId(metaCapId) ? metaCapId : '') ||
        null;

      if (resolvedCapId && pendingCapId) {
        writePendingCapId('');
      }

      const resolvedAccountType =
        existingProfile?.account_type && existingProfile.account_type !== 'other'
          ? existingProfile.account_type
          : inferCapAccountType(
              u.email,
              existingProfile?.full_name || formatted,
              existingProfile?.rank || rawRank
            ) || inferredType;

      await supabase.from('profiles').upsert({
        id: u.id,
        email: u.email,
        full_name: existingProfile?.full_name || formatted,
        account_type: isDevAccessUser(u) ? 'senior' : resolvedAccountType,
        ...(resolvedCapId ? { cap_id: resolvedCapId } : {}),
        last_logged_in: new Date().toISOString(),
      });

      if (resolvedCapId) {
        await supabase
          .from('squadron_members')
          .update({ cap_id: resolvedCapId })
          .eq('user_id', u.id)
          .is('cap_id', null);
      }
    } catch {
      // ignore non-fatal profile upsert error
    }
  }, []);

  const loadSquadrons = useCallback(async (activeUser: User) => {
    try {
      setLoadingSquadrons(true);

      if (isDevAccessUser(activeUser)) {
        const { data: allRows, error: allErr } = await supabase
          .from('squadrons')
          .select('*')
          .order('name', { ascending: true });
        if (allErr) throw allErr;
        const normalized = (Array.isArray(allRows) ? allRows : []).map((s) => ({
          ...s,
          join_code: getSquadronJoinCode(s),
        }));
        setSquadrons(normalized);
        return;
      }

      const { data: memberRows, error: memberErr } = await supabase
        .from('squadron_members')
        .select('squadron_id')
        .eq('user_id', activeUser.id);
      if (memberErr) throw memberErr;

      const ids = (Array.isArray(memberRows) ? memberRows : [])
        .map((m) => m.squadron_id)
        .filter(Boolean);

      if (ids.length === 0) {
        setSquadrons([]);
        return;
      }

      const { data: squadronRows, error: sqErr } = await supabase
        .from('squadrons')
        .select('*')
        .in('id', ids)
        .order('name', { ascending: true });
      if (sqErr) throw sqErr;

      const normalized = (Array.isArray(squadronRows) ? squadronRows : []).map((s) => ({
        ...s,
        join_code: getSquadronJoinCode(s),
      }));
      setSquadrons(normalized);
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Could not load your squadrons.', 'error');
    } finally {
      setLoadingSquadrons(false);
    }
  }, []);

  const handleDevKeyboardUnlock = useCallback(async () => {
    if (devUnlockingRef.current) return;
    devUnlockingRef.current = true;
    try {
      setAuthError(null);
      setSigningIn(true);
      const { data, error } = await supabase.auth.signInWithPassword({
        email: DEV_USER_EMAIL,
        password: DEV_USER_PASSWORD,
      });
      if (error) throw error;
      if (data?.user) {
        setUser(data.user);
        showAppAlert(
          'Dev Access Unlocked',
          'Signed in with full command access across all squadrons and features.',
          'success'
        );
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to activate dev access.';
      setAuthError(msg);
      showAppAlert('Dev Access Error', msg, 'error');
    } finally {
      setSigningIn(false);
      devUnlockingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || user) {
      keyBufferRef.current = '';
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (!e.key || e.key.length !== 1) return;

      keyBufferRef.current = (keyBufferRef.current + e.key).slice(
        -DEV_SECRET_SEQUENCE.length
      );
      if (keyBufferRef.current === DEV_SECRET_SEQUENCE) {
        keyBufferRef.current = '';
        void handleDevKeyboardUnlock();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [user, handleDevKeyboardUnlock]);

  const handleAuthCallbackUrl = useCallback(async (url?: string | null) => {
    if (!url) return false;
    const queryPart = url.split('?')[1]?.split('#')[0] || '';
    const queryParams = new URLSearchParams(queryPart);
    const queryError = queryParams.get('error_description') || queryParams.get('error');
    if (queryError) {
      throw new Error(decodeURIComponent(queryError.replace(/\+/g, ' ')));
    }

    const code = queryParams.get('code');
    if (code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) throw error;
      if (data?.session?.user) {
        setUser(data.session.user);
        return true;
      }
    }

    const hashPart = url.split('#')[1] || '';
    const hashParams = new URLSearchParams(hashPart);
    const hashError = hashParams.get('error_description') || hashParams.get('error');
    if (hashError) {
      throw new Error(decodeURIComponent(hashError.replace(/\+/g, ' ')));
    }

    const accessToken = hashParams.get('access_token');
    const refreshToken = hashParams.get('refresh_token');
    if (accessToken && refreshToken) {
      const { data, error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (error) throw error;
      if (data?.session?.user) {
        setUser(data.session.user);
        return true;
      }
    }
    return false;
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          const handled = await handleAuthCallbackUrl(window.location.href);
          if (handled) {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        } else {
          const initialUrl = await Linking.getInitialURL();
          if (initialUrl) {
            await handleAuthCallbackUrl(initialUrl);
          }
        }

        const { data, error } = await supabase.auth.getSession();
        if (!active) return;
        if (error) setAuthError(error.message);

        const sessionUser = data?.session?.user ?? null;
        setUser(sessionUser);
        setInitializing(false);
        if (sessionUser) {
          void syncProfile(sessionUser);
          void loadSquadrons(sessionUser);
        }
      } catch (err: any) {
        if (!active) return;
        setAuthError(err?.message || 'Session check failed.');
        setInitializing(false);
      }
    })();

    const urlSub =
      Platform.OS !== 'web'
        ? Linking.addEventListener('url', ({ url }) => {
            void handleAuthCallbackUrl(url).catch((err: any) => {
              setAuthError(err?.message || 'Google sign-in callback failed.');
              setSigningIn(false);
            });
          })
        : null;

    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      setInitializing(false);
      if (nextUser) {
        setSigningIn(false);
        setAuthError(null);
        void syncProfile(nextUser);
        void loadSquadrons(nextUser);
      } else {
        setSquadrons([]);
      }
    });

    return () => {
      active = false;
      urlSub?.remove();
      authSub.subscription.unsubscribe();
    };
  }, [handleAuthCallbackUrl, loadSquadrons, syncProfile]);

  const handleGoogleSignIn = async () => {
    try {
      setAuthError(null);
      setAuthSuccessNotice(null);

      const cleanSignupCapId = sanitizeCapIdInput(signupCapId);
      if (authMode === 'register' && !isValidCapId(cleanSignupCapId)) {
        setAuthError(
          'Please enter your 6-digit CAP ID above before creating your account.'
        );
        return;
      }

      if (isValidCapId(cleanSignupCapId)) {
        writePendingCapId(cleanSignupCapId);
      }

      setSigningIn(true);

      if (Platform.OS === 'web') {
        const redirectTo =
          typeof window !== 'undefined' ? window.location.origin : undefined;
        const inIframe =
          typeof window !== 'undefined' && window.self !== window.top;

        if (inIframe) {
          const { data, error } = await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: {
              redirectTo,
              skipBrowserRedirect: true,
              queryParams: { prompt: 'select_account' },
            },
          });
          if (error) throw error;
          if (!data?.url) throw new Error('Unable to generate Google OAuth URL.');

          const popup = window.open(data.url, '_blank', 'noopener,noreferrer');
          if (!popup) {
            throw new Error(
              'Google Sign-In cannot load inside an embedded preview frame. Please open this app in a full browser tab (or allow popups).'
            );
          }
          setSigningIn(false);
          return;
        }

        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo,
            queryParams: { prompt: 'select_account' },
          },
        });
        if (error) throw error;
        return;
      }

      const redirectTo = AuthSession.makeRedirectUri({
        scheme: 'capsquadron',
        path: 'auth/callback',
      });

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) throw error;
      if (!data?.url) throw new Error('Unable to generate Google OAuth URL.');

      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type === 'success' && result.url) {
        await handleAuthCallbackUrl(result.url);
      } else {
        setSigningIn(false);
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to sign in with Google.';
      setAuthError(msg);
      setSigningIn(false);
      showAppAlert('Google Sign-In Error', msg, 'error');
    }
  };

  const handleEmailAuth = async () => {
    const cleanEmail = authEmailInput.trim().toLowerCase();
    const cleanPassword = authPasswordInput;
    const cleanCapId = sanitizeCapIdInput(signupCapId);
    const cleanName = signupFullName.trim();

    setAuthError(null);
    setAuthSuccessNotice(null);

    if (!cleanEmail || !cleanPassword) {
      setAuthError('Enter both your email address and password.');
      return;
    }

    if (authMode === 'register') {
      if (!isValidCapId(cleanCapId)) {
        setAuthError('Please enter your 6-digit CAP ID to create a new account.');
        return;
      }
      if (!cleanName) {
        setAuthError('Please enter your Rank & Full Name (e.g., C/Amn Jane Doe).');
        return;
      }
      if (cleanPassword.length < 6) {
        setAuthError('Password must be at least 6 characters.');
        return;
      }
    }

    try {
      setSigningIn(true);
      if (authMode === 'register') {
        writePendingCapId(cleanCapId);
        const formattedName = formatCapMemberName(cleanName);
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password: cleanPassword,
          options: {
            emailRedirectTo:
              Platform.OS === 'web' && typeof window !== 'undefined'
                ? window.location.origin
                : undefined,
            data: {
              full_name: formattedName,
              cap_id: cleanCapId,
            },
          },
        });
        if (error) throw error;

        if (data?.session?.user) {
          setUser(data.session.user);
          await syncProfile(data.session.user);
        } else {
          setAuthSuccessNotice(
            `Account created with CAPID #${cleanCapId}! Check ${cleanEmail} to confirm your email, then sign in.`
          );
          setAuthMode('signin');
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: cleanPassword,
        });
        if (error) throw error;
        if (data?.user) {
          setUser(data.user);
        }
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Authentication failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleCopyCardCode = async (e: any, code: string) => {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    await copyJoinCode(code);
  };

  const handleJoinSquadron = async () => {
    const code = joinCodeInput.trim().toUpperCase();
    if (!code || !user) {
      showAppAlert('Missing Code', 'Enter a 6-character squadron join code.', 'error');
      return;
    }

    try {
      setJoining(true);
      let found: Squadron | null = null;

      const { data: byJoin } = await supabase
        .from('squadrons')
        .select('*')
        .eq('join_code', code)
        .maybeSingle();

      if (byJoin) {
        found = byJoin;
      } else {
        const { data: byCode } = await supabase
          .from('squadrons')
          .select('*')
          .eq('code', code)
          .maybeSingle();
        if (byCode) {
          found = byCode;
        } else {
          const { data: byInvite } = await supabase
            .from('squadrons')
            .select('*')
            .eq('invite_code', code)
            .maybeSingle();
          found = byInvite;
        }
      }

      if (!found) {
        throw new Error('Invalid join code. Check with your squadron leadership.');
      }

      const rawName =
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        user.email ||
        'Cadet / Member';
      const rawRank = user.user_metadata?.rank || null;
      const formattedName = formatCapMemberName(rawName, rawRank);

      const { data: prof } = await supabase
        .from('profiles')
        .select('account_type, full_name, rank, cap_id')
        .eq('id', user.id)
        .maybeSingle();

      const { data: existingMembership } = await supabase
        .from('squadron_members')
        .select('account_type, role, cap_id')
        .eq('squadron_id', found.id)
        .eq('user_id', user.id)
        .maybeSingle();

      const detectedType = isDevAccessUser(user)
        ? 'senior'
        : existingMembership?.account_type ||
          (prof?.account_type && prof.account_type !== 'other'
            ? prof.account_type
            : inferCapAccountType(
                user.email,
                prof?.full_name || formattedName,
                prof?.rank || rawRank
              ));

      const resolvedCapId =
        existingMembership?.cap_id ||
        prof?.cap_id ||
        sanitizeCapIdInput(user.user_metadata?.cap_id) ||
        null;

      const { error: upsertErr } = await supabase.from('squadron_members').upsert(
        {
          squadron_id: found.id,
          user_id: user.id,
          role:
            existingMembership?.role ||
            (isDevAccessUser(user) ? 'admin' : 'member'),
          account_type: detectedType,
          full_name: prof?.full_name || formattedName,
          email: user.email,
          ...(resolvedCapId ? { cap_id: resolvedCapId } : {}),
        },
        { onConflict: 'squadron_id,user_id' }
      );
      if (upsertErr) throw upsertErr;

      setJoinModalVisible(false);
      setJoinCodeInput('');
      await loadSquadrons(user);
      showAppAlert('Joined Unit', `Joined ${found.name}.`, 'success');
    } catch (err: any) {
      showAppAlert('Join Failed', err?.message || 'Unable to join squadron.', 'error');
    } finally {
      setJoining(false);
    }
  };

  const handleCreateSquadron = async () => {
    if (!newName.trim() || !user) {
      showAppAlert('Missing Name', 'Please enter a squadron name.', 'error');
      return;
    }

    let generatedCode = '';
    for (let i = 0; i < 6; i++) {
      generatedCode += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
    }

    try {
      setCreating(true);
      const basePayload = {
        name: newName.trim(),
        wing: newWing.trim() || null,
        charter_number: newCharter.trim() || null,
        created_by: user.id,
      };

      let created: Squadron | null = null;
      const { data, error } = await supabase
        .from('squadrons')
        .insert({
          ...basePayload,
          join_code: generatedCode,
          code: generatedCode,
          invite_code: generatedCode,
          member_types: DEFAULT_MEMBER_TYPES,
        })
        .select()
        .single();

      if (error) {
        const { data: fallback, error: fallbackErr } = await supabase
          .from('squadrons')
          .insert({ ...basePayload, code: generatedCode })
          .select()
          .single();
        if (fallbackErr) throw fallbackErr;
        created = fallback;
      } else {
        created = data;
      }

      if (!created) throw new Error('Could not create squadron.');

      const rawAdminName =
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        user.email ||
        'Squadron Admin';
      const rawAdminRank = user.user_metadata?.rank || null;
      const adminName = formatCapMemberName(rawAdminName, rawAdminRank);
      const adminType = isDevAccessUser(user)
        ? 'senior'
        : inferCapAccountType(user.email, adminName, rawAdminRank);

      const { data: adminProf } = await supabase
        .from('profiles')
        .select('cap_id')
        .eq('id', user.id)
        .maybeSingle();

      const adminCapId =
        adminProf?.cap_id || sanitizeCapIdInput(user.user_metadata?.cap_id) || null;

      const { error: memberErr } = await supabase.from('squadron_members').insert({
        squadron_id: created.id,
        user_id: user.id,
        role: 'admin',
        account_type: adminType,
        can_create_events: true,
        full_name: adminName,
        email: user.email,
        ...(adminCapId ? { cap_id: adminCapId } : {}),
      });
      if (memberErr) throw memberErr;

      setCreateModalVisible(false);
      setNewName('');
      setNewWing('');
      setNewCharter('');
      await loadSquadrons(user);
      router.push(`/squadron/${created.id}`);
    } catch (err: any) {
      showAppAlert('Creation Failed', err?.message || 'Could not create squadron.', 'error');
    } finally {
      setCreating(false);
    }
  };

  if (initializing) {
    return (
      <SafeAreaView style={styles.authScreen}>
        <View style={styles.authScrollContent}>
          <View style={styles.authLayout}>
            <SkeletonBlock width="100%" height={420} radius={RADIUS.lg} />
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (!user) {
    return (
      <SafeAreaView style={styles.authScreen}>
        <View pointerEvents="none" style={styles.authAura} />
        <ScrollView
          contentContainerStyle={styles.authScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.authLayout}>
            <FadeUp index={0} distance={14}>
            <View style={styles.authStatusRow}>
              <View style={styles.authStatusDot} />
              <Text style={styles.authStatusText}>SECURE MEMBER PORTAL · ALL SYSTEMS OPERATIONAL</Text>
            </View>
            <View style={styles.authCard}>
              <View style={styles.authHeaderBand}>
                <CapEmblemLogo size={38} />
                <View style={styles.authHeaderDivider} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.authOverline}>CIVIL AIR PATROL • eSERVICES</Text>
                  <Text style={styles.authTitle}>Squadron Helper</Text>
                </View>
              </View>

              <View style={styles.authModeStrip}>
                <AnimatedButton
                  outerStyle={{ flex: 1 }}
                  onPress={() => {
                    setAuthMode('signin');
                    setAuthError(null);
                  }}
                  style={[
                    styles.authModeTab,
                    authMode === 'signin' && styles.authModeTabActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.authModeTabText,
                      authMode === 'signin' && styles.authModeTabTextActive,
                    ]}
                  >
                    Sign In
                  </Text>
                </AnimatedButton>
                <AnimatedButton
                  outerStyle={{ flex: 1 }}
                  onPress={() => {
                    setAuthMode('register');
                    setAuthError(null);
                  }}
                  style={[
                    styles.authModeTab,
                    authMode === 'register' && styles.authModeTabActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.authModeTabText,
                      authMode === 'register' && styles.authModeTabTextActive,
                    ]}
                  >
                    Create Account
                  </Text>
                </AnimatedButton>
              </View>

              <View style={styles.authCardInner}>
                {authMode === 'signin' ? (
                  <Text style={styles.authSubtitle}>
                    Sign in to access your squadron&apos;s announcements, weekly meeting
                    schedule, CAPID event check-in dashboard, and chain of command.
                  </Text>
                ) : (
                  <Text style={styles.authSubtitle}>
                    Enter your 6-digit Civil Air Patrol ID (CAPID) to create your account
                    with Google or Email.
                  </Text>
                )}

                {Boolean(authSuccessNotice) && (
                  <View style={styles.authSuccessBox}>
                    <Text style={styles.authSuccessText}>{authSuccessNotice}</Text>
                  </View>
                )}

                {Boolean(authError) && (
                  <View style={styles.authErrorBox}>
                    <Text style={styles.authErrorText}>{authError}</Text>
                  </View>
                )}

                {authMode === 'register' && (
                  <View style={styles.signupCapIdBox}>
                    <Text style={styles.inputLabel}>
                      6-DIGIT CAP ID (REQUIRED FOR NEW ACCOUNTS)
                    </Text>
                    <TextInput
                      style={[styles.input, styles.signupCapIdInput]}
                      value={signupCapId}
                      onChangeText={(txt) => {
                        setSignupCapId(sanitizeCapIdInput(txt));
                        if (authError) setAuthError(null);
                      }}
                      placeholder="e.g. 654321"
                      placeholderTextColor={THEME.textMuted}
                      keyboardType="number-pad"
                      maxLength={8}
                    />
                    <Text style={styles.capIdHintText}>
                      Used to sign you into squadron meetings and events on the Event
                      Dashboard.
                    </Text>
                  </View>
                )}

                <AnimatedButton
                  elevated
                  shadowOffset={4}
                  onPress={handleGoogleSignIn}
                  disabled={signingIn}
                  style={styles.googleSignInBtn}
                >
                  {signingIn ? (
                    <ActivityIndicator size="small" color={THEME.textOnDark} />
                  ) : (
                    <View style={styles.googleBtnInner}>
                      <View style={styles.googleIconSquare}>
                        <Text style={styles.googleGText}>G</Text>
                      </View>
                      <Text style={styles.googleBtnText}>
                        {authMode === 'register'
                          ? 'Continue with Google'
                          : 'Sign in with Google'}
                      </Text>
                    </View>
                  )}
                </AnimatedButton>

                <View style={styles.orDividerRow}>
                  <View style={styles.orDividerLine} />
                  <Text style={styles.orDividerText}>OR EMAIL &amp; PASSWORD</Text>
                  <View style={styles.orDividerLine} />
                </View>

                {authMode === 'register' && (
                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Rank &amp; Full Name</Text>
                    <TextInput
                      style={styles.input}
                      value={signupFullName}
                      onChangeText={setSignupFullName}
                      placeholder="e.g., C/Amn Jane Doe or Capt John Smith"
                      placeholderTextColor={THEME.textMuted}
                    />
                  </View>
                )}

                <View style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>Email Address</Text>
                  <TextInput
                    style={styles.input}
                    value={authEmailInput}
                    onChangeText={setAuthEmailInput}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    placeholder="member@cap.gov"
                    placeholderTextColor={THEME.textMuted}
                  />
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>Password</Text>
                  <TextInput
                    style={styles.input}
                    value={authPasswordInput}
                    onChangeText={setAuthPasswordInput}
                    secureTextEntry
                    placeholder="••••••••"
                    placeholderTextColor={THEME.textMuted}
                    onSubmitEditing={handleEmailAuth}
                  />
                </View>

                <AnimatedButton
                  onPress={handleEmailAuth}
                  disabled={signingIn}
                  style={styles.emailSubmitBtn}
                >
                  {signingIn ? (
                    <ActivityIndicator size="small" color={THEME.ink} />
                  ) : (
                    <Text style={styles.emailSubmitBtnText}>
                      {authMode === 'register' ? 'Create CAP Account' : 'Sign In'}
                    </Text>
                  )}
                </AnimatedButton>

                {Platform.OS !== 'web' && (
                  <TextInput
                    style={styles.nativeHiddenPinInput}
                    placeholder="Passcode"
                    placeholderTextColor={THEME.textMuted}
                    secureTextEntry
                    keyboardType="number-pad"
                    maxLength={6}
                    onChangeText={(txt) => {
                      if (txt === DEV_SECRET_SEQUENCE) {
                        void handleDevKeyboardUnlock();
                      }
                    }}
                  />
                )}
              </View>
            </View>

            <View style={styles.authTrustStrip}>
              {[
                { glyph: '◈', label: 'CAPID sign-in' },
                { glyph: '▦', label: 'Live roster' },
                { glyph: '⌗', label: 'Encrypted auth' },
              ].map((item) => (
                <View key={item.label} style={styles.authTrustItem}>
                  <Text style={styles.authTrustGlyph}>{item.glyph}</Text>
                  <Text style={styles.authTrustLabel}>{item.label}</Text>
                </View>
              ))}
            </View>
            </FadeUp>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const displayUserName = isDevUser
    ? 'Dev Command (All Squadrons)'
    : formatCapMemberName(
        user.user_metadata?.full_name || user.user_metadata?.name || user.email || 'Member'
      );

  const filteredSquadrons = squadrons.filter((sq) => {
    const q = unitSearch.trim().toLowerCase();
    if (!q) return true;
    const code = getSquadronJoinCode(sq).toLowerCase();
    return (
      sq.name.toLowerCase().includes(q) ||
      (sq.charter_number || '').toLowerCase().includes(q) ||
      (sq.wing || '').toLowerCase().includes(q) ||
      code.includes(q)
    );
  });

  return (
    <SafeAreaView style={styles.homeScreen} edges={['top']}>
      <View pointerEvents="none" style={styles.homeAura} />
      {/* Command bar */}
      <View style={styles.appBar}>
        <View style={styles.appBarInner}>
          <View style={styles.appBarLeft}>
            <CapEmblemLogo size={28} />
            <View style={styles.brandDivider} />
            <View>
              <Text style={styles.appBarBrandSup}>CIVIL AIR PATROL</Text>
              <Text style={styles.appBarTitle}>eServices • Squadron Helper</Text>
            </View>
          </View>

          <View style={styles.appBarRight}>
            <Text style={styles.userBadgeText} numberOfLines={1}>
              {displayUserName}
            </Text>
            <AnimatedButton
              onPress={() => setJoinModalVisible(true)}
              style={styles.menuBarBtn}
            >
              <Text style={styles.menuBarBtnText}>Join Unit</Text>
            </AnimatedButton>
            <AnimatedButton
              onPress={() => setCreateModalVisible(true)}
              style={styles.menuBarPrimaryBtn}
            >
              <Text style={styles.menuBarPrimaryBtnText}>+ Create Unit</Text>
            </AnimatedButton>
            <AnimatedButton
              onPress={async () => {
                await supabase.auth.signOut();
                setUser(null);
                setSquadrons([]);
              }}
              style={styles.signOutBtn}
            >
              <Text style={styles.signOutText}>Sign Out</Text>
            </AnimatedButton>
          </View>
        </View>
      </View>

      {/* Secondary Sub-Menu Strip */}
      <View style={styles.subMenuBar}>
        <View style={styles.subMenuInner}>
          <Text style={styles.subMenuBreadcrumb}>
            Home / Unit Operations Directory
          </Text>
          {isDevUser && (
            <View style={styles.devModeBadge}>
              <Text style={styles.devModeBadgeText}>DEV COMMAND ACCESS</Text>
            </View>
          )}
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.homeBody}>
        <View style={styles.homeContainer}>
          {loadingSquadrons ? (
            <View style={styles.loadingGrid}>
              <SkeletonBlock width={340} height={168} radius={RADIUS.lg} />
              <SkeletonBlock width={340} height={168} radius={RADIUS.lg} />
            </View>
          ) : squadrons.length === 0 ? (
            <View style={styles.emptyClassCard}>
              <Text style={styles.emptyClassTitle}>No Assigned Units</Text>
              <Text style={styles.emptyClassSub}>
                Enter a 6-character unit join code from your squadron commander, or create
                a new squadron workspace.
              </Text>
              <View style={styles.emptyActionRow}>
                <AnimatedButton
                  onPress={() => setJoinModalVisible(true)}
                  style={styles.menuBarPrimaryBtn}
                >
                  <Text style={styles.menuBarPrimaryBtnText}>Join with Code</Text>
                </AnimatedButton>
                <AnimatedButton
                  onPress={() => setCreateModalVisible(true)}
                  style={styles.menuBarBtn}
                >
                  <Text style={styles.menuBarBtnText}>Create Squadron</Text>
                </AnimatedButton>
              </View>
            </View>
          ) : (
            <>
              <View style={styles.sectionHeaderRow}>
                <View>
                  <Text style={styles.sectionHeading}>
                    {isDevUser
                      ? `All Units (${filteredSquadrons.length})`
                      : `Assigned Units (${filteredSquadrons.length})`}
                  </Text>
                  <Text style={styles.sectionHint}>
                    Select a unit below to open announcements, uniforms, events, and promotions.
                  </Text>
                </View>

                {squadrons.length > 2 && (
                  <View style={styles.unitSearchWrap}>
                    <TextInput
                      style={styles.unitSearchInput}
                      value={unitSearch}
                      onChangeText={setUnitSearch}
                      placeholder="Filter by name, charter, or code..."
                      placeholderTextColor={THEME.textMuted}
                    />
                    {Boolean(unitSearch) && (
                      <AnimatedButton
                        onPress={() => setUnitSearch('')}
                        style={styles.clearSearchBtn}
                      >
                        <Text style={styles.clearSearchText}>✕</Text>
                      </AnimatedButton>
                    )}
                  </View>
                )}
              </View>

              <View style={styles.cardsGrid}>
                {filteredSquadrons.map((sq, index) => {
                  const accentColor =
                    THEME.unitSwatches[index % THEME.unitSwatches.length];
                  const wingOrState = sq.wing || sq.state || 'Civil Air Patrol';
                  const joinCode = getSquadronJoinCode(sq);
                  return (
                    <FadeUp key={sq.id} index={index} style={styles.classCardWrap}>
                    <AnimatedButton
                      onPress={() => router.push(`/squadron/${sq.id}`)}
                      style={styles.classCard}
                    >
                      <View
                        style={[styles.cardTopStripe, { backgroundColor: accentColor }]}
                      />
                      <View style={styles.classCardBanner}>
                        <Text style={styles.classCardSub} numberOfLines={1}>
                          {wingOrState}
                          {sq.charter_number ? ` • ${sq.charter_number}` : ''}
                        </Text>
                        <Text style={styles.classCardTitle} numberOfLines={2}>
                          {sq.name}
                        </Text>
                      </View>
                      <View style={styles.classCardBody}>
                        <View style={styles.codeRow}>
                          <View>
                            <Text style={styles.classCardCodeLabel}>JOIN CODE</Text>
                            <Text style={styles.classCardCodeValue}>
                              {joinCode || 'NOT SET'}
                            </Text>
                          </View>
                          {Boolean(joinCode) && (
                            <AnimatedButton
                              onPress={(e) => handleCopyCardCode(e, joinCode)}
                              style={styles.copyChipBtn}
                            >
                              <Text style={styles.copyChipText}>Copy</Text>
                            </AnimatedButton>
                          )}
                        </View>
                      </View>
                      <View style={styles.classCardFooter}>
                        <Text style={styles.openUnitText}>Open Unit →</Text>
                      </View>
                    </AnimatedButton>
                    </FadeUp>
                  );
                })}
              </View>
            </>
          )}
        </View>
      </ScrollView>

      <Modal
        animationType="fade"
        transparent
        visible={joinModalVisible}
        onRequestClose={() => setJoinModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Join a Squadron</Text>
            <Text style={styles.modalSub}>
              Ask your squadron leadership for the 6-character unit code and enter it below.
            </Text>
            <TextInput
              style={[styles.input, styles.codeInput]}
              value={joinCodeInput}
              onChangeText={setJoinCodeInput}
              placeholder="A7K9P2"
              placeholderTextColor={THEME.textMuted}
              autoCapitalize="characters"
              maxLength={8}
            />
            <View style={styles.modalFooter}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => setJoinModalVisible(false)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={3}
                onPress={handleJoinSquadron}
                disabled={joining}
                style={styles.primaryBlockBtn}
              >
                {joining ? (
                  <ActivityIndicator size="small" color={THEME.textOnDark} />
                ) : (
                  <Text style={styles.primaryBlockBtnText}>Join Unit</Text>
                )}
              </AnimatedButton>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="fade"
        transparent
        visible={createModalVisible}
        onRequestClose={() => setCreateModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Create a Squadron</Text>
            <Text style={styles.modalSub}>
              Set up a unit workspace for stream announcements, events, and attendance.
            </Text>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Squadron Name</Text>
              <TextInput
                style={styles.input}
                value={newName}
                onChangeText={setNewName}
                placeholder="e.g., West Bay Composite Squadron 192"
                placeholderTextColor={THEME.textMuted}
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Wing (Optional)</Text>
              <TextInput
                style={styles.input}
                value={newWing}
                onChangeText={setNewWing}
                placeholder="e.g., CAWG"
                placeholderTextColor={THEME.textMuted}
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Charter Number (Optional)</Text>
              <TextInput
                style={styles.input}
                value={newCharter}
                onChangeText={setNewCharter}
                placeholder="e.g., PCR-CA-192"
                placeholderTextColor={THEME.textMuted}
              />
            </View>
            <View style={styles.modalFooter}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => {
                  setCreateModalVisible(false);
                  router.push('/create-squadron');
                }}
                style={styles.builderLinkBtn}
              >
                <Text style={styles.builderLinkText}>Charter Builder</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => setCreateModalVisible(false)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={3}
                onPress={handleCreateSquadron}
                disabled={creating}
                style={styles.primaryBlockBtn}
              >
                {creating ? (
                  <ActivityIndicator size="small" color={THEME.textOnDark} />
                ) : (
                  <Text style={styles.primaryBlockBtnText}>Create</Text>
                )}
              </AnimatedButton>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centeredScreen: {
    flex: 1,
    backgroundColor: THEME.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 14,
    fontWeight: '600',
    color: THEME.textSecondary,
  },
  authScreen: {
    flex: 1,
    backgroundColor: THEME.bg,
    overflow: 'hidden',
  },
  authAura: {
    position: 'absolute',
    top: -180,
    alignSelf: 'center',
    width: 560,
    height: 380,
    borderRadius: 280,
    backgroundColor: 'rgba(47, 111, 237, 0.13)',
  },
  authScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
  },
  authLayout: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
  },
  authStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    alignSelf: 'center',
    marginBottom: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: 'rgba(10, 15, 22, 0.7)',
  },
  authStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 6,
    backgroundColor: THEME.mossDark,
  },
  authStatusText: {
    ...TYPE.micro,
    fontSize: 9,
    letterSpacing: 1.1,
    color: THEME.textMuted,
  },
  authTrustStrip: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: SPACE.lg,
    marginTop: SPACE.lg,
  },
  authTrustItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  authTrustGlyph: { fontSize: 11, color: THEME.textMuted, fontWeight: '900' },
  authTrustLabel: { ...TYPE.caption, color: THEME.textMuted, fontWeight: '600' },
  authCard: {
    width: '100%',
    backgroundColor: '#0C1219',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    overflow: 'hidden',
    ...SHADOW.lg,
  },
  authHeaderBand: {
    backgroundColor: '#0A0F16',
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
    borderTopWidth: 2,
    borderTopColor: THEME.ochre,
    paddingHorizontal: SPACE.xl,
    paddingVertical: SPACE.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
  },
  authHeaderDivider: {
    width: 1,
    height: 30,
    backgroundColor: THEME.border,
  },
  authOverline: {
    color: THEME.ochreDark,
    ...TYPE.micro,
    fontSize: 9.5,
    letterSpacing: 1.3,
    marginBottom: 3,
  },
  authTitle: {
    ...TYPE.display,
    fontSize: 23,
    color: THEME.textOnDark,
  },
  authCardInner: {
    padding: SPACE.xl,
  },
  authModeStrip: {
    flexDirection: 'row',
    backgroundColor: THEME.subNavBar,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
  },
  authModeTab: {
    width: '100%',
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
  },
  authModeTabActive: {
    backgroundColor: THEME.surface,
    borderBottomColor: THEME.olive,
  },
  authModeTabText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.textSecondary,
  },
  authModeTabTextActive: {
    color: THEME.ink,
    fontWeight: '800',
  },
  signupCapIdBox: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1,
    borderColor: 'rgba(224, 165, 38, 0.45)',
    borderLeftWidth: 3,
    borderLeftColor: THEME.ochre,
    borderRadius: RADIUS.sm,
    padding: SPACE.md,
    marginBottom: SPACE.lg,
  },
  signupCapIdInput: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 2,
  },
  capIdHintText: {
    fontSize: 11,
    color: THEME.textMuted,
    marginTop: 5,
  },
  authSuccessBox: {
    width: '100%',
    backgroundColor: THEME.mossLight,
    borderWidth: 1,
    borderColor: THEME.moss,
    borderRadius: 7,
    padding: 11,
    marginBottom: 16,
  },
  authSuccessText: {
    fontSize: 13,
    color: '#6EE7B7',
    fontWeight: '700',
  },
  orDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 16,
  },
  orDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: THEME.border,
  },
  orDividerText: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.textMuted,
    letterSpacing: 0.7,
  },
  emailSubmitBtn: {
    width: '100%',
    backgroundColor: THEME.olive,
    borderWidth: 1,
    borderColor: '#5C93FF',
    borderRadius: RADIUS.sm,
    paddingVertical: SPACE.md + 2,
    marginTop: SPACE.xs,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOW.sm,
  },
  emailSubmitBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: THEME.textOnDark,
    letterSpacing: 0.1,
  },
  authSubtitle: {
    fontSize: 14,
    color: THEME.textSecondary,
    lineHeight: 21,
    fontWeight: '400',
    marginBottom: 18,
  },
  featureCheckList: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 7,
    padding: 14,
    gap: 9,
    marginBottom: 20,
  },
  featureCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  featureDot: {
    width: 7,
    height: 7,
    borderRadius: 1,
  },
  featureCheckText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: THEME.ink,
  },
  authErrorBox: {
    width: '100%',
    backgroundColor: THEME.terracottaLight,
    borderWidth: 1,
    borderColor: THEME.terracotta,
    borderRadius: 7,
    padding: 11,
    marginBottom: 16,
  },
  authErrorText: {
    fontSize: 13,
    color: THEME.terracottaDark,
    fontWeight: '600',
  },
  googleSignInBtn: {
    width: '100%',
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    borderRadius: RADIUS.sm,
    paddingVertical: SPACE.md + 1,
    paddingHorizontal: SPACE.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  googleIconSquare: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleGText: {
    fontSize: 14,
    fontWeight: '900',
    color: THEME.olive,
  },
  googleBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: THEME.ink,
  },
  nativeHiddenPinInput: {
    marginTop: 14,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: THEME.ink,
    backgroundColor: THEME.bgSubtle,
  },
  inputGroup: { marginBottom: 14 },
  inputLabel: {
    ...TYPE.micro,
    fontSize: 10,
    color: THEME.textSecondary,
    letterSpacing: 0.8,
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm + 3,
    fontSize: 14,
    fontWeight: '500',
    color: THEME.ink,
    backgroundColor: THEME.bgSubtle,
  },
  codeInput: {
    letterSpacing: 3,
    fontWeight: '800',
    fontSize: 18,
    textAlign: 'center',
  },
  homeScreen: {
    flex: 1,
    backgroundColor: THEME.bg,
    overflow: 'hidden',
  },
  homeAura: {
    position: 'absolute',
    top: -240,
    alignSelf: 'center',
    width: 720,
    height: 420,
    borderRadius: 360,
    backgroundColor: 'rgba(47, 111, 237, 0.09)',
  },
  appBar: {
    backgroundColor: THEME.navBar,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
  },
  appBarInner: {
    maxWidth: 1180,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  appBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  brandDivider: {
    width: 1,
    height: 24,
    backgroundColor: THEME.border,
  },
  appBarBrandSup: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
    color: THEME.textMuted,
  },
  appBarTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: THEME.ink,
    letterSpacing: -0.1,
  },
  appBarRight: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  userBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.textSecondary,
    marginRight: 4,
    maxWidth: 220,
  },
  menuBarBtn: {
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6,
  },
  menuBarBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.ink,
  },
  menuBarPrimaryBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 1,
    borderColor: '#4C8DFF',
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 6,
  },
  menuBarPrimaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.textOnDark,
  },
  primaryBlockBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 1,
    borderColor: '#4C8DFF',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 6,
  },
  primaryBlockBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.textOnDark,
  },
  signOutBtn: {
    backgroundColor: THEME.subNavBar,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 6,
  },
  signOutText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.textSecondary,
  },
  subMenuBar: {
    backgroundColor: THEME.subNavBar,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
  },
  subMenuInner: {
    maxWidth: 1180,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 8,
    gap: 8,
  },
  subMenuBreadcrumb: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.textSecondary,
  },
  devModeBadge: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1,
    borderColor: THEME.ochre,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  devModeBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.ochreDark,
    letterSpacing: 0.5,
  },
  homeBody: {
    padding: 20,
    paddingBottom: 56,
  },
  homeContainer: {
    maxWidth: 1180,
    width: '100%',
    alignSelf: 'center',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    gap: 12,
  },
  sectionHeading: {
    fontSize: 18,
    fontWeight: '800',
    color: THEME.ink,
  },
  sectionHint: {
    fontSize: 13,
    fontWeight: '400',
    color: THEME.textSecondary,
    marginTop: 2,
  },
  unitSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 7,
    minWidth: 250,
    paddingRight: 6,
  },
  unitSearchInput: {
    flex: 1,
    paddingHorizontal: 11,
    paddingVertical: 7,
    fontSize: 13,
    color: THEME.ink,
  },
  clearSearchBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  clearSearchText: {
    fontSize: 12,
    color: THEME.textMuted,
    fontWeight: '700',
  },
  centeredBox: {
    paddingVertical: 48,
    alignItems: 'center',
  },
  emptyClassCard: {
    backgroundColor: THEME.surface,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 36,
    alignItems: 'center',
  },
  emptyClassTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: THEME.ink,
    marginBottom: 6,
  },
  emptyClassSub: {
    fontSize: 14,
    color: THEME.textSecondary,
    textAlign: 'center',
    maxWidth: 440,
    lineHeight: 21,
    marginBottom: 20,
  },
  emptyActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'center',
  },
  loadingGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE.lg,
  },
  cardsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE.lg,
  },
  classCardWrap: {
    width: '100%',
    maxWidth: 372,
  },
  classCard: {
    width: '100%',
    backgroundColor: THEME.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: THEME.border,
    overflow: 'hidden',
    ...SHADOW.md,
  },
  cardTopStripe: {
    height: 4,
    width: '100%',
  },
  classCardBanner: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.borderMuted,
  },
  classCardSub: {
    color: THEME.textMuted,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  classCardTitle: {
    color: THEME.ink,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 22,
  },
  classCardBody: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: THEME.surface,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  classCardCodeLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: THEME.textMuted,
    letterSpacing: 0.6,
  },
  classCardCodeValue: {
    fontSize: 15,
    fontWeight: '800',
    color: THEME.ink,
    letterSpacing: 1.8,
    marginTop: 2,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  copyChipBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  copyChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.textSecondary,
  },
  classCardFooter: {
    borderTopWidth: 1,
    borderTopColor: THEME.borderMuted,
    backgroundColor: THEME.bgSubtle,
    paddingHorizontal: 16,
    paddingVertical: 9,
    alignItems: 'flex-end',
  },
  openUnitText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.oliveDark,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(5, 9, 16, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: THEME.surface,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 22,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: THEME.ink,
    marginBottom: 6,
  },
  modalSub: {
    fontSize: 13,
    color: THEME.textSecondary,
    marginBottom: 16,
    lineHeight: 19,
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  builderLinkBtn: {
    marginRight: 'auto',
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  builderLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.oliveDark,
  },
  cancelBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 6,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.ink,
  },
});
