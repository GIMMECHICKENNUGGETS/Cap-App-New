import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import {
  AttendanceEvent,
  EventResponse,
  RsvpStatus,
  SquadronMember,
} from '@/types/squadron';

interface AttendanceTabProps {
  squadronId: string;
  members?: SquadronMember[];
  currentUserId: string;
  isAdmin: boolean;
}

const RSVP_STYLE: Record<
  RsvpStatus,
  { label: string; bg: string; text: string; border: string }
> = {
  yes: { label: 'Yes', bg: '#DCFCE7', text: '#15803D', border: '#86EFAC' },
  maybe: { label: 'Maybe', bg: '#FEF3C7', text: '#B45309', border: '#FCD34D' },
  no: { label: 'No', bg: '#FEE2E2', text: '#B91C1C', border: '#FCA5A5' },
  na: { label: 'N/A', bg: '#F1F5F9', text: '#475569', border: '#CBD5E1' },
};

const RSVP_OPTIONS: RsvpStatus[] = ['yes', 'maybe', 'no', 'na'];

export default function AttendanceTab({
  squadronId,
  members = [],
  currentUserId,
  isAdmin,
}: AttendanceTabProps) {
  const safeMembers = Array.isArray(members) ? members : [];
  const [events, setEvents] = useState<AttendanceEvent[]>([]);
  const [responsesByEvent, setResponsesByEvent] = useState<Record<string, EventResponse[]>>({});
  const [loading, setLoading] = useState(true);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);

  const [requestModalVisible, setRequestModalVisible] = useState(false);
  const [eventName, setEventName] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventTime, setEventTime] = useState('');
  const [invitees, setInvitees] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  const [confirmDeleteEvent, setConfirmDeleteEvent] = useState<AttendanceEvent | null>(null);
  const [deleting, setDeleting] = useState(false);

  const currentMember = safeMembers.find((m) => m.user_id === currentUserId);
  const canCreate = isAdmin || Boolean(currentMember?.can_create_events);

  const fetchAttendance = useCallback(async () => {
    if (!currentUserId) return;
    try {
      setLoading(true);
      const { data: evData, error: evErr } = await supabase
        .from('squadron_events')
        .select('*')
        .eq('squadron_id', squadronId)
        .order('created_at', { ascending: false });
      if (evErr) throw evErr;

      const list = Array.isArray(evData) ? evData : [];
      if (list.length === 0) {
        setEvents([]);
        setResponsesByEvent({});
        return;
      }

      const eventIds = list.map((e) => e.id);
      const { data: respData, error: respErr } = await supabase
        .from('squadron_event_responses')
        .select('*')
        .in('event_id', eventIds);
      if (respErr) throw respErr;

      const grouped: Record<string, EventResponse[]> = {};
      const invitedEventIds = new Set<string>();
      (Array.isArray(respData) ? respData : []).forEach((r: EventResponse) => {
        if (!grouped[r.event_id]) grouped[r.event_id] = [];
        grouped[r.event_id].push(r);
        if (r.user_id === currentUserId) invitedEventIds.add(r.event_id);
      });

      const visibleEvents = list.filter(
        (ev) => ev.created_by === currentUserId || invitedEventIds.has(ev.id)
      );
      setEvents(visibleEvents);
      setResponsesByEvent(grouped);
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to load attendance events.', 'error');
    } finally {
      setLoading(false);
    }
  }, [squadronId, currentUserId]);

  useEffect(() => {
    fetchAttendance();
  }, [fetchAttendance]);

  const handleUpdateRsvp = async (eventId: string, userId: string, status: RsvpStatus) => {
    const key = `${eventId}:${userId}`;
    try {
      setUpdatingKey(key);
      const { error } = await supabase
        .from('squadron_event_responses')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('event_id', eventId)
        .eq('user_id', userId);
      if (error) throw error;

      setResponsesByEvent((prev) => ({
        ...prev,
        [eventId]: (prev[eventId] || []).map((r) =>
          r.user_id === userId ? { ...r, status } : r
        ),
      }));
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to update RSVP.', 'error');
    } finally {
      setUpdatingKey(null);
    }
  };

  const handleDeleteAttendance = async (eventId: string) => {
    try {
      setDeleting(true);
      await supabase
        .from('squadron_calendar_events')
        .update({ attendance_event_id: null })
        .eq('attendance_event_id', eventId);

      const { error } = await supabase
        .from('squadron_events')
        .delete()
        .eq('id', eventId);
      if (error) throw error;

      setEvents((prev) => prev.filter((e) => e.id !== eventId));
      setConfirmDeleteEvent(null);
      showAppAlert('Deleted', 'Attendance request deleted.', 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to delete attendance request.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleCreateAttendance = async () => {
    if (!eventName.trim() || !eventDate.trim() || !eventTime.trim()) {
      showAppAlert('Missing Fields', 'Please enter event name, date, and time.', 'error');
      return;
    }
    if (invitees.size === 0) {
      showAppAlert('No Invitees', 'Select at least one member to request attendance from.', 'error');
      return;
    }

    try {
      setSubmitting(true);
      const { data: created, error: evErr } = await supabase
        .from('squadron_events')
        .insert({
          squadron_id: squadronId,
          created_by: currentUserId,
          name: eventName.trim(),
          event_date: eventDate.trim(),
          event_time: eventTime.trim(),
        })
        .select()
        .single();
      if (evErr) throw evErr;

      const rows = Array.from(invitees).map((uid) => ({
        event_id: created.id,
        user_id: uid,
        status: 'na',
      }));
      const { data: respRows, error: respErr } = await supabase
        .from('squadron_event_responses')
        .insert(rows)
        .select();
      if (respErr) throw respErr;

      setEvents((prev) => [created, ...prev]);
      setResponsesByEvent((prev) => ({
        ...prev,
        [created.id]: Array.isArray(respRows) ? respRows : [],
      }));
      setRequestModalVisible(false);
      showAppAlert(
        'Attendance Sent',
        `Requested RSVP from ${invitees.size} member(s).`,
        'success'
      );
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to create attendance request.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const getMemberName = (userId: string) => {
    const member = safeMembers.find((m) => m.user_id === userId);
    return member ? member.full_name : 'Squadron Member';
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Event Attendance</Text>
          <Text style={styles.subtitle}>
            Attendance requests you were invited to or created.
          </Text>
        </View>
        {canCreate && (
          <Pressable
            onPress={() => {
              setEventName('');
              setEventDate('');
              setEventTime('');
              setInvitees(new Set(safeMembers.map((m) => m.user_id)));
              setRequestModalVisible(true);
            }}
            style={({ pressed }) => [styles.createBtn, pressed && styles.pressed]}
          >
            <Text style={styles.createBtnText}>+ Request Attendance</Text>
          </Pressable>
        )}
      </View>

      {loading ? (
        <View style={styles.centeredBox}>
          <ActivityIndicator size="large" color="#1D4ED8" />
        </View>
      ) : events.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No Attendance Requests</Text>
          <Text style={styles.emptySubtitle}>
            {canCreate
              ? 'Request attendance from the Events tab or tap "+ Request Attendance" above.'
              : 'Attendance RSVP requests affecting you will appear here.'}
          </Text>
        </View>
      ) : (
        events.map((ev) => {
          const responses = responsesByEvent[ev.id] || [];
          const myResponse = responses.find((r) => r.user_id === currentUserId);
          const canDelete = isAdmin || ev.created_by === currentUserId;
          const yesCount = responses.filter((r) => r.status === 'yes').length;
          const maybeCount = responses.filter((r) => r.status === 'maybe').length;
          const noCount = responses.filter((r) => r.status === 'no').length;
          const naCount = responses.filter((r) => r.status === 'na').length;

          return (
            <View key={ev.id} style={styles.eventCard}>
              <View style={styles.eventHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.eventTitle}>{ev.name}</Text>
                  <Text style={styles.eventMeta}>
                    {ev.event_date} • {ev.event_time}
                  </Text>
                </View>
                {canDelete && (
                  <Pressable
                    onPress={() => setConfirmDeleteEvent(ev)}
                    style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}
                  >
                    <Text style={styles.deleteBtnText}>Delete</Text>
                  </Pressable>
                )}
              </View>

              <View style={styles.countsRow}>
                <Text style={[styles.countChip, { color: '#15803D', backgroundColor: '#DCFCE7' }]}>
                  Yes: {yesCount}
                </Text>
                <Text style={[styles.countChip, { color: '#B45309', backgroundColor: '#FEF3C7' }]}>
                  Maybe: {maybeCount}
                </Text>
                <Text style={[styles.countChip, { color: '#B91C1C', backgroundColor: '#FEE2E2' }]}>
                  No: {noCount}
                </Text>
                <Text style={[styles.countChip, { color: '#475569', backgroundColor: '#F1F5F9' }]}>
                  N/A: {naCount}
                </Text>
              </View>

              {myResponse && (
                <View style={styles.myRsvpBox}>
                  <Text style={styles.myRsvpLabel}>Your Response:</Text>
                  <View style={styles.statusButtonGroup}>
                    {RSVP_OPTIONS.map((opt) => {
                      const active = myResponse.status === opt;
                      const theme = RSVP_STYLE[opt];
                      const busy = updatingKey === `${ev.id}:${currentUserId}`;
                      return (
                        <Pressable
                          key={opt}
                          disabled={busy}
                          onPress={() => handleUpdateRsvp(ev.id, currentUserId, opt)}
                          style={({ pressed }) => [
                            styles.statusChoiceBtn,
                            active && { backgroundColor: theme.bg, borderColor: theme.border },
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusChoiceText,
                              active && { color: theme.text, fontWeight: '800' },
                            ]}
                          >
                            {theme.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}

              <View style={styles.rosterList}>
                {responses.map((resp) => {
                  const theme = RSVP_STYLE[resp.status] || RSVP_STYLE.na;
                  const canEditOther = isAdmin || resp.user_id === currentUserId;
                  return (
                    <View key={resp.id || resp.user_id} style={styles.responseRow}>
                      <Text style={styles.responderName} numberOfLines={1}>
                        {getMemberName(resp.user_id)}
                      </Text>
                      {canEditOther && resp.user_id !== currentUserId ? (
                        <View style={styles.miniStatusRow}>
                          {RSVP_OPTIONS.map((opt) => {
                            const active = resp.status === opt;
                            const optTheme = RSVP_STYLE[opt];
                            return (
                              <Pressable
                                key={opt}
                                onPress={() => handleUpdateRsvp(ev.id, resp.user_id, opt)}
                                style={[
                                  styles.miniStatusPill,
                                  active && {
                                    backgroundColor: optTheme.bg,
                                    borderColor: optTheme.border,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.miniStatusText,
                                    active && { color: optTheme.text, fontWeight: '800' },
                                  ]}
                                >
                                  {optTheme.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      ) : (
                        <View
                          style={[
                            styles.statusBadge,
                            { backgroundColor: theme.bg, borderColor: theme.border },
                          ]}
                        >
                          <Text style={[styles.statusBadgeText, { color: theme.text }]}>
                            {theme.label}
                          </Text>
                        </View>
                      )}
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
        visible={requestModalVisible}
        onRequestClose={() => setRequestModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Request Attendance</Text>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Event Name</Text>
              <TextInput
                style={styles.textInput}
                value={eventName}
                onChangeText={setEventName}
                placeholder="e.g., Weekly Squadron Meeting"
                placeholderTextColor="#94A3B8"
              />
            </View>
            <View style={styles.twoColRow}>
              <View style={[styles.inputGroup, { flex: 1 }]}>
                <Text style={styles.inputLabel}>Date</Text>
                <TextInput
                  style={styles.textInput}
                  value={eventDate}
                  onChangeText={setEventDate}
                  placeholder="Tue, Nov 24"
                  placeholderTextColor="#94A3B8"
                />
              </View>
              <View style={[styles.inputGroup, { flex: 1 }]}>
                <Text style={styles.inputLabel}>Time</Text>
                <TextInput
                  style={styles.textInput}
                  value={eventTime}
                  onChangeText={setEventTime}
                  placeholder="18:30 - 20:30"
                  placeholderTextColor="#94A3B8"
                />
              </View>
            </View>

            <View style={styles.inviteHeaderRow}>
              <Text style={styles.inputLabel}>
                Invitees ({invitees.size}/{safeMembers.length})
              </Text>
              <Pressable
                onPress={() => {
                  if (invitees.size === safeMembers.length) {
                    setInvitees(new Set());
                  } else {
                    setInvitees(new Set(safeMembers.map((m) => m.user_id)));
                  }
                }}
              >
                <Text style={styles.selectAllText}>
                  {invitees.size === safeMembers.length && safeMembers.length > 0
                    ? 'Clear All'
                    : 'Select All'}
                </Text>
              </Pressable>
            </View>

            <ScrollView style={styles.inviteScrollBox}>
              {safeMembers.map((member) => {
                const checked = invitees.has(member.user_id);
                return (
                  <Pressable
                    key={member.id || member.user_id}
                    onPress={() => {
                      setInvitees((prev) => {
                        const next = new Set(prev);
                        if (next.has(member.user_id)) {
                          next.delete(member.user_id);
                        } else {
                          next.add(member.user_id);
                        }
                        return next;
                      });
                    }}
                    style={[styles.inviteRow, checked && styles.inviteRowActive]}
                  >
                    <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                      {checked && <Text style={styles.checkboxMark}>✓</Text>}
                    </View>
                    <Text style={styles.inviteName}>{member.full_name}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable
                onPress={() => setRequestModalVisible(false)}
                style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleCreateAttendance}
                disabled={submitting}
                style={({ pressed }) => [styles.submitBtn, pressed && styles.pressed]}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitBtnText}>Send Request</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="fade"
        transparent
        visible={Boolean(confirmDeleteEvent)}
        onRequestClose={() => setConfirmDeleteEvent(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.confirmModalCard}>
            <Text style={styles.modalTitle}>Delete Attendance Request</Text>
            <Text style={styles.modalSubtitle}>
              Delete &quot;{confirmDeleteEvent?.name}&quot; and all recorded responses?
            </Text>
            <View style={styles.modalFooter}>
              <Pressable
                onPress={() => setConfirmDeleteEvent(null)}
                style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => confirmDeleteEvent && handleDeleteAttendance(confirmDeleteEvent.id)}
                disabled={deleting}
                style={({ pressed }) => [styles.confirmDeleteBtn, pressed && styles.pressed]}
              >
                {deleting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.confirmDeleteBtnText}>Delete</Text>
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
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  title: { fontSize: 18, fontWeight: '700', color: '#1E293B' },
  subtitle: { fontSize: 13, color: '#64748B', marginTop: 2 },
  createBtn: {
    backgroundColor: '#1D4ED8',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  createBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  centeredBox: { paddingVertical: 40, alignItems: 'center' },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 32,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#334155', marginBottom: 4 },
  emptySubtitle: { fontSize: 13, color: '#64748B', textAlign: 'center' },
  eventCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    marginBottom: 14,
  },
  eventHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 10,
  },
  eventTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  eventMeta: { fontSize: 13, color: '#64748B', marginTop: 2 },
  deleteBtn: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  deleteBtnText: { fontSize: 12, fontWeight: '700', color: '#DC2626' },
  countsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  countChip: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    overflow: 'hidden',
  },
  myRsvpBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  myRsvpLabel: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 8 },
  statusButtonGroup: { flexDirection: 'row', gap: 8 },
  statusChoiceBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
  },
  statusChoiceText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  rosterList: { borderTopWidth: 1, borderTopColor: '#F1F5F9', paddingTop: 6 },
  responseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  responderName: { fontSize: 13, fontWeight: '600', color: '#1E293B', flex: 1 },
  statusBadge: {
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  miniStatusRow: { flexDirection: 'row', gap: 4 },
  miniStatusPill: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 5,
  },
  miniStatusText: { fontSize: 10, fontWeight: '600', color: '#475569' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  confirmModalCard: {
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
  inputGroup: { marginBottom: 12 },
  twoColRow: { flexDirection: 'row', gap: 10 },
  inputLabel: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 5 },
  textInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: '#0F172A',
  },
  inviteHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  selectAllText: { fontSize: 12, fontWeight: '600', color: '#1D4ED8' },
  inviteScrollBox: {
    maxHeight: 170,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    marginBottom: 16,
  },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  inviteRowActive: { backgroundColor: '#EFF6FF' },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' },
  checkboxMark: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  inviteName: { fontSize: 14, fontWeight: '600', color: '#0F172A' },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  cancelBtnText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  submitBtn: {
    backgroundColor: '#1D4ED8',
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  submitBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  confirmDeleteBtn: {
    backgroundColor: '#DC2626',
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  confirmDeleteBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  pressed: { opacity: 0.8 },
});
