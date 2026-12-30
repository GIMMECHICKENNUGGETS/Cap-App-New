import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { AnimatedButton } from '@/components/AnimatedButton';
import { SkeletonStack } from '@/components/ui/primitives';
import { showToast } from '@/components/ui/ToastHost';
import {
  CrossPlatformDateInput,
  CrossPlatformTimeInput,
} from '@/components/CrossPlatformDateTimeInput';
import {
  isCadetOfficerNameOrRank,
  isValidCapId,
  sanitizeCapIdInput,
} from '@/lib/capFormat';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { THEME } from '@/lib/theme';
import {
  CalendarEvent,
  EventCheckIn,
  EventResponse,
  Squadron,
  SquadronMember,
} from '@/types/squadron';
import * as Clipboard from 'expo-clipboard';
import { normalizeCadetUniform } from './StreamTab';

interface EventsTabProps {
  squadronId: string;
  squadron?: Squadron;
  members?: SquadronMember[];
  currentUserId: string;
  isAdmin: boolean;
  isDevUser?: boolean;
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
  squadron,
  members = [],
  currentUserId,
  isAdmin,
  isDevUser = false,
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
  const [eventCheckIns, setEventCheckIns] = useState<EventCheckIn[]>([]);
  const [loadingCheckIns, setLoadingCheckIns] = useState(false);
  const [capIdSignInInput, setCapIdSignInInput] = useState('');
  const [walkInNameInput, setWalkInNameInput] = useState('');
  const [signingInCapId, setSigningInCapId] = useState(false);
  const [removingCheckInId, setRemovingCheckInId] = useState<string | null>(null);
  const [creatingMeetingDashboard, setCreatingMeetingDashboard] = useState(false);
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

