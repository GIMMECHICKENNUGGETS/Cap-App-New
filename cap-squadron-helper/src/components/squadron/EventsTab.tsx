import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  CrossPlatformDateInput,
  CrossPlatformTimeInput,
} from '@/components/CrossPlatformDateTimeInput';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { CalendarEvent, EventResponse, SquadronMember } from '@/types/squadron';

interface EventsTabProps {
  squadronId: string;
  members?: SquadronMember[];
  currentUserId: string;
  isAdmin: boolean;
  selectedEventId?: string | null;
  onSelectEvent?: (event: { id: string; name: string } | null) => void;
  onNavigateToAttendance?: () => void;
}

const formatYmd = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;

const formatDisplayDate = (ymd?: string) => {
  if (!ymd) return '';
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

const parseEventTimeRange = (timeStr?: string) => {
  if (!timeStr) return { start: '18:30', end: '20:30' };
  const parts = timeStr.split('-').map((p) => p.trim());
  return parts.length >= 2
    ? { start: parts[0] || '18:30', end: parts[1] || '' }
    : { start: parts[0] || '18:30', end: '' };
};

const getQuickDates = () => {
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  const nextWeekday = (targetDay: number, minOffset = 1) => {
    const d = new Date(today);
    const diff = (targetDay - d.getDay() + 7) % 7;
    d.setDate(d.getDate() + (diff < minOffset ? diff + 7 : diff));
    return d;
  };

  const nextTue = nextWeekday(2, 1);
  const thisSat = nextWeekday(6, 0);
  const nextSat = new Date(thisSat);
  nextSat.setDate(thisSat.getDate() + 7);

  return [
    { label: 'Today', value: formatYmd(today) },
    { label: 'Tomorrow', value: formatYmd(tomorrow) },
    { label: 'Next Tue', value: formatYmd(nextTue) },
    { label: 'This Sat', value: formatYmd(thisSat) },
    { label: 'Next Sat', value: formatYmd(nextSat) },
  ];
};

const TIME_PRESETS = [
  { label: '18:30 – 20:30 (Weekly)', start: '18:30', end: '20:30' },
  { label: '19:00 – 21:00 (Evening)', start: '19:00', end: '21:00' },
  { label: '08:00 – 16:00 (All-Day)', start: '08:00', end: '16:00' },
  { label: '09:00 – 12:00 (Morning)', start: '09:00', end: '12:00' },
];

export default function EventsTab({
  squadronId,
  members = [],
  currentUserId,
  isAdmin,
  selectedEventId,
  onSelectEvent,
  onNavigateToAttendance,
}: EventsTabProps) {
  const { width, height } = useWindowDimensions();
  const isNarrow = width < 480;
  const safeMembers = Array.isArray(members) ? members : [];

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const activeEventId = selectedEventId !== undefined ? selectedEventId : internalSelectedId;

  const setActiveEvent = useCallback(
    (ev: { id: string; name: string } | null) => {
      setInternalSelectedId(ev?.id ?? null);
      onSelectEvent?.(ev);
    },
    [onSelectEvent]
  );

  const [eventResponses, setEventResponses] = useState<EventResponse[]>([]);
  const [loadingResponses, setLoadingResponses] = useState(false);
  const [requestingAttendance, setRequestingAttendance] = useState(false);
  const [deletingEventId, setDeletingEventId] = useState<string | null>(null);
  const [confirmDeleteEvent, setConfirmDeleteEvent] = useState<CalendarEvent | null>(null);

  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [eventName, setEventName] = useState('');
  const [eventDate, setEventDate] = useState(formatYmd(new Date()));
  const [startTime, setStartTime] = useState('18:30');
  const [endTime, setEndTime] = useState('20:30');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [selectedInvitees, setSelectedInvitees] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const currentMember = safeMembers.find((m) => m.user_id === currentUserId);
  const canCreateEvents = isAdmin || Boolean(currentMember?.can_create_events);
  const editingEvent = (editingId && events.find((e) => e.id === editingId)) || null;
  const requiredUserId = editingEvent?.created_by || currentUserId;

  const isEventVisibleToUser = useCallback(
    (ev: CalendarEvent) =>
      Boolean(currentUserId) &&
      (ev.created_by === currentUserId ||
        (Array.isArray(ev.invited_user_ids) && ev.invited_user_ids.includes(currentUserId))),
    [currentUserId]
  );

  const fetchEvents = useCallback(async () => {
    if (!currentUserId) return;
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('squadron_calendar_events')
        .select('*')
        .eq('squadron_id', squadronId)
        .or(`created_by.eq.${currentUserId},invited_user_ids.cs.{${currentUserId}}`)
        .order('event_date', { ascending: true });
      if (error) throw error;
      const visible = (Array.isArray(data) ? data : []).filter(isEventVisibleToUser);
      setEvents(visible);
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to load events.', 'error');
    } finally {
      setLoading(false);
    }
  }, [squadronId, currentUserId, isEventVisibleToUser]);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  const activeEvent = events.find((e) => e.id === activeEventId) || null;

  useEffect(() => {
    (async () => {
      if (activeEvent?.attendance_event_id) {
        try {
          setLoadingResponses(true);
          const { data, error } = await supabase
            .from('squadron_event_responses')
            .select('*')
            .eq('event_id', activeEvent.attendance_event_id);
          if (error) throw error;
          setEventResponses(Array.isArray(data) ? data : []);
        } catch {
          setEventResponses([]);
        } finally {
          setLoadingResponses(false);
        }
      } else {
        setEventResponses([]);
      }
    })();
  }, [activeEvent?.id, activeEvent?.attendance_event_id]);

  const openEditModal = (ev: CalendarEvent) => {
    const parsedTime = parseEventTimeRange(ev.event_time);
    setEditingId(ev.id);
    setEventName(ev.name || '');
    setEventDate(ev.event_date || formatYmd(new Date()));
    setStartTime(parsedTime.start);
    setEndTime(parsedTime.end);
    setLocation(ev.location || '');
    setDescription(ev.description || '');

    const invitedSet = new Set(Array.isArray(ev.invited_user_ids) ? ev.invited_user_ids : []);
    if (ev.created_by) invitedSet.add(ev.created_by);
    setSelectedInvitees(invitedSet);
    setModalVisible(true);
  };

  const toggleSelectAll = () => {
    if (selectedInvitees.size === safeMembers.length) {
      setSelectedInvitees(requiredUserId ? new Set([requiredUserId]) : new Set());
    } else {
      const next = new Set(safeMembers.map((m) => m.user_id));
      if (requiredUserId) next.add(requiredUserId);
      setSelectedInvitees(next);
    }
  };

  const handleSaveEvent = async () => {
    if (!eventName.trim()) {
      showAppAlert('Missing Information', 'Please enter an event name.', 'error');
      return;
    }
    if (!eventDate.trim()) {
      showAppAlert('Missing Information', 'Please select or enter an event date.', 'error');
      return;
    }
    if (!startTime.trim()) {
      showAppAlert('Missing Information', 'Please enter a start time.', 'error');
      return;
    }

    const inviteeSet = new Set(selectedInvitees);
    if (requiredUserId) inviteeSet.add(requiredUserId);
    if (inviteeSet.size === 0) {
      showAppAlert('No People Selected', 'Select at least one person for this event.', 'error');
      return;
    }

    const combinedTime = endTime.trim()
      ? `${startTime.trim()} - ${endTime.trim()}`
      : startTime.trim();
    const invitedIds = Array.from(inviteeSet);

    try {
      setSaving(true);
      if (editingId) {
        const existing = events.find((e) => e.id === editingId);
        const { data: updated, error } = await supabase
          .from('squadron_calendar_events')
          .update({
            name: eventName.trim(),
            event_date: eventDate.trim(),
            event_time: combinedTime,
            location: location.trim(),
            description: description.trim(),
            invited_user_ids: invitedIds,
          })
          .eq('id', editingId)
          .select()
          .single();
        if (error) throw error;

        if (existing?.attendance_event_id) {
          const attId = existing.attendance_event_id;
          await supabase
            .from('squadron_events')
            .update({
              name: updated.name,
              event_date: formatDisplayDate(updated.event_date),
              event_time: updated.event_time,
            })
            .eq('id', attId);

          const prevInvited = new Set(
            Array.isArray(existing.invited_user_ids) ? existing.invited_user_ids : []
          );
          const nextInvited = new Set(invitedIds);
          const added = invitedIds.filter((id) => !prevInvited.has(id));
          const removed = Array.from(prevInvited).filter((id) => !nextInvited.has(id));

          if (added.length > 0) {
            const rows = added.map((uid) => ({
              event_id: attId,
              user_id: uid,
              status: 'na',
            }));
            const { data: insertedRows } = await supabase
              .from('squadron_event_responses')
              .insert(rows)
              .select();
            if (Array.isArray(insertedRows)) {
              setEventResponses((prev) => [...prev, ...insertedRows]);
            }
          }

          if (removed.length > 0) {
            await supabase
              .from('squadron_event_responses')
              .delete()
              .eq('event_id', attId)
              .in('user_id', removed);
            const removedSet = new Set(removed);
            setEventResponses((prev) => prev.filter((r) => !removedSet.has(r.user_id)));
          }
        }

        const stillVisible = isEventVisibleToUser(updated);
        setEvents((prev) =>
          prev
            .map((e) => (e.id === updated.id ? updated : e))
            .filter(isEventVisibleToUser)
            .sort((a, b) => a.event_date.localeCompare(b.event_date))
        );
        setActiveEvent(stillVisible ? { id: updated.id, name: updated.name } : null);
        setModalVisible(false);
        setEditingId(null);
        showAppAlert('Saved', 'Event updated.', 'success');
      } else {
        const { data: created, error } = await supabase
          .from('squadron_calendar_events')
          .insert({
            squadron_id: squadronId,
            created_by: currentUserId,
            name: eventName.trim(),
            event_date: eventDate.trim(),
            event_time: combinedTime,
            location: location.trim(),
            description: description.trim(),
            invited_user_ids: invitedIds,
          })
          .select()
          .single();
        if (error) throw error;

        setEvents((prev) =>
          [...prev, created].sort((a, b) => a.event_date.localeCompare(b.event_date))
        );
        setModalVisible(false);
        setActiveEvent({ id: created.id, name: created.name });
        showAppAlert('Created', `"${created.name}" scheduled.`, 'success');
      }
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to save event.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRequestAttendance = async (ev: CalendarEvent) => {
    if (ev.attendance_event_id) {
      onNavigateToAttendance?.();
      return;
    }
    const invitees = Array.isArray(ev.invited_user_ids) ? ev.invited_user_ids : [];
    if (invitees.length === 0) {
      showAppAlert('No People in Event', 'This event has no invited members.', 'error');
      return;
    }

    try {
      setRequestingAttendance(true);
      const { data: attEvent, error: attErr } = await supabase
        .from('squadron_events')
        .insert({
          squadron_id: squadronId,
          created_by: currentUserId,
          name: ev.name,
          event_date: formatDisplayDate(ev.event_date),
          event_time: ev.event_time,
        })
        .select()
        .single();
      if (attErr) throw attErr;

      const respRows = invitees.map((uid) => ({
        event_id: attEvent.id,
        user_id: uid,
        status: 'na',
      }));
      const { data: insertedResps, error: respErr } = await supabase
        .from('squadron_event_responses')
        .insert(respRows)
        .select();
      if (respErr) throw respErr;

      const { error: linkErr } = await supabase
        .from('squadron_calendar_events')
        .update({ attendance_event_id: attEvent.id })
        .eq('id', ev.id);
      if (linkErr) throw linkErr;

      setEvents((prev) =>
        prev.map((item) =>
          item.id === ev.id ? { ...item, attendance_event_id: attEvent.id } : item
        )
      );
      setEventResponses(Array.isArray(insertedResps) ? insertedResps : []);
      showAppAlert(
        'Attendance Requested',
        `Sent RSVP request for "${ev.name}" to ${invitees.length} member(s).`,
        'success'
      );
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to request attendance.', 'error');
    } finally {
      setRequestingAttendance(false);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    try {
      setDeletingEventId(eventId);
      const { error } = await supabase
        .from('squadron_calendar_events')
        .delete()
        .eq('id', eventId);
      if (error) throw error;
      setEvents((prev) => prev.filter((e) => e.id !== eventId));
      setConfirmDeleteEvent(null);
      if (activeEventId === eventId) setActiveEvent(null);
      showAppAlert('Deleted', 'Event removed.', 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to delete event.', 'error');
    } finally {
      setDeletingEventId(null);
    }
  };

  const quickDates = getQuickDates();

  const renderConfirmDeleteModal = () => (
    <Modal
      animationType="fade"
      transparent
      visible={Boolean(confirmDeleteEvent)}
      onRequestClose={() => setConfirmDeleteEvent(null)}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.confirmModalCard}>
          <Text style={styles.modalTitle}>Delete Event</Text>
          <Text style={styles.modalSubtitle}>
            Are you sure you want to delete &quot;{confirmDeleteEvent?.name}&quot;?
          </Text>
          <View style={styles.modalFooter}>
            <Pressable
              onPress={() => setConfirmDeleteEvent(null)}
              style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => confirmDeleteEvent && handleDeleteEvent(confirmDeleteEvent.id)}
              disabled={Boolean(deletingEventId)}
              style={({ pressed }) => [styles.confirmDeleteBtn, pressed && styles.pressed]}
            >
              {deletingEventId ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.confirmDeleteBtnText}>Delete</Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );

  const renderFormModal = () => (
    <Modal
      animationType="fade"
      transparent
      visible={modalVisible}
      onRequestClose={() => {
        setModalVisible(false);
        setEditingId(null);
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.modalOverlay}
      >
        <View
          style={[
            styles.modalCard,
            { maxHeight: Math.max(420, 0.88 * height), padding: isNarrow ? 16 : 22 },
          ]}
        >
          <ScrollView
            showsVerticalScrollIndicator
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
          >
            <Text style={styles.modalTitle}>
              {editingId ? 'Edit Event' : 'Create Squadron Event'}
            </Text>
            <Text style={styles.modalSubtitle}>
              {editingId
                ? 'Update event properties or add/remove invited people.'
                : 'Only invited people and you (the creator) will see this event.'}
            </Text>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Event Name</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g., Weekly Squadron Meeting, FTX, Aerospace Night..."
                placeholderTextColor="#94A3B8"
                value={eventName}
                onChangeText={setEventName}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Date</Text>
              <CrossPlatformDateInput value={eventDate} onChange={setEventDate} />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.presetChipRow}
              >
                {quickDates.map((d) => {
                  const isActive = eventDate === d.value;
                  return (
                    <Pressable
                      key={d.label}
                      onPress={() => setEventDate(d.value)}
                      style={[styles.presetChip, isActive && styles.presetChipActive]}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          isActive && styles.presetChipTextActive,
                        ]}
                      >
                        {d.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Time</Text>
              <View style={styles.twoColRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.subFieldLabel}>Start Time</Text>
                  <CrossPlatformTimeInput
                    value={startTime}
                    onChange={setStartTime}
                    placeholder="18:30"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.subFieldLabel}>End Time</Text>
                  <CrossPlatformTimeInput
                    value={endTime}
                    onChange={setEndTime}
                    placeholder="20:30"
                  />
                </View>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.presetChipRow}
              >
                {TIME_PRESETS.map((preset) => {
                  const isActive = startTime === preset.start && endTime === preset.end;
                  return (
                    <Pressable
                      key={preset.label}
                      onPress={() => {
                        setStartTime(preset.start);
                        setEndTime(preset.end);
                      }}
                      style={[styles.presetChip, isActive && styles.presetChipActive]}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          isActive && styles.presetChipTextActive,
                        ]}
                      >
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Location (Optional)</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g., Squadron Headquarters, Hangar 2..."
                placeholderTextColor="#94A3B8"
                value={location}
                onChangeText={setLocation}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Details / Uniform (Optional)</Text>
              <TextInput
                style={[styles.textInput, { minHeight: 56 }]}
                placeholder="e.g., ABU / Blues, bring hydration pack..."
                placeholderTextColor="#94A3B8"
                multiline
                value={description}
                onChangeText={setDescription}
              />
            </View>

            <View style={styles.inviteHeaderRow}>
              <Text style={styles.inputLabel}>
                Select People ({selectedInvitees.size}/{safeMembers.length})
              </Text>
              <Pressable onPress={toggleSelectAll}>
                <Text style={styles.selectAllText}>
                  {selectedInvitees.size === safeMembers.length && safeMembers.length > 0
                    ? 'Clear Others'
                    : 'Select All'}
                </Text>
              </Pressable>
            </View>

            <View style={styles.rosterListBox}>
              {safeMembers.map((member) => {
                const isLocked = member.user_id === requiredUserId;
                const isSelected = isLocked || selectedInvitees.has(member.user_id);
                return (
                  <Pressable
                    key={member.id || member.user_id}
                    onPress={() => {
                      if (isLocked) return;
                      setSelectedInvitees((prev) => {
                        const next = new Set(prev);
                        if (next.has(member.user_id)) {
                          next.delete(member.user_id);
                        } else {
                          next.add(member.user_id);
                        }
                        if (requiredUserId) next.add(requiredUserId);
                        return next;
                      });
                    }}
                    disabled={isLocked}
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
                              {member.user_id === currentUserId
                                ? 'You (Required)'
                                : 'Creator (Required)'}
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
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.modalFooter}>
              <Pressable
                style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
                onPress={() => {
                  setModalVisible(false);
                  setEditingId(null);
                }}
                disabled={saving}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.submitBtn,
                  pressed && styles.pressed,
                  saving && styles.disabled,
                ]}
                onPress={handleSaveEvent}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitBtnText}>
                    {editingId ? 'Save Changes' : 'Create Event'}
                  </Text>
                )}
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );

  if (activeEvent) {
    const invitedIds = Array.isArray(activeEvent.invited_user_ids)
      ? activeEvent.invited_user_ids
      : [];
    const canRequestAttendance =
      activeEvent.created_by === currentUserId ||
      isAdmin ||
      Boolean(currentMember?.can_create_events);
    const canModifyEvent = isAdmin || activeEvent.created_by === currentUserId;
    const hasAttendance = Boolean(activeEvent.attendance_event_id);
    const rsvpMap = new Map<string, EventResponse['status']>();
    eventResponses.forEach((r) => rsvpMap.set(r.user_id, r.status));

    return (
      <View style={styles.container}>
        <View style={styles.dashboardTopBar}>
          <Pressable
            onPress={() => setActiveEvent(null)}
            style={({ pressed }) => [styles.backMenuBtn, pressed && styles.pressed]}
          >
            <Text style={styles.backMenuBtnText}>‹ All Events</Text>
          </Pressable>
          {canModifyEvent && (
            <View style={styles.dashboardTopActions}>
              <Pressable
                onPress={() => openEditModal(activeEvent)}
                style={({ pressed }) => [styles.editBtn, pressed && styles.pressed]}
              >
                <Text style={styles.editBtnText}>Edit</Text>
              </Pressable>
              <Pressable
                disabled={deletingEventId === activeEvent.id}
                onPress={() => setConfirmDeleteEvent(activeEvent)}
                style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}
              >
                {deletingEventId === activeEvent.id ? (
                  <ActivityIndicator size="small" color="#DC2626" />
                ) : (
                  <Text style={styles.deleteBtnText}>Delete</Text>
                )}
              </Pressable>
            </View>
          )}
        </View>

        <View style={[styles.dashboardHeroCard, isNarrow && { padding: 14 }]}>
          <View style={styles.badgeRow}>
            <View
              style={[
                styles.statusPill,
                hasAttendance ? styles.statusPillSent : styles.statusPillPending,
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  hasAttendance ? styles.statusPillSentText : styles.statusPillPendingText,
                ]}
              >
                {hasAttendance ? '✓ Attendance Requested' : 'Attendance Not Requested'}
              </Text>
            </View>
          </View>
          <Text style={[styles.dashboardTitle, isNarrow && { fontSize: 18 }]}>
            {activeEvent.name}
          </Text>
          <Text style={styles.dashboardMeta}>
            📅 {formatDisplayDate(activeEvent.event_date)}
          </Text>
          <Text style={styles.dashboardMetaSub}>🕒 {activeEvent.event_time}</Text>
          {Boolean(activeEvent.location) && (
            <Text style={styles.dashboardLocation}>📍 {activeEvent.location}</Text>
          )}
          {Boolean(activeEvent.description) && (
            <View style={styles.descriptionBox}>
              <Text style={styles.descriptionText}>{activeEvent.description}</Text>
            </View>
          )}
          {(hasAttendance || canRequestAttendance) && (
            <View style={styles.dashboardActionStrip}>
              {hasAttendance ? (
                <Pressable
                  onPress={() => onNavigateToAttendance?.()}
                  style={({ pressed }) => [
                    styles.viewAttendanceBtn,
                    isNarrow && { width: '100%', alignItems: 'center' },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.viewAttendanceBtnText}>Open in Attendance Tab ›</Text>
                </Pressable>
              ) : (
                canRequestAttendance && (
                  <Pressable
                    disabled={requestingAttendance}
                    onPress={() => handleRequestAttendance(activeEvent)}
                    style={({ pressed }) => [
                      styles.requestAttendanceBtn,
                      isNarrow && { width: '100%' },
                      requestingAttendance && styles.disabled,
                      pressed && styles.pressed,
                    ]}
                  >
                    {requestingAttendance ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.requestAttendanceBtnText}>
                        Request Attendance ({invitedIds.length}{' '}
                        {invitedIds.length === 1 ? 'Person' : 'People'})
                      </Text>
                    )}
                  </Pressable>
                )
              )}
            </View>
          )}
        </View>

        <View style={[styles.dashboardSectionCard, isNarrow && { padding: 14 }]}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>
              Event Personnel ({invitedIds.length})
            </Text>
            {loadingResponses && <ActivityIndicator size="small" color="#1D4ED8" />}
          </View>
          {invitedIds.length === 0 ? (
            <Text style={styles.emptyPeopleText}>
              No members were added to this event.
            </Text>
          ) : (
            invitedIds.map((uid) => {
              const member = safeMembers.find((m) => m.user_id === uid);
              const rsvp = rsvpMap.get(uid);
              return (
                <View key={uid} style={styles.personRow}>
                  <View style={styles.personInfo}>
                    <Text style={styles.personName} numberOfLines={2}>
                      {member ? member.full_name : 'Squadron Member'}
                    </Text>
                    {Boolean(member?.email) && (
                      <Text style={styles.personEmail} numberOfLines={1}>
                        {member?.email}
                      </Text>
                    )}
                  </View>
                  {hasAttendance && (
                    <View
                      style={[
                        styles.rsvpBadge,
                        rsvp === 'yes' && styles.rsvpYes,
                        rsvp === 'no' && styles.rsvpNo,
                        rsvp === 'maybe' && styles.rsvpMaybe,
                        (!rsvp || rsvp === 'na') && styles.rsvpNa,
                      ]}
                    >
                      <Text
                        style={[
                          styles.rsvpBadgeText,
                          rsvp === 'yes' && styles.rsvpYesText,
                          rsvp === 'no' && styles.rsvpNoText,
                          rsvp === 'maybe' && styles.rsvpMaybeText,
                          (!rsvp || rsvp === 'na') && styles.rsvpNaText,
                        ]}
                      >
                        {rsvp === 'yes'
                          ? 'Yes'
                          : rsvp === 'no'
                            ? 'No'
                            : rsvp === 'maybe'
                              ? 'Maybe'
                              : 'Awaiting'}
                      </Text>
                    </View>
                  )}
                </View>
              );
            })
          )}
        </View>

        {renderFormModal()}
        {renderConfirmDeleteModal()}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>My Events</Text>
          <Text style={styles.subtitle}>Events you created or were invited to.</Text>
        </View>
        {canCreateEvents && (
          <Pressable
            onPress={() => {
              setEditingId(null);
              setEventName('');
              setEventDate(formatYmd(new Date()));
              setStartTime('18:30');
              setEndTime('20:30');
              setLocation('');
              setDescription('');
              const allIds = new Set(safeMembers.map((m) => m.user_id));
              if (currentUserId) allIds.add(currentUserId);
              setSelectedInvitees(allIds);
              setModalVisible(true);
            }}
            style={({ pressed }) => [styles.createBtn, pressed && styles.pressed]}
          >
            <Text style={styles.createBtnText}>+ Create Event</Text>
          </Pressable>
        )}
      </View>

      {loading ? (
        <View style={styles.centeredBox}>
          <ActivityIndicator size="large" color="#1D4ED8" />
        </View>
      ) : events.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No Events Visible</Text>
          <Text style={styles.emptySubtitle}>
            {canCreateEvents
              ? 'Tap "+ Create Event" to schedule an event and invite members.'
              : 'Events you are invited to will appear here.'}
          </Text>
        </View>
      ) : (
        events.map((ev) => {
          const peopleCount = Array.isArray(ev.invited_user_ids)
            ? ev.invited_user_ids.length
            : 0;
          const hasAttendance = Boolean(ev.attendance_event_id);
          return (
            <Pressable
              key={ev.id}
              onPress={() => setActiveEvent({ id: ev.id, name: ev.name })}
              style={({ pressed }) => [styles.eventCard, pressed && styles.pressed]}
            >
              <View style={styles.eventCardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.eventCardTitle}>{ev.name}</Text>
                  <Text style={styles.eventCardMeta}>
                    {formatDisplayDate(ev.event_date)} • {ev.event_time}
                  </Text>
                  {Boolean(ev.location) && (
                    <Text style={styles.eventCardLocation}>📍 {ev.location}</Text>
                  )}
                </View>
                <Text style={styles.openDashboardChevron}>Open ›</Text>
              </View>
              <View style={styles.eventCardFooter}>
                <View style={styles.peopleCountPill}>
                  <Text style={styles.peopleCountText}>
                    👥 {peopleCount} {peopleCount === 1 ? 'Person' : 'People'}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusPill,
                    hasAttendance ? styles.statusPillSent : styles.statusPillPending,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusPillText,
                      hasAttendance ? styles.statusPillSentText : styles.statusPillPendingText,
                    ]}
                  >
                    {hasAttendance ? '✓ Attendance Requested' : 'Not Requested'}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        })
      )}

      {renderFormModal()}
      {renderConfirmDeleteModal()}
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
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#CBD5E1',
    borderRadius: 12,
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#334155', marginBottom: 4 },
  emptySubtitle: { fontSize: 13, color: '#64748B', textAlign: 'center' },
  eventCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 15,
    marginBottom: 12,
  },
  eventCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
  },
  eventCardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  eventCardMeta: { fontSize: 13, color: '#475569', marginTop: 3 },
  eventCardLocation: { fontSize: 12, color: '#64748B', marginTop: 3 },
  openDashboardChevron: { fontSize: 13, fontWeight: '700', color: '#1D4ED8', flexShrink: 0 },
  eventCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  peopleCountPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  peopleCountText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  statusPillSent: { backgroundColor: '#DCFCE7' },
  statusPillPending: { backgroundColor: '#FEF3C7' },
  statusPillText: { fontSize: 12, fontWeight: '700' },
  statusPillSentText: { color: '#15803D' },
  statusPillPendingText: { color: '#B45309' },
  dashboardTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  dashboardTopActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  backMenuBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  backMenuBtnText: { fontSize: 13, fontWeight: '700', color: '#1E293B' },
  editBtn: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  editBtnText: { fontSize: 13, fontWeight: '700', color: '#1D4ED8' },
  deleteBtn: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  deleteBtnText: { fontSize: 13, fontWeight: '700', color: '#DC2626' },
  dashboardHeroCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 18,
    marginBottom: 14,
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
  dashboardTitle: { fontSize: 20, fontWeight: '800', color: '#0F172A' },
  dashboardMeta: { fontSize: 14, fontWeight: '600', color: '#334155', marginTop: 6 },
  dashboardMetaSub: { fontSize: 14, fontWeight: '600', color: '#334155', marginTop: 3 },
  dashboardLocation: { fontSize: 13, color: '#64748B', marginTop: 5 },
  descriptionBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 12,
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  descriptionText: { fontSize: 13, color: '#334155', lineHeight: 19 },
  dashboardActionStrip: {
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  requestAttendanceBtn: {
    backgroundColor: '#1D4ED8',
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  requestAttendanceBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  viewAttendanceBtn: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  viewAttendanceBtnText: { color: '#1D4ED8', fontSize: 13, fontWeight: '700' },
  dashboardSectionCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 16,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionHeading: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  emptyPeopleText: { fontSize: 13, color: '#64748B', fontStyle: 'italic' },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  personInfo: { flex: 1, minWidth: 0 },
  personName: { fontSize: 14, fontWeight: '600', color: '#0F172A' },
  personEmail: { fontSize: 12, color: '#64748B', marginTop: 1 },
  rsvpBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    flexShrink: 0,
  },
  rsvpYes: { backgroundColor: '#DCFCE7' },
  rsvpYesText: { color: '#15803D' },
  rsvpNo: { backgroundColor: '#FEE2E2' },
  rsvpNoText: { color: '#B91C1C' },
  rsvpMaybe: { backgroundColor: '#FEF3C7' },
  rsvpMaybeText: { color: '#B45309' },
  rsvpNa: { backgroundColor: '#F1F5F9' },
  rsvpNaText: { color: '#475569' },
  rsvpBadgeText: { fontSize: 11, fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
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
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#0F172A', marginBottom: 4 },
  modalSubtitle: { fontSize: 13, color: '#64748B', marginBottom: 16 },
  inputGroup: { marginBottom: 14 },
  inputLabel: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 6 },
  subFieldLabel: { fontSize: 11, fontWeight: '600', color: '#64748B', marginBottom: 4 },
  twoColRow: { flexDirection: 'row', gap: 10 },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 16,
    color: '#0F172A',
  },
  presetChipRow: { flexDirection: 'row', marginTop: 8 },
  presetChip: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginRight: 6,
  },
  presetChipActive: { backgroundColor: '#EFF6FF', borderColor: '#1D4ED8' },
  presetChipText: { fontSize: 11, fontWeight: '600', color: '#475569' },
  presetChipTextActive: { color: '#1D4ED8', fontWeight: '700' },
  inviteHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 6,
  },
  selectAllText: { fontSize: 12, fontWeight: '600', color: '#1D4ED8' },
  rosterListBox: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    marginBottom: 16,
    overflow: 'hidden',
  },
  inviteOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  inviteOptionRowActive: { backgroundColor: '#EFF6FF' },
  inviteOptionRowLocked: { backgroundColor: '#F1F5F9' },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxChecked: { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' },
  checkboxLocked: { backgroundColor: '#94A3B8', borderColor: '#94A3B8' },
  checkboxMark: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  inviteNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  inviteMemberName: { fontSize: 14, fontWeight: '600', color: '#0F172A' },
  inviteMemberNameLocked: { color: '#64748B' },
  creatorLockPill: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  creatorLockPillText: { fontSize: 10, fontWeight: '700', color: '#475569' },
  inviteMemberEmail: { fontSize: 11, color: '#64748B' },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 10,
  },
  cancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  cancelBtnText: { fontSize: 14, fontWeight: '600', color: '#475569' },
  submitBtn: {
    backgroundColor: '#1D4ED8',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
    alignItems: 'center',
  },
  submitBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  confirmDeleteBtn: {
    backgroundColor: '#DC2626',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
    alignItems: 'center',
  },
  confirmDeleteBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.6 },
});
