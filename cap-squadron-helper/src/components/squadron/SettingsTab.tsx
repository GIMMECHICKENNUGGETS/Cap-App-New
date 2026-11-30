import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Switch,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AnimatedButton } from '@/components/AnimatedButton';
import { formatCapMemberName } from '@/lib/capFormat';
import {
  copyJoinCode,
  dispatchDevNotification,
  getInAppNotificationsEnabled,
  setInAppNotificationsEnabled,
  showAppAlert,
  subscribeInAppNotificationSetting,
} from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { THEME } from '@/lib/theme';
import { Squadron, SquadronMember } from '@/types/squadron';

interface SettingsTabProps {
  squadron: Squadron;
  setSquadron: React.Dispatch<React.SetStateAction<Squadron | null>>;
  members?: SquadronMember[];
  setMembers: React.Dispatch<React.SetStateAction<SquadronMember[]>>;
  currentUserId: string;
  isAdmin: boolean;
}

const getSquadronJoinCode = (s?: Squadron | null) =>
  s?.join_code || s?.code || s?.invite_code || '';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export default function SettingsTab({
  squadron,
  setSquadron,
  members = [],
  setMembers,
  currentUserId,
  isAdmin,
}: SettingsTabProps) {
  const router = useRouter();
  const safeMembers = Array.isArray(members) ? members : [];
  const currentMember = safeMembers.find((m) => m.user_id === currentUserId);
  const joinCode = getSquadronJoinCode(squadron);

  const [name, setName] = useState(squadron.name || '');
  const [wing, setWing] = useState(squadron.wing || '');
  const [charterNumber, setCharterNumber] = useState(squadron.charter_number || '');
  const [savingSquadron, setSavingSquadron] = useState(false);
  const [regeneratingCode, setRegeneratingCode] = useState(false);

  const [displayName, setDisplayName] = useState(currentMember?.full_name || '');
  const [savingName, setSavingName] = useState(false);

  const [inAppNotifs, setInAppNotifs] = useState(() => getInAppNotificationsEnabled());
  const [leaveModalVisible, setLeaveModalVisible] = useState(false);
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [processingDanger, setProcessingDanger] = useState(false);

  useEffect(() => {
    setName(squadron.name || '');
    setWing(squadron.wing || '');
    setCharterNumber(squadron.charter_number || '');
  }, [squadron]);

  useEffect(() => {
    if (currentMember?.full_name) {
      setDisplayName(currentMember.full_name);
    }
  }, [currentMember?.full_name]);

  useEffect(() => {
    return subscribeInAppNotificationSetting((enabled) => {
      setInAppNotifs(enabled);
    });
  }, []);

  const handleRegenerateCode = async () => {
    if (!isAdmin) return;
    let newCode = '';
    for (let i = 0; i < 6; i++) {
      newCode += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
    }
    try {
      setRegeneratingCode(true);
      const { data, error } = await supabase
        .from('squadrons')
        .update({ join_code: newCode, code: newCode, invite_code: newCode })
        .eq('id', squadron.id)
        .select()
        .single();
      if (error) {
        const { data: fallbackData, error: fallbackErr } = await supabase
          .from('squadrons')
          .update({ code: newCode })
          .eq('id', squadron.id)
          .select()
          .single();
        if (fallbackErr) throw fallbackErr;
        setSquadron({ ...fallbackData, join_code: newCode });
      } else {
        setSquadron({ ...data, join_code: newCode });
      }
      showAppAlert('Join Code Updated', `New code: ${newCode}`, 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to update join code.', 'error');
    } finally {
      setRegeneratingCode(false);
    }
  };

  const handleSaveSquadron = async () => {
    if (!isAdmin) return;
    if (!name.trim()) {
      showAppAlert('Missing Name', 'Squadron name cannot be empty.', 'error');
      return;
    }
    try {
      setSavingSquadron(true);
      const { data, error } = await supabase
        .from('squadrons')
        .update({
          name: name.trim(),
          wing: wing.trim() || null,
          charter_number: charterNumber.trim() || null,
        })
        .eq('id', squadron.id)
        .select()
        .single();
      if (error) throw error;
      setSquadron(data);
      showAppAlert('Saved', 'Squadron details updated.', 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to save squadron details.', 'error');
    } finally {
      setSavingSquadron(false);
    }
  };

  const handleUpdateDisplayName = async () => {
    if (!displayName.trim()) {
      showAppAlert('Invalid Name', 'Display name cannot be empty.', 'error');
      return;
    }
    const formatted = formatCapMemberName(displayName.trim());
    try {
      setSavingName(true);
      const { error: authErr } = await supabase.auth.updateUser({
        data: { full_name: formatted },
      });
      if (authErr) throw authErr;
      await supabase.from('profiles').upsert({ id: currentUserId, full_name: formatted });
      await supabase
        .from('squadron_members')
        .update({ full_name: formatted })
        .eq('squadron_id', squadron.id)
        .eq('user_id', currentUserId);

      setDisplayName(formatted);
      setMembers((prev) =>
        prev.map((m) => (m.user_id === currentUserId ? { ...m, full_name: formatted } : m))
      );
      showAppAlert('Saved', 'Your account display name has been updated.', 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to update account.', 'error');
    } finally {
      setSavingName(false);
    }
  };

  const handleLeaveSquadron = async () => {
    try {
      setProcessingDanger(true);
      const { error } = await supabase
        .from('squadron_members')
        .delete()
        .eq('squadron_id', squadron.id)
        .eq('user_id', currentUserId);
      if (error) throw error;
      setLeaveModalVisible(false);
      router.replace('/');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to leave squadron.', 'error');
    } finally {
      setProcessingDanger(false);
    }
  };

  const handleDeleteSquadron = async () => {
    if (!isAdmin) return;
    try {
      setProcessingDanger(true);
      const { error } = await supabase.from('squadrons').delete().eq('id', squadron.id);
      if (error) throw error;
      setDeleteModalVisible(false);
      router.replace('/');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to delete squadron.', 'error');
    } finally {
      setProcessingDanger(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Squadron Join Code</Text>
        <Text style={styles.cardSubtitle}>
          Share this code with cadets and senior members to join {squadron.name}.
        </Text>
        <View style={styles.joinCodeRow}>
          <View style={styles.codeBox}>
            <Text style={styles.codeText}>{joinCode || '------'}</Text>
          </View>
          {Boolean(joinCode) && (
            <AnimatedButton
              elevated
              shadowOffset={3}
              onPress={() => copyJoinCode(joinCode)}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Copy Code</Text>
            </AnimatedButton>
          )}
          {isAdmin && (
            <AnimatedButton
              elevated
              shadowOffset={3}
              onPress={handleRegenerateCode}
              disabled={regeneratingCode}
              style={joinCode ? styles.secondaryBtn : styles.primaryBtn}
            >
              {regeneratingCode ? (
                <ActivityIndicator
                  size="small"
                  color={joinCode ? THEME.ink : THEME.textOnDark}
                />
              ) : (
                <Text
                  style={joinCode ? styles.secondaryBtnText : styles.primaryBtnText}
                >
                  {joinCode ? 'Regenerate' : 'Generate Code'}
                </Text>
              )}
            </AnimatedButton>
          )}
        </View>
      </View>

      {isAdmin && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Squadron Profile</Text>
          <Text style={styles.cardSubtitle}>
            Update unit name, wing, and charter designation.
          </Text>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Squadron Name</Text>
            <TextInput
              style={styles.textInput}
              value={name}
              onChangeText={setName}
              placeholder="e.g., West Bay Composite Squadron 192"
              placeholderTextColor={THEME.textMuted}
            />
          </View>
          <View style={styles.twoColRow}>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.inputLabel}>Wing</Text>
              <TextInput
                style={styles.textInput}
                value={wing}
                onChangeText={setWing}
                placeholder="CAWG"
                placeholderTextColor={THEME.textMuted}
              />
            </View>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.inputLabel}>Charter Number</Text>
              <TextInput
                style={styles.textInput}
                value={charterNumber}
                onChangeText={setCharterNumber}
                placeholder="PCR-CA-192"
                placeholderTextColor={THEME.textMuted}
              />
            </View>
          </View>
          <View style={styles.rightActionRow}>
            <AnimatedButton
              elevated
              shadowOffset={3}
              onPress={handleSaveSquadron}
              disabled={savingSquadron}
              style={styles.primaryBtn}
            >
              {savingSquadron ? (
                <ActivityIndicator size="small" color={THEME.textOnDark} />
              ) : (
                <Text style={styles.primaryBtnText}>Save Squadron Details</Text>
              )}
            </AnimatedButton>
          </View>
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>My Display Name & Rank</Text>
        <Text style={styles.cardSubtitle}>
          Cadets format as &quot;C/2dLt First Last&quot;; senior members format as &quot;2d
          Lt First Last&quot;.
        </Text>
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Display Name</Text>
          <TextInput
            style={styles.textInput}
            value={displayName}
            onChangeText={setDisplayName}
            placeholder="e.g., C/2dLt Alexander Teterin"
            placeholderTextColor={THEME.textMuted}
          />
        </View>
        <View style={styles.rightActionRow}>
          <AnimatedButton
            elevated
            shadowOffset={3}
            onPress={handleUpdateDisplayName}
            disabled={savingName}
            style={styles.primaryBtn}
          >
            {savingName ? (
              <ActivityIndicator size="small" color={THEME.textOnDark} />
            ) : (
              <Text style={styles.primaryBtnText}>Update Display Name</Text>
            )}
          </AnimatedButton>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Notifications</Text>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.switchLabel}>In-App Pop-Up Banners</Text>
            <Text style={styles.switchHelp}>
              When enabled, squadron pings show as banners while in the app. When disabled
              (or when outside the app), alerts route to device notifications.
            </Text>
          </View>
          <Switch
            value={inAppNotifs}
            onValueChange={async (val) => {
              const updated = await setInAppNotificationsEnabled(val);
              setInAppNotifs(updated);
              showAppAlert(
                updated ? 'In-App Banners Enabled' : 'In-App Banners Disabled',
                updated
                  ? 'Live squadron pings will appear inside the app while active.'
                  : 'Squadron pings will route to device notifications instead of in-app popups.',
                'info'
              );
            }}
            trackColor={{ false: THEME.surfaceMuted, true: THEME.oliveLight }}
            thumbColor={inAppNotifs ? THEME.olive : THEME.surface}
          />
        </View>
        <View style={styles.rightActionRow}>
          <AnimatedButton
            elevated
            shadowOffset={3}
            onPress={async () => {
              await dispatchDevNotification({
                category: 'info',
                title: `${squadron.name} • Test Alert`,
                body: 'Live notification routing is active.',
                squadronId: squadron.id,
              });
            }}
            style={styles.secondaryBtn}
          >
            <Text style={styles.secondaryBtnText}>Send Test Alert</Text>
          </AnimatedButton>
        </View>
      </View>

      <View style={[styles.card, styles.dangerCard]}>
        <Text style={styles.dangerTitle}>Unit Membership & Danger Zone</Text>
        <Text style={styles.cardSubtitle}>
          Leave this squadron or permanently delete it if you are an admin.
        </Text>
        <View style={styles.dangerBtnRow}>
          <AnimatedButton
            elevated
            shadowOffset={3}
            onPress={() => setLeaveModalVisible(true)}
            style={styles.leaveBtn}
          >
            <Text style={styles.leaveBtnText}>Leave Squadron</Text>
          </AnimatedButton>
          {isAdmin && (
            <AnimatedButton
              elevated
              shadowOffset={3}
              onPress={() => setDeleteModalVisible(true)}
              style={styles.deleteSquadronBtn}
            >
              <Text style={styles.deleteSquadronBtnText}>Delete Squadron</Text>
            </AnimatedButton>
          )}
        </View>
      </View>

      <Modal
        animationType="fade"
        transparent
        visible={leaveModalVisible}
        onRequestClose={() => setLeaveModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Leave Squadron</Text>
            <Text style={styles.modalSubtitle}>
              Are you sure you want to leave {squadron.name}? You will need the join code
              to rejoin later.
            </Text>
            <View style={styles.modalFooter}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => setLeaveModalVisible(false)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={3}
                onPress={handleLeaveSquadron}
                disabled={processingDanger}
                style={styles.confirmDangerBtn}
              >
                {processingDanger ? (
                  <ActivityIndicator size="small" color={THEME.textOnDark} />
                ) : (
                  <Text style={styles.confirmDangerBtnText}>Leave</Text>
                )}
              </AnimatedButton>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="fade"
        transparent
        visible={deleteModalVisible}
        onRequestClose={() => setDeleteModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Delete Squadron Permanently</Text>
            <Text style={styles.modalSubtitle}>
              This will permanently delete {squadron.name}, including all posts, events,
              attendance records, and chain of command nodes.
            </Text>
            <View style={styles.modalFooter}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => setDeleteModalVisible(false)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={3}
                onPress={handleDeleteSquadron}
                disabled={processingDanger}
                style={styles.confirmDangerBtn}
              >
                {processingDanger ? (
                  <ActivityIndicator size="small" color={THEME.textOnDark} />
                ) : (
                  <Text style={styles.confirmDangerBtnText}>Delete Squadron</Text>
                )}
              </AnimatedButton>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%', gap: 16 },
  card: {
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 18,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  cardTitle: { fontSize: 17, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
  cardSubtitle: { fontSize: 13, color: THEME.textSecondary, marginBottom: 14 },
  joinCodeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  codeBox: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 4,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  codeText: {
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 2.5,
    color: THEME.ink,
    fontFamily: Platform.select({
      ios: 'Menlo',
      android: 'monospace',
      default: 'monospace',
    }),
  },
  inputGroup: { marginBottom: 12 },
  twoColRow: { flexDirection: 'row', gap: 10 },
  inputLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
    textTransform: 'uppercase',
    marginBottom: 5,
  },
  textInput: {
    backgroundColor: THEME.surface,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '600',
    color: THEME.ink,
  },
  rightActionRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 },
  primaryBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
  secondaryBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { color: THEME.ink, fontSize: 13, fontWeight: '800' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 10,
  },
  switchLabel: { fontSize: 14, fontWeight: '800', color: THEME.ink, marginBottom: 2 },
  switchHelp: { fontSize: 12, color: THEME.textSecondary, lineHeight: 17 },
  dangerCard: { backgroundColor: '#FDF6F3', borderColor: THEME.border },
  dangerTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: THEME.terracottaDark,
    marginBottom: 4,
  },
  dangerBtnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  leaveBtn: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 4,
  },
  leaveBtnText: { color: THEME.terracottaDark, fontSize: 13, fontWeight: '800' },
  deleteSquadronBtn: {
    backgroundColor: THEME.terracotta,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 4,
  },
  deleteSquadronBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(31, 36, 29, 0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: THEME.surface,
    borderRadius: 6,
    padding: 22,
    borderWidth: 2.5,
    borderColor: THEME.border,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 6, height: 6 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: THEME.ink, marginBottom: 6 },
  modalSubtitle: {
    fontSize: 13,
    color: THEME.textSecondary,
    lineHeight: 19,
    marginBottom: 16,
  },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: {
    backgroundColor: THEME.surfaceMuted,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: THEME.border,
  },
  cancelBtnText: { fontSize: 13, fontWeight: '800', color: THEME.ink },
  confirmDangerBtn: {
    backgroundColor: THEME.terracotta,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 4,
  },
  confirmDangerBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
});
