import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { AnimatedButton } from '@/components/AnimatedButton';
import { CrossPlatformDateInput } from '@/components/CrossPlatformDateTimeInput';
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

const CADET_UNIFORM_PRESETS = [
  'ABU (Airman Battle Uniform)',
  'Class B Blues (Short Sleeve)',
  'Class A Blues (Service Coat)',
  'PT Gear (Athletic / Hydration)',
  'Flight Suit (CWU-27/P)',
];

const SENIOR_UNIFORM_PRESETS = [
  'Corporate Working Uniform / Polo',
  'Aviator Shirt & Gray Trousers',
  'ABU (Airman Battle Uniform)',
  'USAF-Style Blues',
  'Civilian Casual / PT',
];

const getCurrentMonthLabel = () =>
  new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

const DEFAULT_MONTHLY_SCHEDULE: MonthlyUniformEntry[] = [
  {
    week: 1,
    label: 'Week 1',
    date: '',
    cadetUniform: 'Class B Blues (Short Sleeve)',
    seniorUniform: 'Aviator Shirt & Gray Trousers',
    focusTopic: 'Character Development & Open Ranks Inspection',
  },
  {
    week: 2,
    label: 'Week 2',
    date: '',
    cadetUniform: 'ABU (Airman Battle Uniform)',
    seniorUniform: 'Corporate Working Uniform / Polo',
    focusTopic: 'Aerospace Education & STEM Lab',
  },
  {
    week: 3,
    label: 'Week 3',
    date: '',
    cadetUniform: 'ABU (Airman Battle Uniform)',
    seniorUniform: 'ABU (Airman Battle Uniform)',
    focusTopic: 'Leadership, Drill & Emergency Services',
  },
  {
    week: 4,
    label: 'Week 4',
    date: '',
    cadetUniform: 'PT Gear (Athletic / Hydration)',
    seniorUniform: 'Civilian Casual / PT',
    focusTopic: 'CPFT Fitness Testing & Safety Briefing',
  },
  {
    week: 5,
    label: 'Week 5 (5th-Week Bonus)',
    date: '',
    cadetUniform: 'ABU (Airman Battle Uniform)',
    seniorUniform: 'Corporate Working Uniform / Polo',
    focusTopic: 'Fun / Moral Leadership / Special Activity',
  },
];

const normalizeMonthlySchedule = (
  raw?: MonthlyUniformEntry[] | null
): MonthlyUniformEntry[] => {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_MONTHLY_SCHEDULE.map((item) => ({ ...item }));
  }
  return [1, 2, 3, 4, 5].map((wk) => {
    const found = raw.find((entry) => entry && Number(entry.week) === wk);
    const fallback = DEFAULT_MONTHLY_SCHEDULE[wk - 1];
    return {
      week: wk,
      label: found?.label?.trim() || fallback.label,
      date: found?.date || '',
      cadetUniform: found?.cadetUniform?.trim() || fallback.cadetUniform,
      seniorUniform: found?.seniorUniform?.trim() || fallback.seniorUniform,
      focusTopic: found?.focusTopic ?? fallback.focusTopic,
    };
  });
};

const DEFAULT_BRIEFING: Required<
  Omit<MeetingBriefing, 'monthlyUniformSchedule' | 'uniformMonth'>
