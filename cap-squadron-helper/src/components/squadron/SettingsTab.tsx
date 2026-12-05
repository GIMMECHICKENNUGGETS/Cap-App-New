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
import { emitCapIdUpdated } from '@/components/CapIdRequiredModalHost';
import {
  formatCapMemberName,
  inferCapAccountType,
  isValidCapId,
  normalizeSquadronMemberTypes,
  sanitizeCapIdInput,
} from '@/lib/capFormat';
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
import { MemberTypeConfig, Squadron, SquadronMember } from '@/types/squadron';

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

  const [memberTypesDraft, setMemberTypesDraft] = useState<MemberTypeConfig[]>(() =>
    normalizeSquadronMemberTypes(squadron.member_types)
  );
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeCanViewRoster, setNewTypeCanViewRoster] = useState(false);
  const [newTypeCanViewChain, setNewTypeCanViewChain] = useState(false);
  const [newTypeCanManagePromotions, setNewTypeCanManagePromotions] = useState(false);
  const [savingMemberTypes, setSavingMemberTypes] = useState(false);

  const [displayName, setDisplayName] = useState(currentMember?.full_name || '');
  const [capIdField, setCapIdField] = useState(currentMember?.cap_id || '');
  const [savingName, setSavingName] = useState(false);

  const [inAppNotifs, setInAppNotifs] = useState(() => getInAppNotificationsEnabled());
  const [leaveModalVisible, setLeaveModalVisible] = useState(false);
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [processingDanger, setProcessingDanger] = useState(false);

  useEffect(() => {
    setName(squadron.name || '');
    setWing(squadron.wing || '');
    setCharterNumber(squadron.charter_number || '');
    setMemberTypesDraft(normalizeSquadronMemberTypes(squadron.member_types));
  }, [squadron]);

  useEffect(() => {
    if (currentMember?.full_name) {
      setDisplayName(currentMember.full_name);
    }
    if (currentMember?.cap_id) {
      setCapIdField(currentMember.cap_id);
    }
  }, [currentMember?.full_name, currentMember?.cap_id]);

  useEffect(() => {
    return subscribeInAppNotificationSetting((enabled) => {
      setInAppNotifs(enabled);
    });
  }, []);

  const persistMemberTypes = async (
    nextTypes: MemberTypeConfig[],
    removedTypeId?: string
  ) => {
    if (!isAdmin) return;
    try {
      setSavingMemberTypes(true);
      const cleaned = nextTypes.map((t) => ({
        id: t.id,
        label: t.label.trim() || t.id,
        canViewRoster: Boolean(t.canViewRoster),
        canViewChain: Boolean(t.canViewChain),
        canManagePromotions: Boolean(t.canManagePromotions),
        isSystem: Boolean(t.isSystem),
      }));

      const { data, error } = await supabase
        .from('squadrons')
        .update({ member_types: cleaned })
        .eq('id', squadron.id)
        .select()
        .single();
      if (error) throw error;

      if (removedTypeId) {
        await supabase
          .from('squadron_members')
          .update({ account_type: 'other' })
          .eq('squadron_id', squadron.id)
          .eq('account_type', removedTypeId);

        setMembers((prev) =>
          prev.map((m) =>
            m.account_type === removedTypeId ? { ...m, account_type: 'other' } : m
          )
        );
      }

      setMemberTypesDraft(cleaned);
      setSquadron({ ...data, member_types: cleaned });
      showAppAlert('Saved', 'Member account types & permissions updated.', 'success');
    } catch (err: any) {
      showAppAlert(
        'Error',
        err?.message || 'Failed to update member account types.',
        'error'
      );
    } finally {
      setSavingMemberTypes(false);
    }
  };

  const handleAddMemberType = async () => {
    const label = newTypeName.trim();
    if (!label) {
      showAppAlert('Missing Name', 'Enter a name for the new account type.', 'error');
      return;
    }

    const baseSlug = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const slug = baseSlug || `type_${Date.now().toString(36)}`;
    if (
      memberTypesDraft.some(
        (t) => t.id === slug || t.label.toLowerCase() === label.toLowerCase()
      )
    ) {
      showAppAlert(
        'Duplicate Type',
        'An account type with this name already exists.',
        'error'
      );
      return;
    }

    const createdType: MemberTypeConfig = {
      id: slug,
      label,
      canViewRoster: newTypeCanViewRoster,
      canViewChain: newTypeCanViewChain,
      canManagePromotions: newTypeCanManagePromotions,
      isSystem: false,
    };

    const nextTypes = [...memberTypesDraft, createdType];
    setNewTypeName('');
    setNewTypeCanViewRoster(false);
    setNewTypeCanViewChain(false);
    setNewTypeCanManagePromotions(false);
    await persistMemberTypes(nextTypes);
  };

  const handleToggleTypePermission = (
    typeId: string,
    field: 'canViewRoster' | 'canViewChain' | 'canManagePromotions'
  ) => {
    setMemberTypesDraft((prev) =>
      prev.map((t) => (t.id === typeId ? { ...t, [field]: !t[field] } : t))
    );
  };

  const handleUpdateTypeLabel = (typeId: string, label: string) => {
    setMemberTypesDraft((prev) =>
      prev.map((t) => (t.id === typeId ? { ...t, label } : t))
    );
  };

  const handleRemoveMemberType = async (typeCfg: MemberTypeConfig) => {
    if (typeCfg.isSystem) return;
    const nextTypes = memberTypesDraft.filter((t) => t.id !== typeCfg.id);
    await persistMemberTypes(nextTypes, typeCfg.id);
  };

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
      setSquadron({
        ...data,
        member_types: normalizeSquadronMemberTypes(data.member_types),
      });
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
    const cleanCapId = sanitizeCapIdInput(capIdField);
    if (!isValidCapId(cleanCapId)) {
      showAppAlert(
        'Invalid CAP ID',
        'Please enter a valid 6-digit Civil Air Patrol ID (CAPID).',
        'error'
      );
      return;
    }

    const formatted = formatCapMemberName(displayName.trim());
    const inferred = inferCapAccountType(currentMember?.email, formatted);
    try {
      setSavingName(true);
      const { error: authErr } = await supabase.auth.updateUser({
        data: { full_name: formatted, cap_id: cleanCapId },
      });
      if (authErr) throw authErr;

      await supabase.rpc('set_my_cap_id', { _cap_id: cleanCapId });

      const shouldAutoPromoteType =
        (!currentMember?.account_type || currentMember.account_type === 'other') &&
        inferred !== 'other';

      await supabase.from('profiles').upsert({
        id: currentUserId,
        full_name: formatted,
        cap_id: cleanCapId,
        ...(shouldAutoPromoteType ? { account_type: inferred } : {}),
      });

      const memberPatch: {
        full_name: string;
        cap_id: string;
        account_type?: string;
      } = {
        full_name: formatted,
        cap_id: cleanCapId,
      };
      if (shouldAutoPromoteType) {
        memberPatch.account_type = inferred;
      }

      await supabase
        .from('squadron_members')
        .update(memberPatch)
        .eq('squadron_id', squadron.id)
        .eq('user_id', currentUserId);

      setDisplayName(formatted);
      setCapIdField(cleanCapId);
      emitCapIdUpdated(currentUserId, cleanCapId);
      setMembers((prev) =>
        prev.map((m) =>
          m.user_id === currentUserId
            ? {
                ...m,
                full_name: formatted,
                cap_id: cleanCapId,
                ...(shouldAutoPromoteType ? { account_type: inferred } : {}),
              }
            : m
        )
      );
      showAppAlert(
        'Saved',
        `Display name and CAPID #${cleanCapId} have been updated.`,
        'success'
      );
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
          <Text style={styles.cardTitle}>Member Account Types &amp; Permissions</Text>
          <Text style={styles.cardSubtitle}>
            Manage the list of member types in this squadron and choose which types can
            view the Roster (People) and Chain of Command. All member types always retain
            event viewing (for events they are in) and attendance request permissions.
          </Text>

          <View style={styles.typesListWrap}>
            {memberTypesDraft.map((typeItem) => (
              <View key={typeItem.id} style={styles.typeConfigCard}>
                <View style={styles.typeConfigHeader}>
                  <View style={styles.typeNameEditWrap}>
                    <TextInput
                      style={styles.typeLabelInput}
                      value={typeItem.label}
                      onChangeText={(txt) => handleUpdateTypeLabel(typeItem.id, txt)}
                      placeholder="Type Name"
                      placeholderTextColor={THEME.textMuted}
                    />
                    {typeItem.isSystem && (
                      <View style={styles.systemTypePill}>
                        <Text style={styles.systemTypePillText}>
                          DEFAULT ({typeItem.id.toUpperCase()})
                        </Text>
                      </View>
                    )}
                  </View>

                  {!typeItem.isSystem && (
                    <AnimatedButton
                      elevated
                      shadowOffset={2}
                      onPress={() => handleRemoveMemberType(typeItem)}
                      disabled={savingMemberTypes}
                      style={styles.removeTypeBtn}
                    >
                      <Text style={styles.removeTypeBtnText}>Remove Type</Text>
                    </AnimatedButton>
                  )}
                </View>

                <Text style={styles.basePermHint}>
                  Included by default: View Invited Events &amp; Attendance Requests
                </Text>

                <View style={styles.permToggleRow}>
                  <AnimatedButton
                    elevated={typeItem.canViewRoster}
                    shadowOffset={2}
                    onPress={() =>
                      handleToggleTypePermission(typeItem.id, 'canViewRoster')
                    }
                    style={[
                      styles.permToggleBtn,
                      typeItem.canViewRoster && styles.permToggleBtnActive,
                    ]}
                  >
                    <View
                      style={[
                        styles.permCheckSquare,
                        typeItem.canViewRoster && styles.permCheckSquareActive,
                      ]}
                    >
                      {typeItem.canViewRoster && (
                        <Text style={styles.permCheckMark}>✓</Text>
                      )}
                    </View>
                    <Text
                      style={[
                        styles.permToggleText,
                        typeItem.canViewRoster && styles.permToggleTextActive,
                      ]}
                    >
                      View Roster
                    </Text>
                  </AnimatedButton>

                  <AnimatedButton
                    elevated={typeItem.canViewChain}
                    shadowOffset={2}
                    onPress={() =>
                      handleToggleTypePermission(typeItem.id, 'canViewChain')
                    }
                    style={[
                      styles.permToggleBtn,
                      typeItem.canViewChain && styles.permToggleBtnActive,
                    ]}
                  >
                    <View
                      style={[
                        styles.permCheckSquare,
                        typeItem.canViewChain && styles.permCheckSquareActive,
                      ]}
                    >
                      {typeItem.canViewChain && (
                        <Text style={styles.permCheckMark}>✓</Text>
                      )}
                    </View>
                    <Text
                      style={[
                        styles.permToggleText,
                        typeItem.canViewChain && styles.permToggleTextActive,
                      ]}
                    >
                      View Chain of Command
                    </Text>
                  </AnimatedButton>

                  <AnimatedButton
                    elevated={Boolean(typeItem.canManagePromotions)}
                    shadowOffset={2}
                    onPress={() =>
                      handleToggleTypePermission(typeItem.id, 'canManagePromotions')
                    }
                    style={[
                      styles.permToggleBtn,
                      typeItem.canManagePromotions && styles.permToggleBtnActive,
                    ]}
                  >
                    <View
                      style={[
                        styles.permCheckSquare,
                        typeItem.canManagePromotions && styles.permCheckSquareActive,
                      ]}
                    >
                      {typeItem.canManagePromotions && (
                        <Text style={styles.permCheckMark}>✓</Text>
                      )}
                    </View>
                    <Text
                      style={[
                        styles.permToggleText,
                        typeItem.canManagePromotions && styles.permToggleTextActive,
                      ]}
                    >
                      Promotion Permission
                    </Text>
                  </AnimatedButton>
                </View>
              </View>
            ))}
          </View>

          <View style={styles.rightActionRow}>
            <AnimatedButton
              elevated
              shadowOffset={3}
              onPress={() => persistMemberTypes(memberTypesDraft)}
              disabled={savingMemberTypes}
              style={styles.primaryBtn}
            >
              {savingMemberTypes ? (
                <ActivityIndicator size="small" color={THEME.textOnDark} />
              ) : (
                <Text style={styles.primaryBtnText}>Save Type Permissions</Text>
              )}
            </AnimatedButton>
          </View>

          <View style={styles.addTypeDivider} />

          <Text style={styles.addTypeHeading}>Add Custom Account Type</Text>
          <Text style={styles.addTypeSub}>
            Create additional squadron roles (e.g., Parent / Sponsor, Guest Instructor,
            AEM) with custom view permissions.
          </Text>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>New Type Name</Text>
            <TextInput
              style={styles.textInput}
              value={newTypeName}
              onChangeText={setNewTypeName}
              placeholder="e.g., Parent / Sponsor"
              placeholderTextColor={THEME.textMuted}
            />
          </View>
          <View style={[styles.permToggleRow, { marginBottom: 12 }]}>
            <AnimatedButton
              elevated={newTypeCanViewRoster}
              shadowOffset={2}
              onPress={() => setNewTypeCanViewRoster((v) => !v)}
              style={[
                styles.permToggleBtn,
                newTypeCanViewRoster && styles.permToggleBtnActive,
              ]}
            >
              <View
                style={[
                  styles.permCheckSquare,
                  newTypeCanViewRoster && styles.permCheckSquareActive,
                ]}
              >
                {newTypeCanViewRoster && <Text style={styles.permCheckMark}>✓</Text>}
              </View>
              <Text
                style={[
                  styles.permToggleText,
                  newTypeCanViewRoster && styles.permToggleTextActive,
                ]}
              >
                View Roster
              </Text>
            </AnimatedButton>

            <AnimatedButton
              elevated={newTypeCanViewChain}
              shadowOffset={2}
              onPress={() => setNewTypeCanViewChain((v) => !v)}
              style={[
                styles.permToggleBtn,
                newTypeCanViewChain && styles.permToggleBtnActive,
              ]}
            >
              <View
                style={[
                  styles.permCheckSquare,
                  newTypeCanViewChain && styles.permCheckSquareActive,
                ]}
              >
                {newTypeCanViewChain && <Text style={styles.permCheckMark}>✓</Text>}
              </View>
              <Text
                style={[
                  styles.permToggleText,
                  newTypeCanViewChain && styles.permToggleTextActive,
                ]}
              >
                View Chain of Command
              </Text>
            </AnimatedButton>

            <AnimatedButton
              elevated={newTypeCanManagePromotions}
              shadowOffset={2}
              onPress={() => setNewTypeCanManagePromotions((v) => !v)}
              style={[
                styles.permToggleBtn,
                newTypeCanManagePromotions && styles.permToggleBtnActive,
              ]}
            >
              <View
                style={[
                  styles.permCheckSquare,
                  newTypeCanManagePromotions && styles.permCheckSquareActive,
                ]}
              >
                {newTypeCanManagePromotions && (
                  <Text style={styles.permCheckMark}>✓</Text>
                )}
              </View>
              <Text
                style={[
                  styles.permToggleText,
                  newTypeCanManagePromotions && styles.permToggleTextActive,
                ]}
              >
                Promotion Permission
              </Text>
            </AnimatedButton>
          </View>
          <View style={styles.rightActionRow}>
            <AnimatedButton
              elevated
              shadowOffset={3}
              onPress={handleAddMemberType}
              disabled={savingMemberTypes}
              style={styles.secondaryBtn}
            >
              <Text style={styles.secondaryBtnText}>+ Add Account Type</Text>
            </AnimatedButton>
          </View>
        </View>
      )}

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
        <Text style={styles.cardTitle}>My Display Name, Rank &amp; CAP ID</Text>
        <Text style={styles.cardSubtitle}>
          Cadets format as &quot;C/2dLt First Last&quot;; senior members format as &quot;2d
          Lt First Last&quot;. Your 6-digit CAP ID is used for Event Dashboard sign-in.
        </Text>
        <View style={styles.twoColRow}>
          <View style={[styles.inputGroup, { flex: 2 }]}>
            <Text style={styles.inputLabel}>Display Name</Text>
            <TextInput
              style={styles.textInput}
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="e.g., C/2dLt Alexander Teterin"
              placeholderTextColor={THEME.textMuted}
            />
          </View>
          <View style={[styles.inputGroup, { flex: 1 }]}>
            <Text style={styles.inputLabel}>6-Digit CAP ID</Text>
            <TextInput
              style={styles.textInput}
              value={capIdField}
              onChangeText={(txt) => setCapIdField(sanitizeCapIdInput(txt))}
              keyboardType="number-pad"
              maxLength={8}
              placeholder="654321"
              placeholderTextColor={THEME.textMuted}
            />
          </View>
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
              <Text style={styles.primaryBtnText}>Save Profile &amp; CAP ID</Text>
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
        <Text style={styles.dangerTitle}>Unit Membership &amp; Danger Zone</Text>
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
    borderRadius: 4,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 16,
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
    borderColor: THEME.ochre,
    borderRadius: 5,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  codeText: {
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 2.5,
    color: THEME.ochreDark,
    fontFamily: Platform.select({
      ios: 'Menlo',
      android: 'monospace',
      default: 'monospace',
    }),
  },
  typesListWrap: {
    gap: 12,
    marginBottom: 14,
  },
  typeConfigCard: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 5,
    padding: 12,
  },
  typeConfigHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
  },
  typeNameEditWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 180,
  },
  typeLabelInput: {
    backgroundColor: THEME.surface,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 14,
    fontWeight: '800',
    color: THEME.ink,
    minWidth: 150,
  },
  systemTypePill: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1,
    borderColor: THEME.ochre,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  systemTypePillText: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.ochreDark,
    letterSpacing: 0.4,
  },
  removeTypeBtn: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 1.5,
    borderColor: THEME.terracotta,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  removeTypeBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.terracottaDark,
  },
  basePermHint: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.textSecondary,
    marginBottom: 10,
  },
  permToggleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  permToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.surface,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  permToggleBtnActive: {
    backgroundColor: THEME.olive,
    borderColor: THEME.ochre,
  },
  permCheckSquare: {
    width: 17,
    height: 17,
    borderRadius: 3,
    borderWidth: 1.5,
    borderColor: THEME.border,
    backgroundColor: THEME.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permCheckSquareActive: {
    backgroundColor: THEME.ochre,
    borderColor: '#08111F',
  },
  permCheckMark: {
    fontSize: 11,
    fontWeight: '900',
    color: '#08111F',
  },
  permToggleText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
  },
  permToggleTextActive: {
    color: THEME.textOnDark,
  },
  addTypeDivider: {
    height: 1.5,
    backgroundColor: THEME.borderMuted,
    marginVertical: 16,
  },
  addTypeHeading: {
    fontSize: 15,
    fontWeight: '900',
    color: THEME.ink,
    marginBottom: 3,
  },
  addTypeSub: {
    fontSize: 12,
    color: THEME.textSecondary,
    marginBottom: 12,
  },
  inputGroup: { marginBottom: 12 },
  twoColRow: { flexDirection: 'row', gap: 10 },
  inputLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ochreDark,
    textTransform: 'uppercase',
    marginBottom: 5,
  },
  textInput: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 5,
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
    borderRadius: 5,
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
    borderRadius: 5,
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
  dangerCard: {
    backgroundColor: '#1B111C',
    borderColor: THEME.terracotta,
  },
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
    borderColor: THEME.terracotta,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 5,
  },
  leaveBtnText: { color: THEME.terracottaDark, fontSize: 13, fontWeight: '800' },
  deleteSquadronBtn: {
    backgroundColor: THEME.terracotta,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 5,
  },
  deleteSquadronBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(4, 10, 20, 0.78)',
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
    borderWidth: 2,
    borderColor: THEME.border,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 4, height: 4 },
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
    borderRadius: 5,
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
    borderRadius: 5,
  },
  confirmDangerBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
});
