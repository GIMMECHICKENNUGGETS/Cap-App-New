import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { AnimatedButton } from '@/components/AnimatedButton';
import {
  CrossPlatformDateInput,
  CrossPlatformTimeInput,
} from '@/components/CrossPlatformDateTimeInput';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { THEME } from '@/lib/theme';
import { AttendanceEvent, EventResponse, SquadronMember } from '@/types/squadron';

interface AttendanceTabProps {
  squadronId: string;
  members?: SquadronMember[];
  currentUserId: string;
  isAdmin: boolean;
  isDevUser?: boolean;
}

const RSVP_OPTIONS: Array<{
  value: EventResponse['status'];
  label: string;
  bg: string;
  activeBg: string;
  text: string;
  activeText: string;
}> = [
  {
    value: 'yes',
    label: 'Yes',
    bg: THEME.mossLight,
    activeBg: THEME.moss,
    text: THEME.moss,
    activeText: '#08111F',
  },
  {
    value: 'no',
    label: 'No',
    bg: THEME.terracottaLight,
    activeBg: THEME.terracotta,
    text: THEME.terracottaDark,
    activeText: '#FFFFFF',
  },
  {
    value: 'maybe',
    label: 'Maybe',
    bg: THEME.ochreLight,
    activeBg: THEME.ochre,
    text: THEME.ochreDark,
    activeText: '#08111F',
  },
];

const formatYmd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;

const formatDisplayDate = (ymd: string) => {
  const parts = ymd.split('-');
  if (parts.length === 3) {
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
  }
  return ymd;
};

