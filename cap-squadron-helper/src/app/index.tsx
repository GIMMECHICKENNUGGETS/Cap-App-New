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
import {
  DEFAULT_MEMBER_TYPES,
  formatCapMemberName,
  inferCapAccountType,
} from '@/lib/capFormat';
import { copyJoinCode, showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import {
  DEV_SECRET_SEQUENCE,
  DEV_USER_EMAIL,
  DEV_USER_PASSWORD,
  isDevAccessUser,
  THEME,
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

  const [squadrons, setSquadrons] = useState<Squadron[]>([]);
  const [loadingSquadrons, setLoadingSquadrons] = useState(false);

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
        .select('account_type, full_name, rank')
        .eq('id', u.id)
        .maybeSingle();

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
        last_logged_in: new Date().toISOString(),
      });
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
        .select('account_type, full_name, rank')
        .eq('id', user.id)
        .maybeSingle();

      const { data: existingMembership } = await supabase
        .from('squadron_members')
        .select('account_type, role')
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

      const { error: memberErr } = await supabase.from('squadron_members').insert({
        squadron_id: created.id,
        user_id: user.id,
        role: 'admin',
        account_type: adminType,
        can_create_events: true,
        full_name: adminName,
        email: user.email,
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
      <SafeAreaView style={styles.centeredScreen}>
        <ActivityIndicator size="large" color={THEME.olive} />
        <Text style={styles.loadingText}>Loading Squadron Desk...</Text>
      </SafeAreaView>
    );
  }

  if (!user) {
    return (
      <SafeAreaView style={styles.authScreen}>
        <ScrollView
          contentContainerStyle={styles.authScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.authLayout}>
            <View style={styles.authCard}>
              <View style={styles.authHeaderBand}>
                <View style={styles.logoStamp}>
                  <Text style={styles.logoStampText}>CAP</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.authOverline}>CIVIL AIR PATROL • UNIT LOGBOOK</Text>
                  <Text style={styles.authTitle}>Squadron Helper</Text>
                </View>
              </View>

              <View style={styles.authCardInner}>
                <Text style={styles.authSubtitle}>
                  One straightforward place for your squadron&apos;s announcements, weekly
                  meeting RSVPs, roster, and chain of command.
                </Text>

                <View style={styles.featureCheckList}>
                  <View style={styles.featureCheckRow}>
                    <View style={[styles.featureDot, { backgroundColor: THEME.olive }]} />
                    <Text style={styles.featureCheckText}>
                      Live unit stream &amp; copyable 6-letter join codes
                    </Text>
                  </View>
                  <View style={styles.featureCheckRow}>
                    <View style={[styles.featureDot, { backgroundColor: THEME.ochre }]} />
                    <Text style={styles.featureCheckText}>
                      Private event invites &amp; one-click attendance RSVPs
                    </Text>
                  </View>
                  <View style={styles.featureCheckRow}>
                    <View style={[styles.featureDot, { backgroundColor: THEME.slate }]} />
                    <Text style={styles.featureCheckText}>
                      Interactive cadet &amp; senior chain-of-command board
                    </Text>
                  </View>
                </View>

                {Boolean(authError) && (
                  <View style={styles.authErrorBox}>
                    <Text style={styles.authErrorText}>{authError}</Text>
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
                      <Text style={styles.googleBtnText}>Sign in with Google</Text>
                    </View>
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

  return (
    <SafeAreaView style={styles.homeScreen} edges={['top']}>
      <View style={styles.appBar}>
        <View style={styles.appBarInner}>
          <View style={styles.appBarLeft}>
            <View style={styles.miniBrandBlock}>
              <Text style={styles.miniBrandText}>CAP</Text>
            </View>
            <View>
              <Text style={styles.appBarTitle}>Squadron Helper</Text>
              <Text style={styles.appBarTagline}>Unit Operations &amp; Roster</Text>
            </View>
          </View>

          <View style={styles.appBarRight}>
            <AnimatedButton
              elevated
              shadowOffset={3}
              onPress={() => setJoinModalVisible(true)}
              style={styles.secondaryBlockBtn}
            >
              <Text style={styles.secondaryBlockBtnText}>+ Join Unit</Text>
            </AnimatedButton>
            <AnimatedButton
              elevated
              shadowOffset={3}
              onPress={() => setCreateModalVisible(true)}
              style={styles.primaryBlockBtn}
            >
              <Text style={styles.primaryBlockBtnText}>+ Create Unit</Text>
            </AnimatedButton>
            <AnimatedButton
              elevated
              shadowOffset={2}
              onPress={async () => {
                await supabase.auth.signOut();
                setUser(null);
                setSquadrons([]);
              }}
              style={styles.signOutBtn}
            >
              <Text style={styles.signOutText}>Sign out</Text>
            </AnimatedButton>
          </View>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.homeBody}>
        <View style={styles.homeContainer}>
          <View style={styles.statusStrip}>
            <View style={styles.statusStripLeft}>
              <Text style={styles.welcomeLabel}>SIGNED IN AS</Text>
              <Text style={styles.welcomeName}>{displayUserName}</Text>
            </View>
            {isDevUser && (
              <View style={styles.devModeBadge}>
                <Text style={styles.devModeBadgeText}>DEV ACCESS • ALL UNITS UNLOCKED</Text>
              </View>
            )}
          </View>

          {loadingSquadrons ? (
            <View style={styles.centeredBox}>
              <ActivityIndicator size="large" color={THEME.olive} />
            </View>
          ) : squadrons.length === 0 ? (
            <View style={styles.emptyClassCard}>
              <Text style={styles.emptyClassTitle}>No squadrons on your desk yet</Text>
              <Text style={styles.emptyClassSub}>
                Have a 6-character code from your commander? Join an existing squadron, or
                stand up a new unit in seconds.
              </Text>
              <View style={styles.emptyActionRow}>
                <AnimatedButton
                  elevated
                  shadowOffset={3}
                  onPress={() => setJoinModalVisible(true)}
                  style={styles.primaryBlockBtn}
                >
                  <Text style={styles.primaryBlockBtnText}>Join with Code</Text>
                </AnimatedButton>
                <AnimatedButton
                  elevated
                  shadowOffset={3}
                  onPress={() => setCreateModalVisible(true)}
                  style={styles.secondaryBlockBtn}
                >
                  <Text style={styles.secondaryBlockBtnText}>Create Squadron</Text>
                </AnimatedButton>
              </View>
            </View>
          ) : (
            <>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionHeading}>
                  {isDevUser ? `All Squadrons (${squadrons.length})` : `Your Units (${squadrons.length})`}
                </Text>
                <Text style={styles.sectionHint}>Select a unit to open its workspace</Text>
              </View>

              <View style={styles.cardsGrid}>
                {squadrons.map((sq, index) => {
                  const bannerColor =
                    THEME.unitSwatches[index % THEME.unitSwatches.length];
                  const wingOrState = sq.wing || sq.state || 'Civil Air Patrol';
                  const joinCode = getSquadronJoinCode(sq);
                  return (
                    <AnimatedButton
                      key={sq.id}
                      elevated
                      shadowOffset={4}
                      onPress={() => router.push(`/squadron/${sq.id}`)}
                      style={styles.classCard}
                    >
                      <View
                        style={[styles.classCardBanner, { backgroundColor: bannerColor }]}
                      >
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
                            <Text style={styles.classCardCodeLabel}>UNIT JOIN CODE</Text>
                            <Text style={styles.classCardCodeValue}>
                              {joinCode || 'NOT SET'}
                            </Text>
                          </View>
                          {Boolean(joinCode) && (
                            <AnimatedButton
                              elevated
                              shadowOffset={2}
                              onPress={(e) => handleCopyCardCode(e, joinCode)}
                              style={styles.copyChipBtn}
                            >
                              <Text style={styles.copyChipText}>Copy Code</Text>
                            </AnimatedButton>
                          )}
                        </View>
                      </View>
                      <View style={styles.classCardFooter}>
                        <Text style={styles.openUnitText}>Open Unit Workspace →</Text>
                      </View>
                    </AnimatedButton>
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
    fontWeight: '700',
    color: THEME.textSecondary,
  },
  authScreen: {
    flex: 1,
    backgroundColor: THEME.bg,
  },
  authScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
  },
  authLayout: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  authCard: {
    width: '100%',
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2.5,
    borderColor: THEME.border,
    overflow: 'hidden',
    shadowColor: THEME.shadow,
    shadowOffset: { width: 6, height: 6 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 5,
  },
  authHeaderBand: {
    backgroundColor: THEME.olive,
    borderBottomWidth: 2.5,
    borderBottomColor: THEME.border,
    paddingHorizontal: 24,
    paddingVertical: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  logoStamp: {
    width: 52,
    height: 52,
    borderRadius: 4,
    backgroundColor: THEME.ochre,
    borderWidth: 2,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoStampText: {
    color: THEME.ink,
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 1,
  },
  authOverline: {
    color: THEME.ochreLight,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
    marginBottom: 2,
  },
  authTitle: {
    fontSize: 26,
    fontWeight: '900',
    color: THEME.textOnDark,
    letterSpacing: -0.3,
  },
  authCardInner: {
    padding: 26,
  },
  authSubtitle: {
    fontSize: 15,
    color: THEME.textSecondary,
    lineHeight: 22,
    fontWeight: '500',
    marginBottom: 18,
  },
  featureCheckList: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 4,
    padding: 14,
    gap: 10,
    marginBottom: 22,
  },
  featureCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  featureDot: {
    width: 10,
    height: 10,
    borderRadius: 2,
    borderWidth: 1.5,
    borderColor: THEME.border,
  },
  featureCheckText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: THEME.ink,
  },
  authErrorBox: {
    width: '100%',
    backgroundColor: THEME.terracottaLight,
    borderWidth: 2,
    borderColor: THEME.terracottaDark,
    borderRadius: 4,
    padding: 12,
    marginBottom: 16,
  },
  authErrorText: {
    fontSize: 13,
    color: THEME.terracottaDark,
    fontWeight: '700',
  },
  googleSignInBtn: {
    width: '100%',
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 4,
    paddingVertical: 14,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  googleIconSquare: {
    width: 26,
    height: 26,
    borderRadius: 3,
    backgroundColor: THEME.surface,
    borderWidth: 1.5,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleGText: {
    fontSize: 15,
    fontWeight: '900',
    color: THEME.oliveDark,
  },
  googleBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: THEME.textOnDark,
    letterSpacing: 0.2,
  },
  nativeHiddenPinInput: {
    marginTop: 16,
    borderWidth: 1.5,
    borderColor: THEME.borderMuted,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: THEME.ink,
    backgroundColor: THEME.surfaceMuted,
  },
  inputGroup: { marginBottom: 14 },
  inputLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  input: {
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    fontWeight: '600',
    color: THEME.ink,
    backgroundColor: THEME.surface,
  },
  codeInput: {
    letterSpacing: 3,
    fontWeight: '900',
    fontSize: 18,
    textAlign: 'center',
  },
  homeScreen: {
    flex: 1,
    backgroundColor: THEME.bg,
  },
  appBar: {
    backgroundColor: THEME.surface,
    borderBottomWidth: 2.5,
    borderBottomColor: THEME.border,
  },
  appBarInner: {
    maxWidth: 1140,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  appBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  miniBrandBlock: {
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  miniBrandText: {
    color: THEME.textOnDark,
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  appBarTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: THEME.ink,
    letterSpacing: -0.2,
  },
  appBarTagline: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.textMuted,
  },
  appBarRight: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  secondaryBlockBtn: {
    borderWidth: 2,
    borderColor: THEME.border,
    backgroundColor: THEME.surfaceMuted,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 4,
  },
  secondaryBlockBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.ink,
  },
  primaryBlockBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 4,
  },
  primaryBlockBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.textOnDark,
  },
  signOutBtn: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 4,
  },
  signOutText: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.terracottaDark,
  },
  homeBody: {
    padding: 18,
    paddingBottom: 56,
  },
  homeContainer: {
    maxWidth: 1140,
    width: '100%',
    alignSelf: 'center',
  },
  statusStrip: {
    backgroundColor: THEME.surface,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 4,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 20,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  statusStripLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  welcomeLabel: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.8,
    color: THEME.textMuted,
  },
  welcomeName: {
    fontSize: 14,
    fontWeight: '800',
    color: THEME.ink,
  },
  devModeBadge: {
    backgroundColor: THEME.ochre,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
  },
  devModeBadgeText: {
    fontSize: 11,
    fontWeight: '900',
    color: THEME.ink,
    letterSpacing: 0.6,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 14,
    gap: 8,
  },
  sectionHeading: {
    fontSize: 18,
    fontWeight: '900',
    color: THEME.ink,
  },
  sectionHint: {
    fontSize: 13,
    fontWeight: '600',
    color: THEME.textMuted,
  },
  centeredBox: {
    paddingVertical: 48,
    alignItems: 'center',
  },
  emptyClassCard: {
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2.5,
    borderColor: THEME.border,
    padding: 36,
    alignItems: 'center',
    shadowColor: THEME.shadow,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  emptyClassTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: THEME.ink,
    marginBottom: 8,
  },
  emptyClassSub: {
    fontSize: 14,
    color: THEME.textSecondary,
    textAlign: 'center',
    maxWidth: 440,
    lineHeight: 21,
    marginBottom: 22,
  },
  emptyActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'center',
  },
  cardsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 20,
  },
  classCard: {
    width: '100%',
    maxWidth: 356,
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2.5,
    borderColor: THEME.border,
    overflow: 'hidden',
  },
  classCardBanner: {
    padding: 18,
    minHeight: 104,
    justifyContent: 'space-between',
    borderBottomWidth: 2,
    borderBottomColor: THEME.border,
  },
  classCardSub: {
    color: THEME.ochreLight,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.9,
    marginBottom: 6,
  },
  classCardTitle: {
    color: THEME.textOnDark,
    fontSize: 20,
    fontWeight: '900',
    lineHeight: 25,
  },
  classCardBody: {
    padding: 16,
    backgroundColor: THEME.surface,
    justifyContent: 'center',
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  classCardCodeLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.textMuted,
    letterSpacing: 0.8,
  },
  classCardCodeValue: {
    fontSize: 17,
    fontWeight: '900',
    color: THEME.ink,
    letterSpacing: 2,
    marginTop: 2,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  copyChipBtn: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 4,
  },
  copyChipText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
  },
  classCardFooter: {
    borderTopWidth: 2,
    borderTopColor: THEME.border,
    backgroundColor: THEME.surfaceMuted,
    paddingHorizontal: 16,
    paddingVertical: 11,
    alignItems: 'flex-end',
  },
  openUnitText: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.oliveDark,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(31, 36, 29, 0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2.5,
    borderColor: THEME.border,
    padding: 24,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 6, height: 6 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: THEME.ink,
    marginBottom: 6,
  },
  modalSub: {
    fontSize: 14,
    color: THEME.textSecondary,
    marginBottom: 18,
    lineHeight: 20,
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 16,
  },
  builderLinkBtn: {
    marginRight: 'auto',
    backgroundColor: THEME.slateLight,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 4,
  },
  builderLinkText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.slateDark,
  },
  cancelBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 4,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.ink,
  },
});
