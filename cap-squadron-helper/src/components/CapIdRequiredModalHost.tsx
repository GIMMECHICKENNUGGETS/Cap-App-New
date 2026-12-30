import type { User } from '@supabase/supabase-js';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AnimatedButton } from '@/components/AnimatedButton';
import { CapEmblemLogo } from '@/components/CapEmblemLogo';
import { showToast } from '@/components/ui/ToastHost';
import { isValidCapId, sanitizeCapIdInput } from '@/lib/capFormat';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { isDevAccessUser, RADIUS, SHADOW, SPACE, THEME, TYPE } from '@/lib/theme';

export const PENDING_CAP_ID_STORAGE_KEY = 'cap_squadron_pending_cap_id_v1';

export function readPendingCapId(): string {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      return sanitizeCapIdInput(window.localStorage.getItem(PENDING_CAP_ID_STORAGE_KEY));
    }
  } catch {
    // ignore storage errors
  }
  return '';
}

export function writePendingCapId(capId: string): void {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      const clean = sanitizeCapIdInput(capId);
      if (clean) {
        window.localStorage.setItem(PENDING_CAP_ID_STORAGE_KEY, clean);
      } else {
        window.localStorage.removeItem(PENDING_CAP_ID_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage errors
  }
}

type CapIdListeners = Set<(userId: string, capId: string) => void>;
const capIdUpdateListeners: CapIdListeners = new Set();

export function subscribeCapIdUpdated(
  listener: (userId: string, capId: string) => void
): () => void {
  capIdUpdateListeners.add(listener);
  return () => {
    capIdUpdateListeners.delete(listener);
  };
}

export function emitCapIdUpdated(userId: string, capId: string): void {
  capIdUpdateListeners.forEach((fn) => {
    try {
      fn(userId, capId);
    } catch {
      // ignore listener errors
    }
  });
}

/**
 * Global popup prompt that automatically appears on any screen whenever an existing
 * signed-in account does not yet have a CAP ID saved on their profile.
 */
export function CapIdRequiredModalHost() {
  const [activeUser, setActiveUser] = useState<User | null>(null);
  const [needsCapId, setNeedsCapId] = useState(false);
  const [capIdDraft, setCapIdDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const persistCapIdForUser = useCallback(async (uid: string, cleanCapId: string) => {
    const { error: rpcErr } = await supabase.rpc('set_my_cap_id', {
      _cap_id: cleanCapId,
    });
    if (rpcErr) {
      // Fallback direct update if needed
      const { error: profErr } = await supabase
        .from('profiles')
        .update({ cap_id: cleanCapId })
        .eq('id', uid);
      if (profErr) throw profErr;

      await supabase
        .from('squadron_members')
        .update({ cap_id: cleanCapId })
        .eq('user_id', uid);
    }

    await supabase.auth.updateUser({
      data: { cap_id: cleanCapId },
    });

    writePendingCapId('');
    emitCapIdUpdated(uid, cleanCapId);
  }, []);

  const verifyUserCapId = useCallback(
    async (user: User | null) => {
      if (!user || isDevAccessUser(user)) {
        setNeedsCapId(false);
        setErrorText(null);
        return;
      }

      try {
        const pending = readPendingCapId();
        const metaCapId = sanitizeCapIdInput(user.user_metadata?.cap_id);

        const { data: profileRow } = await supabase
          .from('profiles')
          .select('cap_id')
          .eq('id', user.id)
          .maybeSingle();

        const existingDbCapId = sanitizeCapIdInput(profileRow?.cap_id);

        if (isValidCapId(existingDbCapId)) {
          writePendingCapId('');
          setNeedsCapId(false);
          return;
        }

        // If user entered their CAPID during new account creation (OAuth or signup),
        // apply it automatically without making them type it twice.
        const autoCandidate = isValidCapId(pending)
          ? pending
          : isValidCapId(metaCapId)
          ? metaCapId
          : '';

        if (autoCandidate) {
          await persistCapIdForUser(user.id, autoCandidate);
          setNeedsCapId(false);
          return;
        }

        setCapIdDraft(pending || metaCapId || '');
        setNeedsCapId(true);
      } catch {
        // Keep UI usable if offline
      }
    },
    [persistCapIdForUser]
  );

  useEffect(() => {
    let mounted = true;

    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      const u = data?.session?.user ?? null;
      setActiveUser(u);
      await verifyUserCapId(u);
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      const u = session?.user ?? null;
      setActiveUser(u);
      void verifyUserCapId(u);
    });

    const unsubLocal = subscribeCapIdUpdated((uid, newCapId) => {
      if (!mounted) return;
      if (activeUser?.id === uid && isValidCapId(newCapId)) {
        setNeedsCapId(false);
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
      unsubLocal();
    };
  }, [activeUser?.id, verifyUserCapId]);

  const handleSaveCapId = async () => {
    if (!activeUser) return;
    const clean = sanitizeCapIdInput(capIdDraft);
    if (!isValidCapId(clean)) {
      setErrorText('Enter your 6-digit Civil Air Patrol ID (CAPID).');
      return;
    }

    try {
      setSaving(true);
      setErrorText(null);
      await persistCapIdForUser(activeUser.id, clean);
      setNeedsCapId(false);
      showToast({
        title: 'CAPID linked',
        description: `#${clean} saved to your profile and squadron rosters.`,
        tone: 'success',
      });
    } catch (err: any) {
      setErrorText(err?.message || 'Unable to save CAP ID. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleSignOutInstead = async () => {
    setNeedsCapId(false);
    await supabase.auth.signOut();
  };

  if (!needsCapId || !activeUser) {
    return null;
  }

  return (
    <Modal animationType="fade" transparent visible={needsCapId}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <View style={styles.card}>
          <View style={styles.headerStrip}>
            <CapEmblemLogo size={26} />
            <View style={styles.headerDivider} />
            <View style={{ flex: 1 }}>
              <Text style={styles.overline}>ACCOUNT VERIFICATION REQUIRED</Text>
              <Text style={styles.title}>Enter Your CAP ID</Text>
            </View>
          </View>

          <View style={styles.body}>
            <Text style={styles.subtitle}>
              Your account ({activeUser.email}) does not have a Civil Air Patrol ID
              (CAPID) on file yet. Your CAPID is used to sign in at squadron meetings and
              events on the Event Dashboard.
            </Text>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>6-DIGIT CAP ID (CAPID)</Text>
              <TextInput
                style={styles.capIdInput}
                value={capIdDraft}
                onChangeText={(txt) => {
                  setCapIdDraft(sanitizeCapIdInput(txt));
                  if (errorText) setErrorText(null);
                }}
                placeholder="e.g. 654321"
                placeholderTextColor={THEME.textMuted}
                keyboardType="number-pad"
                maxLength={8}
                autoFocus
                onSubmitEditing={handleSaveCapId}
              />
              <Text style={styles.helperText}>
                Found on your CAP membership card or top-right corner of eServices.
              </Text>
            </View>

            {Boolean(errorText) && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{errorText}</Text>
              </View>
            )}

            <View style={styles.footerRow}>
              <AnimatedButton
                onPress={handleSignOutInstead}
                disabled={saving}
                style={styles.signOutBtn}
              >
                <Text style={styles.signOutBtnText}>Sign Out</Text>
              </AnimatedButton>
              <AnimatedButton
                onPress={handleSaveCapId}
                disabled={saving}
                style={styles.saveBtn}
              >
                {saving ? (
                  <ActivityIndicator size="small" color={THEME.textOnDark} />
                ) : (
                  <Text style={styles.saveBtnText}>Save CAP ID</Text>
                )}
              </AnimatedButton>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(3, 5, 8, 0.82)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACE.lg,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: '#0C1219',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    overflow: 'hidden',
    ...SHADOW.lg,
  },
  headerStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    backgroundColor: '#0A0F16',
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
    borderTopWidth: 2,
    borderTopColor: THEME.ochre,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
  },
  headerDivider: {
    width: 1,
    height: 26,
    backgroundColor: THEME.border,
  },
  overline: {
    ...TYPE.micro,
    fontSize: 9.5,
    color: THEME.ochreDark,
    letterSpacing: 1.2,
  },
  title: {
    ...TYPE.heading,
    fontSize: 18,
    color: THEME.ink,
    marginTop: 2,
  },
  body: {
    padding: SPACE.xl,
  },
  subtitle: {
    ...TYPE.small,
    lineHeight: 19,
    color: THEME.textSecondary,
    marginBottom: SPACE.lg,
  },
  inputGroup: {
    marginBottom: SPACE.lg,
  },
  inputLabel: {
    ...TYPE.micro,
    color: THEME.ink,
    letterSpacing: 0.9,
    marginBottom: 6,
  },
  capIdInput: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.md,
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 5,
    textAlign: 'center',
    color: THEME.ink,
  },
  helperText: {
    ...TYPE.caption,
    color: THEME.textMuted,
    marginTop: 6,
  },
  errorBox: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 1,
    borderColor: 'rgba(229, 72, 77, 0.55)',
    borderLeftWidth: 3,
    borderLeftColor: THEME.terracotta,
    borderRadius: RADIUS.sm,
    padding: SPACE.md,
    marginBottom: SPACE.md,
  },
  errorText: {
    ...TYPE.small,
    fontWeight: '700',
    color: THEME.terracottaDark,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  signOutBtn: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.sm + 3,
  },
  signOutBtnText: {
    ...TYPE.caption,
    color: THEME.textSecondary,
  },
  saveBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 1,
    borderColor: '#5C93FF',
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.xl,
    paddingVertical: SPACE.sm + 3,
    ...SHADOW.sm,
  },
  saveBtnText: {
    ...TYPE.bodyStrong,
    fontWeight: '800',
    color: THEME.textOnDark,
  },
});
