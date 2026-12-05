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
import { subscribeCapIdUpdated } from '@/components/CapIdRequiredModalHost';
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
  sanitizeCapIdInput,
} from '@/lib/capFormat';
import {
  dispatchDevNotification,
  copyJoinCode,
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
          cap_id?: string | null;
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
            cap_id: p.cap_id,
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

        const memberCapId =
          sanitizeCapIdInput(m.cap_id || joinedProfile?.cap_id || prof?.cap_id) || null;

        return {
          id: m.id || m.user_id,
          user_id: m.user_id,
          role: m.role === 'admin' ? 'admin' : 'member',
          account_type: accountType,
          full_name: formattedName,
          email,
          cap_id: memberCapId,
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
    return subscribeCapIdUpdated((uid, updatedCapId) => {
      setMembers((prev) =>
        prev.map((m) => (m.user_id === uid ? { ...m, cap_id: updatedCapId } : m))
      );
    });
  }, []);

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
  const joinCode = squadron.join_code || squadron.code || squadron.invite_code || '';

  const badgeLabel = isDevUser
    ? 'Dev Command'
    : isAdmin
      ? `Admin • ${memberType.label}`
      : memberType.label;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* eServices-Style Top Command Bar */}
      <View style={styles.topNavShell}>
        <View style={styles.topCommandBar}>
          <View style={styles.topCommandInner}>
            <View style={styles.topLeftGroup}>
              <AnimatedButton
                onPress={() => router.replace('/')}
                style={styles.menuBlockBtn}
              >
                <Text style={styles.menuBlockText}>← Units</Text>
              </AnimatedButton>

              <CapEmblemLogo size={26} />
              <View style={styles.brandDivider} />

              <View style={styles.titleBlock}>
                <Text style={styles.squadronTitle} numberOfLines={1}>
                  {squadron.name}
                </Text>
                <Text style={styles.squadronSubtitle} numberOfLines={1}>
                  {wingOrState ? `${wingOrState} • ` : ''}
                  {squadron.charter_number
                    ? squadron.charter_number
                    : 'Civil Air Patrol'}
                </Text>
              </View>
            </View>

            <View style={styles.topRightGroup}>
              {Boolean(joinCode) && (
                <AnimatedButton
                  onPress={() => copyJoinCode(joinCode)}
                  style={styles.topCodeBtn}
                >
                  <Text style={styles.topCodeLabel}>CODE:</Text>
                  <Text style={styles.topCodeValue}>{joinCode}</Text>
                </AnimatedButton>
              )}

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
          </View>
        </View>

        {/* eServices-Style Blocky Secondary Menu Bar */}
        <View style={styles.subNavStrip}>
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
                  onPress={() => handleSelectTab(tab.key)}
                  style={[styles.tabBlock, active && styles.tabBlockActive]}
                >
                  <Text
                    style={[styles.tabBlockText, active && styles.tabBlockTextActive]}
                  >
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
          <View style={[styles.contentColumn, activeTab === 'events' && styles.fullWidthColumn]}>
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
    fontWeight: '600',
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: '800',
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
    borderWidth: 1,
    borderColor: '#3B82F6',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 3,
  },
  backHomeBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '700' },
  topNavShell: {
    backgroundColor: THEME.navBar,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
  },
  topCommandBar: {
    backgroundColor: THEME.navBar,
    borderBottomWidth: 1,
    borderBottomColor: THEME.borderMuted,
  },
  topCommandInner: {
    maxWidth: 1180,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  topLeftGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  topRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  brandDivider: {
    width: 1,
    height: 22,
    backgroundColor: THEME.border,
  },
  menuBlockBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
    flexShrink: 0,
  },
  menuBlockText: { fontSize: 12, fontWeight: '700', color: THEME.textSecondary },
  titleBlock: { flex: 1, minWidth: 0 },
  squadronTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: THEME.ink,
    letterSpacing: -0.1,
  },
  squadronSubtitle: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.textMuted,
    marginTop: 1,
  },
  topCodeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: THEME.subNavBar,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 3,
  },
  topCodeLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: THEME.textMuted,
  },
  topCodeValue: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
    letterSpacing: 1.2,
  },
  roleBadge: {
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 3,
    flexShrink: 0,
  },
  roleBadgeAdmin: { backgroundColor: THEME.oliveLight, borderColor: THEME.olive },
  roleBadgeDev: { backgroundColor: THEME.ochreLight, borderColor: THEME.ochre },
  roleBadgeText: { fontSize: 11, fontWeight: '700', color: THEME.textSecondary },
  roleBadgeTextAdmin: { color: THEME.oliveDark },
  roleBadgeTextDev: { color: THEME.ochreDark, fontWeight: '800' },
  subNavStrip: {
    backgroundColor: THEME.subNavBar,
  },
  tabStrip: { maxWidth: 1180, width: '100%', alignSelf: 'center' },
  tabStripContent: {
    paddingHorizontal: 16,
    gap: 2,
  },
  tabBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
    backgroundColor: 'transparent',
  },
  tabBlockActive: {
    backgroundColor: THEME.surface,
    borderBottomColor: '#3B82F6',
  },
  tabBlockText: {
    fontSize: 13,
    fontWeight: '600',
    color: THEME.textSecondary,
  },
  tabBlockTextActive: {
    color: THEME.ink,
    fontWeight: '800',
  },
  badgeDot: {
    backgroundColor: THEME.terracotta,
    borderRadius: 2,
    minWidth: 18,
    height: 17,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDotText: { color: THEME.textOnDark, fontSize: 10, fontWeight: '800' },
  lockedChainShell: {
    flex: 1,
    width: '100%',
    maxWidth: 1180,
    alignSelf: 'center',
    padding: 14,
    overflow: 'hidden',
  },
  workspaceScroll: { flex: 1 },
  workspaceContent: { padding: 18, paddingBottom: 56 },
  contentColumn: { maxWidth: 1180, width: '100%', alignSelf: 'center' },
  fullWidthColumn: { maxWidth: '100%' as any, width: '100%' },
});
