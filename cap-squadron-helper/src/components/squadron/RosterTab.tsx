import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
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
  const [confirmRemoveMember, setConfirmRemoveMember] = useState<SquadronMember | null>(null);

  const handleToggleAdmin = async (member: SquadronMember) => {
    if (!isAdmin || member.user_id === currentUserId) return;
    const nextRole = member.role === 'admin' ? 'member' : 'admin';
    try {
      setBusyUserId(member.user_id);
      const { data, error } = await supabase
        .from('squadron_members')
        .update({ role: nextRole })
        .eq('squadron_id', squadron.id)
        .eq('user_id', member.user_id)
        .select();
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error(
          'Permission update was blocked by database policy. Check squadron_members UPDATE policy.'
        );
      }
      setMembers((prev) =>
        prev.map((m) => (m.user_id === member.user_id ? { ...m, role: nextRole } : m))
      );
      showAppAlert(
        'Updated',
        `${member.full_name} is now ${nextRole === 'admin' ? 'an Admin' : 'a Member'}.`,
        'success'
      );
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to update member role.', 'error');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleCanCreateEvents = async (member: SquadronMember) => {
    if (!isAdmin || member.role === 'admin') return;
    const nextVal = !member.can_create_events;
    try {
      setBusyUserId(member.user_id);
      const { data, error } = await supabase
        .from('squadron_members')
        .update({ can_create_events: nextVal })
        .eq('squadron_id', squadron.id)
        .eq('user_id', member.user_id)
        .select();
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error(
          'Permission update was blocked by database policy. Check squadron_members UPDATE policy.'
        );
      }
      setMembers((prev) =>
        prev.map((m) =>
          m.user_id === member.user_id ? { ...m, can_create_events: nextVal } : m
        )
      );
      showAppAlert(
        'Updated',
        `Event creation ${nextVal ? 'granted to' : 'revoked from'} ${member.full_name}.`,
        'success'
      );
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to update event permissions.', 'error');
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

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>Squadron Roster</Text>
          <Text style={styles.subtitle}>
            {safeMembers.length}{' '}
            {safeMembers.length === 1 ? 'Active Member' : 'Active Members'}
          </Text>
        </View>
      </View>

      {safeMembers.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No members found</Text>
          <Text style={styles.emptySubtitle}>
            Share your squadron join code so members can join.
          </Text>
        </View>
      ) : (
        safeMembers.map((member) => {
          const isMe = member.user_id === currentUserId;
          const busy = busyUserId === member.user_id;
          return (
            <View key={member.id || member.user_id} style={styles.memberCard}>
              <View style={styles.memberTopRow}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {member.full_name.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={styles.memberInfo}>
                  <View style={styles.nameRow}>
                    <Text style={styles.memberName}>{member.full_name}</Text>
                    {isMe && (
                      <View style={styles.youTag}>
                        <Text style={styles.youTagText}>You</Text>
                      </View>
                    )}
                  </View>
                  {Boolean(member.email) && (
                    <Text style={styles.memberEmail}>{member.email}</Text>
                  )}
                  <View style={styles.badgesRow}>
                    <View
                      style={[
                        styles.roleBadge,
                        member.role === 'admin'
                          ? styles.adminBadge
                          : styles.standardBadge,
                      ]}
                    >
                      <Text
                        style={[
                          styles.roleBadgeText,
                          member.role === 'admin'
                            ? styles.adminBadgeText
                            : styles.standardBadgeText,
                        ]}
                      >
                        {member.role === 'admin' ? 'Admin' : 'Member'}
                      </Text>
                    </View>
                    {(member.role === 'admin' || member.can_create_events) && (
                      <View style={styles.permBadge}>
                        <Text style={styles.permBadgeText}>Can Create Events</Text>
                      </View>
                    )}
                  </View>
                </View>
              </View>

              {isAdmin && !isMe && (
                <View style={styles.adminActionsRow}>
                  {busy ? (
                    <ActivityIndicator size="small" color="#1D4ED8" />
                  ) : (
                    <>
                      <Pressable
                        onPress={() => handleToggleAdmin(member)}
                        style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
                      >
                        <Text style={styles.actionBtnText}>
                          {member.role === 'admin' ? 'Demote to Member' : 'Make Admin'}
                        </Text>
                      </Pressable>

                      {member.role !== 'admin' && (
                        <Pressable
                          onPress={() => handleToggleCanCreateEvents(member)}
                          style={({ pressed }) => [
                            styles.actionBtn,
                            member.can_create_events && styles.actionBtnActive,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text
                            style={[
                              styles.actionBtnText,
                              member.can_create_events && styles.actionBtnTextActive,
                            ]}
                          >
                            {member.can_create_events
                              ? '✓ Event Creator'
                              : '+ Allow Events'}
                          </Text>
                        </Pressable>
                      )}

                      <Pressable
                        onPress={() => setConfirmRemoveMember(member)}
                        style={({ pressed }) => [styles.removeBtn, pressed && styles.pressed]}
                      >
                        <Text style={styles.removeBtnText}>Remove</Text>
                      </Pressable>
                    </>
                  )}
                </View>
              )}
            </View>
          );
        })
      )}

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
              Remove {confirmRemoveMember?.full_name} from {squadron.name}?
            </Text>
            <View style={styles.modalFooter}>
              <Pressable
                onPress={() => setConfirmRemoveMember(null)}
                style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => confirmRemoveMember && handleRemoveMember(confirmRemoveMember)}
                disabled={Boolean(busyUserId)}
                style={({ pressed }) => [styles.confirmRemoveBtn, pressed && styles.pressed]}
              >
                {busyUserId ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.confirmRemoveBtnText}>Remove</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%' },
  headerRow: { marginBottom: 14 },
  title: { fontSize: 18, fontWeight: '700', color: '#1E293B' },
  subtitle: { fontSize: 13, color: '#64748B', marginTop: 2 },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 32,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#334155', marginBottom: 4 },
  emptySubtitle: { fontSize: 13, color: '#64748B', textAlign: 'center' },
  memberCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 15,
    marginBottom: 10,
  },
  memberTopRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#1D4ED8', fontSize: 16, fontWeight: '800' },
  memberInfo: { flex: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  memberName: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  youTag: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  youTagText: { fontSize: 10, fontWeight: '700', color: '#334155' },
  memberEmail: { fontSize: 12, color: '#64748B', marginTop: 1 },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  roleBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 5 },
  adminBadge: { backgroundColor: '#FEF3C7' },
  standardBadge: { backgroundColor: '#F1F5F9' },
  roleBadgeText: { fontSize: 11, fontWeight: '700' },
  adminBadgeText: { color: '#92400E' },
  standardBadgeText: { color: '#475569' },
  permBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 5,
  },
  permBadgeText: { color: '#15803D', fontSize: 11, fontWeight: '700' },
  adminActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  actionBtn: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  actionBtnActive: { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' },
  actionBtnText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  actionBtnTextActive: { color: '#1D4ED8' },
  removeBtn: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  removeBtnText: { fontSize: 12, fontWeight: '600', color: '#DC2626' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  modalTitle: { fontSize: 17, fontWeight: '700', color: '#0F172A', marginBottom: 6 },
  modalSubtitle: { fontSize: 13, color: '#64748B', marginBottom: 16 },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  cancelBtnText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  confirmRemoveBtn: {
    backgroundColor: '#DC2626',
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  confirmRemoveBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  pressed: { opacity: 0.8 },
});
