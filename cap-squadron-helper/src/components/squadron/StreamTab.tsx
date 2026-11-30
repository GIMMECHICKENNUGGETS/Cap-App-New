import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { copyJoinCode, showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { Squadron, SquadronMember, StreamPost } from '@/types/squadron';

interface StreamTabProps {
  squadron: Squadron;
  squadronId: string;
  posts?: StreamPost[];
  setPosts?: React.Dispatch<React.SetStateAction<StreamPost[]>>;
  members?: SquadronMember[];
  currentUserId: string;
  isAdmin: boolean;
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
    stateOrWing && charter ? `${stateOrWing}-${charter}` : charter || stateOrWing;
  const joinCode = squadron?.join_code || squadron?.code || squadron?.invite_code || '';

  return (
    <View style={styles.container}>
      <View style={styles.banner}>
        <View style={styles.bannerTopRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.bannerOverline}>CIVIL AIR PATROL • SQUADRON STREAM</Text>
            <Text style={styles.bannerTitle}>{bannerTitle}</Text>
            {Boolean(subtitleText) && (
              <Text style={styles.bannerSubtitle}>Charter {subtitleText}</Text>
            )}
          </View>
          {Boolean(joinCode) && (
            <Pressable
              onPress={() => copyJoinCode(joinCode)}
              style={({ pressed }) => [styles.bannerCodePill, pressed && styles.pressed]}
            >
              <Text style={styles.bannerCodeLabel}>UNIT CODE</Text>
              <Text style={styles.bannerCodeValue}>{joinCode}</Text>
            </Pressable>
          )}
        </View>
      </View>

      <View style={styles.composerCard}>
        <TextInput
          style={styles.composerInput}
          placeholder="Announce something to your squadron..."
          placeholderTextColor="#94A3B8"
          multiline
          value={draft}
          onChangeText={setDraft}
        />
        <View style={styles.composerFooter}>
          <Text style={styles.composerHint}>
            Posting triggers a stream ping to squadron members
          </Text>
          <Pressable
            style={({ pressed }) => [
              styles.postButton,
              (!draft.trim() || posting) && styles.disabled,
              pressed && styles.pressed,
            ]}
            onPress={handlePost}
            disabled={!draft.trim() || posting}
          >
            {posting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.postButtonText}>Post</Text>
            )}
          </Pressable>
        </View>
      </View>

      {loading ? (
        <View style={styles.centeredBox}>
          <ActivityIndicator size="large" color="#1A73E8" />
        </View>
      ) : posts.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No announcements yet</Text>
          <Text style={styles.emptySubtitle}>
            Share meeting updates, uniform reminders, or squadron news above.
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
                        <Text style={styles.adminTagText}>Admin</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.postDate}>{formatTimestamp(post.created_at)}</Text>
                </View>
                {canDelete && (
                  <Pressable
                    onPress={() => setConfirmPost(post)}
                    disabled={deletingId === post.id}
                    style={({ pressed }) => [styles.deletePostBtn, pressed && styles.pressed]}
                  >
                    {deletingId === post.id ? (
                      <ActivityIndicator size="small" color="#DC2626" />
                    ) : (
                      <Text style={styles.deletePostBtnText}>Delete</Text>
                    )}
                  </Pressable>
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
              Are you sure you want to delete this announcement? This cannot be undone.
            </Text>
            <View style={styles.modalFooter}>
              <Pressable
                onPress={() => setConfirmPost(null)}
                style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => confirmPost && handleDeletePost(confirmPost.id)}
                disabled={Boolean(deletingId)}
                style={({ pressed }) => [styles.confirmDeleteBtn, pressed && styles.pressed]}
              >
                {deletingId ? (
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
  banner: {
    backgroundColor: '#1A73E8',
    borderRadius: 14,
    padding: 20,
    marginBottom: 16,
  },
  bannerTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  bannerOverline: {
    color: '#D2E3FC',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 4,
  },
  bannerTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '800' },
  bannerSubtitle: { color: '#E8F0FE', fontSize: 13, fontWeight: '500', marginTop: 3 },
  bannerCodePill: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.32)',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
  },
  bannerCodeLabel: {
    color: '#D2E3FC',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  bannerCodeValue: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 2,
    marginTop: 2,
  },
  composerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E0E4E8',
    padding: 14,
    marginBottom: 16,
  },
  composerInput: {
    minHeight: 68,
    fontSize: 15,
    color: '#202124',
    textAlignVertical: 'top',
  },
  composerFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F3F4',
  },
  composerHint: { fontSize: 11, color: '#5F6368', flex: 1 },
  postButton: {
    backgroundColor: '#1A73E8',
    paddingHorizontal: 20,
    paddingVertical: 9,
    borderRadius: 20,
    minWidth: 76,
    alignItems: 'center',
  },
  postButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  centeredBox: { paddingVertical: 40, alignItems: 'center' },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E0E4E8',
    padding: 32,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#202124', marginBottom: 4 },
  emptySubtitle: { fontSize: 13, color: '#5F6368', textAlign: 'center' },
  postCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E0E4E8',
    padding: 16,
    marginBottom: 12,
  },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    gap: 10,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#E8F0FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#1967D2', fontSize: 15, fontWeight: '700' },
  postMeta: { flex: 1 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  authorName: { fontSize: 14, fontWeight: '700', color: '#202124', flexShrink: 1 },
  adminTag: {
    backgroundColor: '#FEF7E0',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  adminTagText: { color: '#B06000', fontSize: 10, fontWeight: '700' },
  postDate: { fontSize: 12, color: '#5F6368', marginTop: 1 },
  deletePostBtn: {
    backgroundColor: '#FCE8E6',
    borderWidth: 1,
    borderColor: '#F6AEA9',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  deletePostBtnText: { fontSize: 12, fontWeight: '700', color: '#C5221F' },
  postContent: { fontSize: 14, lineHeight: 21, color: '#3C4043' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(32, 33, 36, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 20,
    borderWidth: 1,
    borderColor: '#E0E4E8',
  },
  modalTitle: { fontSize: 17, fontWeight: '700', color: '#202124', marginBottom: 6 },
  modalSubtitle: { fontSize: 13, color: '#5F6368', marginBottom: 16 },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#DADCE0',
  },
  cancelBtnText: { fontSize: 13, fontWeight: '600', color: '#5F6368' },
  confirmDeleteBtn: {
    backgroundColor: '#D93025',
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  confirmDeleteBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.55 },
});
