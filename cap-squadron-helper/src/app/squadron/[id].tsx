import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AttendanceTab from '@/components/squadron/AttendanceTab';
import ChainOfCommandTab from '@/components/squadron/ChainOfCommandTab';
import EventsTab from '@/components/squadron/EventsTab';
import RosterTab from '@/components/squadron/RosterTab';
import SettingsTab from '@/components/squadron/SettingsTab';
import StreamTab from '@/components/squadron/StreamTab';
import { formatCapMemberName } from '@/lib/capFormat';
import {
  dispatchDevNotification,
  getUserLastSeenAtAsync,
  setUserLastSeenAt,
} from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { Squadron, SquadronMember, StreamPost } from '@/types/squadron';

type TabKey = 'stream' | 'events' | 'attendance' | 'roster' | 'chain' | 'settings';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'stream', label: 'Stream' },
  { key: 'events', label: 'Events' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'roster', label: 'People' },
  { key: 'chain', label: 'Chain of Command' },
  { key: 'settings', label: 'Settings' },
];

export default function SquadronWorkspaceScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[]; tab?: string }>();
  const squadronId = Array.isArray(params.id) ? params.id[0] : params.id;

  const [activeTab, setActiveTab] = useState<TabKey>('stream');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [currentUserId, setCurrentUserId] = useState('');
  const [squadron, setSquadron] = useState<Squadron | null>(null);
  const [members, setMembers] = useState<SquadronMember[]>([]);
  const [posts, setPosts] = useState<StreamPost[]>([]);

  const [unreadStream, setUnreadStream] = useState(0);
  const [unreadEvents, setUnreadEvents] = useState(0);
  const [unreadAttendance, setUnreadAttendance] = useState(0);

  const activeTabRef = useRef<TabKey>(activeTab);
  activeTabRef.current = activeTab;
  const membersRef = useRef<SquadronMember[]>(members);
  membersRef.current = members;

  useEffect(() => {
    if (
      params.tab &&
      (['stream', 'roster', 'chain', 'events', 'attendance', 'settings'] as const).includes(
        params.tab as TabKey
      )
    ) {
      setActiveTab(params.tab as TabKey);
    }
  }, [params.tab]);

  const loadWorkspace = useCallback(async () => {
    if (!squadronId) {
      setErrorMsg('Missing squadron ID.');
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setErrorMsg(null);

      const {
        data: { user },
        error: userErr,
      } = await supabase.auth.getUser();
      if (userErr || !user) {
        router.replace('/');
        return;
      }
      setCurrentUserId(user.id);

      const { data: sqData, error: sqErr } = await supabase
        .from('squadrons')
        .select('*')
        .eq('id', squadronId)
        .single();
      if (sqErr || !sqData) {
        throw new Error(sqErr?.message || 'Squadron not found.');
      }
      setSquadron(sqData);

      const { data: memberRows, error: memErr } = await supabase
        .from('squadron_members')
        .select('*')
        .eq('squadron_id', squadronId);
      if (memErr) throw memErr;

      const rawMembers = Array.isArray(memberRows) ? memberRows : [];
      const memberIds = rawMembers.map((m) => m.user_id).filter(Boolean);
      const profileMap = new Map<
        string,
        { full_name?: string | null; email?: string | null; rank?: string | null }
      >();

      if (memberIds.length > 0) {
        const { data: profileRows } = await supabase
          .from('profiles')
          .select('*')
          .in('id', memberIds);
        (Array.isArray(profileRows) ? profileRows : []).forEach((p: any) => {
          profileMap.set(p.id, {
            full_name: p.full_name || p.name || p.display_name,
            email: p.email,
            rank: p.rank || p.grade || p.cap_rank,
          });
        });
      }

      const normalizedMembers: SquadronMember[] = rawMembers.map((m: any) => {
        const joinedProfile = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
        const prof = profileMap.get(m.user_id);
        const rawName =
          m.full_name ||
          m.name ||
          joinedProfile?.full_name ||
          joinedProfile?.name ||
          prof?.full_name ||
          (m.user_id === user.id
            ? user.user_metadata?.full_name || user.user_metadata?.name
            : '') ||
          m.email ||
          joinedProfile?.email ||
          prof?.email ||
          'Cadet / Member';
        const rawRank =
          m.rank ||
          m.grade ||
          joinedProfile?.rank ||
          joinedProfile?.grade ||
          prof?.rank ||
          (m.user_id === user.id ? user.user_metadata?.rank : undefined);
        const formattedName = formatCapMemberName(rawName, rawRank);
        const email =
          m.email ||
          joinedProfile?.email ||
          prof?.email ||
          (m.user_id === user.id ? user.email : '') ||
          '';

        return {
          id: m.id || m.user_id,
          user_id: m.user_id,
          role: m.role === 'admin' ? 'admin' : 'member',
          full_name: formattedName,
          email,
          can_create_events: Boolean(m.can_create_events),
        };
      });

      normalizedMembers.sort((a, b) => a.full_name.localeCompare(b.full_name));
      setMembers(normalizedMembers);

      const { data: streamRows } = await supabase
        .from('squadron_stream_posts')
        .select('*')
        .eq('squadron_id', squadronId)
        .order('created_at', { ascending: false });
      const loadedPosts = Array.isArray(streamRows) ? streamRows : [];
      setPosts(loadedPosts);

      const lastSeen = await getUserLastSeenAtAsync(user.id, squadronId);
      if (lastSeen) {
        const lastSeenMs = new Date(lastSeen).getTime();
        const newPostsCount = loadedPosts.filter(
          (p) =>
            p.author_id !== user.id &&
            p.created_at &&
            new Date(p.created_at).getTime() > lastSeenMs
        ).length;
        setUnreadStream(newPostsCount);

        const { data: newEventsRows } = await supabase
          .from('squadron_calendar_events')
          .select('id, created_by, created_at')
          .eq('squadron_id', squadronId)
          .gt('created_at', lastSeen);
        const newEventsCount = (Array.isArray(newEventsRows) ? newEventsRows : []).filter(
          (ev) => ev.created_by !== user.id
        ).length;
        setUnreadEvents(newEventsCount);

        const { data: pendingRsvps } = await supabase
          .from('squadron_event_responses')
          .select('event_id, status')
          .eq('user_id', user.id)
          .eq('status', 'na');
        setUnreadAttendance(Array.isArray(pendingRsvps) ? pendingRsvps.length : 0);
      }

      setUserLastSeenAt(user.id, squadronId);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load squadron workspace.');
    } finally {
      setLoading(false);
    }
  }, [squadronId, router]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (!squadronId || !currentUserId) return;

    const channel = supabase
      .channel(`squadron-live-${squadronId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'squadron_stream_posts',
          filter: `squadron_id=eq.${squadronId}`,
        },
        (payload) => {
          const newPost = payload.new as StreamPost;
          if (!newPost) return;
          setPosts((prev) =>
            prev.some((p) => p.id === newPost.id) ? prev : [newPost, ...prev]
          );
          if (newPost.author_id !== currentUserId) {
            if (activeTabRef.current !== 'stream') {
              setUnreadStream((c) => c + 1);
            }
            const author = membersRef.current.find(
              (m) => m.user_id === newPost.author_id
            );
            void dispatchDevNotification({
              category: 'stream',
              title: 'New Squadron Post' + (author ? ` from ${author.full_name}` : ''),
              body:
                newPost.content?.slice(0, 100) ||
                'New announcement posted in the stream.',
              squadronId,
            });
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'squadron_calendar_events',
          filter: `squadron_id=eq.${squadronId}`,
        },
        (payload) => {
          const newEv: any = payload.new;
          if (newEv && newEv.created_by !== currentUserId) {
            if (activeTabRef.current !== 'events') {
              setUnreadEvents((c) => c + 1);
            }
            void dispatchDevNotification({
              category: 'event',
              title: 'New Squadron Event',
              body: `${newEv.name || newEv.title} (${newEv.event_date})`,
              squadronId,
              eventId: newEv.id,
              eventName: newEv.name || newEv.title,
            });
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'squadron_event_responses',
          filter: `user_id=eq.${currentUserId}`,
        },
        async (payload) => {
          const resp: any = payload.new;
          if (!resp?.event_id) return;
          const { data: ev } = await supabase
            .from('squadron_events')
            .select('*')
            .eq('id', resp.event_id)
            .single();
          if (ev && ev.squadron_id === squadronId && ev.created_by !== currentUserId) {
            if (activeTabRef.current !== 'attendance') {
              setUnreadAttendance((c) => c + 1);
            }
            void dispatchDevNotification({
              category: 'attendance',
              title: 'Attendance RSVP Requested',
              body: `${ev.name} • ${ev.event_date} at ${ev.event_time}`,
              squadronId,
              eventId: ev.id,
              eventName: ev.name,
            });
          }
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
  }, [squadronId, currentUserId]);

  const handleSelectTab = (tab: TabKey) => {
    setActiveTab(tab);
    if (tab !== 'events') setSelectedEventId(null);
    if (tab === 'stream') setUnreadStream(0);
    if (tab === 'events') setUnreadEvents(0);
    if (tab === 'attendance') setUnreadAttendance(0);
    if (currentUserId && squadronId) {
      setUserLastSeenAt(currentUserId, squadronId);
    }
  };

  const myMember = members.find((m) => m.user_id === currentUserId);
  const isAdmin = myMember?.role === 'admin' || squadron?.created_by === currentUserId;

  if (loading) {
    return (
      <SafeAreaView style={styles.centeredScreen}>
        <ActivityIndicator size="large" color="#1A73E8" />
        <Text style={styles.loadingText}>Opening Squadron Helper...</Text>
      </SafeAreaView>
    );
  }

  if (errorMsg || !squadron) {
    return (
      <SafeAreaView style={styles.centeredScreen}>
        <Text style={styles.errorTitle}>Unit Unavailable</Text>
        <Text style={styles.errorSubtitle}>
          {errorMsg || 'Squadron could not be loaded.'}
        </Text>
        <Pressable
          onPress={() => router.replace('/')}
          style={({ pressed }) => [styles.backHomeBtn, pressed && styles.pressed]}
        >
          <Text style={styles.backHomeBtnText}>Back to Units</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const wingOrState = squadron.wing || squadron.state || '';
  const isChainTab = activeTab === 'chain';

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.topNavShell}>
        <View style={styles.topNavInner}>
          <Pressable
            onPress={() => router.replace('/')}
            style={({ pressed }) => [styles.menuChipBtn, pressed && styles.pressed]}
          >
            <Text style={styles.menuChipText}>☰ Units</Text>
          </Pressable>
          <View style={styles.titleBlock}>
            <Text style={styles.squadronTitle} numberOfLines={1}>
              {squadron.name}
            </Text>
            <Text style={styles.squadronSubtitle} numberOfLines={1}>
              {wingOrState ? `${wingOrState} • ` : ''}
              {squadron.charter_number
                ? `Charter ${squadron.charter_number}`
                : 'Civil Air Patrol'}
            </Text>
          </View>
          <View style={[styles.roleBadge, isAdmin && styles.roleBadgeAdmin]}>
            <Text style={[styles.roleBadgeText, isAdmin && styles.roleBadgeTextAdmin]}>
              {isAdmin ? 'Command / Admin' : 'Cadet / Member'}
            </Text>
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabStripContent}
          style={styles.tabStrip}
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.key;
            const badgeCount =
              tab.key === 'stream'
                ? unreadStream
                : tab.key === 'events'
                  ? unreadEvents
                  : tab.key === 'attendance'
                    ? unreadAttendance
                    : 0;
            return (
              <Pressable
                key={tab.key}
                onPress={() => handleSelectTab(tab.key)}
                style={[styles.tabPill, active && styles.tabPillActive]}
              >
                <Text style={[styles.tabPillText, active && styles.tabPillTextActive]}>
                  {tab.label}
                </Text>
                {badgeCount > 0 && (
                  <View style={styles.badgeDot}>
                    <Text style={styles.badgeDotText}>
                      {badgeCount > 9 ? '9+' : badgeCount}
                    </Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {isChainTab ? (
        <View style={styles.lockedChainShell}>
          <ChainOfCommandTab
            squadron={squadron}
            setSquadron={setSquadron}
            squadronId={squadron.id}
            members={members}
            isAdmin={isAdmin}
          />
        </View>
      ) : (
        <ScrollView
          style={styles.workspaceScroll}
          contentContainerStyle={styles.workspaceContent}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
        >
          <View style={styles.contentColumn}>
            {activeTab === 'stream' && (
              <StreamTab
                squadron={squadron}
                squadronId={squadron.id}
                posts={posts}
                setPosts={setPosts}
                members={members}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
              />
            )}
            {activeTab === 'roster' && (
              <RosterTab
                squadron={squadron}
                members={members}
                setMembers={setMembers}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
              />
            )}
            {activeTab === 'events' && (
              <EventsTab
                squadronId={squadron.id}
                members={members}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
                selectedEventId={selectedEventId}
                onSelectEvent={(ev) => setSelectedEventId(ev?.id ?? null)}
                onNavigateToAttendance={() => handleSelectTab('attendance')}
              />
            )}
            {activeTab === 'attendance' && (
              <AttendanceTab
                squadronId={squadron.id}
                members={members}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
              />
            )}
            {activeTab === 'settings' && (
              <SettingsTab
                squadron={squadron}
                setSquadron={setSquadron}
                members={members}
                setMembers={setMembers}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
              />
            )}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F8FAFC' },
  centeredScreen: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#5F6368',
    fontWeight: '500',
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#202124',
    marginBottom: 6,
  },
  errorSubtitle: {
    fontSize: 14,
    color: '#5F6368',
    textAlign: 'center',
    marginBottom: 18,
  },
  backHomeBtn: {
    backgroundColor: '#1A73E8',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  backHomeBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  topNavShell: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E4E8',
    shadowColor: '#3C4043',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  topNavInner: {
    maxWidth: 1040,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
  },
  menuChipBtn: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 20,
    backgroundColor: '#F1F3F4',
    flexShrink: 0,
  },
  menuChipText: { fontSize: 13, fontWeight: '600', color: '#3C4043' },
  titleBlock: { flex: 1, minWidth: 0 },
  squadronTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#202124',
    letterSpacing: -0.2,
  },
  squadronSubtitle: { fontSize: 12, color: '#5F6368', marginTop: 1 },
  roleBadge: {
    backgroundColor: '#F1F3F4',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 16,
    flexShrink: 0,
  },
  roleBadgeAdmin: { backgroundColor: '#E8F0FE' },
  roleBadgeText: { fontSize: 12, fontWeight: '600', color: '#5F6368' },
  roleBadgeTextAdmin: { color: '#1967D2' },
  tabStrip: { maxWidth: 1040, width: '100%', alignSelf: 'center' },
  tabStripContent: { paddingHorizontal: 16, gap: 4 },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
  },
  tabPillActive: { borderBottomColor: '#1A73E8' },
  tabPillText: { fontSize: 14, fontWeight: '600', color: '#5F6368' },
  tabPillTextActive: { color: '#1A73E8' },
  badgeDot: {
    backgroundColor: '#D93025',
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDotText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  lockedChainShell: {
    flex: 1,
    width: '100%',
    maxWidth: 1160,
    alignSelf: 'center',
    padding: 12,
    overflow: 'hidden',
  },
  workspaceScroll: { flex: 1 },
  workspaceContent: { padding: 16, paddingBottom: 56 },
  contentColumn: { maxWidth: 880, width: '100%', alignSelf: 'center' },
  pressed: { opacity: 0.78 },
});