export default function AttendanceTab({
  squadronId,
  members = [],
  currentUserId,
  isAdmin,
  isDevUser = false,
}: AttendanceTabProps) {
  const { width, height } = useWindowDimensions();
  const isNarrow = width < 480;
  const safeMembers = Array.isArray(members) ? members : [];

  const [events, setEvents] = useState<AttendanceEvent[]>([]);
  const [responses, setResponses] = useState<EventResponse[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalVisible, setModalVisible] = useState(false);
  const [eventName, setEventName] = useState('');
  const [eventDate, setEventDate] = useState(formatYmd(new Date()));
  const [startTime, setStartTime] = useState('18:30');
  const [endTime, setEndTime] = useState('20:30');
  const [selectedInvitees, setSelectedInvitees] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);

  const [updatingKey, setUpdatingKey] = useState<string | null>(null);
  const [deletingEventId, setDeletingEventId] = useState<string | null>(null);
  const [confirmDeleteEvent, setConfirmDeleteEvent] = useState<AttendanceEvent | null>(null);

  const currentMember = safeMembers.find((m) => m.user_id === currentUserId);
  const canCreateEvents = isAdmin || Boolean(currentMember?.can_create_events);

  const fetchAttendanceData = useCallback(async () => {
    try {
      setLoading(true);
      const { data: evData, error: evErr } = await supabase
        .from('squadron_events')
        .select('*')
        .eq('squadron_id', squadronId)
        .order('created_at', { ascending: false });
      if (evErr) throw evErr;

      const loadedEvents = Array.isArray(evData) ? evData : [];
      if (loadedEvents.length === 0) {
        setEvents([]);
        setResponses([]);
        return;
      }

      const eventIds = loadedEvents.map((e) => e.id);
      const { data: respData, error: respErr } = await supabase
        .from('squadron_event_responses')
        .select('*')
        .in('event_id', eventIds);
      if (respErr) throw respErr;

      const loadedResponses = Array.isArray(respData) ? respData : [];
      const visibleEvents = loadedEvents.filter(
        (ev) =>
          isDevUser ||
          loadedResponses.some(
            (r) => r.event_id === ev.id && r.user_id === currentUserId
          )
      );

      setEvents(visibleEvents);
      setResponses(loadedResponses);
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to load attendance records.', 'error');
    } finally {
      setLoading(false);
    }
  }, [squadronId, currentUserId, isDevUser]);

  useEffect(() => {
    fetchAttendanceData();
  }, [fetchAttendanceData]);

  const toggleSelectAll = () => {
    if (selectedInvitees.size === safeMembers.length) {
      setSelectedInvitees(currentUserId ? new Set([currentUserId]) : new Set());
    } else {
      const next = new Set(safeMembers.map((m) => m.user_id));
      if (currentUserId) next.add(currentUserId);
      setSelectedInvitees(next);
    }
  };

  const handleCreateEvent = async () => {
    if (!eventName.trim() || !eventDate.trim() || !startTime.trim()) {
      showAppAlert(
        'Missing Fields',
        'Please fill out event name, date, and start time.',
        'error'
      );
      return;
    }

    const inviteeSet = new Set(selectedInvitees);
    if (currentUserId) inviteeSet.add(currentUserId);
    if (inviteeSet.size === 0) {
      showAppAlert(
        'No Invitees Selected',
        'Please select at least one squadron member to invite.',
        'error'
      );
      return;
    }

    const combinedTime = endTime.trim()
      ? `${startTime.trim()} - ${endTime.trim()}`
      : startTime.trim();

    try {
      setCreating(true);
      const { data: created, error: createErr } = await supabase
        .from('squadron_events')
        .insert({
          squadron_id: squadronId,
          created_by: currentUserId,
          name: eventName.trim(),
          event_date: formatDisplayDate(eventDate.trim()),
          event_time: combinedTime,
        })
        .select()
        .single();
      if (createErr) throw createErr;

      const respRows = Array.from(inviteeSet).map((uid) => ({
        event_id: created.id,
        user_id: uid,
        status: 'na',
      }));
      const { data: insertedResps, error: respErr } = await supabase
        .from('squadron_event_responses')
        .insert(respRows)
        .select();
      if (respErr) throw respErr;

      setEvents((prev) => [created, ...prev]);
      setResponses((prev) => [...prev, ...(insertedResps || [])]);
      setModalVisible(false);
      showAppAlert('Attendance Request Sent', `Created "${created.name}".`, 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to create event.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleSetResponse = async (
    eventId: string,
    userId: string,
    status: EventResponse['status']
  ) => {
    const key = `${eventId}:${userId}`;
    try {
      setUpdatingKey(key);
      const existing = responses.find(
        (r) => r.event_id === eventId && r.user_id === userId
      );

      if (existing) {
        const { error } = await supabase
          .from('squadron_event_responses')
          .update({ status })
          .eq('event_id', eventId)
          .eq('user_id', userId);
        if (error) throw error;
        setResponses((prev) =>
          prev.map((r) =>
            r.event_id === eventId && r.user_id === userId ? { ...r, status } : r
          )
        );
      } else {
        const { data: inserted, error } = await supabase
          .from('squadron_event_responses')
          .insert({ event_id: eventId, user_id: userId, status })
          .select()
          .single();
        if (error) throw error;
        if (inserted) {
          setResponses((prev) => [...prev, inserted]);
        }
      }
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Could not update attendance.', 'error');
    } finally {
      setUpdatingKey(null);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    try {
      setDeletingEventId(eventId);
      const { error } = await supabase
        .from('squadron_events')
        .delete()
        .eq('id', eventId);
      if (error) throw error;
      setEvents((prev) => prev.filter((e) => e.id !== eventId));
      setResponses((prev) => prev.filter((r) => r.event_id !== eventId));
      setConfirmDeleteEvent(null);
      showAppAlert('Deleted', 'Attendance sheet removed.', 'success');
    } catch (err: any) {
      showAppAlert(
        'Error',
        err?.message || 'Failed to delete attendance sheet.',
        'error'
      );
    } finally {
      setDeletingEventId(null);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Event Attendance</Text>
          <Text style={styles.subtitle}>
            {isDevUser
              ? 'All attendance sheets in this squadron (Dev Access).'
              : 'RSVP and review attendance for events you are part of.'}
          </Text>
        </View>
        {canCreateEvents && (
          <AnimatedButton
            elevated
            shadowOffset={3}
            style={styles.createBtn}
            onPress={() => {
              setEventName('');
              setEventDate(formatYmd(new Date()));
              setStartTime('18:30');
              setEndTime('20:30');
              const allIds = new Set(safeMembers.map((m) => m.user_id));
              if (currentUserId) allIds.add(currentUserId);
              setSelectedInvitees(allIds);
              setModalVisible(true);
            }}
          >
            <Text style={styles.createBtnText}>+ Quick RSVP Sheet</Text>
          </AnimatedButton>
        )}
      </View>

      {loading ? (
        <View style={styles.centeredBox}>
          <ActivityIndicator size="large" color={THEME.olive} />
        </View>
      ) : events.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No Attendance Requests Yet</Text>
          <Text style={styles.emptySubtitle}>
            {canCreateEvents
              ? 'Request attendance from the Events tab or create a quick RSVP sheet above.'
              : 'When attendance is requested for an event you are invited to, it will appear here.'}
          </Text>
        </View>
      ) : (
        events.map((ev) => {
          const evResponses = responses.filter((r) => r.event_id === ev.id);
          const myResponse = evResponses.find((r) => r.user_id === currentUserId);
          const myStatus = myResponse?.status || 'na';
          const canDelete = isAdmin || ev.created_by === currentUserId;
          const yesCount = evResponses.filter((r) => r.status === 'yes').length;
          const noCount = evResponses.filter((r) => r.status === 'no').length;
          const maybeCount = evResponses.filter((r) => r.status === 'maybe').length;
          const naCount = evResponses.filter((r) => r.status === 'na').length;
          const showMyRsvpStrip = Boolean(myResponse) || isDevUser;

          return (
            <View key={ev.id} style={[styles.eventCard, isNarrow && { padding: 14 }]}>
              <View style={styles.eventHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.eventName}>{ev.name}</Text>
                  <Text style={styles.eventDateTime}>
                    {ev.event_date} • {ev.event_time}
                  </Text>
                </View>
                <View style={styles.headerActionGroup}>
                  <AnimatedButton
                    elevated
                    shadowOffset={2}
                    onPress={async () => {
                      const csvRows = [
                        'Full Name / Rank,Email,RSVP Status',
                        ...evResponses.map((r) => {
                          const m = safeMembers.find((sm) => sm.user_id === r.user_id);
                          const fullName = (m?.full_name || 'Squadron Member').replace(/"/g, '""');
                          const email = (m?.email || '').replace(/"/g, '""');
                          const statusLabel = r.status === 'na' ? 'Awaiting' : r.status.toUpperCase();
                          return `"${fullName}","${email}","${statusLabel}"`;
                        }),
                      ];
                      await Clipboard.setStringAsync(csvRows.join('\n'));
                      showAppAlert(
                        'CAPF 60-80 Sign-In Roster Copied',
                        'CSV attendance roster copied to clipboard for eServices / spreadsheet paste.',
                        'success'
                      );
                    }}
                    style={styles.copyRosterBtn}
                  >
                    <Text style={styles.copyRosterBtnText}>Copy CSV</Text>
                  </AnimatedButton>
                  {canDelete && (
                    <AnimatedButton
                      elevated
                      shadowOffset={2}
                      onPress={() => setConfirmDeleteEvent(ev)}
                      disabled={deletingEventId === ev.id}
                      style={styles.deleteBtn}
                    >
                      {deletingEventId === ev.id ? (
                        <ActivityIndicator size="small" color={THEME.terracottaDark} />
                      ) : (
                        <Text style={styles.deleteBtnText}>Delete</Text>
                      )}
                    </AnimatedButton>
                  )}
                </View>
              </View>

              <View style={styles.summaryStrip}>
                <View style={[styles.summaryBadge, { backgroundColor: THEME.mossLight }]}>
                  <Text style={[styles.summaryBadgeText, { color: THEME.oliveDark }]}>
                    Yes: {yesCount}
                  </Text>
                </View>
                <View
                  style={[styles.summaryBadge, { backgroundColor: THEME.terracottaLight }]}
                >
                  <Text style={[styles.summaryBadgeText, { color: THEME.terracottaDark }]}>
                    No: {noCount}
                  </Text>
                </View>
                <View style={[styles.summaryBadge, { backgroundColor: THEME.ochreLight }]}>
                  <Text style={[styles.summaryBadgeText, { color: THEME.ochreDark }]}>
                    Maybe: {maybeCount}
                  </Text>
                </View>
                <View
                  style={[styles.summaryBadge, { backgroundColor: THEME.surfaceMuted }]}
                >
                  <Text style={[styles.summaryBadgeText, { color: THEME.textSecondary }]}>
                    Awaiting: {naCount}
                  </Text>
                </View>
              </View>

              {showMyRsvpStrip && (
                <View style={styles.myRsvpSection}>
                  <Text style={styles.myRsvpLabel}>Your RSVP:</Text>
                  <View style={styles.rsvpButtonsRow}>
                    {RSVP_OPTIONS.map((opt) => {
                      const active = myStatus === opt.value;
                      const busy = updatingKey === `${ev.id}:${currentUserId}`;
                      return (
                        <AnimatedButton
                          key={opt.value}
                          elevated
                          shadowOffset={2}
                          disabled={busy}
                          onPress={() =>
                            handleSetResponse(ev.id, currentUserId, opt.value)
                          }
                          style={[
                            styles.rsvpChoiceBtn,
                            { backgroundColor: active ? opt.activeBg : opt.bg },
                          ]}
                        >
                          <Text
                            style={[
                              styles.rsvpChoiceText,
                              { color: active ? opt.activeText : opt.text },
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </AnimatedButton>
                      );
                    })}
                  </View>
                </View>
              )}

              <View style={styles.inviteesContainer}>
                <Text style={styles.inviteesHeading}>
                  Invited Personnel ({evResponses.length})
                </Text>
                {evResponses.map((resp) => {
                  const member = safeMembers.find((m) => m.user_id === resp.user_id);
                  const displayName = member ? member.full_name : 'Squadron Member';
                  return (
                    <View
                      key={`${resp.event_id}-${resp.user_id}`}
                      style={styles.inviteeRow}
                    >
                      <Text style={styles.inviteeName} numberOfLines={2}>
                        {displayName}
                      </Text>
                      <View
                        style={[
                          styles.statusPill,
                          resp.status === 'yes' && styles.pillYes,
                          resp.status === 'no' && styles.pillNo,
                          resp.status === 'maybe' && styles.pillMaybe,
                          resp.status === 'na' && styles.pillNa,
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusPillText,
                            resp.status === 'yes' && styles.pillYesText,
                            resp.status === 'no' && styles.pillNoText,
                            resp.status === 'maybe' && styles.pillMaybeText,
                            resp.status === 'na' && styles.pillNaText,
                          ]}
                        >
                          {resp.status === 'na' ? 'Awaiting' : resp.status.toUpperCase()}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          );
        })
      )}

      <Modal
        animationType="fade"
        transparent
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View
            style={[
              styles.modalCard,
              { maxHeight: Math.max(400, 0.86 * height), padding: isNarrow ? 16 : 22 },
            ]}
          >
            <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled>
              <Text style={styles.modalTitle}>Create Quick RSVP Sheet</Text>
              <Text style={styles.modalSubtitle}>
                Choose event details and who should receive this attendance sheet.
              </Text>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Event Name</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g., Weekly Squadron Meeting, SAREX..."
                  placeholderTextColor={THEME.textMuted}
                  value={eventName}
                  onChangeText={setEventName}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Date</Text>
                <CrossPlatformDateInput value={eventDate} onChange={setEventDate} />
              </View>

              <View style={[styles.twoColRow, styles.inputGroup]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Start Time</Text>
                  <CrossPlatformTimeInput
                    value={startTime}
                    onChange={setStartTime}
                    placeholder="18:30"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>End Time</Text>
                  <CrossPlatformTimeInput
                    value={endTime}
                    onChange={setEndTime}
                    placeholder="20:30"
                  />
                </View>
              </View>

              <View style={styles.inviteHeaderRow}>
                <Text style={styles.inputLabel}>
                  Invited Members ({selectedInvitees.size}/{safeMembers.length})
                </Text>
                <AnimatedButton onPress={toggleSelectAll} style={styles.selectAllBtn}>
                  <Text style={styles.selectAllText}>
                    {selectedInvitees.size === safeMembers.length && safeMembers.length > 0
                      ? 'Clear Others'
                      : 'Select All'}
                  </Text>
                </AnimatedButton>
              </View>

              <View style={styles.rosterListBox}>
                {safeMembers.map((member) => {
                  const isLocked = member.user_id === currentUserId;
                  const isSelected = isLocked || selectedInvitees.has(member.user_id);
                  return (
                    <AnimatedButton
                      key={member.id || member.user_id}
                      disabled={isLocked}
                      onPress={() => {
                        if (isLocked) return;
                        setSelectedInvitees((prev) => {
                          const next = new Set(prev);
                          if (next.has(member.user_id)) {
                            next.delete(member.user_id);
                          } else {
                            next.add(member.user_id);
                          }
                          if (currentUserId) next.add(currentUserId);
                          return next;
                        });
                      }}
                      style={[
                        styles.inviteOptionRow,
                        isSelected && !isLocked && styles.inviteOptionRowActive,
                        isLocked && styles.inviteOptionRowLocked,
                      ]}
                    >
                      <View
                        style={[
                          styles.checkbox,
                          isSelected && styles.checkboxChecked,
                          isLocked && styles.checkboxLocked,
                        ]}
                      >
                        {isSelected && <Text style={styles.checkboxMark}>✓</Text>}
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.inviteNameRow}>
                          <Text
                            style={[
                              styles.inviteMemberName,
                              isLocked && styles.inviteMemberNameLocked,
                            ]}
                          >
                            {member.full_name}
                          </Text>
                          {isLocked && (
                            <View style={styles.creatorLockPill}>
                              <Text style={styles.creatorLockPillText}>
                                You (Required)
                              </Text>
                            </View>
                          )}
                        </View>
                        {Boolean(member.email) && (
                          <Text style={styles.inviteMemberEmail} numberOfLines={1}>
                            {member.email}
                          </Text>
                        )}
                      </View>
                    </AnimatedButton>
                  );
                })}
              </View>

              <View style={styles.modalFooter}>
                <AnimatedButton
                  elevated
                  shadowOffset={2}
                  style={styles.cancelBtn}
                  onPress={() => setModalVisible(false)}
                  disabled={creating}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </AnimatedButton>
                <AnimatedButton
                  elevated
                  shadowOffset={3}
                  style={styles.submitBtn}
                  onPress={handleCreateEvent}
                  disabled={creating}
                >
                  {creating ? (
                    <ActivityIndicator size="small" color={THEME.textOnDark} />
                  ) : (
                    <Text style={styles.submitBtnText}>Create Sheet</Text>
                  )}
                </AnimatedButton>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        animationType="fade"
        transparent
        visible={Boolean(confirmDeleteEvent)}
        onRequestClose={() => setConfirmDeleteEvent(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.confirmModalCard}>
            <Text style={styles.modalTitle}>Delete Attendance Sheet</Text>
            <Text style={styles.modalSubtitle}>
              Are you sure you want to delete &quot;{confirmDeleteEvent?.name}&quot;?
            </Text>
            <View style={styles.modalFooter}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => setConfirmDeleteEvent(null)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={3}
                onPress={() =>
                  confirmDeleteEvent && handleDeleteEvent(confirmDeleteEvent.id)
                }
                disabled={Boolean(deletingEventId)}
                style={styles.confirmDeleteBtn}
              >
                {deletingEventId ? (
                  <ActivityIndicator size="small" color={THEME.textOnDark} />
                ) : (
                  <Text style={styles.confirmDeleteBtnText}>Delete</Text>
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
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 16,
  },
  title: { fontSize: 19, fontWeight: '900', color: THEME.ink },
  subtitle: { fontSize: 13, fontWeight: '600', color: THEME.textSecondary, marginTop: 2 },
  createBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: 5,
  },
  createBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
  centeredBox: { paddingVertical: 40, alignItems: 'center' },
  emptyCard: {
    backgroundColor: THEME.surface,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 6,
    padding: 30,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
  emptySubtitle: { fontSize: 13, color: THEME.textSecondary, textAlign: 'center' },
  eventCard: {
    backgroundColor: THEME.surface,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 6,
    padding: 18,
    marginBottom: 16,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  eventHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
  },
  eventName: { fontSize: 17, fontWeight: '900', color: THEME.ink },
  eventDateTime: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.oliveDark,
    marginTop: 3,
  },
  headerActionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  copyRosterBtn: {
    backgroundColor: THEME.slateLight,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 5,
  },
  copyRosterBtnText: { fontSize: 12, fontWeight: '800', color: THEME.slateDark },
  deleteBtn: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 1.5,
    borderColor: THEME.terracotta,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 5,
  },
  deleteBtnText: { fontSize: 12, fontWeight: '800', color: THEME.terracottaDark },
  summaryStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  summaryBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: THEME.border,
  },
  summaryBadgeText: { fontSize: 12, fontWeight: '800' },
  myRsvpSection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
    backgroundColor: THEME.bgSubtle,
    padding: 12,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: THEME.border,
    marginBottom: 14,
  },
  myRsvpLabel: { fontSize: 13, fontWeight: '800', color: THEME.ink },
  rsvpButtonsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rsvpChoiceBtn: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: THEME.border,
  },
  rsvpChoiceText: { fontSize: 12, fontWeight: '900' },
  inviteesContainer: {
    borderTopWidth: 1.5,
    borderTopColor: THEME.borderMuted,
    paddingTop: 12,
  },
  inviteesHeading: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ochreDark,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  inviteeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
  },
  inviteeName: { fontSize: 14, color: THEME.ink, fontWeight: '700', flex: 1 },
  statusPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: THEME.border,
    flexShrink: 0,
  },
  pillYes: { backgroundColor: THEME.mossLight, borderColor: THEME.moss },
  pillYesText: { color: THEME.moss },
  pillNo: { backgroundColor: THEME.terracottaLight, borderColor: THEME.terracotta },
  pillNoText: { color: THEME.terracottaDark },
  pillMaybe: { backgroundColor: THEME.ochreLight, borderColor: THEME.ochre },
  pillMaybeText: { color: THEME.ochreDark },
  pillNa: { backgroundColor: THEME.surfaceMuted },
  pillNaText: { color: THEME.textSecondary },
  statusPillText: { fontSize: 11, fontWeight: '800' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(4, 10, 20, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  modalCard: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: THEME.surface,
    borderRadius: 6,
    padding: 20,
    borderWidth: 2,
    borderColor: THEME.border,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  confirmModalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: THEME.surface,
    borderRadius: 6,
    padding: 20,
    borderWidth: 2,
    borderColor: THEME.border,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
  modalSubtitle: { fontSize: 13, color: THEME.textSecondary, marginBottom: 16 },
  inputGroup: { marginBottom: 12 },
  twoColRow: { flexDirection: 'row', gap: 10 },
  inputLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ochreDark,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  textInput: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '600',
    color: THEME.ink,
  },
  inviteHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 6,
  },
  selectAllBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 4,
  },
  selectAllText: { fontSize: 11, fontWeight: '800', color: THEME.oliveDark },
  rosterListBox: {
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 5,
    marginBottom: 16,
    backgroundColor: THEME.bgSubtle,
    overflow: 'hidden',
  },
  inviteOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.borderMuted,
  },
  inviteOptionRowActive: { backgroundColor: THEME.oliveLight },
  inviteOptionRowLocked: { backgroundColor: THEME.surfaceMuted },
  checkbox: {
    width: 19,
    height: 19,
    borderRadius: 3,
    borderWidth: 1.5,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxChecked: { backgroundColor: THEME.olive, borderColor: THEME.ochre },
  checkboxLocked: { backgroundColor: THEME.slate, borderColor: THEME.border },
  checkboxMark: { color: THEME.textOnDark, fontSize: 12, fontWeight: '900' },
  inviteNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  inviteMemberName: { fontSize: 14, fontWeight: '800', color: THEME.ink },
  inviteMemberNameLocked: { color: THEME.textSecondary },
  creatorLockPill: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1,
    borderColor: THEME.ochre,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  creatorLockPillText: { fontSize: 10, fontWeight: '800', color: THEME.ochreDark },
  inviteMemberEmail: { fontSize: 11, fontWeight: '600', color: THEME.textMuted },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: {
    backgroundColor: THEME.surfaceMuted,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: THEME.border,
  },
  cancelBtnText: { fontSize: 14, fontWeight: '800', color: THEME.ink },
  submitBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 5,
    alignItems: 'center',
  },
  submitBtnText: { color: THEME.textOnDark, fontSize: 14, fontWeight: '800' },
  confirmDeleteBtn: {
    backgroundColor: THEME.terracotta,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 5,
    alignItems: 'center',
  },
  confirmDeleteBtnText: { color: THEME.textOnDark, fontSize: 14, fontWeight: '800' },
});
