import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { AnimatedButton } from '@/components/AnimatedButton';
import { SkeletonStack } from '@/components/ui/primitives';
import { isCadetOfficerNameOrRank } from '@/lib/capFormat';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { DEV_USER_ID, THEME } from '@/lib/theme';
import {
  MeetingBriefing,
  MonthlyUniformEntry,
  Squadron,
  SquadronMember,
  StreamPost,
} from '@/types/squadron';
import * as Clipboard from 'expo-clipboard';

interface StreamTabProps {
  squadron: Squadron;
  setSquadron?: React.Dispatch<React.SetStateAction<Squadron | null>>;
  squadronId: string;
  posts?: StreamPost[];
  setPosts?: React.Dispatch<React.SetStateAction<StreamPost[]>>;
  members?: SquadronMember[];
  currentUserId: string;
  isAdmin: boolean;
  isDevUser?: boolean;
}

const WEEKDAYS: Array<{ value: number; short: string; full: string }> = [
  { value: 0, short: 'Sun', full: 'Sunday' },
  { value: 1, short: 'Mon', full: 'Monday' },
  { value: 2, short: 'Tue', full: 'Tuesday' },
  { value: 3, short: 'Wed', full: 'Wednesday' },
  { value: 4, short: 'Thu', full: 'Thursday' },
  { value: 5, short: 'Fri', full: 'Friday' },
  { value: 6, short: 'Sat', full: 'Saturday' },
];

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];

export type CanonicalUniform = 'Blues' | 'OCPs' | 'PTs';
export const CADET_UNIFORM_OPTIONS: readonly CanonicalUniform[] = ['Blues', 'OCPs', 'PTs'];

/**
 * Normalizes any legacy or free-text uniform string strictly to 'Blues', 'OCPs', or 'PTs'.
 */
export function normalizeCadetUniform(raw?: string | null): CanonicalUniform {
  if (!raw) return 'OCPs';
  const lower = raw.trim().toLowerCase();
  if (lower.includes('blue') || lower.includes('class a') || lower.includes('class b')) {
    return 'Blues';
  }
  if (lower.includes('pt') || lower.includes('athletic') || lower.includes('fitness')) {
    return 'PTs';
  }
  return 'OCPs';
}

const DEFAULT_RECURRING_SCHEDULE: MonthlyUniformEntry[] = [
  {
    week: 1,
    label: '1st Meeting of Month',
    cadetUniform: 'Blues',
    focusTopic: 'Character Development & Open Ranks Inspection',
  },
  {
    week: 2,
    label: '2nd Meeting of Month',
    cadetUniform: 'OCPs',
    focusTopic: 'Aerospace Education & STEM',
  },
  {
    week: 3,
    label: '3rd Meeting of Month',
    cadetUniform: 'OCPs',
    focusTopic: 'Leadership, Drill & Emergency Services',
  },
  {
    week: 4,
    label: '4th Meeting of Month',
    cadetUniform: 'PTs',
    focusTopic: 'CPFT Fitness Testing & Safety Briefing',
  },
  {
    week: 5,
    label: '5th Meeting of Month',
    cadetUniform: 'OCPs',
    focusTopic: 'Squadron Training & Moral Leadership',
  },
];

const normalizeRecurringSchedule = (
  raw?: MonthlyUniformEntry[] | null
): MonthlyUniformEntry[] => {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_RECURRING_SCHEDULE.map((item) => ({ ...item }));
  }
  return [1, 2, 3, 4, 5].map((wk) => {
    const found = raw.find((entry) => entry && Number(entry.week) === wk);
    const fallback = DEFAULT_RECURRING_SCHEDULE[wk - 1];
    return {
      week: wk,
      label: found?.label?.trim() || fallback.label,
      cadetUniform: normalizeCadetUniform(found?.cadetUniform || fallback.cadetUniform),
      focusTopic: found?.focusTopic ?? fallback.focusTopic,
    };
  });
};

function getNextWeeklyMeetingInfo(dayOfWeek: number): {
  nextDate: Date;
  formattedDate: string;
  weekOfMonthIndex: number;
  monthName: string;
  monthMeetings: Array<{ weekIndex: number; dateStr: string; isNext: boolean }>;
} {
  const safeDow =
    typeof dayOfWeek === 'number' && dayOfWeek >= 0 && dayOfWeek <= 6 ? dayOfWeek : 2;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = (safeDow - today.getDay() + 7) % 7;
  const nextDate = new Date(today);
  nextDate.setDate(today.getDate() + diff);

  const weekOfMonthIndex = Math.min(5, Math.floor((nextDate.getDate() - 1) / 7) + 1);
  const formattedDate = nextDate.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const monthName = nextDate.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const year = nextDate.getFullYear();
  const month = nextDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthMeetings: Array<{
    weekIndex: number;
    dateStr: string;
    isNext: boolean;
  }> = [];

  let occurrence = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const candidate = new Date(year, month, d);
    if (candidate.getDay() === safeDow) {
      occurrence += 1;
      monthMeetings.push({
        weekIndex: occurrence,
        dateStr: candidate.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
        }),
        isNext: d === nextDate.getDate(),
      });
    }
  }

  return {
    nextDate,
    formattedDate,
    weekOfMonthIndex,
    monthName,
    monthMeetings,
  };
}

