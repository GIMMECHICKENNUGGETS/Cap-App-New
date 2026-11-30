import { User } from '@supabase/supabase-js';
import * as AuthSession from 'expo-auth-session';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatCapMemberName } from '@/lib/capFormat';
import { copyJoinCode, showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { Squadron } from '@/types/squadron';

WebBrowser.maybeCompleteAuthSession();

const BANNER_PALETTE = [
  '#1A73E8',
  '#1E8E3E',
  '#185ABC',
  '#0D652D',
  '#3C4043',
  '#B06000',
];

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

  const syncProfile = useCallback(async (u: User) => {
    if (!u) return;
    try {
      const rawName =
        u.user_metadata?.full_name || u.user_metadata?.name || u.email || 'Cadet / Member';
      const formatted = formatCapMemberName(rawName);
      await supabase.from('profiles').upsert({
        id: u.id,
        email: u.email,
        full_name: formatted,
        last_logged_in: new Date().toISOString(),
      });
    } catch {
      // ignore non-fatal profile upsert error
    }
  }, []);

  const loadSquadrons = useCallback(async (userId: string) => {
    try {
      setLoadingSquadrons(true);
      const { data: memberRows, error: memberErr } = await supabase
        .from('squadron_members')
        .select('squadron_id')
        .eq('user_id', userId);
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
          void loadSquadrons(sessionUser.id);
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
        void loadSquadrons(nextUser.id);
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

      const formattedName = formatCapMemberName(
        user.user_metadata?.full_name || user.user_metadata?.name || user.email || 'Cadet / Member'
      );

      const { error: upsertErr } = await supabase.from('squadron_members').upsert(
        {
          squadron_id: found.id,
          user_id: user.id,
          role: 'member',
          full_name: formattedName,
          email: user.email,
        },
        { onConflict: 'squadron_id,user_id' }
      );
      if (upsertErr) throw upsertErr;

      setJoinModalVisible(false);
      setJoinCodeInput('');
      await loadSquadrons(user.id);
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

      const adminName = formatCapMemberName(
        user.user_metadata?.full_name || user.user_metadata?.name || user.email || 'Squadron Admin'
      );

      const { error: memberErr } = await supabase.from('squadron_members').insert({
        squadron_id: created.id,
        user_id: user.id,
        role: 'admin',
        can_create_events: true,
        full_name: adminName,
        email: user.email,
      });
      if (memberErr) throw memberErr;

      setCreateModalVisible(false);
      setNewName('');
      setNewWing('');
      setNewCharter('');
      await loadSquadrons(user.id);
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
        <ActivityIndicator size="large" color="#1A73E8" />
      </SafeAreaView>
    );
  }

  if (!user) {
    return (
      <SafeAreaView style={styles.authScreen}>
        <View style={styles.authCenter}>
          <View style={styles.authCard}>
            <View style={styles.logoBadge}>
              <Text style={styles.logoBadgeText}>CAP</Text>
            </View>
            <Text style={styles.authTitle}>Squadron Helper</Text>
            <Text style={styles.authSubtitle}>
              Sign in with your Google account to access your Civil Air Patrol unit stream,
              events, and chain of command.
            </Text>
            {Boolean(authError) && (
              <View style={styles.authErrorBox}>
                <Text style={styles.authErrorText}>{authError}</Text>
              </View>
            )}
            <Pressable
              onPress={handleGoogleSignIn}
              disabled={signingIn}
              style={({ pressed }) => [styles.googleSignInBtn, pressed && styles.pressed]}
            >
              {signingIn ? (
                <ActivityIndicator size="small" color="#1A73E8" />
              ) : (
                <View style={styles.googleBtnInner}>
                  <View style={styles.googleIconCircle}>
                    <Text style={styles.googleGText}>G</Text>
                  </View>
                  <Text style={styles.googleBtnText}>Sign in with Google</Text>
                </View>
              )}
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const displayUserName = formatCapMemberName(
    user.user_metadata?.full_name || user.user_metadata?.name || user.email || 'Member'
  );

  return (
    <SafeAreaView style={styles.homeScreen} edges={['top']}>
      <View style={styles.appBar}>
        <View style={styles.appBarInner}>
          <View style={styles.appBarLeft}>
            <View style={styles.miniBrandPill}>
              <Text style={styles.miniBrandText}>CAP</Text>
            </View>
            <Text style={styles.appBarTitle}>Squadron Helper</Text>
          </View>
          <View style={styles.appBarRight}>
            <Pressable
              onPress={() => setJoinModalVisible(true)}
              style={({ pressed }) => [styles.outlinedPillBtn, pressed && styles.pressed]}
            >
              <Text style={styles.outlinedPillText}>+ Join Unit</Text>
            </Pressable>
            <Pressable
              onPress={() => setCreateModalVisible(true)}
              style={({ pressed }) => [styles.filledPillBtn, pressed && styles.pressed]}
            >
              <Text style={styles.filledPillText}>+ Create Unit</Text>
            </Pressable>
            <Pressable
              onPress={async () => {
                await supabase.auth.signOut();
                setUser(null);
                setSquadrons([]);
              }}
              style={styles.signOutBtn}
            >
              <Text style={styles.signOutText}>Sign out</Text>
            </Pressable>
          </View>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.homeBody}>
        <View style={styles.homeContainer}>
          <Text style={styles.welcomeLine}>Signed in as {displayUserName}</Text>

          {loadingSquadrons ? (
            <View style={styles.centeredBox}>
              <ActivityIndicator size="large" color="#1A73E8" />
            </View>
          ) : squadrons.length === 0 ? (
            <View style={styles.emptyClassCard}>
              <Text style={styles.emptyClassTitle}>No squadrons yet</Text>
              <Text style={styles.emptyClassSub}>
                Join your unit with a 6-character code or create a new Squadron Helper unit.
              </Text>
              <View style={styles.emptyActionRow}>
                <Pressable
                  onPress={() => setJoinModalVisible(true)}
                  style={styles.filledPillBtn}
                >
                  <Text style={styles.filledPillText}>Join with Code</Text>
                </Pressable>
                <Pressable
                  onPress={() => setCreateModalVisible(true)}
                  style={styles.outlinedPillBtn}
                >
                  <Text style={styles.outlinedPillText}>Create Squadron</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.cardsGrid}>
              {squadrons.map((sq, index) => {
                const bannerColor = BANNER_PALETTE[index % BANNER_PALETTE.length];
                const wingOrState = sq.wing || sq.state || 'Civil Air Patrol';
                const joinCode = getSquadronJoinCode(sq);
                return (
                  <Pressable
                    key={sq.id}
                    onPress={() => router.push(`/squadron/${sq.id}`)}
                    style={({ pressed }) => [styles.classCard, pressed && styles.pressed]}
                  >
                    <View style={[styles.classCardBanner, { backgroundColor: bannerColor }]}>
                      <Text style={styles.classCardTitle} numberOfLines={2}>
                        {sq.name}
                      </Text>
                      <Text style={styles.classCardSub} numberOfLines={1}>
                        {wingOrState}
                        {sq.charter_number ? ` • ${sq.charter_number}` : ''}
                      </Text>
                    </View>
                    <View style={styles.classCardBody}>
                      <View style={styles.codeRow}>
                        <Text style={styles.classCardCode}>
                          Join Code:{' '}
                          <Text style={styles.classCardCodeValue}>
                            {joinCode || 'Not set'}
                          </Text>
                        </Text>
                        {Boolean(joinCode) && (
                          <Pressable
                            onPress={(e) => handleCopyCardCode(e, joinCode)}
                            style={styles.copyChipBtn}
                          >
                            <Text style={styles.copyChipText}>Copy</Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                    <View style={styles.classCardFooter}>
                      <Text style={styles.openUnitText}>Open Stream & Events ›</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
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
            <Text style={styles.modalTitle}>Join Squadron</Text>
            <Text style={styles.modalSub}>
              Ask your squadron leadership for the 6-character unit code, then enter it here.
            </Text>
            <TextInput
              style={[styles.input, { letterSpacing: 2, fontWeight: '700' }]}
              value={joinCodeInput}
              onChangeText={setJoinCodeInput}
              placeholder="e.g., A7K9P2"
              placeholderTextColor="#80868B"
              autoCapitalize="characters"
              maxLength={8}
            />
            <View style={styles.modalFooter}>
              <Pressable
                onPress={() => setJoinModalVisible(false)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleJoinSquadron}
                disabled={joining}
                style={styles.filledPillBtn}
              >
                {joining ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.filledPillText}>Join</Text>
                )}
              </Pressable>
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
            <Text style={styles.modalTitle}>Create Squadron</Text>
            <Text style={styles.modalSub}>
              Set up a new Squadron Helper unit for announcements, events, and attendance.
            </Text>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Squadron Name</Text>
              <TextInput
                style={styles.input}
                value={newName}
                onChangeText={setNewName}
                placeholder="e.g., West Bay Composite Squadron 192"
                placeholderTextColor="#80868B"
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Wing (Optional)</Text>
              <TextInput
                style={styles.input}
                value={newWing}
                onChangeText={setNewWing}
                placeholder="e.g., CAWG"
                placeholderTextColor="#80868B"
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Charter Number (Optional)</Text>
              <TextInput
                style={styles.input}
                value={newCharter}
                onChangeText={setNewCharter}
                placeholder="e.g., PCR-CA-192"
                placeholderTextColor="#80868B"
              />
            </View>
            <View style={styles.modalFooter}>
              <Pressable
                onPress={() => {
                  setCreateModalVisible(false);
                  router.push('/create-squadron');
                }}
                style={styles.builderLinkBtn}
              >
                <Text style={styles.builderLinkText}>Region Builder</Text>
              </Pressable>
              <Pressable
                onPress={() => setCreateModalVisible(false)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleCreateSquadron}
                disabled={creating}
                style={styles.filledPillBtn}
              >
                {creating ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.filledPillText}>Create</Text>
                )}
              </Pressable>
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
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  authScreen: { flex: 1, backgroundColor: '#F0F4F9' },
  authCenter: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  authCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E0E4E8',
    shadowColor: '#3C4043',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 3,
  },
  logoBadge: {
    width: 54,
    height: 54,
    borderRadius: 14,
    backgroundColor: '#1A73E8',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  logoBadgeText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  authTitle: {
    fontSize: 25,
    fontWeight: '700',
    color: '#202124',
    textAlign: 'center',
  },
  authSubtitle: {
    fontSize: 14,
    color: '#5F6368',
    textAlign: 'center',
    lineHeight: 20,
    marginTop: 8,
    marginBottom: 24,
  },
  authErrorBox: {
    width: '100%',
    backgroundColor: '#FCE8E6',
    borderWidth: 1,
    borderColor: '#F6AEA9',
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
  },
  authErrorText: {
    fontSize: 12,
    color: '#C5221F',
    textAlign: 'center',
    fontWeight: '600',
  },
  googleSignInBtn: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DADCE0',
    borderRadius: 24,
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#3C4043',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 1,
  },
  googleBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  googleIconCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#E8F0FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleGText: { fontSize: 15, fontWeight: '800', color: '#1A73E8' },
  googleBtnText: { fontSize: 15, fontWeight: '600', color: '#3C4043' },
  inputGroup: { marginBottom: 14 },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#3C4043',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: '#DADCE0',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: '#202124',
    backgroundColor: '#FFFFFF',
  },
  homeScreen: { flex: 1, backgroundColor: '#FFFFFF' },
  appBar: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E4E8',
  },
  appBarInner: {
    maxWidth: 1120,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  appBarLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  miniBrandPill: {
    backgroundColor: '#1A73E8',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  miniBrandText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  appBarTitle: { fontSize: 19, fontWeight: '700', color: '#202124' },
  appBarRight: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  outlinedPillBtn: {
    borderWidth: 1,
    borderColor: '#DADCE0',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  outlinedPillText: { fontSize: 13, fontWeight: '600', color: '#1A73E8' },
  filledPillBtn: {
    backgroundColor: '#1A73E8',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 20,
  },
  filledPillText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
  signOutBtn: { paddingHorizontal: 10, paddingVertical: 8 },
  signOutText: { fontSize: 13, fontWeight: '600', color: '#5F6368' },
  homeBody: { padding: 18, paddingBottom: 48 },
  homeContainer: { maxWidth: 1120, width: '100%', alignSelf: 'center' },
  welcomeLine: {
    fontSize: 13,
    fontWeight: '600',
    color: '#5F6368',
    marginBottom: 16,
  },
  centeredBox: { paddingVertical: 48, alignItems: 'center' },
  emptyClassCard: {
    backgroundColor: '#F8F9FA',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E0E4E8',
    padding: 36,
    alignItems: 'center',
  },
  emptyClassTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#202124',
    marginBottom: 6,
  },
  emptyClassSub: {
    fontSize: 14,
    color: '#5F6368',
    textAlign: 'center',
    marginBottom: 18,
  },
  emptyActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'center',
  },
  cardsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 },
  classCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DADCE0',
    overflow: 'hidden',
    shadowColor: '#3C4043',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  classCardBanner: {
    padding: 16,
    minHeight: 96,
    justifyContent: 'space-between',
  },
  classCardTitle: { color: '#FFFFFF', fontSize: 19, fontWeight: '700' },
  classCardSub: {
    color: '#E8F0FE',
    fontSize: 13,
    fontWeight: '500',
    marginTop: 6,
  },
  classCardBody: { padding: 16, minHeight: 58, justifyContent: 'center' },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  classCardCode: { fontSize: 13, fontWeight: '600', color: '#5F6368' },
  classCardCodeValue: { fontWeight: '800', color: '#202124', letterSpacing: 1.5 },
  copyChipBtn: {
    backgroundColor: '#E8F0FE',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  copyChipText: { fontSize: 12, fontWeight: '700', color: '#1967D2' },
  classCardFooter: {
    borderTopWidth: 1,
    borderTopColor: '#F1F3F4',
    paddingHorizontal: 16,
    paddingVertical: 11,
    alignItems: 'flex-end',
  },
  openUnitText: { fontSize: 13, fontWeight: '600', color: '#1A73E8' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(32, 33, 36, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 22,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: '#202124',
    marginBottom: 6,
  },
  modalSub: {
    fontSize: 13,
    color: '#5F6368',
    marginBottom: 16,
    lineHeight: 19,
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
  },
  builderLinkBtn: {
    marginRight: 'auto',
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  builderLinkText: { fontSize: 12, fontWeight: '600', color: '#1A73E8' },
  cancelBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  cancelBtnText: { fontSize: 13, fontWeight: '600', color: '#5F6368' },
  pressed: { opacity: 0.82 },
});
