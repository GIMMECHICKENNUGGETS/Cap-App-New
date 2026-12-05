import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AnimatedButton } from '@/components/AnimatedButton';
import { normalizeSquadronMemberTypes } from '@/lib/capFormat';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { THEME } from '@/lib/theme';
import { MemberTypeConfig, Squadron, SquadronMember } from '@/types/squadron';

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
  const [typeModalMember, setTypeModalMember] = useState<SquadronMember | null>(null);
  const [rosterSearch, setRosterSearch] = useState('');

  const memberTypes = useMemo(
    () => normalizeSquadronMemberTypes(squadron?.member_types),
    [squadron?.member_types]
  );

  const getTypeInfo = (typeId?: string): MemberTypeConfig => {
    const id = typeId || 'other';
    return (
      memberTypes.find((t) => t.id === id) ||
      memberTypes.find((t) => t.id === 'other') ||
      memberTypes[0]
    );
  };

  const getTypeBadgeColors = (typeId: string) => {
    if (typeId === 'cadet') {
      return { bg: THEME.oliveLight, text: THEME.oliveDark };
    }
    if (typeId === 'senior') {
      return { bg: THEME.slateLight, text: THEME.slateDark };
    }
    if (typeId === 'other') {
      return { bg: THEME.ochreLight, text: THEME.ochreDark };
    }
    return { bg: THEME.mossLight, text: THEME.oliveDark };
  };

  const filteredSafeMembers = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return safeMembers;
    return safeMembers.filter(
      (m) =>
        m.full_name.toLowerCase().includes(q) ||
        (m.email || '').toLowerCase().includes(q) ||
        (m.cap_id || '').toLowerCase().includes(q)
    );
  }, [safeMembers, rosterSearch]);

  const admins = filteredSafeMembers.filter((m) => m.role === 'admin');
  const nonAdmins = filteredSafeMembers.filter((m) => m.role !== 'admin');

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
      showAppAlert(
        'Role Updated',
        `${member.full_name} is now ${nextRole === 'admin' ? 'an Admin' : 'a Member'}.`,
        'success'
      );
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Could not update member role.', 'error');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleTogglePromotionPermission = async (member: SquadronMember) => {
    const nextVal = !member.can_manage_promotions;
    try {
      setBusyUserId(member.user_id);
      const { error } = await supabase
        .from('squadron_members')
        .update({ can_manage_promotions: nextVal })
        .eq('squadron_id', squadron.id)
        .eq('user_id', member.user_id);
      if (error) throw error;
      setMembers((prev) =>
        prev.map((m) =>
          m.user_id === member.user_id
            ? { ...m, can_manage_promotions: nextVal }
            : m
        )
      );
      showAppAlert(
        nextVal ? 'Promotion Permission Granted' : 'Promotion Permission Removed',
        nextVal
          ? `${member.full_name} can now view and manage this week's promotion requests.`
          : `Removed individual Promotion Permission for ${member.full_name}.`,
        'success'
      );
    } catch (err: any) {
      showAppAlert(
        'Error',
        err?.message || 'Could not update Promotion Permission.',
        'error'
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const handleChangeAccountType = async (
    member: SquadronMember,
    nextTypeId: string
  ) => {
    try {
      setBusyUserId(member.user_id);
      const { error } = await supabase
        .from('squadron_members')
        .update({ account_type: nextTypeId })
        .eq('squadron_id', squadron.id)
        .eq('user_id', member.user_id);
      if (error) throw error;

      setMembers((prev) =>
        prev.map((m) =>
          m.user_id === member.user_id ? { ...m, account_type: nextTypeId } : m
        )
      );
      const nextLabel = getTypeInfo(nextTypeId).label;
      setTypeModalMember(null);
      showAppAlert(
        'Member Type Updated',
        `${member.full_name} set to "${nextLabel}".`,
        'success'
      );
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Could not update member type.', 'error');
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
    const typeInfo = getTypeInfo(member.account_type);
    const badgePalette = getTypeBadgeColors(typeInfo.id);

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
            <View style={[styles.typeBadge, { backgroundColor: badgePalette.bg }]}>
              <Text style={[styles.typeBadgeText, { color: badgePalette.text }]}>
                {typeInfo.label}
              </Text>
            </View>
            {Boolean(member.cap_id) && (
              <View style={styles.capIdBadge}>
                <Text style={styles.capIdBadgeText}>CAPID #{member.cap_id}</Text>
              </View>
            )}
            {(member.role === 'admin' ||
              member.can_manage_promotions ||
              Boolean(typeInfo.canManagePromotions)) && (
              <View style={styles.promoPermBadge}>
                <Text style={styles.promoPermBadgeText}>PROMOTIONS</Text>
              </View>
            )}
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
        {isAdmin && (
          <View style={styles.adminActions}>
            {isBusy ? (
              <ActivityIndicator size="small" color={THEME.olive} />
            ) : (
              <>
                <AnimatedButton
                  elevated
                  shadowOffset={2}
                  style={styles.typeBtn}
                  onPress={() => setTypeModalMember(member)}
                >
                  <Text style={styles.typeBtnText}>Type: {typeInfo.label} ▾</Text>
                </AnimatedButton>
                {member.role !== 'admin' && (
                  <AnimatedButton
                    elevated
                    shadowOffset={2}
                    style={[
                      styles.promoBtn,
                      member.can_manage_promotions && styles.promoBtnActive,
                    ]}
                    onPress={() => handleTogglePromotionPermission(member)}
                  >
                    <Text
                      style={[
                        styles.promoBtnText,
                        member.can_manage_promotions && styles.promoBtnTextActive,
                      ]}
                    >
                      {member.can_manage_promotions
                        ? '✓ Promotion Perm'
                        : '+ Promotion Perm'}
                    </Text>
                  </AnimatedButton>
                )}
                {!isSelf && (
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
              </>
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.rosterToolbar}>
        <View>
          <Text style={styles.toolbarTitle}>Unit Personnel ({safeMembers.length})</Text>
          <Text style={styles.toolbarSubtitle}>
            Search squadron command, cadets, and senior members.
          </Text>
        </View>
        <View style={styles.rosterSearchWrap}>
          <TextInput
            style={styles.rosterSearchInput}
            value={rosterSearch}
            onChangeText={setRosterSearch}
            placeholder="Search by name, rank, or email..."
            placeholderTextColor={THEME.textMuted}
          />
          {Boolean(rosterSearch) && (
            <AnimatedButton
              onPress={() => setRosterSearch('')}
              style={styles.clearSearchBtn}
            >
              <Text style={styles.clearSearchText}>✕</Text>
            </AnimatedButton>
          )}
        </View>
      </View>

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

      {memberTypes.map((typeCfg) => {
        const groupMembers = nonAdmins.filter(
          (m) => getTypeInfo(m.account_type).id === typeCfg.id
        );
        if (groupMembers.length === 0 && nonAdmins.length > 0) {
          return null;
        }
        return (
          <View key={typeCfg.id} style={styles.sectionCard}>
            <View style={styles.sectionHeader}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.sectionTitle}>{typeCfg.label}</Text>
                <Text style={styles.sectionPermSub}>
                  Permissions: Events &amp; Attendance Requests
                  {typeCfg.canViewRoster ? ' • View Roster' : ''}
                  {typeCfg.canViewChain ? ' • View Chain of Command' : ''}
                  {typeCfg.canManagePromotions ? ' • Promotion Permission' : ''}
                </Text>
              </View>
              <View style={styles.countBadge}>
                <Text style={styles.countText}>{groupMembers.length}</Text>
              </View>
            </View>
            {groupMembers.length === 0 ? (
              <Text style={styles.emptySectionText}>
                No {typeCfg.label.toLowerCase()} accounts in this unit yet.
              </Text>
            ) : (
              groupMembers.map(renderMemberRow)
            )}
          </View>
        );
      })}

      {/* Change Member Account Type Modal */}
      <Modal
        animationType="fade"
        transparent
        visible={Boolean(typeModalMember)}
        onRequestClose={() => setTypeModalMember(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Change Member Type</Text>
            <Text style={styles.modalSubtitle}>
              Select an account type for {typeModalMember?.full_name}. Manage available
              types and their permissions in the Settings tab.
            </Text>

            <View style={styles.typeOptionsList}>
              {memberTypes.map((t) => {
                const selected =
                  getTypeInfo(typeModalMember?.account_type).id === t.id;
                return (
                  <AnimatedButton
                    key={t.id}
                    elevated={selected}
                    shadowOffset={2}
                    disabled={Boolean(busyUserId)}
                    onPress={() =>
                      typeModalMember && handleChangeAccountType(typeModalMember, t.id)
                    }
                    style={[
                      styles.typeOptionBtn,
                      selected && styles.typeOptionBtnActive,
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.typeOptionTitle,
                          selected && styles.typeOptionTitleActive,
                        ]}
                      >
                        {t.label}
                      </Text>
                      <Text
                        style={[
                          styles.typeOptionDesc,
                          selected && styles.typeOptionDescActive,
                        ]}
                      >
                        Events &amp; Attendance Requests
                        {t.canViewRoster ? ' • View Roster' : ''}
                        {t.canViewChain ? ' • View Chain' : ''}
                      </Text>
                    </View>
                    {selected && <Text style={styles.typeOptionCheck}>✓</Text>}
                  </AnimatedButton>
                );
              })}
            </View>

            <View style={styles.modalFooter}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => setTypeModalMember(null)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Close</Text>
              </AnimatedButton>
            </View>
          </View>
        </View>
      </Modal>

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
  rosterToolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 14,
  },
  toolbarTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: THEME.ink,
  },
  toolbarSubtitle: {
    fontSize: 13,
    fontWeight: '400',
    color: THEME.textSecondary,
    marginTop: 2,
  },
  rosterSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 4,
    minWidth: 250,
    paddingRight: 6,
  },
  rosterSearchInput: {
    flex: 1,
    paddingHorizontal: 11,
    paddingVertical: 8,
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
  sectionCard: {
    backgroundColor: THEME.surface,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 16,
    marginBottom: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    marginBottom: 8,
    borderBottomWidth: 1.5,
    borderBottomColor: THEME.borderMuted,
  },
  sectionTitle: { fontSize: 18, fontWeight: '900', color: THEME.ink },
  sectionPermSub: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.ochreDark,
    marginTop: 2,
  },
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
    borderBottomWidth: 1,
    borderBottomColor: THEME.borderMuted,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 5,
    backgroundColor: THEME.oliveLight,
    borderWidth: 2,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: THEME.oliveDark, fontSize: 16, fontWeight: '900' },
  memberDetails: { flex: 1, minWidth: 160 },
  nameLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  memberName: { fontSize: 15, fontWeight: '800', color: THEME.ink },
  typeBadge: {
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
  },
  typeBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  promoPermBadge: {
    backgroundColor: THEME.mossLight,
    borderWidth: 1.5,
    borderColor: THEME.moss,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  promoPermBadgeText: {
    fontSize: 9,
    fontWeight: '900',
    color: THEME.moss,
    letterSpacing: 0.4,
  },
  capIdBadge: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 3,
  },
  capIdBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.textSecondary,
    letterSpacing: 0.5,
  },
  youTag: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1.5,
    borderColor: THEME.ochre,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  youTagText: { fontSize: 10, fontWeight: '900', color: THEME.ochreDark },
  memberEmail: { fontSize: 12, fontWeight: '600', color: THEME.textMuted, marginTop: 2 },
  adminActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  typeBtn: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1.5,
    borderColor: THEME.ochre,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 5,
  },
  typeBtnText: { fontSize: 12, fontWeight: '800', color: THEME.ochreDark },
  promoBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 5,
  },
  promoBtnActive: {
    backgroundColor: THEME.mossLight,
    borderColor: THEME.moss,
  },
  promoBtnText: { fontSize: 12, fontWeight: '800', color: THEME.ink },
  promoBtnTextActive: { color: THEME.moss },
  roleBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 5,
  },
  roleBtnText: { fontSize: 12, fontWeight: '800', color: THEME.ink },
  kickBtn: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 1.5,
    borderColor: THEME.terracotta,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 5,
  },
  kickBtnText: { fontSize: 12, fontWeight: '800', color: THEME.terracottaDark },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(4, 10, 20, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 430,
    backgroundColor: THEME.surface,
    borderRadius: 6,
    padding: 22,
    borderWidth: 2,
    borderColor: THEME.border,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: THEME.ink, marginBottom: 6 },
  modalSubtitle: { fontSize: 13, color: THEME.textSecondary, marginBottom: 16 },
  typeOptionsList: { gap: 8, marginBottom: 18 },
  typeOptionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 12,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: THEME.border,
    backgroundColor: THEME.surfaceMuted,
  },
  typeOptionBtnActive: {
    backgroundColor: THEME.olive,
    borderColor: THEME.ochre,
  },
  typeOptionTitle: { fontSize: 14, fontWeight: '900', color: THEME.ink },
  typeOptionTitleActive: { color: THEME.textOnDark },
  typeOptionDesc: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.textSecondary,
    marginTop: 2,
  },
  typeOptionDescActive: { color: '#E2ECFA' },
  typeOptionCheck: {
    fontSize: 16,
    fontWeight: '900',
    color: THEME.textOnDark,
  },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: {
    backgroundColor: THEME.surfaceMuted,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 5,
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
    borderRadius: 5,
  },
  confirmRemoveBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
});
