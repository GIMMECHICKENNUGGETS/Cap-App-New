import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AnimatedButton } from '@/components/AnimatedButton';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { THEME } from '@/lib/theme';
import { Squadron, SquadronMember } from '@/types/squadron';

interface RosterTabProps {
  squadron: Squadron;
  members?: SquadronMember[];
  setMembers: React.Dispatch<React.SetStateAction<SquadronMember[]>>;
  currentUserId: string;
  isAdmin: boolean;
}

export default function RosterTab({
  squadron,
  members = [],
  setMembers,
  currentUserId,
  isAdmin,
}: RosterTabProps) {
  const safeMembers = Array.isArray(members) ? members : [];
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [confirmRemoveMember, setConfirmRemoveMember] = useState<SquadronMember | null>(
    null
  );

  const admins = safeMembers.filter((m) => m.role === 'admin');
  const cadets = safeMembers.filter((m) => m.role !== 'admin');

  const handleToggleRole = async (member: SquadronMember) => {
    const nextRole = member.role === 'admin' ? 'member' : 'admin';
    try {
      setBusyUserId(member.user_id);
      const { error } = await supabase
        .from('squadron_members')
        .update({ role: nextRole })
        .eq('squadron_id', squadron.id)
        .eq('user_id', member.user_id);
      if (error) throw error;
      setMembers((prev) =>
        prev.map((m) =>
          m.user_id === member.user_id ? { ...m, role: nextRole } : m
        )
      );
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Could not update member role.', 'error');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRemoveMember = async (member: SquadronMember) => {
    try {
      setBusyUserId(member.user_id);
      const { error } = await supabase
        .from('squadron_members')
        .delete()
        .eq('squadron_id', squadron.id)
        .eq('user_id', member.user_id);
      if (error) throw error;
      setMembers((prev) => prev.filter((m) => m.user_id !== member.user_id));
      setConfirmRemoveMember(null);
      showAppAlert('Removed', `${member.full_name} removed from squadron.`, 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to remove member.', 'error');
    } finally {
      setBusyUserId(null);
    }
  };

  const renderMemberRow = (member: SquadronMember) => {
    const isSelf = member.user_id === currentUserId;
    const isBusy = busyUserId === member.user_id;

    return (
      <View key={member.id || member.user_id} style={styles.memberRow}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {member.full_name.charAt(0).toUpperCase()}
          </Text>
        </View>
        <View style={styles.memberDetails}>
          <View style={styles.nameLine}>
            <Text style={styles.memberName} numberOfLines={2}>
              {member.full_name}
            </Text>
            {isSelf && (
              <View style={styles.youTag}>
                <Text style={styles.youTagText}>YOU</Text>
              </View>
            )}
          </View>
          {Boolean(member.email) && (
            <Text style={styles.memberEmail} numberOfLines={1}>
              {member.email}
            </Text>
          )}
        </View>
        {isAdmin && !isSelf && (
          <View style={styles.adminActions}>
            {isBusy ? (
              <ActivityIndicator size="small" color={THEME.olive} />
            ) : (
              <>
                <AnimatedButton
                  elevated
                  shadowOffset={2}
                  style={styles.roleBtn}
                  onPress={() => handleToggleRole(member)}
                >
                  <Text style={styles.roleBtnText}>
                    {member.role === 'admin' ? 'Make Member' : 'Make Admin'}
                  </Text>
                </AnimatedButton>
                <AnimatedButton
                  elevated
                  shadowOffset={2}
                  style={styles.kickBtn}
                  onPress={() => setConfirmRemoveMember(member)}
                >
                  <Text style={styles.kickBtnText}>Remove</Text>
                </AnimatedButton>
              </>
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Squadron Command / Admins</Text>
          <View style={styles.countBadge}>
            <Text style={styles.countText}>{admins.length}</Text>
          </View>
        </View>
        {admins.length === 0 ? (
          <Text style={styles.emptySectionText}>No admins listed.</Text>
        ) : (
          admins.map(renderMemberRow)
        )}
      </View>

      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Squadron Members & Cadets</Text>
          <View style={styles.countBadge}>
            <Text style={styles.countText}>{cadets.length}</Text>
          </View>
        </View>
        {cadets.length === 0 ? (
          <Text style={styles.emptySectionText}>
            No members have joined yet. Share your unit code to invite members.
          </Text>
        ) : (
          cadets.map(renderMemberRow)
        )}
      </View>

      <Modal
        animationType="fade"
        transparent
        visible={Boolean(confirmRemoveMember)}
        onRequestClose={() => setConfirmRemoveMember(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Remove Member</Text>
            <Text style={styles.modalSubtitle}>
              Are you sure you want to remove {confirmRemoveMember?.full_name} from{' '}
              {squadron.name}?
            </Text>
            <View style={styles.modalFooter}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => setConfirmRemoveMember(null)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={3}
                onPress={() =>
                  confirmRemoveMember && handleRemoveMember(confirmRemoveMember)
                }
                disabled={Boolean(busyUserId)}
                style={styles.confirmRemoveBtn}
              >
                {busyUserId ? (
                  <ActivityIndicator size="small" color={THEME.textOnDark} />
                ) : (
                  <Text style={styles.confirmRemoveBtnText}>Remove</Text>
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
  container: { width: '100%' },
  sectionCard: {
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 18,
    marginBottom: 18,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    marginBottom: 8,
    borderBottomWidth: 2,
    borderBottomColor: THEME.border,
  },
  sectionTitle: { fontSize: 18, fontWeight: '900', color: THEME.oliveDark },
  countBadge: {
    backgroundColor: THEME.oliveLight,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 4,
  },
  countText: { fontSize: 13, fontWeight: '900', color: THEME.oliveDark },
  emptySectionText: {
    fontSize: 14,
    color: THEME.textSecondary,
    paddingVertical: 14,
    fontWeight: '500',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1.5,
    borderBottomColor: THEME.surfaceMuted,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 4,
    backgroundColor: THEME.oliveLight,
    borderWidth: 2,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: THEME.oliveDark, fontSize: 16, fontWeight: '900' },
  memberDetails: { flex: 1, minWidth: 150 },
  nameLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  memberName: { fontSize: 15, fontWeight: '800', color: THEME.ink },
  youTag: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 3,
  },
  youTagText: { fontSize: 10, fontWeight: '900', color: THEME.ink },
  memberEmail: { fontSize: 12, fontWeight: '600', color: THEME.textMuted, marginTop: 2 },
  adminActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roleBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  roleBtnText: { fontSize: 12, fontWeight: '800', color: THEME.ink },
  kickBtn: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  kickBtnText: { fontSize: 12, fontWeight: '800', color: THEME.terracottaDark },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(31, 36, 29, 0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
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
  modalSubtitle: { fontSize: 13, color: THEME.textSecondary, marginBottom: 18 },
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
  confirmRemoveBtn: {
    backgroundColor: THEME.terracotta,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 4,
  },
  confirmRemoveBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
});