> = {
  meetingDate: '',
  meetingTime: '18:30 - 20:30',
  location: 'Squadron Headquarters',
  cadetUniform: 'ABU (Airman Battle Uniform)',
  seniorUniform: 'Corporate Working Uniform / Polo',
  focusTopic: 'Leadership & Aerospace Night',
  safetyNote: 'Bring CAPID, hydration source, and notebook.',
};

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
  const briefing = {
    ...DEFAULT_BRIEFING,
    ...rawBriefing,
    uniformMonth: rawBriefing.uniformMonth || getCurrentMonthLabel(),
    monthlyUniformSchedule: normalizeMonthlySchedule(
      rawBriefing.monthlyUniformSchedule
    ),
  };

  const [briefModalVisible, setBriefModalVisible] = useState(false);
  const [editorSection, setEditorSection] = useState<'next' | 'monthly'>('next');
  const [briefDate, setBriefDate] = useState(briefing.meetingDate);
  const [briefTime, setBriefTime] = useState(briefing.meetingTime);
  const [briefLocation, setBriefLocation] = useState(briefing.location);
  const [briefCadetUod, setBriefCadetUod] = useState(briefing.cadetUniform);
  const [briefSeniorUod, setBriefSeniorUod] = useState(briefing.seniorUniform);
  const [briefTopic, setBriefTopic] = useState(briefing.focusTopic);
  const [briefSafety, setBriefSafety] = useState(briefing.safetyNote);
  const [uniformMonthDraft, setUniformMonthDraft] = useState(briefing.uniformMonth);
  const [monthlyDraft, setMonthlyDraft] = useState<MonthlyUniformEntry[]>(() =>
    normalizeMonthlySchedule(rawBriefing.monthlyUniformSchedule)
  );
  const [savingBriefing, setSavingBriefing] = useState(false);

  const posts = externalPosts ?? localPosts;
  const setPosts = setExternalPosts ?? setLocalPosts;

  const currentMember = safeMembers.find((m) => m.user_id === currentUserId);
  const isCadetOfficer = useMemo(
    () => isCadetOfficerNameOrRank(currentMember?.full_name),
    [currentMember?.full_name]
  );

  // Admins, Cadet Officers, Event Creators, and Dev Access can edit the next squadron meetings & monthly uniforms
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

  const openBriefingEditor = (initialTab: 'next' | 'monthly' = 'next') => {
    setEditorSection(initialTab);
    setBriefDate(briefing.meetingDate || '');
    setBriefTime(briefing.meetingTime || '18:30 - 20:30');
    setBriefLocation(briefing.location || 'Squadron Headquarters');
    setBriefCadetUod(briefing.cadetUniform || 'ABU (Airman Battle Uniform)');
    setBriefSeniorUod(
      briefing.seniorUniform || 'Corporate Working Uniform / Polo'
    );
    setBriefTopic(briefing.focusTopic || 'Leadership & Aerospace Night');
    setBriefSafety(
      briefing.safetyNote || 'Bring CAPID, hydration source, and notebook.'
    );
    setUniformMonthDraft(briefing.uniformMonth || getCurrentMonthLabel());
    setMonthlyDraft(
      normalizeMonthlySchedule(squadron?.next_meeting_briefing?.monthlyUniformSchedule)
    );
    setBriefModalVisible(true);
  };

  const updateMonthlyWeekField = (
    weekNum: number,
    field: keyof MonthlyUniformEntry,
    value: string
  ) => {
    setMonthlyDraft((prev) =>
      prev.map((w) => (w.week === weekNum ? { ...w, [field]: value } : w))
    );
  };

  const applyWeekToNextMeeting = (entry: MonthlyUniformEntry) => {
    setBriefCadetUod(entry.cadetUniform);
    setBriefSeniorUod(entry.seniorUniform);
    if (entry.focusTopic) setBriefTopic(entry.focusTopic);
    if (entry.date) setBriefDate(entry.date);
    setEditorSection('next');
    showAppAlert(
      `Loaded Week ${entry.week}`,
      'Copied this week into Next Meeting. Click "Save Schedule" when ready.',
      'info'
    );
  };

  const handleSaveBriefing = async () => {
    const nextBriefing: MeetingBriefing = {
      meetingDate: briefDate.trim(),
      meetingTime: briefTime.trim() || '18:30 - 20:30',
      location: briefLocation.trim() || 'Squadron Headquarters',
      cadetUniform: briefCadetUod.trim() || 'ABU',
      seniorUniform: briefSeniorUod.trim() || 'Corporate Working Uniform',
      focusTopic: briefTopic.trim() || 'Weekly Squadron Meeting',
      safetyNote: briefSafety.trim(),
      uniformMonth: uniformMonthDraft.trim() || getCurrentMonthLabel(),
      monthlyUniformSchedule: monthlyDraft.map((item) => ({
        week: item.week,
        label: item.label || `Week ${item.week}`,
        date: (item.date || '').trim(),
        cadetUniform: item.cadetUniform.trim() || 'ABU (Airman Battle Uniform)',
        seniorUniform:
          item.seniorUniform.trim() || 'Corporate Working Uniform / Polo',
        focusTopic: (item.focusTopic || '').trim(),
      })),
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
        // Fallback direct update if admin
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
        'Schedule & UOD Saved',
        'Next squadron meeting and monthly uniform rotation updated.',
        'success'
      );
    } catch (err: any) {
      showAppAlert(
        'Error',
        err?.message || 'Could not update meeting schedule & monthly uniforms.',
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

  return (
    <View style={styles.container}>
      <View style={styles.banner}>
        <View style={styles.bannerTopRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.bannerOverline}>CIVIL AIR PATROL • SQUADRON BULLETIN</Text>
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
              <Text style={styles.bannerCodeLabel}>UNIT CODE • TAP TO COPY</Text>
              <Text style={styles.bannerCodeValue}>{joinCode}</Text>
            </AnimatedButton>
          )}
        </View>
      </View>

      {/* CAP Next Meeting & Monthly Uniform of the Day Operational Board */}
      <View style={styles.uodBoard}>
        <View style={styles.uodHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.uodOverline}>NEXT MEETING &amp; UNIFORM OF THE DAY</Text>
            <Text style={styles.uodFocusTitle}>{briefing.focusTopic}</Text>
            <Text style={styles.uodScheduleMeta}>
              {briefing.meetingDate ? `${briefing.meetingDate} • ` : ''}
              {briefing.meetingTime}
              {briefing.location ? ` • ${briefing.location}` : ''}
            </Text>
          </View>
          {canEditBriefing && (
            <View style={styles.uodEditBtnRow}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => openBriefingEditor('next')}
                style={styles.editBriefBtn}
              >
                <Text style={styles.editBriefBtnText}>Edit Next Meeting</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => openBriefingEditor('monthly')}
                style={styles.monthlyBriefBtn}
              >
                <Text style={styles.monthlyBriefBtnText}>Monthly Uniforms</Text>
              </AnimatedButton>
            </View>
          )}
        </View>

        <View style={styles.uodGrid}>
          <View style={styles.uodTile}>
            <Text style={styles.uodTileLabel}>CADET UOD</Text>
            <Text style={styles.uodTileValue}>{briefing.cadetUniform}</Text>
          </View>
          <View style={styles.uodTile}>
            <Text style={styles.uodTileLabel}>SENIOR UOD</Text>
            <Text style={styles.uodTileValue}>{briefing.seniorUniform}</Text>
          </View>
        </View>

        {Boolean(briefing.safetyNote) && (
          <View style={styles.safetyStrip}>
            <Text style={styles.safetyLabel}>SAFETY / GEAR NOTE:</Text>
            <Text style={styles.safetyText}>{briefing.safetyNote}</Text>
          </View>
        )}

        {/* Monthly Weekly Uniform Schedule */}
        <View style={styles.monthlySection}>
          <View style={styles.monthlyHeaderRow}>
            <Text style={styles.monthlyHeading}>
              MONTHLY UNIFORM ROTATION • {briefing.uniformMonth.toUpperCase()}
            </Text>
            {isCadetOfficer && !isAdmin && (
              <View style={styles.cadetOfficerBadge}>
                <Text style={styles.cadetOfficerBadgeText}>CADET OFFICER EDIT ACCESS</Text>
              </View>
            )}
          </View>
          <View style={styles.monthlyGrid}>
            {briefing.monthlyUniformSchedule.map((wk) => (
              <View key={wk.week} style={styles.weekCard}>
                <View style={styles.weekCardHeader}>
                  <Text style={styles.weekBadgeText}>WEEK {wk.week}</Text>
                  {Boolean(wk.date) && (
                    <Text style={styles.weekDateText}>{wk.date}</Text>
                  )}
                </View>
                <Text style={styles.weekCadetUod} numberOfLines={2}>
                  Cadets: {wk.cadetUniform}
                </Text>
                <Text style={styles.weekSeniorUod} numberOfLines={1}>
                  Seniors: {wk.seniorUniform}
                </Text>
                {Boolean(wk.focusTopic) && (
                  <Text style={styles.weekFocusText} numberOfLines={2}>
                    {wk.focusTopic}
                  </Text>
                )}
              </View>
            ))}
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
          <ActivityIndicator size="large" color={THEME.olive} />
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

      {/* Edit Next Meeting & Monthly Uniforms Modal */}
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
              { maxWidth: 560, maxHeight: Math.max(440, height * 0.88) },
            ]}
          >
            <Text style={styles.modalTitle}>
              Squadron Meeting &amp; Monthly Uniform Plan
            </Text>
            <Text style={styles.modalSubtitle}>
              Cadet Officers and Command Staff can configure the next squadron meeting and
              set each week&apos;s uniform for the month.
            </Text>

            <View style={styles.modalTabBar}>
              <AnimatedButton
                onPress={() => setEditorSection('next')}
                style={[
                  styles.modalTabBtn,
                  editorSection === 'next' && styles.modalTabBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.modalTabBtnText,
                    editorSection === 'next' && styles.modalTabBtnTextActive,
                  ]}
                >
                  Next Squadron Meeting
                </Text>
              </AnimatedButton>
              <AnimatedButton
                onPress={() => setEditorSection('monthly')}
                style={[
                  styles.modalTabBtn,
                  editorSection === 'monthly' && styles.modalTabBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.modalTabBtnText,
                    editorSection === 'monthly' && styles.modalTabBtnTextActive,
                  ]}
                >
                  Monthly Uniform Schedule (Weeks 1–5)
                </Text>
              </AnimatedButton>
            </View>

            <ScrollView
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
            >
              {editorSection === 'next' ? (
                <>
                  <View style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>Training Focus / Night Theme</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={briefTopic}
                      onChangeText={setBriefTopic}
                      placeholder="e.g., Leadership & Drill, Aerospace Night, Safety / Moral Leadership"
                      placeholderTextColor={THEME.textMuted}
                    />
                  </View>

                  <View style={styles.twoColFields}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Meeting Date (Optional)</Text>
                      <CrossPlatformDateInput
                        value={briefDate}
                        onChange={setBriefDate}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Meeting Time</Text>
                      <TextInput
                        style={styles.fieldInput}
                        value={briefTime}
                        onChangeText={setBriefTime}
                        placeholder="18:30 - 20:30"
                        placeholderTextColor={THEME.textMuted}
                      />
                    </View>
                  </View>

                  <View style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>Location</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={briefLocation}
                      onChangeText={setBriefLocation}
                      placeholder="Squadron Headquarters"
                      placeholderTextColor={THEME.textMuted}
                    />
                  </View>

                  <View style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>Cadet Uniform of the Day</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={briefCadetUod}
                      onChangeText={setBriefCadetUod}
                      placeholder="ABU (Airman Battle Uniform)"
                      placeholderTextColor={THEME.textMuted}
                    />
                    <View style={styles.presetWrap}>
                      {CADET_UNIFORM_PRESETS.map((u) => (
                        <AnimatedButton
                          key={u}
                          onPress={() => setBriefCadetUod(u)}
                          style={[
                            styles.presetChip,
                            briefCadetUod === u && styles.presetChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.presetChipText,
                              briefCadetUod === u && styles.presetChipTextActive,
                            ]}
                          >
                            {u}
                          </Text>
                        </AnimatedButton>
                      ))}
                    </View>
                  </View>

                  <View style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>Senior Member Uniform</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={briefSeniorUod}
                      onChangeText={setBriefSeniorUod}
                      placeholder="Corporate Working Uniform / Polo"
                      placeholderTextColor={THEME.textMuted}
                    />
                    <View style={styles.presetWrap}>
                      {SENIOR_UNIFORM_PRESETS.map((u) => (
                        <AnimatedButton
                          key={u}
                          onPress={() => setBriefSeniorUod(u)}
                          style={[
                            styles.presetChip,
                            briefSeniorUod === u && styles.presetChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.presetChipText,
                              briefSeniorUod === u && styles.presetChipTextActive,
                            ]}
                          >
                            {u}
                          </Text>
                        </AnimatedButton>
                      ))}
                    </View>
                  </View>

                  <View style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>Safety / Equipment Reminder</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={briefSafety}
                      onChangeText={setBriefSafety}
                      placeholder="Bring CAPID, hydration source, CAPF 161..."
                      placeholderTextColor={THEME.textMuted}
                    />
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>Schedule Month Label</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={uniformMonthDraft}
                      onChangeText={setUniformMonthDraft}
                      placeholder="e.g., December 2026"
                      placeholderTextColor={THEME.textMuted}
                    />
                  </View>

                  {monthlyDraft.map((entry) => (
                    <View key={entry.week} style={styles.weekEditorCard}>
                      <View style={styles.weekEditorHeader}>
                        <Text style={styles.weekEditorTitle}>
                          Week {entry.week} Meeting
                        </Text>
                        <AnimatedButton
                          onPress={() => applyWeekToNextMeeting(entry)}
                          style={styles.useAsNextBtn}
                        >
                          <Text style={styles.useAsNextBtnText}>
                            Set as Next Meeting →
                          </Text>
                        </AnimatedButton>
                      </View>

                      <View style={styles.twoColFields}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.fieldLabel}>Meeting Date (Optional)</Text>
                          <CrossPlatformDateInput
                            value={entry.date || ''}
                            onChange={(val) =>
                              updateMonthlyWeekField(entry.week, 'date', val)
                            }
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.fieldLabel}>Weekly Focus / Activity</Text>
                          <TextInput
                            style={styles.fieldInput}
                            value={entry.focusTopic || ''}
                            onChangeText={(val) =>
                              updateMonthlyWeekField(entry.week, 'focusTopic', val)
                            }
                            placeholder="Aerospace / Character / PT..."
                            placeholderTextColor={THEME.textMuted}
                          />
                        </View>
                      </View>

                      <View style={styles.fieldBlock}>
                        <Text style={styles.fieldLabel}>Cadet Uniform</Text>
                        <TextInput
                          style={styles.fieldInput}
                          value={entry.cadetUniform}
                          onChangeText={(val) =>
                            updateMonthlyWeekField(entry.week, 'cadetUniform', val)
                          }
                          placeholder="ABU / Blues / PT Gear"
                          placeholderTextColor={THEME.textMuted}
                        />
                        <View style={styles.presetWrap}>
                          {CADET_UNIFORM_PRESETS.map((u) => (
                            <AnimatedButton
                              key={`${entry.week}-c-${u}`}
                              onPress={() =>
                                updateMonthlyWeekField(entry.week, 'cadetUniform', u)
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

                      <View style={{ marginBottom: 4 }}>
                        <Text style={styles.fieldLabel}>Senior Uniform</Text>
                        <TextInput
                          style={styles.fieldInput}
                          value={entry.seniorUniform}
                          onChangeText={(val) =>
                            updateMonthlyWeekField(entry.week, 'seniorUniform', val)
                          }
                          placeholder="Corporate Polo / Aviator / ABU"
                          placeholderTextColor={THEME.textMuted}
                        />
                        <View style={styles.presetWrap}>
                          {SENIOR_UNIFORM_PRESETS.map((u) => (
                            <AnimatedButton
                              key={`${entry.week}-s-${u}`}
                              onPress={() =>
                                updateMonthlyWeekField(entry.week, 'seniorUniform', u)
                              }
                              style={[
                                styles.presetChip,
                                entry.seniorUniform === u && styles.presetChipActive,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.presetChipText,
                                  entry.seniorUniform === u &&
                                    styles.presetChipTextActive,
                                ]}
                              >
                                {u}
                              </Text>
                            </AnimatedButton>
                          ))}
                        </View>
                      </View>
                    </View>
                  ))}
                </>
              )}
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
    backgroundColor: THEME.olive,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: THEME.oliveDark,
    padding: 20,
    marginBottom: 14,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 1,
    shadowRadius: 14,
  },
  bannerTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 14,
  },
  bannerOverline: {
    color: THEME.ochreLight,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
    marginBottom: 4,
  },
  bannerTitle: { color: THEME.textOnDark, fontSize: 23, fontWeight: '900' },
  bannerSubtitle: {
    color: THEME.oliveLight,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 4,
  },
  bannerCodeBlock: {
    backgroundColor: THEME.ochre,
    borderRadius: 12,
    paddingHorizontal: 15,
    paddingVertical: 9,
    alignItems: 'center',
  },
  bannerCodeLabel: {
    color: THEME.ink,
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  bannerCodeValue: {
    color: THEME.ink,
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 2.2,
    marginTop: 2,
  },
  uodBoard: {
    backgroundColor: THEME.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: THEME.border,
    padding: 16,
    marginBottom: 16,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 10,
  },
  uodHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 12,
  },
  uodOverline: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.9,
    color: THEME.slate,
    marginBottom: 2,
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
    marginTop: 2,
  },
  uodEditBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  editBriefBtn: {
    backgroundColor: THEME.oliveLight,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  editBriefBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.oliveDark,
  },
  monthlyBriefBtn: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1.5,
    borderColor: THEME.ochre,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  monthlyBriefBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
  },
  uodGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  uodTile: {
    flex: 1,
    minWidth: 180,
    backgroundColor: THEME.surfaceMuted,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.borderMuted,
    padding: 11,
  },
  uodTileLabel: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.olive,
    letterSpacing: 0.6,
    marginBottom: 3,
  },
  uodTileValue: {
    fontSize: 14,
    fontWeight: '800',
    color: THEME.ink,
  },
  safetyStrip: {
    marginTop: 10,
    backgroundColor: THEME.ochreLight,
    borderRadius: 10,
    borderWidth: 1,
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
    borderTopColor: THEME.surfaceMuted,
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
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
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
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 10,
    padding: 10,
  },
  weekCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  weekBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.olive,
    letterSpacing: 0.5,
  },
  weekDateText: {
    fontSize: 10,
    fontWeight: '700',
    color: THEME.textMuted,
  },
  weekCadetUod: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
  },
  weekSeniorUod: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.textSecondary,
    marginTop: 2,
  },
  weekFocusText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.slateDark,
    marginTop: 4,
  },
  composerCard: {
    backgroundColor: THEME.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: THEME.border,
    padding: 16,
    marginBottom: 18,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 10,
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
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 8,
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
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.borderMuted,
    borderRadius: 10,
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
    borderWidth: 1.5,
    borderColor: THEME.oliveDark,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  postButtonText: { color: THEME.textOnDark, fontWeight: '800', fontSize: 14 },
  centeredBox: { paddingVertical: 40, alignItems: 'center' },
  emptyCard: {
    backgroundColor: THEME.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: THEME.border,
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: THEME.ink, marginBottom: 4 },
  emptySubtitle: { fontSize: 13, color: THEME.textSecondary, textAlign: 'center' },
  postCard: {
    backgroundColor: THEME.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: THEME.border,
    padding: 16,
    marginBottom: 14,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 8,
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
    borderRadius: 12,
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
    borderRadius: 6,
  },
  adminTagText: { fontSize: 10, fontWeight: '900', color: THEME.ink },
  postDate: { fontSize: 12, fontWeight: '600', color: THEME.textMuted, marginTop: 2 },
  deletePostBtn: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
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
    backgroundColor: 'rgba(19, 38, 64, 0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: THEME.surface,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1.5,
    borderColor: THEME.border,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 1,
    shadowRadius: 20,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
  modalSubtitle: {
    fontSize: 13,
    color: THEME.textSecondary,
    lineHeight: 19,
    marginBottom: 12,
  },
  modalTabBar: {
    flexDirection: 'row',
    backgroundColor: THEME.surfaceMuted,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 3,
    gap: 4,
    marginBottom: 14,
  },
  modalTabBtn: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  modalTabBtnActive: {
    backgroundColor: THEME.olive,
  },
  modalTabBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
    textAlign: 'center',
  },
  modalTabBtnTextActive: {
    color: THEME.textOnDark,
  },
  weekEditorCard: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  weekEditorHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  weekEditorTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: THEME.oliveDark,
  },
  useAsNextBtn: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1,
    borderColor: THEME.ochre,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  useAsNextBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.ink,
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
    borderRadius: 10,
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
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  presetChipActive: {
    backgroundColor: THEME.olive,
    borderColor: THEME.oliveDark,
  },
  presetChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.ink,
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
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: THEME.border,
  },
  cancelBtnText: { fontSize: 13, fontWeight: '800', color: THEME.ink },
  confirmDeleteBtn: {
    backgroundColor: THEME.terracotta,
    borderWidth: 1.5,
    borderColor: THEME.terracottaDark,
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  confirmDeleteBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
});