  const todayYmd = useMemo(() => formatYmd(new Date()), []);
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string>(() =>
    formatYmd(new Date())
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    events.forEach((ev) => {
      if (!ev.event_date) return;
      const list = map.get(ev.event_date) || [];
      list.push(ev);
      map.set(ev.event_date, list);
    });
    return map;
  }, [events]);

  const calendarCells = useMemo(() => {
    const { year, month } = calendarMonth;
    const firstDayWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ key: string; day: number | null; ymd: string | null }> = [];

    for (let i = 0; i < firstDayWeekday; i++) {
      cells.push({ key: `pad-start-${i}`, day: null, ymd: null });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const ymd = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(
        2,
        '0'
      )}`;
      cells.push({ key: ymd, day, ymd });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ key: `pad-end-${cells.length}`, day: null, ymd: null });
    }

    const weeks: Array<Array<{ key: string; day: number | null; ymd: string | null }>> =
      [];
    for (let i = 0; i < cells.length; i += 7) {
      weeks.push(cells.slice(i, i + 7));
    }
    return weeks;
  }, [calendarMonth]);

  const monthHeading = useMemo(() => {
    const d = new Date(calendarMonth.year, calendarMonth.month, 1);
    return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }, [calendarMonth]);

  const upcomingEvents = useMemo(
    () => events.filter((ev) => ev.event_date >= todayYmd),
    [events, todayYmd]
  );

  const weeklyMeetingDay = useMemo(() => {
    const raw = squadron?.next_meeting_briefing?.meetingDayOfWeek;
    if (typeof raw === 'number' && raw >= 0 && raw <= 6) return raw;
    const legacyDate = squadron?.next_meeting_briefing?.meetingDate;
    if (legacyDate) {
      const parts = legacyDate.split('-');
      if (parts.length === 3) {
        const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        if (!Number.isNaN(d.getTime())) return d.getDay();
      }
    }
    return 2; // Default Tuesday
  }, [squadron?.next_meeting_briefing]);

  const weeklyMeetingTime = squadron?.next_meeting_briefing?.meetingTime || '18:30 – 20:30';
  const weeklyMeetingLocation = squadron?.next_meeting_briefing?.location || '';

  const getWeeklyCadetUniform = useCallback(
    (ymd: string) => {
      const parts = ymd.split('-');
      const dayOfMonth = parts.length === 3 ? Number(parts[2]) : 1;
      const weekNum = Math.min(5, Math.max(1, Math.ceil(dayOfMonth / 7)));
      const briefing = squadron?.next_meeting_briefing;
      const schedule = briefing?.monthlyUniformSchedule;
      const autoApply = briefing?.autoApplySchedule !== false;
      if (autoApply && Array.isArray(schedule)) {
        const matched = schedule.find((e) => Number(e.week) === weekNum);
        if (matched?.cadetUniform) return normalizeCadetUniform(matched.cadetUniform);
      }
      return normalizeCadetUniform(briefing?.cadetUniform);
    },
    [squadron?.next_meeting_briefing]
  );

  const isWeeklyMeetingDate = useCallback(
    (ymd: string) => {
      const parts = ymd.split('-');
      if (parts.length !== 3) return false;
      const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      return !Number.isNaN(d.getTime()) && d.getDay() === weeklyMeetingDay;
    },
    [weeklyMeetingDay]
  );

  const currentMember = safeMembers.find((m) => m.user_id === currentUserId);
  const isCadetOfficer = isCadetOfficerNameOrRank(currentMember?.full_name);
  const canCreateEvents =
    isAdmin || isDevUser || isCadetOfficer || Boolean(currentMember?.can_create_events);
  const editingEvent = (editingId && events.find((e) => e.id === editingId)) || null;
  const requiredUserId = editingEvent?.created_by || currentUserId;

  const isEventVisibleToUser = useCallback(
    (ev: CalendarEvent) =>
      isDevUser ||
      (Boolean(currentUserId) &&
        Array.isArray(ev.invited_user_ids) &&
        ev.invited_user_ids.includes(currentUserId)),
    [currentUserId, isDevUser]
  );

  const fetchEvents = useCallback(async () => {
    if (!currentUserId) return;
    try {
      setLoading(true);
      let query = supabase
        .from('squadron_calendar_events')
        .select('*')
        .eq('squadron_id', squadronId);

      if (!isDevUser) {
        query = query.contains('invited_user_ids', [currentUserId]);
      }

      const { data, error } = await query.order('event_date', { ascending: true });
      if (error) throw error;
      const visible = (Array.isArray(data) ? data : []).filter(isEventVisibleToUser);
      setEvents(visible);
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to load events.', 'error');
    } finally {
      setLoading(false);
    }
  }, [squadronId, currentUserId, isDevUser, isEventVisibleToUser]);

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

  const fetchEventCheckIns = useCallback(async (calendarEventId: string) => {
    try {
      setLoadingCheckIns(true);
      const { data, error } = await supabase
        .from('squadron_event_checkins')
        .select('*')
        .eq('calendar_event_id', calendarEventId)
        .order('checked_in_at', { ascending: false });
      if (error) throw error;
      setEventCheckIns(Array.isArray(data) ? data : []);
    } catch {
      setEventCheckIns([]);
    } finally {
      setLoadingCheckIns(false);
    }
  }, []);

  useEffect(() => {
    if (!activeEvent?.id) {
      setEventCheckIns([]);
      setCapIdSignInInput('');
      setWalkInNameInput('');
      return;
    }

    void fetchEventCheckIns(activeEvent.id);

    const channel = supabase
      .channel(`event-checkins-${activeEvent.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'squadron_event_checkins',
          filter: `calendar_event_id=eq.${activeEvent.id}`,
        },
        () => {
          void fetchEventCheckIns(activeEvent.id);
        }
      )
      .subscribe();

    return () => {
      try {
        void channel.unsubscribe();
        void supabase.removeChannel(channel);
      } catch {
        // ignore cleanup error
      }
    };
  }, [activeEvent?.id, fetchEventCheckIns]);

  const matchedRosterMember = useMemo(() => {
    const clean = sanitizeCapIdInput(capIdSignInInput);
    if (!clean) return null;
    return safeMembers.find((m) => sanitizeCapIdInput(m.cap_id) === clean) || null;
  }, [capIdSignInInput, safeMembers]);

  const handleSignInWithCapId = async (
    targetEvent: CalendarEvent,
    overrideCapId?: string,
    overrideMember?: SquadronMember | null
  ) => {
    const cleanCapId = sanitizeCapIdInput(overrideCapId ?? capIdSignInInput);
    if (!isValidCapId(cleanCapId)) {
      showAppAlert(
        'Invalid CAP ID',
        'Enter a valid 6-digit Civil Air Patrol ID (CAPID) to sign in.',
        'error'
      );
      return;
    }

    const rosterMatch =
      overrideMember ||
      safeMembers.find((m) => sanitizeCapIdInput(m.cap_id) === cleanCapId) ||
      null;

    const resolvedName =
      rosterMatch?.full_name ||
      walkInNameInput.trim() ||
      `CAPID #${cleanCapId}`;

    try {
      setSigningInCapId(true);
      const payload = {
        squadron_id: squadronId,
        calendar_event_id: targetEvent.id,
        user_id: rosterMatch?.user_id || null,
        cap_id: cleanCapId,
        member_name: resolvedName,
        checked_in_by: currentUserId || null,
        checked_in_at: new Date().toISOString(),
      };

      const { data, error } = await supabase
        .from('squadron_event_checkins')
        .upsert(payload, { onConflict: 'calendar_event_id,cap_id' })
        .select()
        .single();
      if (error) throw error;

      if (data) {
        setEventCheckIns((prev) => {
          const rest = prev.filter((c) => c.cap_id !== data.cap_id);
          return [data, ...rest];
        });
      }

      if (!overrideCapId) {
        setCapIdSignInInput('');
        setWalkInNameInput('');
      }
      showToast({
        title: 'Signed in',
        description: `${resolvedName} · CAPID #${cleanCapId}`,
        tone: 'success',
      });
    } catch (err: any) {
      showAppAlert(
        'Sign-In Failed',
        err?.message || 'Unable to record CAP ID sign-in.',
        'error'
      );
    } finally {
      setSigningInCapId(false);
    }
  };

  const handleRemoveCheckIn = async (checkIn: EventCheckIn) => {
    try {
      setRemovingCheckInId(checkIn.id);
      const { error } = await supabase
        .from('squadron_event_checkins')
        .delete()
        .eq('id', checkIn.id);
      if (error) throw error;
      setEventCheckIns((prev) => prev.filter((c) => c.id !== checkIn.id));
      showToast({ title: 'Sign-in removed', description: checkIn.member_name, tone: 'info' });
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Could not remove sign-in.', 'error');
    } finally {
      setRemovingCheckInId(null);
    }
  };

  const handleCopySignInRoster = async (ev: CalendarEvent) => {
    if (eventCheckIns.length === 0) {
      showToast({ title: 'Sign-in log is empty', tone: 'info' });
      return;
    }
    const lines = [
      `${ev.name.toUpperCase()} — CAPID SIGN-IN LOG`,
      `Date: ${formatDisplayDate(ev.event_date)} (${ev.event_time})`,
      `Total Signed In: ${eventCheckIns.length}`,
      '----------------------------------------',
      ...eventCheckIns.map((c, idx) => {
        const ts = new Date(c.checked_in_at).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        return `${idx + 1}. [${c.cap_id}] ${c.member_name} — ${ts}`;
      }),
    ];
    await Clipboard.setStringAsync(lines.join('\n'));
    showToast({
      title: 'Sign-in log copied',
      description: `${eventCheckIns.length} CAPID records on the clipboard`,
      tone: 'success',
    });
  };

  const handleOpenOrCreateWeeklyMeetingDashboard = async (targetDateYmd: string) => {
    const uod = getWeeklyCadetUniform(targetDateYmd);
    const existingOnDate = (eventsByDate.get(targetDateYmd) || []).find((ev) =>
      ev.name.toLowerCase().includes('weekly') ||
      ev.name.toLowerCase().includes('meeting')
    );
    if (existingOnDate) {
      setActiveEvent({ id: existingOnDate.id, name: existingOnDate.name });
      return;
    }

    try {
      setCreatingMeetingDashboard(true);
      const allIds = Array.from(
        new Set([...safeMembers.map((m) => m.user_id), currentUserId].filter(Boolean))
      );
      const { data, error } = await supabase
        .from('squadron_calendar_events')
        .insert({
          squadron_id: squadronId,
          created_by: currentUserId,
          name: `Weekly Squadron Meeting (${uod})`,
          event_date: targetDateYmd,
          event_time: weeklyMeetingTime,
          location: weeklyMeetingLocation || null,
          description: `Regular weekly squadron meeting • Cadet Uniform of the Day: ${uod}`,
          invited_user_ids: allIds,
        })
        .select()
        .single();
      if (error) throw error;
      if (data) {
        setEvents((prev) =>
          [...prev, data].sort((a, b) => a.event_date.localeCompare(b.event_date))
        );
        setActiveEvent({ id: data.id, name: data.name });
      }
    } catch (err: any) {
      showAppAlert(
        'Unable to Open Dashboard',
        err?.message || 'Could not initialize the weekly meeting dashboard.',
        'error'
      );
    } finally {
      setCreatingMeetingDashboard(false);
    }
  };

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
              onPress={() => confirmDeleteEvent && handleDeleteEvent(confirmDeleteEvent.id)}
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
              {editingId ? 'Edit Event' : 'Schedule Squadron Event'}
            </Text>
            <Text style={styles.modalSubtitle}>
              {editingId
                ? 'Update event details or adjust invited personnel.'
                : 'Invited personnel and you will see this event on your schedule.'}
            </Text>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Event Name</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g., Weekly Squadron Meeting, FTX, Aerospace Night..."
                placeholderTextColor={THEME.textMuted}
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
                    <AnimatedButton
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
                    </AnimatedButton>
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
                    <AnimatedButton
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
                    </AnimatedButton>
                  );
                })}
              </ScrollView>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Location (Optional)</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g., Squadron Headquarters, Hangar 2..."
                placeholderTextColor={THEME.textMuted}
                value={location}
                onChangeText={setLocation}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Details / Uniform (Optional)</Text>
              <TextInput
                style={[styles.textInput, { minHeight: 60 }]}
                placeholder="e.g., Uniform: OCPs / Blues / PT, bring hydration pack..."
                placeholderTextColor={THEME.textMuted}
                multiline
                value={description}
                onChangeText={setDescription}
              />
            </View>

            <View style={styles.inviteHeaderRow}>
              <Text style={styles.inputLabel}>
                Invited Personnel ({selectedInvitees.size}/{safeMembers.length})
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
                const isLocked = member.user_id === requiredUserId;
                const isSelected = isLocked || selectedInvitees.has(member.user_id);
                return (
                  <AnimatedButton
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
                  </AnimatedButton>
                );
              })}
            </View>

            <View style={styles.modalFooter}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                style={styles.cancelBtn}
                onPress={() => {
                  setModalVisible(false);
                  setEditingId(null);
                }}
                disabled={saving}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={3}
                style={styles.submitBtn}
                onPress={handleSaveEvent}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator size="small" color={THEME.textOnDark} />
                ) : (
                  <Text style={styles.submitBtnText}>
                    {editingId ? 'Save Changes' : 'Create Event'}
                  </Text>
                )}
              </AnimatedButton>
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
    const isInvitedParticipant = isDevUser || invitedIds.includes(currentUserId);
    const canRequestAttendance =
      isInvitedParticipant ||
      activeEvent.created_by === currentUserId ||
      isAdmin ||
      Boolean(currentMember?.can_create_events);
    const canModifyEvent =
      isAdmin || isDevUser || isCadetOfficer || activeEvent.created_by === currentUserId;
    const canManageCheckIns =
      canModifyEvent || Boolean(currentMember?.can_create_events);
    const hasAttendance = Boolean(activeEvent.attendance_event_id);
    const rsvpMap = new Map<string, EventResponse['status']>();
    eventResponses.forEach((r) => rsvpMap.set(r.user_id, r.status));

    const checkInByUserId = new Map<string, EventCheckIn>();
    const checkInByCapId = new Map<string, EventCheckIn>();
    eventCheckIns.forEach((ci) => {
      if (ci.user_id) checkInByUserId.set(ci.user_id, ci);
      if (ci.cap_id) checkInByCapId.set(sanitizeCapIdInput(ci.cap_id), ci);
    });

    const myCapId = sanitizeCapIdInput(currentMember?.cap_id);
    const myCheckIn =
      checkInByUserId.get(currentUserId) ||
      (myCapId ? checkInByCapId.get(myCapId) : undefined);

    return (
      <View style={styles.container}>
        <View style={styles.dashboardTopBar}>
          <AnimatedButton
            elevated
            shadowOffset={2}
            onPress={() => setActiveEvent(null)}
            style={styles.backMenuBtn}
          >
            <Text style={styles.backMenuBtnText}>← All Events</Text>
          </AnimatedButton>
          {canModifyEvent && (
            <View style={styles.dashboardTopActions}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => openEditModal(activeEvent)}
                style={styles.editBtn}
              >
                <Text style={styles.editBtnText}>Edit</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={2}
                disabled={deletingEventId === activeEvent.id}
                onPress={() => setConfirmDeleteEvent(activeEvent)}
                style={styles.deleteBtn}
              >
                {deletingEventId === activeEvent.id ? (
                  <ActivityIndicator size="small" color={THEME.terracottaDark} />
                ) : (
                  <Text style={styles.deleteBtnText}>Delete</Text>
                )}
              </AnimatedButton>
            </View>
          )}
        </View>

        <View style={[styles.dashboardHeroCard, isNarrow && { padding: 14 }]}>
          <View style={styles.badgeRow}>
            <View style={styles.dashboardModeBadge}>
              <Text style={styles.dashboardModeBadgeText}>EVENT DASHBOARD</Text>
            </View>
            <View style={styles.signedInSummaryPill}>
              <Text style={styles.signedInSummaryPillText}>
                ✓ {eventCheckIns.length} Signed In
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
                {hasAttendance ? '✓ Attendance Requested' : 'Attendance Not Requested'}
              </Text>
            </View>
          </View>
          <Text style={[styles.dashboardTitle, isNarrow && { fontSize: 19 }]}>
            {activeEvent.name}
          </Text>
          <Text style={styles.dashboardMeta}>
            Date: {formatDisplayDate(activeEvent.event_date)}
          </Text>
          <Text style={styles.dashboardMetaSub}>Time: {activeEvent.event_time}</Text>
          {Boolean(activeEvent.location) && (
            <Text style={styles.dashboardLocation}>Location: {activeEvent.location}</Text>
          )}
          {Boolean(activeEvent.description) && (
            <View style={styles.descriptionBox}>
              <Text style={styles.descriptionText}>{activeEvent.description}</Text>
            </View>
          )}
          {(hasAttendance || canRequestAttendance || Boolean(myCapId)) && (
            <View style={styles.dashboardActionStrip}>
              {Boolean(myCapId) && !myCheckIn && (
                <AnimatedButton
                  disabled={signingInCapId}
                  onPress={() =>
                    handleSignInWithCapId(activeEvent, myCapId, currentMember)
                  }
                  style={styles.selfCheckInBtn}
                >
                  <Text style={styles.selfCheckInBtnText}>
                    ✓ Sign Myself In (CAPID #{myCapId})
                  </Text>
                </AnimatedButton>
              )}
              {Boolean(myCheckIn) && (
                <View style={styles.alreadySignedInPill}>
                  <Text style={styles.alreadySignedInPillText}>
                    ✓ Signed In (#{myCheckIn?.cap_id})
                  </Text>
                </View>
              )}
              {hasAttendance ? (
                <AnimatedButton
                  elevated
                  shadowOffset={3}
                  onPress={() => onNavigateToAttendance?.()}
                  style={[
                    styles.viewAttendanceBtn,
                    isNarrow && { width: '100%', alignItems: 'center' },
                  ]}
                >
                  <Text style={styles.viewAttendanceBtnText}>Open in Attendance Tab →</Text>
                </AnimatedButton>
              ) : (
                canRequestAttendance && (
                  <AnimatedButton
                    elevated
                    shadowOffset={3}
                    disabled={requestingAttendance}
                    onPress={() => handleRequestAttendance(activeEvent)}
                    style={[
                      styles.requestAttendanceBtn,
                      isNarrow && { width: '100%' },
                    ]}
                  >
                    {requestingAttendance ? (
                      <ActivityIndicator size="small" color={THEME.textOnDark} />
                    ) : (
                      <Text style={styles.requestAttendanceBtnText}>
                        Request Attendance ({invitedIds.length}{' '}
                        {invitedIds.length === 1 ? 'Person' : 'People'})
                      </Text>
                    )}
                  </AnimatedButton>
                )
              )}
            </View>
          )}
        </View>

        {/* CAP ID Event Sign-In Kiosk & Live Attendance Log */}
        <View style={[styles.kioskCard, isNarrow && { padding: 14 }]}>
          <View style={styles.kioskHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.kioskOverline}>CAPID SIGN-IN DESK</Text>
              <Text style={styles.kioskTitle}>
                Sign Personnel In With CAP ID ({eventCheckIns.length}/
                {Math.max(invitedIds.length, eventCheckIns.length)})
              </Text>
              <Text style={styles.kioskSubtitle}>
                {canManageCheckIns
                  ? 'Type or scan any member’s 6-digit CAP ID and press Enter to check them into this event.'
                  : 'Enter your 6-digit CAP ID to sign in for this event.'}
              </Text>
            </View>
            <AnimatedButton
              onPress={() => handleCopySignInRoster(activeEvent)}
              style={styles.exportRosterBtn}
            >
              <Text style={styles.exportRosterBtnText}>Copy Sign-In Log</Text>
            </AnimatedButton>
          </View>

          <View style={styles.kioskInputRow}>
            <View style={{ flex: 1, minWidth: 190 }}>
              <TextInput
                style={styles.kioskCapIdInput}
                value={capIdSignInInput}
                onChangeText={(txt) => setCapIdSignInInput(sanitizeCapIdInput(txt))}
                placeholder="Enter 6-digit CAP ID (e.g. 654321)"
                placeholderTextColor={THEME.textMuted}
                keyboardType="number-pad"
                maxLength={8}
                onSubmitEditing={() => handleSignInWithCapId(activeEvent)}
              />
            </View>
            {canManageCheckIns &&
              isValidCapId(capIdSignInInput) &&
              !matchedRosterMember && (
                <View style={{ flex: 1, minWidth: 190 }}>
                  <TextInput
                    style={styles.kioskWalkInInput}
                    value={walkInNameInput}
                    onChangeText={setWalkInNameInput}
                    placeholder="Visitor / Walk-in Name & Rank (optional)"
                    placeholderTextColor={THEME.textMuted}
                    onSubmitEditing={() => handleSignInWithCapId(activeEvent)}
                  />
                </View>
              )}
            <AnimatedButton
              disabled={signingInCapId || !isValidCapId(capIdSignInInput)}
              onPress={() => handleSignInWithCapId(activeEvent)}
              style={styles.kioskSubmitBtn}
            >
              {signingInCapId ? (
                <ActivityIndicator size="small" color={THEME.textOnDark} />
              ) : (
                <Text style={styles.kioskSubmitBtnText}>Sign In →</Text>
              )}
            </AnimatedButton>
          </View>

          {capIdSignInInput.length > 0 && (
            <View
              style={[
                styles.matchPreviewBar,
                matchedRosterMember
                  ? styles.matchPreviewFound
                  : styles.matchPreviewExternal,
              ]}
            >
              <Text
                style={[
                  styles.matchPreviewText,
                  matchedRosterMember
                    ? styles.matchPreviewTextFound
                    : styles.matchPreviewTextExternal,
                ]}
              >
                {matchedRosterMember
                  ? `✓ Matched Squadron Member: ${matchedRosterMember.full_name} (CAPID #${matchedRosterMember.cap_id})`
                  : isValidCapId(capIdSignInInput)
                  ? `CAPID #${capIdSignInInput} is not linked to a squadron profile yet — will sign in as visitor / walk-in.`
                  : 'Keep typing 6-digit CAP ID...'}
              </Text>
            </View>
          )}

          {loadingCheckIns ? (
            <View style={{ paddingVertical: 14, alignItems: 'center' }}>
              <ActivityIndicator size="small" color={THEME.olive} />
            </View>
          ) : eventCheckIns.length > 0 ? (
            <View style={styles.checkInLogSection}>
              <Text style={styles.checkInLogHeading}>
                SIGNED-IN ROSTER ({eventCheckIns.length})
              </Text>
              {eventCheckIns.map((ci) => {
                const canRemoveThis =
                  canManageCheckIns || ci.user_id === currentUserId;
                const timeFormatted = new Date(ci.checked_in_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                return (
                  <View key={ci.id} style={styles.checkInRow}>
                    <View style={styles.checkInCapIdTag}>
                      <Text style={styles.checkInCapIdTagText}>#{ci.cap_id}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.checkInMemberName} numberOfLines={1}>
                        {ci.member_name}
                      </Text>
                      <Text style={styles.checkInTimeMeta}>
                        Signed in at {timeFormatted}
                      </Text>
                    </View>
                    {canRemoveThis && (
                      <AnimatedButton
                        disabled={removingCheckInId === ci.id}
                        onPress={() => handleRemoveCheckIn(ci)}
                        style={styles.undoCheckInBtn}
                      >
                        <Text style={styles.undoCheckInBtnText}>Undo</Text>
                      </AnimatedButton>
                    )}
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>

        <View style={[styles.dashboardSectionCard, isNarrow && { padding: 14 }]}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>
              Event Personnel ({invitedIds.length})
            </Text>
            {loadingResponses && <ActivityIndicator size="small" color={THEME.olive} />}
          </View>
          {invitedIds.length === 0 ? (
            <Text style={styles.emptyPeopleText}>
              No members were added to this event.
            </Text>
          ) : (
            invitedIds.map((uid) => {
              const member = safeMembers.find((m) => m.user_id === uid);
              const rsvp = rsvpMap.get(uid);
              const memberCapId = sanitizeCapIdInput(member?.cap_id);
              const checkedInRecord =
                checkInByUserId.get(uid) ||
                (memberCapId ? checkInByCapId.get(memberCapId) : undefined);

              return (
                <View key={uid} style={styles.personRow}>
                  <View style={styles.personInfo}>
                    <View style={styles.personNameLine}>
                      <Text style={styles.personName} numberOfLines={2}>
                        {member ? member.full_name : 'Squadron Member'}
                      </Text>
                      {Boolean(memberCapId) ? (
                        <View style={styles.personCapIdBadge}>
                          <Text style={styles.personCapIdBadgeText}>
                            CAPID #{memberCapId}
                          </Text>
                        </View>
                      ) : (
                        <View style={styles.personNoCapIdBadge}>
                          <Text style={styles.personNoCapIdBadgeText}>No CAPID</Text>
                        </View>
                      )}
                    </View>
                    {Boolean(member?.email) && (
                      <Text style={styles.personEmail} numberOfLines={1}>
                        {member?.email}
                      </Text>
                    )}
                  </View>

                  <View style={styles.personRightBadges}>
                    {checkedInRecord ? (
                      <View style={styles.checkedInPill}>
                        <Text style={styles.checkedInPillText}>✓ Signed In</Text>
                      </View>
                    ) : canManageCheckIns && Boolean(memberCapId) ? (
                      <AnimatedButton
                        disabled={signingInCapId}
                        onPress={() =>
                          handleSignInWithCapId(activeEvent, memberCapId, member)
                        }
                        style={styles.quickSignInMemberBtn}
                      >
                        <Text style={styles.quickSignInMemberBtnText}>
                          Sign In #{memberCapId}
                        </Text>
                      </AnimatedButton>
                    ) : null}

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

  const openCreateModalForDate = (targetDate?: string) => {
    setEditingId(null);
    setEventName('');
    setEventDate(targetDate || selectedCalendarDate || todayYmd);
    setStartTime('18:30');
    setEndTime('20:30');
    setLocation('');
    setDescription('');
    const allIds = new Set(safeMembers.map((m) => m.user_id));
    if (currentUserId) allIds.add(currentUserId);
    setSelectedInvitees(allIds);
    setModalVisible(true);
  };

  const renderEventCard = (ev: CalendarEvent) => {
    const peopleCount = Array.isArray(ev.invited_user_ids)
      ? ev.invited_user_ids.length
      : 0;
    const hasAttendance = Boolean(ev.attendance_event_id);
    return (
      <AnimatedButton
        key={ev.id}
        elevated
        shadowOffset={3}
        onPress={() => setActiveEvent({ id: ev.id, name: ev.name })}
        style={styles.eventCard}
      >
        <View style={styles.eventCardTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.eventCardTitle}>{ev.name}</Text>
            <Text style={styles.eventCardMeta}>
              {formatDisplayDate(ev.event_date)} • {ev.event_time}
            </Text>
            {Boolean(ev.location) && (
              <Text style={styles.eventCardLocation}>Location: {ev.location}</Text>
            )}
          </View>
          <Text style={styles.openDashboardChevron}>Event Dashboard →</Text>
        </View>
        <View style={styles.eventCardFooter}>
          <View style={styles.peopleCountPill}>
            <Text style={styles.peopleCountText}>
              {peopleCount} {peopleCount === 1 ? 'Person' : 'People'}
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
              {hasAttendance ? '✓ Attendance Requested' : 'RSVP Not Sent'}
            </Text>
          </View>
        </View>
      </AnimatedButton>
    );
  };

  const shiftMonth = (delta: number) => {
    setCalendarMonth((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const jumpToToday = () => {
    const now = new Date();
    setCalendarMonth({ year: now.getFullYear(), month: now.getMonth() });
    setSelectedCalendarDate(formatYmd(now));
  };

  const selectedDateEvents = eventsByDate.get(selectedCalendarDate) || [];
  const selectedDateIsWeeklyMeeting = isWeeklyMeetingDate(selectedCalendarDate);

  const numCalendarWeeks = Math.max(4, calendarCells.length);
  const computedDayCellMinHeight = isNarrow
    ? 64
    : Math.max(96, Math.floor((height - 290) / numCalendarWeeks));

  const WEEKDAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Squadron Calendar &amp; Schedule</Text>
          <Text style={styles.subtitle}>
            {isDevUser
              ? 'All scheduled events in this squadron (Dev Access).'
              : 'Interactive unit calendar showing events you are assigned to.'}
          </Text>
        </View>
        <View style={styles.headerActionsGroup}>
          <View style={styles.viewModeToggle}>
            <AnimatedButton
              onPress={() => setViewMode('calendar')}
              style={[
                styles.viewModeBtn,
                viewMode === 'calendar' && styles.viewModeBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.viewModeText,
                  viewMode === 'calendar' && styles.viewModeTextActive,
                ]}
              >
                Calendar
              </Text>
            </AnimatedButton>
            <AnimatedButton
              onPress={() => setViewMode('list')}
              style={[
                styles.viewModeBtn,
                viewMode === 'list' && styles.viewModeBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.viewModeText,
                  viewMode === 'list' && styles.viewModeTextActive,
                ]}
              >
                List ({events.length})
              </Text>
            </AnimatedButton>
          </View>
          {canCreateEvents && (
            <AnimatedButton
              elevated
              shadowOffset={3}
              onPress={() => openCreateModalForDate()}
              style={styles.createBtn}
            >
              <Text style={styles.createBtnText}>+ Create Event</Text>
            </AnimatedButton>
          )}
        </View>
      </View>

      {loading ? (
        <View style={styles.centeredBox}>
          <SkeletonStack count={2} />
        </View>
      ) : viewMode === 'calendar' ? (
        <>
          <View style={[styles.calendarCard, isNarrow && { padding: 10 }]}>
            <View style={styles.calendarTopBar}>
              <View style={styles.calendarNavBtns}>
                <AnimatedButton
                  elevated
                  shadowOffset={2}
                  onPress={() => shiftMonth(-1)}
                  style={styles.calNavBtn}
                >
                  <Text style={styles.calNavBtnText}>‹ Prev</Text>
                </AnimatedButton>
                <AnimatedButton
                  elevated
                  shadowOffset={2}
                  onPress={jumpToToday}
                  style={styles.calTodayBtn}
                >
                  <Text style={styles.calTodayBtnText}>Today</Text>
                </AnimatedButton>
                <AnimatedButton
                  elevated
                  shadowOffset={2}
                  onPress={() => shiftMonth(1)}
                  style={styles.calNavBtn}
                >
                  <Text style={styles.calNavBtnText}>Next ›</Text>
                </AnimatedButton>
              </View>
              <Text style={styles.calendarMonthTitle}>{monthHeading}</Text>
            </View>

            <View style={styles.weekdayRow}>
              {WEEKDAY_HEADERS.map((wd) => (
                <View key={wd} style={styles.weekdayCell}>
                  <Text style={styles.weekdayText}>{wd}</Text>
                </View>
              ))}
            </View>

            <View style={styles.calendarGrid}>
              {calendarCells.map((week, wIdx) => (
                <View key={`week-${wIdx}`} style={styles.calendarWeekRow}>
                  {week.map((cell) => {
                    if (!cell.ymd || cell.day === null) {
                      return (
                        <View
                          key={cell.key}
                          style={[
                            styles.dayCellEmpty,
                            { minHeight: computedDayCellMinHeight },
                          ]}
                        />
                      );
                    }
                    const dayEvents = eventsByDate.get(cell.ymd) || [];
                    const isWeeklyMtg = isWeeklyMeetingDate(cell.ymd);
                    const weeklyUod = isWeeklyMtg ? getWeeklyCadetUniform(cell.ymd) : null;
                    const isSelected = selectedCalendarDate === cell.ymd;
                    const isToday = todayYmd === cell.ymd;

                    return (
                      <AnimatedButton
                        key={cell.key}
                        onPress={() => setSelectedCalendarDate(cell.ymd!)}
                        outerStyle={styles.dayCellOuter}
                        style={[
                          styles.dayCell,
                          { minHeight: computedDayCellMinHeight },
                          isNarrow && styles.dayCellNarrow,
                          isWeeklyMtg && styles.dayCellWeeklyMtg,
                          isToday && styles.dayCellToday,
                          isSelected && styles.dayCellSelected,
                        ]}
                      >
                        <View style={styles.dayCellHeader}>
                          <Text
                            style={[
                              styles.dayNumber,
                              isToday && styles.dayNumberToday,
                              isSelected && styles.dayNumberSelected,
                            ]}
                          >
                            {cell.day}
                          </Text>
                          {dayEvents.length > 0 && (
                            <View
                              style={[
                                styles.dayCountBadge,
                                isSelected && styles.dayCountBadgeSelected,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.dayCountBadgeText,
                                  isSelected && styles.dayCountBadgeTextSelected,
                                ]}
                              >
                                {dayEvents.length}
                              </Text>
                            </View>
                          )}
                        </View>

                        {!isNarrow && isWeeklyMtg && (
                          <View
                            style={[
                              styles.weeklyMtgChip,
                              isSelected && styles.dayEventChipSelected,
                            ]}
                          >
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.weeklyMtgChipText,
                                isSelected && styles.dayEventChipTextSelected,
                              ]}
                            >
                              Weekly Mtg{weeklyUod ? ` • ${weeklyUod}` : ''}
                            </Text>
                          </View>
                        )}

                        {!isNarrow &&
                          dayEvents.slice(0, isWeeklyMtg ? 1 : 2).map((ev) => (
                            <View
                              key={ev.id}
                              style={[
                                styles.dayEventChip,
                                isSelected && styles.dayEventChipSelected,
                              ]}
                            >
                              <Text
                                numberOfLines={1}
                                style={[
                                  styles.dayEventChipText,
                                  isSelected && styles.dayEventChipTextSelected,
                                ]}
                              >
                                {ev.name}
                              </Text>
                            </View>
                          ))}

                        {isNarrow && (isWeeklyMtg || dayEvents.length > 0) && (
                          <View style={styles.mobileDotRow}>
                            {isWeeklyMtg && (
                              <View
                                style={[
                                  styles.mobileWeeklyDot,
                                  isSelected && styles.mobileEventDotSelected,
                                ]}
                              />
                            )}
                            {dayEvents.slice(0, 2).map((ev) => (
                              <View
                                key={ev.id}
                                style={[
                                  styles.mobileEventDot,
                                  isSelected && styles.mobileEventDotSelected,
                                ]}
                              />
                            ))}
                          </View>
                        )}

                        {!isNarrow && dayEvents.length > (isWeeklyMtg ? 1 : 2) && (
                          <Text
                            style={[
                              styles.moreEventsHint,
                              isSelected && styles.dayNumberSelected,
                            ]}
                          >
                            +{dayEvents.length - (isWeeklyMtg ? 1 : 2)} more
                          </Text>
                        )}
                      </AnimatedButton>
                    );
                  })}
                </View>
              ))}
            </View>
          </View>

          <View style={styles.selectedDateSection}>
            <View style={styles.selectedDateHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.selectedDateOverline}>SELECTED DATE</Text>
                <Text style={styles.selectedDateTitle}>
                  {formatDisplayDate(selectedCalendarDate)}
                </Text>
              </View>
              {canCreateEvents && (
                <AnimatedButton
                  elevated
                  shadowOffset={2}
                  onPress={() => openCreateModalForDate(selectedCalendarDate)}
                  style={styles.scheduleOnDateBtn}
                >
                  <Text style={styles.scheduleOnDateBtnText}>+ Add on This Day</Text>
                </AnimatedButton>
              )}
            </View>

            {selectedDateIsWeeklyMeeting && (
              <View style={styles.weeklyMeetingSummaryCard}>
                <View style={styles.weeklyMeetingTopSplit}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.weeklyMeetingBadgeRow}>
                      <View style={styles.weeklyMeetingTag}>
                        <Text style={styles.weeklyMeetingTagText}>
                          WEEKLY SQUADRON MEETING
                        </Text>
                      </View>
                      <View style={styles.weeklyUodTag}>
                        <Text style={styles.weeklyUodTagText}>
                          Cadet UOD: {getWeeklyCadetUniform(selectedCalendarDate)}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.weeklyMeetingCardTitle}>
                      Regular Weekly Meeting ({WEEKDAY_HEADERS[weeklyMeetingDay]}s)
                    </Text>
                    <Text style={styles.weeklyMeetingCardMeta}>
                      {weeklyMeetingTime}
                      {weeklyMeetingLocation ? ` • ${weeklyMeetingLocation}` : ''}
                    </Text>
                  </View>
                  {(canCreateEvents ||
                    (eventsByDate.get(selectedCalendarDate) || []).some(
                      (ev) =>
                        ev.name.toLowerCase().includes('weekly') ||
                        ev.name.toLowerCase().includes('meeting')
                    )) && (
                    <AnimatedButton
                      disabled={creatingMeetingDashboard}
                      onPress={() =>
                        handleOpenOrCreateWeeklyMeetingDashboard(selectedCalendarDate)
                      }
                      style={styles.openMeetingDashboardBtn}
                    >
                      {creatingMeetingDashboard ? (
                        <ActivityIndicator size="small" color={THEME.textOnDark} />
                      ) : (
                        <Text style={styles.openMeetingDashboardBtnText}>
                          Open Sign-In Dashboard →
                        </Text>
                      )}
                    </AnimatedButton>
                  )}
                </View>
              </View>
            )}

            {selectedDateEvents.length === 0 ? (
              !selectedDateIsWeeklyMeeting ? (
                <View style={styles.emptySelectedDateCard}>
                  <Text style={styles.emptySelectedDateText}>
                    No squadron events scheduled on {formatDisplayDate(selectedCalendarDate)}.
                  </Text>
                </View>
              ) : null
            ) : (
              selectedDateEvents.map(renderEventCard)
            )}
          </View>

          <View style={styles.upcomingSection}>
            <Text style={styles.upcomingHeading}>
              Upcoming Events ({upcomingEvents.length})
            </Text>
            {upcomingEvents.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>No Upcoming Events</Text>
                <Text style={styles.emptySubtitle}>
                  {canCreateEvents
                    ? 'Select a date above or tap "+ Create Event" to schedule the next squadron meeting or activity.'
                    : 'Upcoming squadron events you are added to will appear here.'}
                </Text>
              </View>
            ) : (
              upcomingEvents.map(renderEventCard)
            )}
          </View>
        </>
      ) : events.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No Events Scheduled</Text>
          <Text style={styles.emptySubtitle}>
            {canCreateEvents
              ? 'Click "+ Create Event" to schedule a meeting or activity.'
              : 'Events you are invited to will show up here.'}
          </Text>
        </View>
      ) : (
        events.map(renderEventCard)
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
  headerActionsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  viewModeToggle: {
    flexDirection: 'row',
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 7,
    padding: 3,
    gap: 4,
  },
  viewModeBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 7,
  },
  viewModeBtnActive: {
    backgroundColor: THEME.olive,
  },
  viewModeText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
  },
  viewModeTextActive: {
    color: THEME.textOnDark,
  },
  calendarCard: {
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 7,
    padding: 15,
    marginBottom: 16,
  },
  calendarTopBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  calendarNavBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  calNavBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 7,
  },
  calNavBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
  },
  calTodayBtn: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 2,
    borderColor: THEME.ochre,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 7,
  },
  calTodayBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ochreDark,
  },
  calendarMonthTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: THEME.ink,
  },
  weekdayRow: {
    flexDirection: 'row',
    borderBottomWidth: 1.5,
    borderBottomColor: THEME.borderMuted,
    paddingBottom: 8,
    marginBottom: 6,
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
  },
  weekdayText: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.ochreDark,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  calendarGrid: {
    width: '100%',
    gap: 6,
  },
  calendarWeekRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 6,
  },
  dayCellOuter: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
  },
  dayCellEmpty: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    minHeight: 74,
    borderRadius: 7,
    backgroundColor: THEME.bgSubtle,
    opacity: 0.35,
  },
  dayCell: {
    flex: 1,
    width: '100%',
    minHeight: 96,
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1,
    borderColor: THEME.borderMuted,
    borderRadius: 7,
    padding: 8,
    justifyContent: 'flex-start',
  },
  dayCellWeeklyMtg: {
    borderColor: THEME.border,
    backgroundColor: THEME.surfaceMuted,
  },
  dayCellNarrow: {
    minHeight: 52,
    padding: 4,
    alignItems: 'center',
  },
  dayCellToday: {
    backgroundColor: THEME.ochreLight,
    borderColor: THEME.ochre,
    borderWidth: 2,
  },
  dayCellSelected: {
    backgroundColor: THEME.olive,
    borderColor: THEME.ochre,
    borderWidth: 2,
  },
  dayCellHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
  },
  dayNumber: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
  },
  dayNumberToday: {
    color: THEME.ochreDark,
    fontWeight: '900',
  },
  dayNumberSelected: {
    color: THEME.textOnDark,
  },
  dayCountBadge: {
    backgroundColor: THEME.oliveLight,
    borderRadius: 6,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCountBadgeSelected: {
    backgroundColor: THEME.ochre,
  },
  dayCountBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.oliveDark,
  },
  dayCountBadgeTextSelected: {
    color: '#08111F',
  },
  weeklyMtgChip: {
    marginTop: 4,
    backgroundColor: THEME.ochreLight,
    borderWidth: 1,
    borderColor: THEME.ochre,
    borderRadius: 6,
    paddingHorizontal: 4,
    paddingVertical: 1.5,
  },
  weeklyMtgChipText: {
    fontSize: 9,
    fontWeight: '800',
    color: THEME.ochreDark,
  },
  dayEventChip: {
    marginTop: 4,
    backgroundColor: THEME.oliveLight,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  dayEventChipSelected: {
    backgroundColor: 'rgba(8, 17, 31, 0.35)',
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  dayEventChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: THEME.oliveDark,
  },
  dayEventChipTextSelected: {
    color: THEME.textOnDark,
  },
  mobileDotRow: {
    flexDirection: 'row',
    gap: 3,
    marginTop: 5,
  },
  mobileWeeklyDot: {
    width: 6,
    height: 6,
    borderRadius: 1,
    backgroundColor: THEME.ochre,
  },
  mobileEventDot: {
    width: 6,
    height: 6,
    borderRadius: 1,
    backgroundColor: THEME.oliveDark,
  },
  mobileEventDotSelected: {
    backgroundColor: '#FFFFFF',
  },
  moreEventsHint: {
    fontSize: 10,
    fontWeight: '700',
    color: THEME.textSecondary,
    marginTop: 2,
  },
  selectedDateSection: {
    marginBottom: 18,
  },
  selectedDateHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  selectedDateOverline: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.ochreDark,
    letterSpacing: 0.7,
  },
  selectedDateTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: THEME.ink,
  },
  scheduleOnDateBtn: {
    backgroundColor: THEME.oliveLight,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 7,
  },
  scheduleOnDateBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.oliveDark,
  },
  weeklyMeetingSummaryCard: {
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.ochre,
    borderRadius: 7,
    padding: 14,
    marginBottom: 12,
  },
  weeklyMeetingTopSplit: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  openMeetingDashboardBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 1,
    borderColor: '#4C8DFF',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 6,
  },
  openMeetingDashboardBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.textOnDark,
  },
  weeklyMeetingBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 6,
  },
  weeklyMeetingTag: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1,
    borderColor: THEME.ochre,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  weeklyMeetingTagText: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.ochreDark,
    letterSpacing: 0.5,
  },
  weeklyUodTag: {
    backgroundColor: THEME.oliveLight,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  weeklyUodTagText: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.oliveDark,
  },
  weeklyMeetingCardTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: THEME.ink,
  },
  weeklyMeetingCardMeta: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.textSecondary,
    marginTop: 2,
  },
  emptySelectedDateCard: {
    backgroundColor: THEME.surface,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 8,
    padding: 14,
  },
  emptySelectedDateText: {
    fontSize: 13,
    fontWeight: '600',
    color: THEME.textSecondary,
  },
  upcomingSection: {
    marginTop: 4,
  },
  upcomingHeading: {
    fontSize: 16,
    fontWeight: '900',
    color: THEME.ink,
    marginBottom: 10,
  },
  title: { fontSize: 19, fontWeight: '900', color: THEME.ink },
  subtitle: { fontSize: 13, fontWeight: '600', color: THEME.textSecondary, marginTop: 2 },
  createBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 7,
  },
  createBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
  centeredBox: { paddingVertical: 40, alignItems: 'center' },
  emptyCard: {
    backgroundColor: THEME.surface,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 8,
    padding: 30,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
  emptySubtitle: { fontSize: 13, color: THEME.textSecondary, textAlign: 'center' },
  eventCard: {
    backgroundColor: THEME.surface,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 8,
    padding: 16,
    marginBottom: 14,
  },
  eventCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
  },
  eventCardTitle: { fontSize: 17, fontWeight: '900', color: THEME.ink },
  eventCardMeta: { fontSize: 13, fontWeight: '700', color: THEME.oliveDark, marginTop: 3 },
  eventCardLocation: { fontSize: 12, fontWeight: '600', color: THEME.textSecondary, marginTop: 3 },
  openDashboardChevron: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.ochreDark,
    flexShrink: 0,
  },
  eventCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1.5,
    borderTopColor: THEME.borderMuted,
  },
  peopleCountPill: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 7,
  },
  peopleCountText: { fontSize: 12, fontWeight: '800', color: THEME.ink },
  statusPill: {
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 7,
  },
  statusPillSent: { backgroundColor: THEME.mossLight, borderColor: THEME.moss },
  statusPillPending: { backgroundColor: THEME.ochreLight, borderColor: THEME.ochre },
  statusPillText: { fontSize: 12, fontWeight: '800' },
  statusPillSentText: { color: THEME.moss },
  statusPillPendingText: { color: THEME.ochreDark },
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
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 7,
  },
  backMenuBtnText: { fontSize: 13, fontWeight: '800', color: THEME.ink },
  editBtn: {
    backgroundColor: THEME.slateLight,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 7,
  },
  editBtnText: { fontSize: 13, fontWeight: '800', color: THEME.slateDark },
  deleteBtn: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 2,
    borderColor: THEME.terracotta,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 7,
  },
  deleteBtnText: { fontSize: 13, fontWeight: '800', color: THEME.terracottaDark },
  dashboardHeroCard: {
    backgroundColor: THEME.surface,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 8,
    padding: 18,
    marginBottom: 14,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  dashboardModeBadge: {
    backgroundColor: THEME.oliveLight,
    borderWidth: 1,
    borderColor: THEME.olive,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  dashboardModeBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.oliveDark,
    letterSpacing: 0.6,
  },
  signedInSummaryPill: {
    backgroundColor: THEME.mossLight,
    borderWidth: 1,
    borderColor: THEME.moss,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  signedInSummaryPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#6EE7B7',
  },
  selfCheckInBtn: {
    backgroundColor: THEME.moss,
    borderWidth: 1,
    borderColor: '#34D399',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 7,
  },
  selfCheckInBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.textOnDark,
  },
  alreadySignedInPill: {
    backgroundColor: THEME.mossLight,
    borderWidth: 1,
    borderColor: THEME.moss,
    paddingVertical: 9,
    paddingHorizontal: 13,
    borderRadius: 7,
    justifyContent: 'center',
  },
  alreadySignedInPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#6EE7B7',
  },
  kioskCard: {
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 7,
    padding: 16,
    marginBottom: 14,
  },
  kioskHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
  },
  kioskOverline: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.ochreDark,
    letterSpacing: 0.8,
  },
  kioskTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: THEME.ink,
    marginTop: 2,
  },
  kioskSubtitle: {
    fontSize: 12,
    color: THEME.textSecondary,
    marginTop: 3,
    lineHeight: 18,
  },
  exportRosterBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6,
  },
  exportRosterBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.ink,
  },
  kioskInputRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  kioskCapIdInput: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 6,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 1.5,
    color: THEME.ink,
  },
  kioskWalkInInput: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '600',
    color: THEME.ink,
  },
  kioskSubmitBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 1,
    borderColor: '#4C8DFF',
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kioskSubmitBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.textOnDark,
  },
  matchPreviewBar: {
    marginTop: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
  },
  matchPreviewFound: {
    backgroundColor: THEME.mossLight,
    borderColor: THEME.moss,
  },
  matchPreviewExternal: {
    backgroundColor: THEME.ochreLight,
    borderColor: THEME.ochre,
  },
  matchPreviewText: {
    fontSize: 12,
    fontWeight: '700',
  },
  matchPreviewTextFound: {
    color: '#6EE7B7',
  },
  matchPreviewTextExternal: {
    color: THEME.ochreDark,
  },
  checkInLogSection: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: THEME.borderMuted,
  },
  checkInLogHeading: {
    fontSize: 11,
    fontWeight: '900',
    color: THEME.textSecondary,
    letterSpacing: 0.7,
    marginBottom: 8,
  },
  checkInRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: THEME.borderMuted,
  },
  checkInCapIdTag: {
    backgroundColor: THEME.oliveLight,
    borderWidth: 1,
    borderColor: THEME.olive,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  checkInCapIdTagText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.oliveDark,
    letterSpacing: 0.5,
  },
  checkInMemberName: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.ink,
  },
  checkInTimeMeta: {
    fontSize: 11,
    color: THEME.textMuted,
    marginTop: 1,
  },
  undoCheckInBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  undoCheckInBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.textSecondary,
  },
  personNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  personCapIdBadge: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  personCapIdBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.textSecondary,
    letterSpacing: 0.4,
  },
  personNoCapIdBadge: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.borderMuted,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  personNoCapIdBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: THEME.textMuted,
  },
  personRightBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  checkedInPill: {
    backgroundColor: THEME.mossLight,
    borderWidth: 1,
    borderColor: THEME.moss,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  checkedInPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#6EE7B7',
  },
  quickSignInMemberBtn: {
    backgroundColor: THEME.oliveLight,
    borderWidth: 1,
    borderColor: THEME.olive,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
  },
  quickSignInMemberBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.oliveDark,
  },
  dashboardTitle: { fontSize: 21, fontWeight: '900', color: THEME.ink },
  dashboardMeta: { fontSize: 14, fontWeight: '700', color: THEME.oliveDark, marginTop: 6 },
  dashboardMetaSub: { fontSize: 14, fontWeight: '700', color: THEME.ink, marginTop: 3 },
  dashboardLocation: { fontSize: 13, fontWeight: '600', color: THEME.textSecondary, marginTop: 5 },
  descriptionBox: {
    backgroundColor: THEME.bgSubtle,
    borderRadius: 7,
    padding: 12,
    marginTop: 12,
    borderWidth: 1.5,
    borderColor: THEME.border,
  },
  descriptionText: { fontSize: 14, color: THEME.ink, lineHeight: 20, fontWeight: '500' },
  dashboardActionStrip: {
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: 1.5,
    borderTopColor: THEME.borderMuted,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  requestAttendanceBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 7,
    alignItems: 'center',
  },
  requestAttendanceBtnText: { color: THEME.textOnDark, fontSize: 14, fontWeight: '800' },
  viewAttendanceBtn: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 2,
    borderColor: THEME.ochre,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 7,
  },
  viewAttendanceBtnText: { color: THEME.ochreDark, fontSize: 13, fontWeight: '800' },
  dashboardSectionCard: {
    backgroundColor: THEME.surface,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 8,
    padding: 16,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionHeading: { fontSize: 16, fontWeight: '900', color: THEME.ink },
  emptyPeopleText: { fontSize: 13, color: THEME.textMuted, fontStyle: 'italic' },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: THEME.borderMuted,
  },
  personInfo: { flex: 1, minWidth: 0 },
  personName: { fontSize: 14, fontWeight: '800', color: THEME.ink },
  personEmail: { fontSize: 12, fontWeight: '600', color: THEME.textMuted, marginTop: 1 },
  rsvpBadge: {
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 7,
    flexShrink: 0,
  },
  rsvpYes: { backgroundColor: THEME.mossLight, borderColor: THEME.moss },
  rsvpYesText: { color: THEME.moss },
  rsvpNo: { backgroundColor: THEME.terracottaLight, borderColor: THEME.terracotta },
  rsvpNoText: { color: THEME.terracottaDark },
  rsvpMaybe: { backgroundColor: THEME.ochreLight, borderColor: THEME.ochre },
  rsvpMaybeText: { color: THEME.ochreDark },
  rsvpNa: { backgroundColor: THEME.surfaceMuted },
  rsvpNaText: { color: THEME.textSecondary },
  rsvpBadgeText: { fontSize: 11, fontWeight: '800' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(4, 10, 20, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  modalCard: {
    width: '100%',
    maxWidth: 490,
    backgroundColor: THEME.surface,
    borderRadius: 8,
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
    borderRadius: 8,
    padding: 20,
    borderWidth: 2,
    borderColor: THEME.border,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  modalTitle: { fontSize: 19, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
  modalSubtitle: { fontSize: 13, color: THEME.textSecondary, marginBottom: 16 },
  inputGroup: { marginBottom: 14 },
  inputLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ochreDark,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  subFieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.textSecondary,
    marginBottom: 4,
  },
  twoColRow: { flexDirection: 'row', gap: 10 },
  textInput: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 7,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '600',
    color: THEME.ink,
  },
  presetChipRow: { flexDirection: 'row', marginTop: 8 },
  presetChip: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 7,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginRight: 6,
  },
  presetChipActive: { backgroundColor: THEME.olive, borderColor: THEME.ochre },
  presetChipText: { fontSize: 11, fontWeight: '800', color: THEME.ink },
  presetChipTextActive: { color: THEME.textOnDark },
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
    borderRadius: 7,
  },
  selectAllText: { fontSize: 11, fontWeight: '800', color: THEME.oliveDark },
  rosterListBox: {
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 7,
    backgroundColor: THEME.bgSubtle,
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
    borderBottomColor: THEME.borderMuted,
  },
  inviteOptionRowActive: { backgroundColor: THEME.oliveLight },
  inviteOptionRowLocked: { backgroundColor: THEME.surfaceMuted },
  checkbox: {
    width: 19,
    height: 19,
    borderRadius: 6,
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
    borderRadius: 7,
  },
  creatorLockPillText: { fontSize: 10, fontWeight: '800', color: THEME.ochreDark },
  inviteMemberEmail: { fontSize: 11, fontWeight: '600', color: THEME.textMuted },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 10,
  },
  cancelBtn: {
    backgroundColor: THEME.surfaceMuted,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 7,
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
    borderRadius: 7,
    alignItems: 'center',
  },
  submitBtnText: { color: THEME.textOnDark, fontSize: 14, fontWeight: '800' },
  confirmDeleteBtn: {
    backgroundColor: THEME.terracotta,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 7,
    alignItems: 'center',
  },
  confirmDeleteBtnText: { color: THEME.textOnDark, fontSize: 14, fontWeight: '800' },
});
