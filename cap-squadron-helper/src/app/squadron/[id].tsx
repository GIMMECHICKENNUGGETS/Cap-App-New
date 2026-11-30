import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedButton } from '@/components/AnimatedButton';
import { CapEmblemLogo } from '@/components/CapEmblemLogo';
import AttendanceTab from '@/components/squadron/AttendanceTab';
import ChainOfCommandTab from '@/components/squadron/ChainOfCommandTab';
import EventsTab from '@/components/squadron/EventsTab';
import PromotionsTab from '@/components/squadron/PromotionsTab';
import ResourcesTab from '@/components/squadron/ResourcesTab';
import RosterTab from '@/components/squadron/RosterTab';
import SettingsTab from '@/components/squadron/SettingsTab';
import StreamTab from '@/components/squadron/StreamTab';
import {
  formatCapMemberName,
  getMemberTypePermissions,
  inferCapAccountType,
  normalizeSquadronMemberTypes,
} from '@/lib/capFormat';
import {
  dispatchDevNotification,
  getUserLastSeenAtAsync,
  setUserLastSeenAt,
} from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { isDevAccessUser, THEME } from '@/lib/theme';
import { Squadron, SquadronMember, StreamPost } from '@/types/squadron';

type TabKey =
  | 'stream'
  | 'events'
  | 'attendance'
  | 'promotions'
  | 'resources'
  | 'roster'
  | 'chain'
  | 'settings';

