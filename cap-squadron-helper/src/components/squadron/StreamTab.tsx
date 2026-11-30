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
import { copyJoinCode, showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { DEV_USER_ID, THEME } from '@/lib/theme';
import { Squadron, SquadronMember, StreamPost } from '@/types/squadron';

interface StreamTabProps {
  squadron: Squadron;
  squadronId: string;
  posts?: StreamPost[];
  setPosts?: React.Dispatch<React.SetStateAction<StreamPost[]>>;
  members?: SquadronMember[];
  currentUserId: string;
  isAdmin: boolean;
  isDevUser?: boolean;
}

export default function StreamTab({
  squadron,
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
  const [loading, setLoading] = useState(!externalPosts);
  const [posting, setPosting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmPost, setConfirmPost] = useState<StreamPost | null>(null);

  const posts = externalPosts ?? localPosts;
  const setPosts = setExternalPosts ?? setLocalPosts;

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
    const content = draft.trim();
    if (!content) return;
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

      <View style={styles.composerCard}>
        <Text style={styles.composerLabel}>POST ANNOUNCEMENT</Text>
        <TextInput
          style={styles.composerInput}
          placeholder="Write uniform reminders, meeting updates, or cadet notes..."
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
    borderRadius: 6,
    borderWidth: 2.5,
    borderColor: THEME.border,
    padding: 20,
    marginBottom: 16,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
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
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 4,
    paddingHorizontal: 14,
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
  composerCard: {
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2.5,
    borderColor: THEME.border,
    padding: 16,
    marginBottom: 18,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  composerLabel: {
    fontSize: 11,
    fontWeight: '900',
    color: THEME.oliveDark,
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  composerInput: {
    minHeight: 74,
    fontSize: 15,
    fontWeight: '500',
    color: THEME.ink,
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.borderMuted,
    borderRadius: 4,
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
    borderRadius: 4,
    minWidth: 120,
    alignItems: 'center',
  },
  postButtonText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
  centeredBox: { paddingVertical: 40, alignItems: 'center' },
  emptyCard: {
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 32,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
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
    shadowOpacity: 1,
    shadowRadius: 0,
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
    borderRadius: 4,
    backgroundColor: THEME.oliveLight,
    borderWidth: 2,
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
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 3,
  },
  adminTagText: { color: THEME.ochreDark, fontSize: 10, fontWeight: '900' },
  postDate: { fontSize: 12, fontWeight: '600', color: THEME.textMuted, marginTop: 2 },
  deletePostBtn: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 4,
  },
  deletePostBtnText: { fontSize: 12, fontWeight: '800', color: THEME.terracottaDark },
  postContent: { fontSize: 15, lineHeight: 22, color: THEME.ink, fontWeight: '500' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(31, 36, 29, 0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: THEME.surface,
    borderRadius: 6,
    padding: 22,
    borderWidth: 2.5,
    borderColor: THEME.border,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 6, height: 6 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: THEME.ink, marginBottom: 6 },
  modalSubtitle: { fontSize: 13, color: THEME.textSecondary, marginBottom: 18 },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: {
    backgroundColor: THEME.surfaceMuted,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: THEME.border,
  },
  cancelBtnText: { fontSize: 13, fontWeight: '800', color: THEME.ink },
  confirmDeleteBtn: {
    backgroundColor: THEME.terracotta,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 4,
  },
  confirmDeleteBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
});