function getUniformBadgeColors(u: CanonicalUniform) {
  if (u === 'Blues') {
    return {
      bg: THEME.oliveLight,
      border: '#4C8DFF',
      text: THEME.oliveDark,
    };
  }
  if (u === 'PTs') {
    return {
      bg: THEME.ochreLight,
      border: THEME.ochre,
      text: THEME.ochreDark,
    };
  }
  return {
    bg: THEME.mossLight,
    border: THEME.moss,
    text: '#6EE7B7',
  };
}

export default function StreamTab({
  squadron,
  setSquadron,
  squadronId,
  posts: externalPosts,
  setPosts: setExternalPosts,
  members = [],
  currentUserId,
  isAdmin,
  isDevUser = false,
}: StreamTabProps) {
  const { height } = useWindowDimensions();
  const safeMembers = Array.isArray(members) ? members : [];
  const [localPosts, setLocalPosts] = useState<StreamPost[]>([]);
  const [draft, setDraft] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [filterTag, setFilterTag] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showFullMonthSchedule, setShowFullMonthSchedule] = useState<boolean>(false);
  const [loading, setLoading] = useState(!externalPosts);
  const [posting, setPosting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmPost, setConfirmPost] = useState<StreamPost | null>(null);

  const rawBriefing = squadron?.next_meeting_briefing || {};
  const meetingDayOfWeek =
    typeof rawBriefing.meetingDayOfWeek === 'number' &&
    rawBriefing.meetingDayOfWeek >= 0 &&
    rawBriefing.meetingDayOfWeek <= 6
      ? rawBriefing.meetingDayOfWeek
      : 2;

  const autoApplySchedule =
    typeof rawBriefing.autoApplySchedule === 'boolean'
      ? rawBriefing.autoApplySchedule
      : true;

  const recurringSchedule = useMemo(
    () => normalizeRecurringSchedule(rawBriefing.monthlyUniformSchedule),
    [rawBriefing.monthlyUniformSchedule]
  );

  const weeklyComputed = useMemo(
    () => getNextWeeklyMeetingInfo(meetingDayOfWeek),
    [meetingDayOfWeek]
  );

  const matchedRotationEntry =
    recurringSchedule.find((e) => e.week === weeklyComputed.weekOfMonthIndex) ||
    recurringSchedule[0];

  const effectiveCadetUniform: CanonicalUniform = autoApplySchedule
    ? normalizeCadetUniform(matchedRotationEntry.cadetUniform)
    : normalizeCadetUniform(rawBriefing.cadetUniform || matchedRotationEntry.cadetUniform);

  const effectiveFocusTopic = autoApplySchedule
    ? matchedRotationEntry.focusTopic ||
      rawBriefing.focusTopic ||
      'Weekly Squadron Meeting'
    : rawBriefing.focusTopic ||
      matchedRotationEntry.focusTopic ||
      'Weekly Squadron Meeting';

  const meetingTime = rawBriefing.meetingTime || '18:30 - 20:30';
  const meetingLocation = rawBriefing.location || 'Squadron Headquarters';
  const safetyNote =
    rawBriefing.safetyNote ?? 'Bring CAPID, hydration source, and notebook.';

  const weekdayMeta =
    WEEKDAYS.find((w) => w.value === meetingDayOfWeek) || WEEKDAYS[2];

  // Editor modal state
  const [briefModalVisible, setBriefModalVisible] = useState(false);
  const [draftDayOfWeek, setDraftDayOfWeek] = useState<number>(meetingDayOfWeek);
  const [draftTime, setDraftTime] = useState(meetingTime);
  const [draftLocation, setDraftLocation] = useState(meetingLocation);
  const [draftSafety, setDraftSafety] = useState(safetyNote);
  const [draftAutoApply, setDraftAutoApply] = useState<boolean>(autoApplySchedule);
  const [draftOverrideUniform, setDraftOverrideUniform] =
    useState<CanonicalUniform>(effectiveCadetUniform);
  const [draftOverrideTopic, setDraftOverrideTopic] = useState(effectiveFocusTopic);
  const [scheduleDraft, setScheduleDraft] = useState<MonthlyUniformEntry[]>(() =>
    normalizeRecurringSchedule(rawBriefing.monthlyUniformSchedule)
  );
  const [savingBriefing, setSavingBriefing] = useState(false);

  const posts = externalPosts ?? localPosts;
  const setPosts = setExternalPosts ?? setLocalPosts;

  const currentMember = safeMembers.find((m) => m.user_id === currentUserId);
  const isCadetOfficer = useMemo(
    () => isCadetOfficerNameOrRank(currentMember?.full_name),
    [currentMember?.full_name]
  );

  const canEditBriefing =
    isAdmin ||
    isDevUser ||
    isCadetOfficer ||
    Boolean(currentMember?.can_create_events);

  const fetchPosts = useCallback(async () => {
    if (!squadronId) return;
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('squadron_stream_posts')
        .select('*')
        .eq('squadron_id', squadronId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      setPosts(Array.isArray(data) ? data : []);
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to load stream posts.', 'error');
    } finally {
      setLoading(false);
    }
  }, [squadronId, setPosts]);

  useEffect(() => {
    if (externalPosts) {
      setLoading(false);
    } else {
      fetchPosts();
    }
  }, [externalPosts, fetchPosts]);

  const openBriefingEditor = () => {
    setDraftDayOfWeek(meetingDayOfWeek);
    setDraftTime(meetingTime);
    setDraftLocation(meetingLocation);
    setDraftSafety(safetyNote);
    setDraftAutoApply(autoApplySchedule);
    setDraftOverrideUniform(
      normalizeCadetUniform(rawBriefing.cadetUniform || matchedRotationEntry.cadetUniform)
    );
    setDraftOverrideTopic(
      rawBriefing.focusTopic ||
        matchedRotationEntry.focusTopic ||
        'Weekly Squadron Meeting'
    );
    setScheduleDraft(
      normalizeRecurringSchedule(
        squadron?.next_meeting_briefing?.monthlyUniformSchedule
      )
    );
    setBriefModalVisible(true);
  };

  const updateWeekUniform = (weekNum: number, uniform: CanonicalUniform) => {
    setScheduleDraft((prev) =>
      prev.map((w) => (w.week === weekNum ? { ...w, cadetUniform: uniform } : w))
    );
  };

  const updateWeekTopic = (weekNum: number, topic: string) => {
    setScheduleDraft((prev) =>
      prev.map((w) => (w.week === weekNum ? { ...w, focusTopic: topic } : w))
    );
  };

  const handleCopyBriefing = async () => {
    const summary = [
      `${squadron?.name || 'Squadron'} — Weekly Meeting Briefing`,
      `Date: ${weeklyComputed.formattedDate} (${ORDINALS[weeklyComputed.weekOfMonthIndex - 1]} ${weekdayMeta.full})`,
      `Time: ${meetingTime}`,
      `Location: ${meetingLocation}`,
      `Cadet Uniform: ${effectiveCadetUniform}`,
      `Focus: ${effectiveFocusTopic}`,
      safetyNote ? `Notes: ${safetyNote}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await Clipboard.setStringAsync(summary);
      showAppAlert('Copied Briefing', 'Meeting & uniform briefing copied to clipboard.', 'success');
    } catch {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(summary);
        showAppAlert('Copied Briefing', 'Meeting & uniform briefing copied to clipboard.', 'success');
      }
    }
  };

  const handleSaveBriefing = async () => {
    const previewInfo = getNextWeeklyMeetingInfo(draftDayOfWeek);
    const cleanedSchedule = scheduleDraft.map((item) => ({
      week: item.week,
      label: `${ORDINALS[item.week - 1]} Meeting of Month`,
      cadetUniform: normalizeCadetUniform(item.cadetUniform),
      focusTopic: (item.focusTopic || '').trim(),
    }));
    const activeWeekRule =
      cleanedSchedule.find((w) => w.week === previewInfo.weekOfMonthIndex) ||
      cleanedSchedule[0];

    const nextBriefing: MeetingBriefing = {
      meetingDayOfWeek: draftDayOfWeek,
      meetingTime: draftTime.trim() || '18:30 - 20:30',
      location: draftLocation.trim() || 'Squadron Headquarters',
      autoApplySchedule: draftAutoApply,
      cadetUniform: draftAutoApply
        ? normalizeCadetUniform(activeWeekRule.cadetUniform)
        : draftOverrideUniform,
      focusTopic: draftAutoApply
        ? activeWeekRule.focusTopic || 'Weekly Squadron Meeting'
        : draftOverrideTopic.trim() || 'Weekly Squadron Meeting',
      safetyNote: draftSafety.trim(),
      monthlyUniformSchedule: cleanedSchedule,
    };

    try {
      setSavingBriefing(true);
      const { data: rpcRow, error: rpcErr } = await supabase.rpc(
        'update_squadron_meeting_briefing',
        {
          _squadron_id: squadronId,
          _briefing: nextBriefing,
        }
      );

      if (rpcErr) {
        const { data: directData, error: directErr } = await supabase
          .from('squadrons')
          .update({ next_meeting_briefing: nextBriefing })
          .eq('id', squadronId)
          .select()
          .single();
        if (directErr) throw rpcErr;
        if (directData && setSquadron) {
          setSquadron({
            ...squadron,
            ...directData,
            next_meeting_briefing: nextBriefing,
          });
        }
      } else if (setSquadron) {
        const updatedObj = Array.isArray(rpcRow) ? rpcRow[0] : rpcRow;
        setSquadron({
          ...squadron,
          ...(updatedObj || {}),
          next_meeting_briefing: nextBriefing,
        });
      }

      setBriefModalVisible(false);
      showAppAlert(
        'Schedule Saved',
        'Weekly meeting day and Cadet Uniform schedule updated.',
        'success'
      );
    } catch (err: any) {
      showAppAlert(
        'Error',
        err?.message || 'Could not update squadron meeting schedule.',
        'error'
      );
    } finally {
      setSavingBriefing(false);
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      setDeletingId(postId);
      const { error } = await supabase
        .from('squadron_stream_posts')
        .delete()
        .eq('id', postId);
      if (error) throw error;
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      setConfirmPost(null);
      showAppAlert('Deleted', 'Announcement removed.', 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to delete announcement.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handlePost = async () => {
    const raw = draft.trim();
    if (!raw) return;
    const content = selectedTag ? `[${selectedTag}] ${raw}` : raw;
    try {
      setPosting(true);
      const { data, error } = await supabase
        .from('squadron_stream_posts')
        .insert({
          squadron_id: squadronId,
          author_id: currentUserId,
          content,
        })
        .select()
        .single();
      if (error) throw error;
      if (data) {
        setPosts((prev) => (prev.some((p) => p.id === data.id) ? prev : [data, ...prev]));
      }
      setDraft('');
      setSelectedTag('');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to post announcement.', 'error');
    } finally {
      setPosting(false);
    }
  };

  const getAuthorInfo = useCallback(
    (authorId: string) => {
      if (authorId === DEV_USER_ID) {
        return { name: 'Dev Command', isAdminAuthor: true };
      }
      const member = safeMembers.find((m) => m.user_id === authorId);
      return member
        ? { name: member.full_name, isAdminAuthor: member.role === 'admin' }
        : { name: 'Squadron Member', isAdminAuthor: false };
    },
    [safeMembers]
  );

  const formatTimestamp = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  const ANNOUNCEMENT_TAGS = ['UOD', 'Safety', 'Ops / ES', 'Aerospace', 'Cadet Staff'];
  const selectedDraftDayMeta =
    WEEKDAYS.find((w) => w.value === draftDayOfWeek) || WEEKDAYS[2];

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((p) => {
      if (filterTag && !p.content.toLowerCase().includes(`[${filterTag.toLowerCase()}]`)) {
        return false;
      }
      if (!q) return true;
      const authorName = getAuthorInfo(p.author_id).name.toLowerCase();
      return p.content.toLowerCase().includes(q) || authorName.includes(q);
    });
  }, [posts, filterTag, searchQuery, getAuthorInfo]);

  const activeBadge = getUniformBadgeColors(effectiveCadetUniform);

  return (
    <View style={styles.container}>
      {/* Clean eServices-Style Next Meeting & Cadet Uniform Panel */}
      <View style={styles.panel}>
        <View style={styles.panelHeaderBar}>
          <View style={styles.panelHeaderLeft}>
            <Text style={styles.panelHeaderTitle}>
              NEXT WEEKLY MEETING • {weekdayMeta.full.toUpperCase()}S
            </Text>
            {autoApplySchedule && (
              <View style={styles.autoPill}>
                <Text style={styles.autoPillText}>AUTO SCHEDULE</Text>
              </View>
            )}
          </View>

          <View style={styles.panelHeaderActions}>
            <AnimatedButton onPress={handleCopyBriefing} style={styles.headerSecondaryBtn}>
              <Text style={styles.headerSecondaryBtnText}>Copy Briefing</Text>
            </AnimatedButton>
            {canEditBriefing && (
              <AnimatedButton onPress={openBriefingEditor} style={styles.headerPrimaryBtn}>
                <Text style={styles.headerPrimaryBtnText}>Edit Schedule</Text>
              </AnimatedButton>
            )}
          </View>
        </View>

        <View style={styles.panelBody}>
          <View style={styles.summaryGrid}>
            <View style={styles.summaryInfoCol}>
              <Text style={styles.focusHeadline}>{effectiveFocusTopic}</Text>
              <View style={styles.metaRow}>
                <Text style={styles.metaItem}>
                  <Text style={styles.metaKey}>Date: </Text>
                  {weeklyComputed.formattedDate} (
                  {ORDINALS[weeklyComputed.weekOfMonthIndex - 1]} {weekdayMeta.short})
                </Text>
                <Text style={styles.metaDot}>•</Text>
                <Text style={styles.metaItem}>
                  <Text style={styles.metaKey}>Time: </Text>
                  {meetingTime}
                </Text>
                <Text style={styles.metaDot}>•</Text>
                <Text style={styles.metaItem}>
                  <Text style={styles.metaKey}>Location: </Text>
                  {meetingLocation}
                </Text>
              </View>

              {Boolean(safetyNote) && (
                <Text style={styles.noteLine}>
                  <Text style={styles.metaKey}>Notes: </Text>
                  {safetyNote}
                </Text>
              )}
            </View>

            {/* Crisp Cadet Uniform Status Box */}
            <View
              style={[
                styles.uodStatusBox,
                {
                  backgroundColor: activeBadge.bg,
                  borderColor: activeBadge.border,
                },
              ]}
            >
              <Text style={styles.uodBoxLabel}>CADET UOD</Text>
              <Text style={[styles.uodBoxValue, { color: activeBadge.text }]}>
                {effectiveCadetUniform}
              </Text>
            </View>
          </View>

          {/* Expandable Monthly Schedule Table (Keeps Default View Clean & Uncluttered) */}
          <View style={styles.scheduleToggleStrip}>
            <AnimatedButton
              onPress={() => setShowFullMonthSchedule((v) => !v)}
              style={styles.scheduleToggleBtn}
            >
              <Text style={styles.scheduleToggleText}>
                {showFullMonthSchedule
                  ? `▾ Hide ${weeklyComputed.monthName} Rotation`
                  : `▸ View ${weeklyComputed.monthName} Uniform Schedule (${weeklyComputed.monthMeetings.length} Meetings)`}
              </Text>
            </AnimatedButton>
          </View>

          {showFullMonthSchedule && (
            <View style={styles.monthTable}>
              {weeklyComputed.monthMeetings.map((mItem, idx) => {
                const rule =
                  recurringSchedule.find((r) => r.week === mItem.weekIndex) ||
                  recurringSchedule[0];
                const uUniform = normalizeCadetUniform(rule.cadetUniform);
                const uColors = getUniformBadgeColors(uUniform);
                return (
                  <View
                    key={`wk-${mItem.weekIndex}`}
                    style={[
                      styles.monthTableRow,
                      idx === weeklyComputed.monthMeetings.length - 1 && {
                        borderBottomWidth: 0,
                      },
                      mItem.isNext && styles.monthTableRowActive,
                    ]}
                  >
                    <View style={styles.monthTableDateCol}>
                      <Text
                        style={[
                          styles.monthTableWeekText,
                          mItem.isNext && { color: THEME.oliveDark },
                        ]}
                      >
                        {ORDINALS[mItem.weekIndex - 1]} {weekdayMeta.short} • {mItem.dateStr}
                        {mItem.isNext ? ' (Next)' : ''}
                      </Text>
                    </View>
                    <View style={styles.monthTableTopicCol}>
                      <Text style={styles.monthTableTopicText} numberOfLines={1}>
                        {rule.focusTopic || 'Weekly Squadron Meeting'}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.monthTableUodBadge,
                        {
                          backgroundColor: uColors.bg,
                          borderColor: uColors.border,
                        },
                      ]}
                    >
                      <Text style={[styles.monthTableUodText, { color: uColors.text }]}>
                        {uUniform}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </View>

      {/* Post Announcement Composer */}
      <View style={styles.panel}>
        <View style={styles.panelHeaderBar}>
          <Text style={styles.panelHeaderTitle}>POST UNIT ANNOUNCEMENT</Text>
        </View>
        <View style={styles.panelBody}>
          <View style={styles.tagChipsRow}>
            <Text style={styles.tagRowHint}>Category:</Text>
            {ANNOUNCEMENT_TAGS.map((tag) => {
              const active = selectedTag === tag;
              return (
                <AnimatedButton
                  key={tag}
                  onPress={() => setSelectedTag((prev) => (prev === tag ? '' : tag))}
                  style={[styles.tagChip, active && styles.tagChipActive]}
                >
                  <Text style={[styles.tagChipText, active && styles.tagChipTextActive]}>
                    {tag}
                  </Text>
                </AnimatedButton>
              );
            })}
          </View>

          <TextInput
            style={styles.composerInput}
            placeholder="Share meeting updates, uniform reminders, safety notes, or ES alerts..."
            placeholderTextColor={THEME.textMuted}
            multiline
            value={draft}
            onChangeText={setDraft}
          />
          <View style={styles.composerFooter}>
            <Text style={styles.composerHint}>
              Visible to all members in this unit
            </Text>
            <AnimatedButton
              style={styles.postButton}
              onPress={handlePost}
              disabled={!draft.trim() || posting}
            >
              {posting ? (
                <ActivityIndicator size="small" color={THEME.textOnDark} />
              ) : (
                <Text style={styles.postButtonText}>Post Announcement</Text>
              )}
            </AnimatedButton>
          </View>
        </View>
      </View>

      {/* Announcements Filter & Search QOL Bar */}
      {posts.length > 0 && (
        <View style={styles.streamFilterBar}>
          <Text style={styles.streamSectionHeading}>
            Announcements ({filteredPosts.length})
          </Text>
          <View style={styles.streamFilterControls}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterTagsInline}
            >
              <AnimatedButton
                onPress={() => setFilterTag('')}
                style={[styles.miniFilterBtn, !filterTag && styles.miniFilterBtnActive]}
              >
                <Text
                  style={[
                    styles.miniFilterText,
                    !filterTag && styles.miniFilterTextActive,
                  ]}
                >
                  All
                </Text>
              </AnimatedButton>
              {ANNOUNCEMENT_TAGS.map((t) => {
                const active = filterTag === t;
                return (
                  <AnimatedButton
                    key={`flt-${t}`}
                    onPress={() => setFilterTag((prev) => (prev === t ? '' : t))}
                    style={[styles.miniFilterBtn, active && styles.miniFilterBtnActive]}
                  >
                    <Text
                      style={[
                        styles.miniFilterText,
                        active && styles.miniFilterTextActive,
                      ]}
                    >
                      {t}
                    </Text>
                  </AnimatedButton>
                );
              })}
            </ScrollView>

            <View style={styles.searchBoxWrap}>
              <TextInput
                style={styles.searchInput}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search posts..."
                placeholderTextColor={THEME.textMuted}
              />
              {Boolean(searchQuery) && (
                <AnimatedButton
                  onPress={() => setSearchQuery('')}
                  style={styles.clearInputBtn}
                >
                  <Text style={styles.clearInputText}>✕</Text>
                </AnimatedButton>
              )}
            </View>
          </View>
        </View>
      )}

      {/* Stream Posts Feed */}
      {loading ? (
        <View style={styles.centeredBox}>
          <SkeletonStack count={2} />
        </View>
      ) : filteredPosts.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>
            {posts.length === 0 ? 'No Announcements Yet' : 'No Matching Announcements'}
          </Text>
          <Text style={styles.emptySubtitle}>
            {posts.length === 0
              ? 'Post unit announcements, uniform notes, or safety updates above.'
              : 'Try clearing your search or category filter.'}
          </Text>
        </View>
      ) : (
        filteredPosts.map((post) => {
          const author = getAuthorInfo(post.author_id);
          const canDelete = isAdmin || post.author_id === currentUserId;
          return (
            <View key={post.id} style={styles.postCard}>
              <View style={styles.postHeader}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {author.name.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={styles.postMeta}>
                  <View style={styles.authorRow}>
                    <Text style={styles.authorName} numberOfLines={1}>
                      {author.name}
                    </Text>
                    {author.isAdminAuthor && (
                      <View style={styles.adminTag}>
                        <Text style={styles.adminTagText}>ADMIN</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.postDate}>{formatTimestamp(post.created_at)}</Text>
                </View>
                {canDelete && (
                  <AnimatedButton
                    onPress={() => setConfirmPost(post)}
                    disabled={deletingId === post.id}
                    style={styles.deletePostBtn}
                  >
                    {deletingId === post.id ? (
                      <ActivityIndicator size="small" color={THEME.terracottaDark} />
                    ) : (
                      <Text style={styles.deletePostBtnText}>Delete</Text>
                    )}
                  </AnimatedButton>
                )}
              </View>
              <Text style={styles.postContent}>{post.content}</Text>
            </View>
          );
        })
      )}

      {/* Weekly Meeting Day & Cadet Uniform Schedule Editor Modal (Blues / OCPs / PT Only) */}
      <Modal
        animationType="fade"
        transparent
        visible={briefModalVisible}
        onRequestClose={() => setBriefModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              { maxWidth: 560, maxHeight: Math.max(460, height * 0.88) },
            ]}
          >
            <View style={styles.modalHeaderBar}>
              <Text style={styles.modalTitle}>Weekly Meeting &amp; Cadet Uniforms</Text>
            </View>

            <ScrollView
              style={styles.modalScrollBody}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
            >
              <View style={styles.fieldBlock}>
                <Text style={styles.fieldLabel}>Weekly Meeting Day</Text>
                <View style={styles.weekdaySelectorRow}>
                  {WEEKDAYS.map((wd) => {
                    const selected = draftDayOfWeek === wd.value;
                    return (
                      <AnimatedButton
                        key={wd.value}
                        onPress={() => setDraftDayOfWeek(wd.value)}
                        outerStyle={{ flex: 1, minWidth: 44 }}
                        style={[
                          styles.weekdayBtn,
                          selected && styles.weekdayBtnActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.weekdayBtnText,
                            selected && styles.weekdayBtnTextActive,
                          ]}
                        >
                          {wd.short}
                        </Text>
                      </AnimatedButton>
                    );
                  })}
                </View>
                <Text style={styles.helperSubText}>
                  All regular squadron meetings repeat weekly on {selectedDraftDayMeta.full}s.
                </Text>
              </View>

              <View style={styles.twoColFields}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Meeting Time</Text>
                  <TextInput
                    style={styles.fieldInput}
                    value={draftTime}
                    onChangeText={setDraftTime}
                    placeholder="18:30 - 20:30"
                    placeholderTextColor={THEME.textMuted}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Location</Text>
                  <TextInput
                    style={styles.fieldInput}
                    value={draftLocation}
                    onChangeText={setDraftLocation}
                    placeholder="Squadron Headquarters"
                    placeholderTextColor={THEME.textMuted}
                  />
                </View>
              </View>

              <View style={styles.fieldBlock}>
                <Text style={styles.fieldLabel}>Safety / Gear Note</Text>
                <TextInput
                  style={styles.fieldInput}
                  value={draftSafety}
                  onChangeText={setDraftSafety}
                  placeholder="Bring CAPID, hydration source, notebook..."
                  placeholderTextColor={THEME.textMuted}
                />
              </View>

              <View style={styles.autoApplyCard}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={styles.autoApplyTitle}>
                    Auto-Apply Monthly Cadet Uniform Schedule
                  </Text>
                  <Text style={styles.autoApplyDesc}>
                    Automatically sets each {selectedDraftDayMeta.full}&apos;s uniform
                    (Blues, OCPs, or PTs) across every month. Turn off for a one-week
                    override.
                  </Text>
                </View>
                <Switch
                  value={draftAutoApply}
                  onValueChange={setDraftAutoApply}
                  trackColor={{ false: THEME.surfaceMuted, true: THEME.olive }}
                  thumbColor="#FFFFFF"
                />
              </View>

              {!draftAutoApply && (
                <View style={styles.weekEditorCard}>
                  <Text style={styles.weekEditorTitle}>
                    One-Week Override (Next {selectedDraftDayMeta.full})
                  </Text>
                  <View style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>Cadet Uniform</Text>
                    <View style={styles.uniformSegmentedRow}>
                      {CADET_UNIFORM_OPTIONS.map((u) => {
                        const active = draftOverrideUniform === u;
                        return (
                          <AnimatedButton
                            key={`ovr-${u}`}
                            onPress={() => setDraftOverrideUniform(u)}
                            outerStyle={{ flex: 1 }}
                            style={[
                              styles.uniformSegBtn,
                              active && styles.uniformSegBtnActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.uniformSegText,
                                active && styles.uniformSegTextActive,
                              ]}
                            >
                              {u}
                            </Text>
                          </AnimatedButton>
                        );
                      })}
                    </View>
                  </View>

                  <View>
                    <Text style={styles.fieldLabel}>Training Focus</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={draftOverrideTopic}
                      onChangeText={setDraftOverrideTopic}
                      placeholder="Inspection / Aerospace / FTX Prep..."
                      placeholderTextColor={THEME.textMuted}
                    />
                  </View>
                </View>
              )}

              <Text style={styles.recurringSectionHeading}>
                MONTHLY ROTATION (APPLIES EVERY MONTH)
              </Text>

              {scheduleDraft.map((entry) => {
                const currentUniform = normalizeCadetUniform(entry.cadetUniform);
                return (
                  <View key={entry.week} style={styles.weekEditorCard}>
                    <View style={styles.weekEditorTopRow}>
                      <Text style={styles.weekEditorTitle}>
                        {ORDINALS[entry.week - 1]} {selectedDraftDayMeta.full}
                      </Text>
                      <View style={styles.uniformSegmentedRow}>
                        {CADET_UNIFORM_OPTIONS.map((u) => {
                          const active = currentUniform === u;
                          return (
                            <AnimatedButton
                              key={`${entry.week}-u-${u}`}
                              onPress={() => updateWeekUniform(entry.week, u)}
                              style={[
                                styles.uniformSegBtnCompact,
                                active && styles.uniformSegBtnActive,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.uniformSegText,
                                  active && styles.uniformSegTextActive,
                                ]}
                              >
                                {u}
                              </Text>
                            </AnimatedButton>
                          );
                        })}
                      </View>
                    </View>

                    <TextInput
                      style={styles.fieldInput}
                      value={entry.focusTopic || ''}
                      onChangeText={(val) => updateWeekTopic(entry.week, val)}
                      placeholder="Weekly focus (e.g., Character, Aerospace, Drill, CPFT)..."
                      placeholderTextColor={THEME.textMuted}
                    />
                  </View>
                );
              })}
            </ScrollView>

            <View style={styles.modalFooter}>
              <AnimatedButton
                onPress={() => setBriefModalVisible(false)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </AnimatedButton>
              <AnimatedButton
                onPress={handleSaveBriefing}
                disabled={savingBriefing}
                style={styles.postButton}
              >
                {savingBriefing ? (
                  <ActivityIndicator size="small" color={THEME.textOnDark} />
                ) : (
                  <Text style={styles.postButtonText}>Save Schedule</Text>
                )}
              </AnimatedButton>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="fade"
        transparent
        visible={Boolean(confirmPost)}
        onRequestClose={() => setConfirmPost(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxWidth: 420 }]}>
            <View style={styles.modalHeaderBar}>
              <Text style={styles.modalTitle}>Delete Announcement</Text>
            </View>
            <View style={{ padding: 18 }}>
              <Text style={styles.modalSubtitle}>
                Are you sure you want to remove this announcement? This cannot be undone.
              </Text>
            </View>
            <View style={styles.modalFooter}>
              <AnimatedButton
                onPress={() => setConfirmPost(null)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </AnimatedButton>
              <AnimatedButton
                onPress={() => confirmPost && handleDeletePost(confirmPost.id)}
                disabled={Boolean(deletingId)}
                style={styles.confirmDeleteBtn}
              >
                {deletingId ? (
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
  panel: {
    backgroundColor: THEME.surface,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: THEME.border,
    marginBottom: 16,
    overflow: 'hidden',
  },
  panelHeaderBar: {
    backgroundColor: THEME.subNavBar,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  panelHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  panelHeaderTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    color: THEME.textSecondary,
  },
  autoPill: {
    backgroundColor: THEME.mossLight,
    borderWidth: 1,
    borderColor: THEME.moss,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  autoPillText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#6EE7B7',
    letterSpacing: 0.4,
  },
  panelHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerSecondaryBtn: {
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  headerSecondaryBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.textSecondary,
  },
  headerPrimaryBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 1,
    borderColor: '#4C8DFF',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 6,
  },
  headerPrimaryBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.textOnDark,
  },
  panelBody: {
    padding: 16,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 16,
  },
  summaryInfoCol: {
    flex: 1,
    minWidth: 230,
  },
  focusHeadline: {
    fontSize: 18,
    fontWeight: '800',
    color: THEME.ink,
    marginBottom: 6,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  metaKey: {
    color: THEME.textMuted,
    fontWeight: '700',
  },
  metaItem: {
    fontSize: 13,
    fontWeight: '500',
    color: THEME.textSecondary,
  },
  metaDot: {
    fontSize: 12,
    color: THEME.textMuted,
  },
  noteLine: {
    marginTop: 8,
    fontSize: 13,
    fontWeight: '500',
    color: THEME.textSecondary,
    lineHeight: 19,
  },
  uodStatusBox: {
    minWidth: 136,
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uodBoxLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: THEME.textSecondary,
    marginBottom: 3,
  },
  uodBoxValue: {
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  scheduleToggleStrip: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: THEME.borderMuted,
  },
  scheduleToggleBtn: {
    alignSelf: 'flex-start',
  },
  scheduleToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.oliveDark,
  },
  monthTable: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 6,
    backgroundColor: THEME.bgSubtle,
    overflow: 'hidden',
  },
  monthTableRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: THEME.borderMuted,
  },
  monthTableRowActive: {
    backgroundColor: THEME.surfaceMuted,
  },
  monthTableDateCol: {
    minWidth: 145,
  },
  monthTableWeekText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.ink,
  },
  monthTableTopicCol: {
    flex: 1,
    minWidth: 150,
  },
  monthTableTopicText: {
    fontSize: 12,
    fontWeight: '400',
    color: THEME.textSecondary,
  },
  monthTableUodBadge: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 3,
    minWidth: 62,
    alignItems: 'center',
  },
  monthTableUodText: {
    fontSize: 11,
    fontWeight: '800',
  },
  tagChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  tagRowHint: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.textMuted,
    marginRight: 2,
  },
  tagChip: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  tagChipActive: {
    backgroundColor: THEME.olive,
    borderColor: '#4C8DFF',
  },
  tagChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.textSecondary,
  },
  tagChipTextActive: {
    color: THEME.textOnDark,
  },
  composerInput: {
    minHeight: 74,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 6,
    padding: 11,
    fontSize: 14,
    color: THEME.ink,
    textAlignVertical: 'top',
    backgroundColor: THEME.bgSubtle,
  },
  composerFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 10,
  },
  composerHint: { fontSize: 12, color: THEME.textMuted, fontWeight: '500' },
  postButton: {
    backgroundColor: THEME.olive,
    borderWidth: 1,
    borderColor: '#4C8DFF',
    paddingVertical: 8,
    paddingHorizontal: 15,
    borderRadius: 6,
    alignItems: 'center',
  },
  postButtonText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '700' },
  streamFilterBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  streamSectionHeading: {
    fontSize: 15,
    fontWeight: '800',
    color: THEME.ink,
  },
  streamFilterControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  filterTagsInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  miniFilterBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
  },
  miniFilterBtnActive: {
    backgroundColor: THEME.olive,
    borderColor: '#4C8DFF',
  },
  miniFilterText: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.textSecondary,
  },
  miniFilterTextActive: {
    color: THEME.textOnDark,
    fontWeight: '700',
  },
  searchBoxWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 6,
    minWidth: 180,
    paddingRight: 4,
  },
  searchInput: {
    flex: 1,
    paddingHorizontal: 9,
    paddingVertical: 5,
    fontSize: 12,
    color: THEME.ink,
  },
  clearInputBtn: {
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  clearInputText: {
    fontSize: 11,
    color: THEME.textMuted,
    fontWeight: '700',
  },
  centeredBox: { paddingVertical: 40, alignItems: 'center' },
  emptyCard: {
    backgroundColor: THEME.surface,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: THEME.ink, marginBottom: 4 },
  emptySubtitle: {
    fontSize: 13,
    color: THEME.textSecondary,
    textAlign: 'center',
  },
  postCard: {
    backgroundColor: THEME.surface,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 15,
    marginBottom: 10,
  },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 9,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 6,
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: THEME.oliveDark, fontWeight: '800', fontSize: 14 },
  postMeta: { flex: 1 },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  authorName: { fontSize: 14, fontWeight: '700', color: THEME.ink },
  adminTag: {
    backgroundColor: THEME.oliveLight,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 2,
  },
  adminTagText: {
    fontSize: 9,
    fontWeight: '800',
    color: THEME.oliveDark,
    letterSpacing: 0.4,
  },
  postDate: { fontSize: 11, color: THEME.textMuted, marginTop: 1 },
  deletePostBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  deletePostBtnText: { fontSize: 11, fontWeight: '600', color: THEME.terracottaDark },
  postContent: {
    fontSize: 14,
    color: THEME.ink,
    lineHeight: 21,
    fontWeight: '400',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(5, 9, 16, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    backgroundColor: THEME.surface,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: THEME.border,
    overflow: 'hidden',
  },
  modalHeaderBar: {
    backgroundColor: THEME.navBar,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
    paddingHorizontal: 18,
    paddingVertical: 13,
  },
  modalScrollBody: {
    padding: 18,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: THEME.ink },
  modalSubtitle: {
    fontSize: 13,
    color: THEME.textSecondary,
    lineHeight: 19,
  },
  fieldBlock: { marginBottom: 14 },
  twoColFields: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 5,
  },
  helperSubText: {
    fontSize: 12,
    fontWeight: '500',
    color: THEME.textMuted,
    marginTop: 5,
  },
  weekdaySelectorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  weekdayBtn: {
    flex: 1,
    minWidth: 44,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.bgSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayBtnActive: {
    backgroundColor: THEME.olive,
    borderColor: '#4C8DFF',
  },
  weekdayBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.textSecondary,
  },
  weekdayBtnTextActive: {
    color: THEME.textOnDark,
  },
  fieldInput: {
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 6,
    backgroundColor: THEME.bgSubtle,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13,
    fontWeight: '500',
    color: THEME.ink,
  },
  autoApplyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 6,
    padding: 12,
    marginBottom: 14,
  },
  autoApplyTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.ink,
  },
  autoApplyDesc: {
    fontSize: 12,
    fontWeight: '400',
    color: THEME.textSecondary,
    marginTop: 2,
    lineHeight: 17,
  },
  recurringSectionHeading: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.textMuted,
    letterSpacing: 0.7,
    marginBottom: 8,
    marginTop: 2,
  },
  weekEditorCard: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 6,
    padding: 12,
    marginBottom: 10,
  },
  weekEditorTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  weekEditorTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.ink,
  },
  uniformSegmentedRow: {
    flexDirection: 'row',
    gap: 6,
  },
  uniformSegBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
    alignItems: 'center',
  },
  uniformSegBtnCompact: {
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
    alignItems: 'center',
  },
  uniformSegBtnActive: {
    backgroundColor: THEME.olive,
    borderColor: '#4C8DFF',
  },
  uniformSegText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.textSecondary,
  },
  uniformSegTextActive: {
    color: THEME.textOnDark,
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: THEME.border,
    backgroundColor: THEME.subNavBar,
  },
  cancelBtn: {
    backgroundColor: THEME.surfaceMuted,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  cancelBtnText: { fontSize: 13, fontWeight: '700', color: THEME.ink },
  confirmDeleteBtn: {
    backgroundColor: THEME.terracotta,
    borderWidth: 1,
    borderColor: THEME.terracotta,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 6,
  },
  confirmDeleteBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '700' },
});