const ALL_TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'stream', label: 'Stream & UOD' },
  { key: 'events', label: 'Events' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'promotions', label: 'Promotions' },
  { key: 'resources', label: 'Resources' },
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
  const [isDevUser, setIsDevUser] = useState(false);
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
      (
        [
          'stream',
          'roster',
          'chain',
          'events',
          'attendance',
          'promotions',
          'resources',
          'settings',
        ] as const
      ).includes(params.tab as TabKey)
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
      const devMode = isDevAccessUser(user);
      setIsDevUser(devMode);

      const { data: sqData, error: sqErr } = await supabase
        .from('squadrons')
        .select('*')
        .eq('id', squadronId)
        .single();
      if (sqErr || !sqData) {
        throw new Error(sqErr?.message || 'Squadron not found.');
      }

      const normalizedSquadron: Squadron = {
        ...sqData,
        member_types: normalizeSquadronMemberTypes(sqData.member_types),
      };
      setSquadron(normalizedSquadron);

      const { data: memberRows, error: memErr } = await supabase
        .from('squadron_members')
        .select('*')
        .eq('squadron_id', squadronId);
      if (memErr) throw memErr;

      const rawMembers = Array.isArray(memberRows) ? memberRows : [];
      const memberIds = rawMembers.map((m) => m.user_id).filter(Boolean);
      const profileMap = new Map<
        string,
        {
          full_name?: string | null;
          email?: string | null;
          rank?: string | null;
          account_type?: string | null;
        }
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
            account_type: p.account_type,
          });
        });
      }

      const validTypeIds = new Set(
        normalizeSquadronMemberTypes(normalizedSquadron.member_types).map((t) => t.id)
      );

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

        const storedType = m.account_type || prof?.account_type || '';
        const inferredType = inferCapAccountType(email, rawName, rawRank);
        let accountType = 'other';
        if (storedType && validTypeIds.has(storedType)) {
          accountType =
            storedType === 'other' && inferredType !== 'other'
              ? inferredType
              : storedType;
        } else if (validTypeIds.has(inferredType)) {
          accountType = inferredType;
        }

        return {
          id: m.id || m.user_id,
          user_id: m.user_id,
          role: m.role === 'admin' ? 'admin' : 'member',
          account_type: accountType,
          full_name: formattedName,
          email,
          can_create_events: Boolean(m.can_create_events),
          can_manage_promotions: Boolean(m.can_manage_promotions),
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

        let newEventsQuery = supabase
          .from('squadron_calendar_events')
          .select('id, created_by, invited_user_ids, created_at')
          .eq('squadron_id', squadronId)
          .gt('created_at', lastSeen);

        if (!devMode) {
          newEventsQuery = newEventsQuery.contains('invited_user_ids', [user.id]);
        }

        const { data: newEventsRows } = await newEventsQuery;
        const newEventsCount = (Array.isArray(newEventsRows) ? newEventsRows : []).filter(
          (ev: any) =>
            ev.created_by !== user.id &&
            (devMode ||
              (Array.isArray(ev.invited_user_ids) &&
                ev.invited_user_ids.includes(user.id)))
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
          const isParticipant =
            isDevUser ||
            (Array.isArray(newEv?.invited_user_ids) &&
              newEv.invited_user_ids.includes(currentUserId));
          if (newEv && isParticipant && newEv.created_by !== currentUserId) {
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
  }, [squadronId, currentUserId, isDevUser]);

  const myMember = members.find((m) => m.user_id === currentUserId);
  const isAdmin =
    isDevUser || myMember?.role === 'admin' || squadron?.created_by === currentUserId;

  const { memberType, canViewRoster, canViewChain, canManagePromotions } = useMemo(
    () => getMemberTypePermissions(squadron, myMember, isAdmin, isDevUser),
    [squadron, myMember, isAdmin, isDevUser]
  );

  const canViewPromotions =
    isAdmin ||
    isDevUser ||
    canManagePromotions ||
    canViewRoster ||
    memberType.id === 'cadet' ||
    memberType.id === 'senior';

  const visibleTabs = useMemo(
    () =>
      ALL_TABS.filter((tab) => {
        if (tab.key === 'roster') return canViewRoster;
        if (tab.key === 'chain') return canViewChain;
        if (tab.key === 'promotions') return canViewPromotions;
        return true;
      }),
    [canViewRoster, canViewChain, canViewPromotions]
  );

  // If the current user's account type loses permission for the active tab, redirect gracefully
  useEffect(() => {
    if (activeTab === 'roster' && !canViewRoster) {
      setActiveTab('events');
    } else if (activeTab === 'chain' && !canViewChain) {
      setActiveTab('events');
    } else if (activeTab === 'promotions' && !canViewPromotions) {
      setActiveTab('events');
    }
  }, [activeTab, canViewRoster, canViewChain, canViewPromotions]);

  const handleSelectTab = (tab: TabKey) => {
    if (tab === 'roster' && !canViewRoster) return;
    if (tab === 'chain' && !canViewChain) return;
    if (tab === 'promotions' && !canViewPromotions) return;
    setActiveTab(tab);
    if (tab !== 'events') setSelectedEventId(null);
    if (tab === 'stream') setUnreadStream(0);
    if (tab === 'events') setUnreadEvents(0);
    if (tab === 'attendance') setUnreadAttendance(0);
    if (currentUserId && squadronId) {
      setUserLastSeenAt(currentUserId, squadronId);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.centeredScreen}>
        <ActivityIndicator size="large" color={THEME.olive} />
        <Text style={styles.loadingText}>Opening Unit Workspace...</Text>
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
        <AnimatedButton
          elevated
          shadowOffset={3}
          onPress={() => router.replace('/')}
          style={styles.backHomeBtn}
        >
          <Text style={styles.backHomeBtnText}>← Back to Units</Text>
        </AnimatedButton>
      </SafeAreaView>
    );
  }

  const wingOrState = squadron.wing || squadron.state || '';
  const isChainTab = activeTab === 'chain' && canViewChain;

  const badgeLabel = isDevUser
    ? 'Dev Command'
    : isAdmin
      ? `Admin • ${memberType.label}`
      : memberType.label;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.topNavShell}>
        <View style={styles.topNavInner}>
          <AnimatedButton
            elevated
            shadowOffset={2}
            onPress={() => router.replace('/')}
            style={styles.menuBlockBtn}
          >
            <Text style={styles.menuBlockText}>← All Units</Text>
          </AnimatedButton>

          <CapEmblemLogo size={34} />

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

          <View
            style={[
              styles.roleBadge,
              isDevUser
                ? styles.roleBadgeDev
                : isAdmin
                  ? styles.roleBadgeAdmin
                  : undefined,
            ]}
          >
            <Text
              style={[
                styles.roleBadgeText,
                isDevUser
                  ? styles.roleBadgeTextDev
                  : isAdmin
                    ? styles.roleBadgeTextAdmin
                    : undefined,
              ]}
            >
              {badgeLabel}
            </Text>
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabStripContent}
          style={styles.tabStrip}
        >
          {visibleTabs.map((tab) => {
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
              <AnimatedButton
                key={tab.key}
                elevated={active}
                shadowOffset={2}
                onPress={() => handleSelectTab(tab.key)}
                style={[styles.tabBlock, active && styles.tabBlockActive]}
              >
                <Text style={[styles.tabBlockText, active && styles.tabBlockTextActive]}>
                  {tab.label}
                </Text>
                {badgeCount > 0 && (
                  <View style={styles.badgeDot}>
                    <Text style={styles.badgeDotText}>
                      {badgeCount > 9 ? '9+' : badgeCount}
                    </Text>
                  </View>
                )}
              </AnimatedButton>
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
                setSquadron={setSquadron}
                squadronId={squadron.id}
                posts={posts}
                setPosts={setPosts}
                members={members}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
                isDevUser={isDevUser}
              />
            )}
            {activeTab === 'promotions' && canViewPromotions && (
              <PromotionsTab
                squadronId={squadron.id}
                members={members}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
                isDevUser={isDevUser}
                canManagePromotions={canManagePromotions}
              />
            )}
            {activeTab === 'resources' && (
              <ResourcesTab
                squadronId={squadron.id}
                members={members}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
              />
            )}
            {activeTab === 'roster' && canViewRoster && (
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
                squadron={squadron}
                members={members}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
                isDevUser={isDevUser}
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
                isDevUser={isDevUser}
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
  screen: { flex: 1, backgroundColor: THEME.bg },
  centeredScreen: {
    flex: 1,
    backgroundColor: THEME.bg,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: THEME.textSecondary,
    fontWeight: '700',
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: THEME.ink,
    marginBottom: 6,
  },
  errorSubtitle: {
    fontSize: 14,
    color: THEME.textSecondary,
    textAlign: 'center',
    marginBottom: 20,
  },
  backHomeBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 5,
  },
  backHomeBtnText: { color: THEME.textOnDark, fontSize: 14, fontWeight: '800' },
  topNavShell: {
    backgroundColor: THEME.surface,
    borderBottomWidth: 2,
    borderBottomColor: THEME.border,
  },
  topNavInner: {
    maxWidth: 1080,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
  },
  menuBlockBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: THEME.border,
    backgroundColor: THEME.surfaceMuted,
    flexShrink: 0,
  },
  menuBlockText: { fontSize: 13, fontWeight: '800', color: THEME.ink },
  titleBlock: { flex: 1, minWidth: 0 },
  squadronTitle: {
    fontSize: 19,
    fontWeight: '900',
    color: THEME.ink,
    letterSpacing: -0.2,
  },
  squadronSubtitle: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.ochreDark,
    marginTop: 1,
  },
  roleBadge: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 4,
    flexShrink: 0,
  },
  roleBadgeAdmin: { backgroundColor: THEME.oliveLight },
  roleBadgeDev: { backgroundColor: THEME.ochre, borderColor: '#08111F' },
  roleBadgeText: { fontSize: 12, fontWeight: '800', color: THEME.ink },
  roleBadgeTextAdmin: { color: THEME.oliveDark },
  roleBadgeTextDev: { color: '#08111F', fontWeight: '900' },
  tabStrip: { maxWidth: 1080, width: '100%', alignSelf: 'center' },
  tabStripContent: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    paddingTop: 4,
    gap: 8,
  },
  tabBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: THEME.border,
    backgroundColor: THEME.bgSubtle,
  },
  tabBlockActive: {
    backgroundColor: THEME.olive,
    borderColor: THEME.ochre,
  },
  tabBlockText: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.textSecondary,
  },
  tabBlockTextActive: {
    color: THEME.textOnDark,
  },
  badgeDot: {
    backgroundColor: THEME.terracotta,
    borderRadius: 3,
    minWidth: 20,
    height: 19,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDotText: { color: THEME.textOnDark, fontSize: 10, fontWeight: '900' },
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
  contentColumn: { maxWidth: 900, width: '100%', alignSelf: 'center' },
});
