import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AnimatedButton } from '@/components/AnimatedButton';
import { CrossPlatformDateInput } from '@/components/CrossPlatformDateTimeInput';
import { copyJoinCode, showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { DEV_USER_ID, THEME } from '@/lib/theme';
import {
  MeetingBriefing,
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

const DEFAULT_BRIEFING: Required<MeetingBriefing> = {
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
}: StreamTabProps) {
  const safeMembers = Array.isArray(members) ? members : [];
  const [localPosts, setLocalPosts] = useState<StreamPost[]>([]);
  const [draft, setDraft] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [loading, setLoading] = useState(!externalPosts);
  const [posting, setPosting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmPost, setConfirmPost] = useState<StreamPost | null>(null);

  const briefing: Required<MeetingBriefing> = {
    ...DEFAULT_BRIEFING,
    ...(squadron?.next_meeting_briefing || {}),
  };

  const [briefModalVisible, setBriefModalVisible] = useState(false);
  const [briefDate, setBriefDate] = useState(briefing.meetingDate);
  const [briefTime, setBriefTime] = useState(briefing.meetingTime);
  const [briefLocation, setBriefLocation] = useState(briefing.location);
  const [briefCadetUod, setBriefCadetUod] = useState(briefing.cadetUniform);
  const [briefSeniorUod, setBriefSeniorUod] = useState(briefing.seniorUniform);
  const [briefTopic, setBriefTopic] = useState(briefing.focusTopic);
  const [briefSafety, setBriefSafety] = useState(briefing.safetyNote);
  const [savingBriefing, setSavingBriefing] = useState(false);

  const posts = externalPosts ?? localPosts;
  const setPosts = setExternalPosts ?? setLocalPosts;

  const currentMember = safeMembers.find((m) => m.user_id === currentUserId);
  const canEditBriefing = isAdmin || Boolean(currentMember?.can_create_events);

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
    setBriefModalVisible(true);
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
    };

    try {
      setSavingBriefing(true);
      const { data, error } = await supabase
        .from('squadrons')
        .update({ next_meeting_briefing: nextBriefing })
        .eq('id', squadronId)
        .select()
        .single();
      if (error) throw error;
      if (data && setSquadron) {
        setSquadron({ ...squadron, ...data, next_meeting_briefing: nextBriefing });
      }
      setBriefModalVisible(false);
      showAppAlert('Briefing Updated', 'Uniform of the Day & meeting board saved.', 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Could not update meeting briefing.', 'error');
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

      {/* CAP Next Meeting & Uniform of the Day (UOD) Operational Board */}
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
            <AnimatedButton
              elevated
              shadowOffset={2}
              onPress={openBriefingEditor}
              style={styles.editBriefBtn}
            >
              <Text style={styles.editBriefBtnText}>Update UOD</Text>
            </AnimatedButton>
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

      {/* Edit UOD & Meeting Briefing Modal */}
      <Modal
        animationType="fade"
        transparent
        visible={briefModalVisible}
        onRequestClose={() => setBriefModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxWidth: 480 }]}>
            <Text style={styles.modalTitle}>Update Meeting &amp; UOD Board</Text>
            <Text style={styles.modalSubtitle}>
              Set the Uniform of the Day, training focus, and safety notes for the next
              squadron meeting.
            </Text>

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
                <CrossPlatformDateInput value={briefDate} onChange={setBriefDate} />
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
                  <Text style={styles.postButtonText}>Save Briefing</Text>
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
    minWidth: 120,
    alignItems: 'center',
  },
  postButtonText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
  centeredBox: { paddingVertical: 40, alignItems: 'center' },
  emptyCard: {
    backgroundColor: THEME.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: THEME.border,
    padding: 32,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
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
    marginBottom: 12,
    gap: 10,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: THEME.oliveLight,
    borderWidth: 1.5,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: THEME.oliveDark, fontSize: 16, fontWeight: '900' },
  postMeta: { flex: 1 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  authorName: { fontSize: 15, fontWeight: '800', color: THEME.ink, flexShrink: 1 },
  adminTag: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1,
    borderColor: THEME.ochre,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  adminTagText: { color: THEME.ochreDark, fontSize: 10, fontWeight: '900' },
  postDate: { fontSize: 12, fontWeight: '600', color: THEME.textMuted, marginTop: 2 },
  deletePostBtn: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  deletePostBtnText: { fontSize: 12, fontWeight: '800', color: THEME.terracottaDark },
  postContent: { fontSize: 15, lineHeight: 22, color: THEME.ink, fontWeight: '500' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(19, 38, 64, 0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: THEME.surface,
    borderRadius: 16,
    padding: 22,
    borderWidth: 1.5,
    borderColor: THEME.border,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 1,
    shadowRadius: 20,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
  modalSubtitle: { fontSize: 13, color: THEME.textSecondary, marginBottom: 14 },
  fieldBlock: { marginBottom: 11 },
  twoColFields: { flexDirection: 'row', gap: 10, marginBottom: 11 },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.ink,
    textTransform: 'uppercase',
    marginBottom: 5,
  },
  fieldInput: {
    backgroundColor: THEME.surface,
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
    marginTop: 6,
  },
  presetChip: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  presetChipActive: {
    backgroundColor: THEME.olive,
    borderColor: THEME.oliveDark,
  },
  presetChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.textSecondary,
  },
  presetChipTextActive: {
    color: THEME.textOnDark,
  },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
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
