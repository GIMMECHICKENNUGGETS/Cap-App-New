import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Switch,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { AnimatedButton } from '@/components/AnimatedButton';
import { CapEmblemLogo } from '@/components/CapEmblemLogo';
import { isCadetOfficerNameOrRank } from '@/lib/capFormat';
import { copyJoinCode, showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { DEV_USER_ID, THEME } from '@/lib/theme';
import {
  MeetingBriefing,
  MonthlyUniformEntry,
  Squadron,
  SquadronMember,
  StreamPost,
} from '@/types/squadron';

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

const CADET_UNIFORM_PRESETS = [
  'ABU (Airman Battle Uniform)',
  'Class B Blues (Short Sleeve)',
  'Class A Blues (Service Coat)',
  'PT Gear (Athletic / Hydration)',
  'Flight Suit (CWU-27/P)',
];

const DEFAULT_RECURRING_SCHEDULE: MonthlyUniformEntry[] = [
  {
    week: 1,
    label: '1st Meeting of Month',
    cadetUniform: 'Class B Blues (Short Sleeve)',
    focusTopic: 'Character Development & Open Ranks Inspection',
  },
  {
    week: 2,
    label: '2nd Meeting of Month',
    cadetUniform: 'ABU (Airman Battle Uniform)',
    focusTopic: 'Aerospace Education & STEM Lab',
  },
  {
    week: 3,
    label: '3rd Meeting of Month',
    cadetUniform: 'ABU (Airman Battle Uniform)',
    focusTopic: 'Leadership, Drill & Emergency Services',
  },
  {
    week: 4,
    label: '4th Meeting of Month',
    cadetUniform: 'PT Gear (Athletic / Hydration)',
    focusTopic: 'CPFT Fitness Testing & Safety Briefing',
  },
  {
    week: 5,
    label: '5th Meeting of Month (5-Week Months)',
    cadetUniform: 'ABU (Airman Battle Uniform)',
    focusTopic: 'Moral Leadership / Fun / Squadron Activity',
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
      cadetUniform: found?.cadetUniform?.trim() || fallback.cadetUniform,
      focusTopic: found?.focusTopic ?? fallback.focusTopic,
    };
  });
};

/**
 * Computes the upcoming occurrence (today or next matching day of week) for `dayOfWeek` (0..6),
 * plus which occurrence of that weekday it is within its calendar month (1..5).
 */
function getNextWeeklyMeetingInfo(dayOfWeek: number): {
  nextDate: Date;
  formattedDate: string;
  weekOfMonthIndex: number; // 1..5
  monthName: string;
  monthMeetings: Array<{ weekIndex: number; dateStr: string; isNext: boolean }>;
} {
  const safeDow =
    typeof dayOfWeek === 'number' && dayOfWeek >= 0 && dayOfWeek <= 6
      ? dayOfWeek
      : 2; // Default Tuesday
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = (safeDow - today.getDay() + 7) % 7;
  const nextDate = new Date(today);
  nextDate.setDate(today.getDate() + diff);

  const weekOfMonthIndex = Math.min(5, Math.floor((nextDate.getDate() - 1) / 7) + 1);
  const formattedDate = nextDate.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const monthName = nextDate.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  // Compute all occurrences of `safeDow` in `nextDate`'s month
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
      : 2; // Default Tuesday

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

  const effectiveCadetUniform = autoApplySchedule
    ? matchedRotationEntry.cadetUniform
    : rawBriefing.cadetUniform || matchedRotationEntry.cadetUniform;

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
  const [draftOverrideUniform, setDraftOverrideUniform] = useState(
    rawBriefing.cadetUniform || 'ABU (Airman Battle Uniform)'
  );
  const [draftOverrideTopic, setDraftOverrideTopic] = useState(
    rawBriefing.focusTopic || 'Weekly Squadron Meeting'
  );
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

  // Admins, Cadet Officers, Event Creators, and Dev Access can edit the weekly meeting day & cadet uniform schedule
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
      rawBriefing.cadetUniform || matchedRotationEntry.cadetUniform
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

  const updateWeekField = (
    weekNum: number,
    field: 'cadetUniform' | 'focusTopic',
    value: string
  ) => {
    setScheduleDraft((prev) =>
      prev.map((w) => (w.week === weekNum ? { ...w, [field]: value } : w))
    );
  };

  const handleSaveBriefing = async () => {
    const previewInfo = getNextWeeklyMeetingInfo(draftDayOfWeek);
    const cleanedSchedule = scheduleDraft.map((item) => ({
      week: item.week,
      label: `${ORDINALS[item.week - 1]} Meeting of Month`,
      cadetUniform: item.cadetUniform.trim() || 'ABU (Airman Battle Uniform)',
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
        ? activeWeekRule.cadetUniform
        : draftOverrideUniform.trim() || activeWeekRule.cadetUniform,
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
        'Meeting & Cadet UOD Saved',
        'Weekly squadron meeting day and recurring Cadet Uniform schedule updated.',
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
      showAppAlert('Deleted', 'Stream message removed.', 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to delete stream message.', 'error');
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

  const getAuthorInfo = (authorId: string) => {
    if (authorId === DEV_USER_ID) {
      return { name: 'Dev Command', isAdminAuthor: true };
    }
    const member = safeMembers.find((m) => m.user_id === authorId);
    return member
      ? { name: member.full_name, isAdminAuthor: member.role === 'admin' }
      : { name: 'Squadron Member', isAdminAuthor: false };
  };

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

  const bannerTitle = squadron?.name || 'Squadron Stream';
  const charter = squadron?.charter_number || '';
  const stateOrWing = squadron?.state?.trim() || squadron?.wing?.trim() || '';
  const subtitleText =
    stateOrWing && charter ? `${stateOrWing} • ${charter}` : charter || stateOrWing;
  const joinCode = squadron?.join_code || squadron?.code || squadron?.invite_code || '';

  const ANNOUNCEMENT_TAGS = ['UOD', 'Safety', 'Ops / ES', 'Aerospace', 'Cadet Staff'];
  const selectedDraftDayMeta =
    WEEKDAYS.find((w) => w.value === draftDayOfWeek) || WEEKDAYS[2];

  return (
    <View style={styles.container}>
      <View style={styles.banner}>
        <View style={styles.bannerTopRow}>
          <CapEmblemLogo size={54} />
          <View style={{ flex: 1, minWidth: 180 }}>
            <Text style={styles.bannerOverline}>CIVIL AIR PATROL • SQUADRON COMMAND</Text>
            <Text style={styles.bannerTitle}>{bannerTitle}</Text>
            {Boolean(subtitleText) && (
              <Text style={styles.bannerSubtitle}>{subtitleText}</Text>
            )}
          </View>
          {Boolean(joinCode) && (
            <AnimatedButton
              elevated
              shadowOffset={3}
              onPress={() => copyJoinCode(joinCode)}
              style={styles.bannerCodeBlock}
            >
              <Text style={styles.bannerCodeLabel}>UNIT CODE • COPY</Text>
              <Text style={styles.bannerCodeValue}>{joinCode}</Text>
            </AnimatedButton>
          )}
        </View>
      </View>

      {/* Weekly Recurring Squadron Meeting & Auto-Applied Cadet Uniform Board */}
      <View style={styles.uodBoard}>
        <View style={styles.uodHeaderRow}>
          <View style={{ flex: 1, minWidth: 200 }}>
            <View style={styles.uodOverlineRow}>
              <Text style={styles.uodOverline}>
                WEEKLY MEETING • EVERY {weekdayMeta.full.toUpperCase()}
              </Text>
              {autoApplySchedule && (
                <View style={styles.autoSchedulePill}>
                  <Text style={styles.autoSchedulePillText}>AUTO-APPLIED MONTHLY</Text>
                </View>
              )}
            </View>
            <Text style={styles.uodFocusTitle}>{effectiveFocusTopic}</Text>
            <Text style={styles.uodScheduleMeta}>
              Next: {weeklyComputed.formattedDate} (
              {ORDINALS[weeklyComputed.weekOfMonthIndex - 1]} {weekdayMeta.full}) •{' '}
              {meetingTime} • {meetingLocation}
            </Text>
          </View>
          {canEditBriefing && (
            <AnimatedButton
              elevated
              shadowOffset={3}
              onPress={openBriefingEditor}
              style={styles.editBriefBtn}
            >
              <Text style={styles.editBriefBtnText}>Edit Meeting &amp; UOD</Text>
            </AnimatedButton>
          )}
        </View>

        <View style={styles.uodTile}>
          <Text style={styles.uodTileLabel}>CADET UNIFORM OF THE DAY (UOD)</Text>
          <Text style={styles.uodTileValue}>{effectiveCadetUniform}</Text>
        </View>

        {Boolean(safetyNote) && (
          <View style={styles.safetyStrip}>
            <Text style={styles.safetyLabel}>SAFETY / GEAR NOTE:</Text>
            <Text style={styles.safetyText}>{safetyNote}</Text>
          </View>
        )}

        {/* Current Month's Auto-Computed Weekly Cadet Uniform Rotation */}
        <View style={styles.monthlySection}>
          <View style={styles.monthlyHeaderRow}>
            <Text style={styles.monthlyHeading}>
              {weeklyComputed.monthName.toUpperCase()} • {weekdayMeta.full.toUpperCase()}{' '}
              CADET UNIFORM SCHEDULE
            </Text>
            {isCadetOfficer && !isAdmin && (
              <View style={styles.cadetOfficerBadge}>
                <Text style={styles.cadetOfficerBadgeText}>CADET OFFICER EDIT ACCESS</Text>
              </View>
            )}
          </View>
          <View style={styles.monthlyGrid}>
            {weeklyComputed.monthMeetings.map((mItem) => {
              const rule =
                recurringSchedule.find((r) => r.week === mItem.weekIndex) ||
                recurringSchedule[0];
              return (
                <View
                  key={`wk-${mItem.weekIndex}`}
                  style={[
                    styles.weekCard,
                    mItem.isNext && styles.weekCardNextActive,
                  ]}
                >
                  <View style={styles.weekCardHeader}>
                    <Text
                      style={[
                        styles.weekBadgeText,
                        mItem.isNext && styles.weekBadgeTextNext,
                      ]}
                    >
                      {ORDINALS[mItem.weekIndex - 1].toUpperCase()} {weekdayMeta.short.toUpperCase()}
                    </Text>
                    <Text
                      style={[
                        styles.weekDateText,
                        mItem.isNext && styles.weekBadgeTextNext,
                      ]}
                    >
                      {mItem.dateStr}
                      {mItem.isNext ? ' • NEXT' : ''}
                    </Text>
                  </View>
                  <Text style={styles.weekCadetUod} numberOfLines={2}>
                    {rule.cadetUniform}
                  </Text>
                  {Boolean(rule.focusTopic) && (
                    <Text style={styles.weekFocusText} numberOfLines={2}>
                      {rule.focusTopic}
                    </Text>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      </View>

      <View style={styles.composerCard}>
        <Text style={styles.composerLabel}>POST ANNOUNCEMENT</Text>
        <View style={styles.tagChipsRow}>
          {ANNOUNCEMENT_TAGS.map((tag) => {
            const active = selectedTag === tag;
            return (
              <AnimatedButton
                key={tag}
                onPress={() => setSelectedTag((prev) => (prev === tag ? '' : tag))}
                style={[styles.tagChip, active && styles.tagChipActive]}
              >
                <Text style={[styles.tagChipText, active && styles.tagChipTextActive]}>
                  #{tag}
                </Text>
              </AnimatedButton>
            );
          })}
        </View>
        <TextInput
          style={styles.composerInput}
          placeholder="Write uniform reminders, flight notes, SAREX updates, or safety briefings..."
          placeholderTextColor={THEME.textMuted}
          multiline
          value={draft}
          onChangeText={setDraft}
        />
        <View style={styles.composerFooter}>
          <Text style={styles.composerHint}>
            Sends a live alert to active squadron members
          </Text>
          <AnimatedButton
            elevated
            shadowOffset={3}
            style={styles.postButton}
            onPress={handlePost}
            disabled={!draft.trim() || posting}
          >
            {posting ? (
              <ActivityIndicator size="small" color={THEME.textOnDark} />
            ) : (
              <Text style={styles.postButtonText}>Post to Stream</Text>
            )}
          </AnimatedButton>
        </View>
      </View>

      {loading ? (
        <View style={styles.centeredBox}>
          <ActivityIndicator size="large" color={THEME.oliveDark} />
        </View>
      ) : posts.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No announcements posted yet</Text>
          <Text style={styles.emptySubtitle}>
            Share weekly meeting notes, uniform of the day, or safety briefings above.
          </Text>
        </View>
      ) : (
        posts.map((post) => {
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
                        <Text style={styles.adminTagText}>COMMAND</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.postDate}>{formatTimestamp(post.created_at)}</Text>
                </View>
                {canDelete && (
                  <AnimatedButton
                    elevated
                    shadowOffset={2}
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

      {/* Weekly Meeting Day & Recurring Cadet Uniform Schedule Editor Modal */}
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
              { maxWidth: 580, maxHeight: Math.max(460, height * 0.88) },
            ]}
          >
            <Text style={styles.modalTitle}>
              Weekly Squadron Meeting &amp; Cadet Uniform Editor
            </Text>
            <Text style={styles.modalSubtitle}>
              Choose your recurring weekly meeting day of the week and set the Cadet
              Uniform schedule that automatically applies across every month.
            </Text>

            <ScrollView
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
            >
              {/* Weekly Day of the Week Selector */}
              <View style={styles.fieldBlock}>
                <Text style={styles.fieldLabel}>
                  Weekly Meeting Day (Repeats Every Week)
                </Text>
                <View style={styles.weekdaySelectorRow}>
                  {WEEKDAYS.map((wd) => {
                    const selected = draftDayOfWeek === wd.value;
                    return (
                      <AnimatedButton
                        key={wd.value}
                        elevated={selected}
                        shadowOffset={2}
                        onPress={() => setDraftDayOfWeek(wd.value)}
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
                  All regular squadron meetings occur weekly on{' '}
                  {selectedDraftDayMeta.full}s.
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
                <Text style={styles.fieldLabel}>Safety / Equipment Note</Text>
                <TextInput
                  style={styles.fieldInput}
                  value={draftSafety}
                  onChangeText={setDraftSafety}
                  placeholder="Bring CAPID, hydration source, CAPF 161..."
                  placeholderTextColor={THEME.textMuted}
                />
              </View>

              {/* Auto-Apply Monthly Cadet Schedule Switch */}
              <View style={styles.autoApplyCard}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={styles.autoApplyTitle}>
                    Auto-Apply Cadet Uniform Schedule for All Months
                  </Text>
                  <Text style={styles.autoApplyDesc}>
                    Automatically sets each {selectedDraftDayMeta.full}&apos;s Cadet
                    Uniform &amp; focus from the 1st–5th meeting pattern below every
                    month. Turn off to set a one-week custom override.
                  </Text>
                </View>
                <Switch
                  value={draftAutoApply}
                  onValueChange={setDraftAutoApply}
                  trackColor={{ false: THEME.surfaceMuted, true: THEME.olive }}
                  thumbColor={draftAutoApply ? THEME.ochre : THEME.textSecondary}
                />
              </View>

              {!draftAutoApply && (
                <View style={styles.weekEditorCard}>
                  <Text style={styles.weekEditorTitle}>
                    Single-Meeting Override (Next {selectedDraftDayMeta.full})
                  </Text>
                  <View style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>Override Cadet Uniform</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={draftOverrideUniform}
                      onChangeText={setDraftOverrideUniform}
                      placeholder="ABU / Blues / PT Gear"
                      placeholderTextColor={THEME.textMuted}
                    />
                    <View style={styles.presetWrap}>
                      {CADET_UNIFORM_PRESETS.map((u) => (
                        <AnimatedButton
                          key={`ovr-${u}`}
                          onPress={() => setDraftOverrideUniform(u)}
                          style={[
                            styles.presetChip,
                            draftOverrideUniform === u && styles.presetChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.presetChipText,
                              draftOverrideUniform === u &&
                                styles.presetChipTextActive,
                            ]}
                          >
                            {u}
                          </Text>
                        </AnimatedButton>
                      ))}
                    </View>
                  </View>

                  <View style={{ marginBottom: 4 }}>
                    <Text style={styles.fieldLabel}>Override Training Focus</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={draftOverrideTopic}
                      onChangeText={setDraftOverrideTopic}
                      placeholder="Special Inspection / Guest Speaker / FTX Prep"
                      placeholderTextColor={THEME.textMuted}
                    />
                  </View>
                </View>
              )}

              <Text style={styles.recurringSectionHeading}>
                RECURRING MONTHLY CADET SCHEDULE (APPLIES EVERY MONTH)
              </Text>

              {scheduleDraft.map((entry) => (
                <View key={entry.week} style={styles.weekEditorCard}>
                  <Text style={styles.weekEditorTitle}>
                    {ORDINALS[entry.week - 1]} {selectedDraftDayMeta.full} of Every
                    Month
                  </Text>

                  <View style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>Cadet Uniform</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={entry.cadetUniform}
                      onChangeText={(val) =>
                        updateWeekField(entry.week, 'cadetUniform', val)
                      }
                      placeholder="ABU / Blues / PT Gear"
                      placeholderTextColor={THEME.textMuted}
                    />
                    <View style={styles.presetWrap}>
                      {CADET_UNIFORM_PRESETS.map((u) => (
                        <AnimatedButton
                          key={`${entry.week}-c-${u}`}
                          onPress={() =>
                            updateWeekField(entry.week, 'cadetUniform', u)
                          }
                          style={[
                            styles.presetChip,
                            entry.cadetUniform === u && styles.presetChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.presetChipText,
                              entry.cadetUniform === u &&
                                styles.presetChipTextActive,
                            ]}
                          >
                            {u}
                          </Text>
                        </AnimatedButton>
                      ))}
                    </View>
                  </View>

                  <View style={{ marginBottom: 2 }}>
                    <Text style={styles.fieldLabel}>Weekly Focus / Activity</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={entry.focusTopic || ''}
                      onChangeText={(val) =>
                        updateWeekField(entry.week, 'focusTopic', val)
                      }
                      placeholder="Character / Aerospace / Leadership & Drill / CPFT..."
                      placeholderTextColor={THEME.textMuted}
                    />
                  </View>
                </View>
              ))}
            </ScrollView>

            <View style={styles.modalFooter}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => setBriefModalVisible(false)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={3}
                onPress={handleSaveBriefing}
                disabled={savingBriefing}
                style={styles.postButton}
              >
                {savingBriefing ? (
                  <ActivityIndicator size="small" color={THEME.textOnDark} />
                ) : (
                  <Text style={styles.postButtonText}>Save Weekly Schedule</Text>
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
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Delete Stream Message</Text>
            <Text style={styles.modalSubtitle}>
              Are you sure you want to remove this announcement? This cannot be undone.
            </Text>
            <View style={styles.modalFooter}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => setConfirmPost(null)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={3}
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
  banner: {
    backgroundColor: '#122B52',
    borderRadius: 6,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 18,
    marginBottom: 14,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 0.95,
    shadowRadius: 0,
  },
  bannerTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 14,
  },
  bannerOverline: {
    color: THEME.ochre,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1.1,
    marginBottom: 3,
  },
  bannerTitle: { color: THEME.textOnDark, fontSize: 22, fontWeight: '900' },
  bannerSubtitle: {
    color: THEME.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 3,
  },
  bannerCodeBlock: {
    backgroundColor: THEME.ochre,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: '#0A1628',
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
  },
  bannerCodeLabel: {
    color: '#08111F',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  bannerCodeValue: {
    color: '#08111F',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 2.2,
    marginTop: 2,
  },
  uodBoard: {
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 16,
    marginBottom: 16,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 0.95,
    shadowRadius: 0,
  },
  uodHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 12,
  },
  uodOverlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 4,
  },
  uodOverline: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.9,
    color: THEME.ochreDark,
  },
  autoSchedulePill: {
    backgroundColor: THEME.mossLight,
    borderWidth: 1,
    borderColor: THEME.moss,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  autoSchedulePillText: {
    fontSize: 9,
    fontWeight: '900',
    color: '#6EE7B7',
    letterSpacing: 0.5,
  },
  uodFocusTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: THEME.ink,
  },
  uodScheduleMeta: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.textSecondary,
    marginTop: 3,
  },
  editBriefBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 5,
  },
  editBriefBtnText: {
    fontSize: 12,
    fontWeight: '900',
    color: THEME.textOnDark,
  },
  uodTile: {
    backgroundColor: THEME.surfaceMuted,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: THEME.border,
    padding: 12,
  },
  uodTileLabel: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.oliveDark,
    letterSpacing: 0.7,
    marginBottom: 4,
  },
  uodTileValue: {
    fontSize: 15,
    fontWeight: '900',
    color: THEME.ink,
  },
  safetyStrip: {
    marginTop: 10,
    backgroundColor: THEME.ochreLight,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: THEME.ochre,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  safetyLabel: {
    fontSize: 11,
    fontWeight: '900',
    color: THEME.ochreDark,
  },
  safetyText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.ink,
    flexShrink: 1,
  },
  monthlySection: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1.5,
    borderTopColor: THEME.borderMuted,
  },
  monthlyHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  monthlyHeading: {
    fontSize: 11,
    fontWeight: '900',
    color: THEME.oliveDark,
    letterSpacing: 0.7,
  },
  cadetOfficerBadge: {
    backgroundColor: THEME.oliveLight,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  cadetOfficerBadgeText: {
    fontSize: 9,
    fontWeight: '900',
    color: THEME.oliveDark,
    letterSpacing: 0.5,
  },
  monthlyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  weekCard: {
    flexGrow: 1,
    flexBasis: 175,
    minWidth: 165,
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1.5,
    borderColor: THEME.borderMuted,
    borderRadius: 5,
    padding: 10,
  },
  weekCardNextActive: {
    borderColor: THEME.ochre,
    backgroundColor: THEME.surfaceMuted,
  },
  weekCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 5,
  },
  weekBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.oliveDark,
    letterSpacing: 0.5,
  },
  weekBadgeTextNext: {
    color: THEME.ochreDark,
  },
  weekDateText: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.textMuted,
  },
  weekCadetUod: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.ink,
  },
  weekFocusText: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.textSecondary,
    marginTop: 4,
  },
  composerCard: {
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 16,
    marginBottom: 18,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 0.9,
    shadowRadius: 0,
  },
  composerLabel: {
    fontSize: 11,
    fontWeight: '900',
    color: THEME.oliveDark,
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  tagChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  tagChip: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  tagChipActive: {
    backgroundColor: THEME.olive,
    borderColor: THEME.oliveDark,
  },
  tagChipText: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.textSecondary,
  },
  tagChipTextActive: {
    color: THEME.textOnDark,
  },
  composerInput: {
    minHeight: 74,
    fontSize: 15,
    fontWeight: '500',
    color: THEME.ink,
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 5,
    padding: 12,
    textAlignVertical: 'top',
  },
  composerFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 12,
  },
  composerHint: { fontSize: 12, fontWeight: '600', color: THEME.textMuted, flex: 1 },
  postButton: {
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 5,
  },
  postButtonText: { color: THEME.textOnDark, fontWeight: '900', fontSize: 14 },
  centeredBox: { paddingVertical: 40, alignItems: 'center' },
  emptyCard: {
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: THEME.ink, marginBottom: 4 },
  emptySubtitle: { fontSize: 13, color: THEME.textSecondary, textAlign: 'center' },
  postCard: {
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 16,
    marginBottom: 14,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 0.9,
    shadowRadius: 0,
  },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 10,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 5,
    backgroundColor: THEME.oliveLight,
    borderWidth: 1.5,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: THEME.oliveDark, fontSize: 16, fontWeight: '900' },
  postMeta: { flex: 1 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  authorName: { fontSize: 15, fontWeight: '800', color: THEME.ink },
  adminTag: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1,
    borderColor: THEME.ochre,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  adminTagText: { fontSize: 10, fontWeight: '900', color: THEME.ochreDark },
  postDate: { fontSize: 12, fontWeight: '600', color: THEME.textMuted, marginTop: 2 },
  deletePostBtn: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 1.5,
    borderColor: THEME.terracotta,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 5,
  },
  deletePostBtnText: { fontSize: 11, fontWeight: '800', color: THEME.terracottaDark },
  postContent: {
    fontSize: 15,
    lineHeight: 22,
    color: THEME.ink,
    fontWeight: '500',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(3, 8, 17, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: THEME.surface,
    borderRadius: 6,
    padding: 20,
    borderWidth: 2,
    borderColor: THEME.border,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 5, height: 5 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
  modalSubtitle: {
    fontSize: 13,
    color: THEME.textSecondary,
    lineHeight: 19,
    marginBottom: 14,
  },
  weekdaySelectorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  weekdayBtn: {
    flexGrow: 1,
    minWidth: 58,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: THEME.border,
    backgroundColor: THEME.bgSubtle,
    alignItems: 'center',
  },
  weekdayBtnActive: {
    backgroundColor: THEME.olive,
    borderColor: THEME.ochre,
  },
  weekdayBtnText: {
    fontSize: 12,
    fontWeight: '900',
    color: THEME.textSecondary,
  },
  weekdayBtnTextActive: {
    color: THEME.textOnDark,
  },
  helperSubText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.oliveDark,
    marginTop: 6,
  },
  autoApplyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 5,
    padding: 12,
    marginBottom: 14,
  },
  autoApplyTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: THEME.ink,
    marginBottom: 2,
  },
  autoApplyDesc: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.textSecondary,
    lineHeight: 16,
  },
  recurringSectionHeading: {
    fontSize: 11,
    fontWeight: '900',
    color: THEME.ochreDark,
    letterSpacing: 0.7,
    marginBottom: 8,
  },
  weekEditorCard: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 5,
    padding: 12,
    marginBottom: 12,
  },
  weekEditorTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: THEME.oliveDark,
    marginBottom: 8,
  },
  fieldBlock: { marginBottom: 12 },
  twoColFields: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.ink,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 5,
  },
  fieldInput: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    fontWeight: '600',
    color: THEME.ink,
  },
  presetWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 7,
  },
  presetChip: {
    backgroundColor: THEME.surface,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  presetChipActive: {
    backgroundColor: THEME.olive,
    borderColor: THEME.oliveDark,
  },
  presetChipText: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.textSecondary,
  },
  presetChipTextActive: {
    color: THEME.textOnDark,
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 10,
  },
  cancelBtn: {
    backgroundColor: THEME.surfaceMuted,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: THEME.border,
  },
  cancelBtnText: { fontSize: 13, fontWeight: '800', color: THEME.ink },
  confirmDeleteBtn: {
    backgroundColor: THEME.terracotta,
    borderWidth: 2,
    borderColor: THEME.terracottaDark,
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 5,
  },
  confirmDeleteBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
});
