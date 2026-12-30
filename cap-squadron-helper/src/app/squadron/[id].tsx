import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedButton } from '@/components/AnimatedButton';
import { CommandPalette, PaletteItem } from '@/components/ui/CommandPalette';
import { showToast } from '@/components/ui/ToastHost';
import {
  CountPill,
  FadeUp,
  Kbd,
  SectionLabel,
  SkeletonBlock,
  SkeletonStack,
  Sparkline,
  StatTile,
} from '@/components/ui/primitives';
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
import { isDevAccessUser, RADIUS, SHADOW, SPACE, THEME, TYPE } from '@/lib/theme';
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

  const [paletteOpen, setPaletteOpen] = useState(false);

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

  // ⌘K / Ctrl+K command palette (web + hardware keyboards)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handler = (event: KeyboardEvent) => {
      const isMod = event.metaKey || event.ctrlKey;
      if (isMod && (event.key === 'k' || event.key === 'K')) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if (event.key === '/' && !isMod) {
        const target = event.target as HTMLElement | null;
        const tag = (target?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea') return;
        event.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const paletteItems: PaletteItem[] = useMemo(() => {
    const items: PaletteItem[] = visibleTabs.map((tab) => ({
      id: `tab-${tab.key}`,
      label: `Go to ${tab.label}`,
      hint: tab.key === activeTab ? 'current' : 'tab',
      group: 'Navigate',
      keywords: tab.key,
      onSelect: () => handleSelectTab(tab.key),
    }));

    if (squadron) {
      items.push({
        id: 'copy-code',
        label: 'Copy join code',
        hint: squadron.join_code || squadron.code || squadron.invite_code || '',
        group: 'Actions',
        keywords: 'invite share link',
        onSelect: () => {
          const code = squadron.join_code || squadron.code || squadron.invite_code || '';
          if (code) copyJoinCode(code);
        },
      });
      items.push({
        id: 'open-people',
        label: 'Find a member',
        hint: `${members.length} on roster`,
        group: 'Actions',
        keywords: 'roster people search capid',
        onSelect: () => handleSelectTab('roster'),
      });
      items.push({
        id: 'open-events',
        label: 'Open squadron calendar',
        group: 'Actions',
        keywords: 'calendar meeting schedule',
        onSelect: () => handleSelectTab('events'),
      });
    }

    items.push({
      id: 'leave',
      label: 'Back to my units',
      group: 'Actions',
      keywords: 'home exit switch',
      onSelect: () => router.replace('/'),
    });

    return items;
  }, [activeTab, members.length, router, squadron, visibleTabs]);

  if (loading) {
    return (
      <SafeAreaView style={styles.screen} edges={['top']}>
        <View style={styles.topNavShell}>
          <View style={styles.topCommandInner}>
            <SkeletonBlock width={26} height={26} radius={4} />
            <View style={{ flex: 1, gap: 6 }}>
              <SkeletonBlock width="46%" height={14} />
              <SkeletonBlock width="28%" height={9} />
            </View>
            <SkeletonBlock width={64} height={24} radius={4} />
          </View>
        </View>
        <View style={styles.workspaceContent}>
          <SkeletonBlock width="30%" height={12} style={{ marginBottom: 16 }} />
          <SkeletonStack count={3} />
        </View>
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
      <View pointerEvents="none" style={styles.screenAura} />

      {/* ── Command bar ─────────────────────────────────────────── */}
      <View style={styles.topNavShell}>
        <View style={styles.topCommandBar}>
          <View style={styles.topCommandInner}>
            <View style={styles.topLeftGroup}>
              <AnimatedButton
                onPress={() => router.replace('/')}
                style={styles.menuBlockBtn}
                accessibilityLabel="Back to units"
              >
                <Text style={styles.menuBlockText}>←</Text>
              </AnimatedButton>

              <CapEmblemLogo size={28} />

              <View style={styles.titleBlock}>
                <View style={styles.titleRow}>
                  <Text style={styles.squadronTitle} numberOfLines={1}>
                    {squadron.name}
                  </Text>
                  <CountPill
                    value={isDevUser ? 'DEV' : isAdmin ? 'ADMIN' : memberType.label.toUpperCase()}
                    tone={isDevUser ? 'command' : isAdmin ? 'accent' : 'neutral'}
                  />
                </View>
                <Text style={styles.squadronSubtitle} numberOfLines={1}>
                  {wingOrState ? `${wingOrState} · ` : ''}
                  {squadron.charter_number ? `Charter ${squadron.charter_number} · ` : ''}
                  {members.length} members
                </Text>
              </View>
            </View>

            <View style={styles.topRightGroup}>
              <Pressable
                onPress={() => setPaletteOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Search and commands"
                style={styles.searchBtn}
              >
                <Text style={styles.searchBtnGlyph}>⌕</Text>
                <Text style={styles.searchBtnText}>Search</Text>
                <View style={styles.searchBtnKbd}>
                  <Kbd>⌘K</Kbd>
                </View>
              </Pressable>

              {Boolean(joinCode) && (
                <AnimatedButton
                  onPress={() => copyJoinCode(joinCode)}
                  style={styles.topCodeBtn}
                  accessibilityLabel={`Copy join code ${joinCode}`}
                >
                  <Text style={styles.topCodeLabel}>CODE</Text>
                  <Text style={styles.topCodeValue}>{joinCode}</Text>
                </AnimatedButton>
              )}
            </View>
          </View>
        </View>

        {/* ── Module rail ────────────────────────────────────────── */}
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
                  {active && <View style={styles.tabActiveRule} />}
                </AnimatedButton>
              );
            })}
          </ScrollView>
        </View>
      </View>

      <CommandPalette
        open={paletteOpen}
        items={paletteItems}
        onClose={() => setPaletteOpen(false)}
        placeholder={`Search ${squadron.name}, tabs, actions…`}
      />

      {activeTab === 'stream' && !isChainTab && (
        <View style={styles.opsRibbon}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.opsRibbonInner}
          >
            <StatTile
              label="UNIT STRENGTH"
              value={members.length}
              hint={`${
                members.filter((m) => m.account_type === 'cadet').length
              } cadets · ${
                members.filter((m) => m.account_type === 'senior').length
              } seniors`}
              accent={THEME.olive}
              index={0}
              style={styles.opsTile}
            />
            <StatTile
              label="STREAM ACTIVITY"
              value={posts.length}
              hint={unreadStream > 0 ? `${unreadStream} new` : 'all caught up'}
              accent={THEME.slate}
              index={1}
              style={styles.opsTile}
            />
            <StatTile
              label="YOUR ROLE"
              value={memberType.label}
              hint={isAdmin ? 'event + roster control' : 'member access'}
              accent={THEME.ochre}
              index={2}
              style={styles.opsTileWide}
            />
          </ScrollView>
        </View>
      )}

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
            <FadeUp resetKey={activeTab} distance={8}>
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
            </FadeUp>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: THEME.bg, overflow: 'hidden' },
  screenAura: {
    position: 'absolute',
    top: -260,
    alignSelf: 'center',
    width: 760,
    height: 420,
    borderRadius: 380,
    backgroundColor: 'rgba(47, 111, 237, 0.07)',
  },
  centeredScreen: {
    flex: 1,
    backgroundColor: THEME.bg,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACE.xl,
  },
  loadingText: {
    marginTop: SPACE.md,
    ...TYPE.small,
    color: THEME.textSecondary,
  },
  errorTitle: { ...TYPE.heading, color: THEME.ink, marginBottom: 6 },
  errorSubtitle: {
    ...TYPE.body,
    color: THEME.textSecondary,
    textAlign: 'center',
    marginBottom: SPACE.xl,
  },
  backHomeBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 1,
    borderColor: THEME.focusRing,
    paddingHorizontal: SPACE.xl,
    paddingVertical: SPACE.md,
    borderRadius: RADIUS.sm,
  },
  backHomeBtnText: { ...TYPE.caption, color: THEME.textOnDark },

  /* Command bar */
  topNavShell: {
    backgroundColor: THEME.navBar,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
  },
  topCommandBar: { backgroundColor: 'transparent' },
  topCommandInner: {
    maxWidth: 1240,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
  },
  topLeftGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
  },
  topRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    flexShrink: 0,
  },
  brandDivider: { width: 1, height: 22, backgroundColor: THEME.border },
  menuBlockBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
  },
  menuBlockText: { fontSize: 13, fontWeight: '800', color: THEME.textSecondary },
  titleBlock: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  squadronTitle: {
    ...TYPE.title,
    fontSize: 16,
    color: THEME.ink,
    flexShrink: 1,
  },
  squadronSubtitle: {
    ...TYPE.caption,
    fontWeight: '600',
    color: THEME.textMuted,
    marginTop: 2,
    letterSpacing: 0.1,
  },

  /* Search trigger */
  searchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 30,
    paddingLeft: 9,
    paddingRight: 5,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
  },
  searchBtnGlyph: { fontSize: 13, fontWeight: '800', color: THEME.textMuted },
  searchBtnText: { ...TYPE.caption, color: THEME.textSecondary },
  searchBtnKbd: { opacity: 0.85 },

  /* Join code */
  topCodeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 30,
    backgroundColor: THEME.subNavBar,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 9,
    borderRadius: RADIUS.sm,
  },
  topCodeLabel: {
    ...TYPE.micro,
    fontSize: 9,
    fontWeight: '800',
    color: THEME.textMuted,
    letterSpacing: 0.9,
  },
  topCodeValue: { ...TYPE.mono, fontSize: 11, color: THEME.ochreDark },

  roleBadge: {
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: SPACE.sm + 2,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
    flexShrink: 0,
  },
  roleBadgeAdmin: { backgroundColor: THEME.oliveLight, borderColor: THEME.olive },
  roleBadgeDev: { backgroundColor: THEME.ochreLight, borderColor: THEME.ochre },
  roleBadgeText: { ...TYPE.micro, color: THEME.textSecondary, letterSpacing: 0.6 },
  roleBadgeTextAdmin: { color: THEME.oliveDark },
  roleBadgeTextDev: { color: THEME.ochreDark },

  /* Module rail */
  subNavStrip: {
    backgroundColor: THEME.subNavBar,
    borderTopWidth: 1,
    borderTopColor: THEME.borderMuted,
  },
  tabStrip: { maxWidth: 1240, width: '100%', alignSelf: 'center' },
  tabStripContent: {
    paddingHorizontal: SPACE.md,
    gap: 2,
  },
  tabBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: SPACE.md - 1,
    paddingHorizontal: SPACE.md + 2,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    backgroundColor: 'transparent',
  },
  tabBlockActive: {
    backgroundColor: THEME.surface,
    borderBottomColor: THEME.olive,
  },
  tabBlockText: {
    ...TYPE.small,
    fontWeight: '600',
    color: THEME.textMuted,
  },
  tabBlockTextActive: {
    color: THEME.ink,
    fontWeight: '800',
  },
  tabActiveRule: {
    position: 'absolute',
    top: 0,
    left: 8,
    right: 8,
    height: 1,
    backgroundColor: THEME.ochre,
    opacity: 0.55,
  },
  badgeDot: {
    backgroundColor: THEME.terracotta,
    borderRadius: RADIUS.pill,
    minWidth: 17,
    height: 16,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDotText: {
    color: THEME.textOnDark,
    fontSize: 9,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },

  /* Ops ribbon */
  opsRibbon: {
    borderBottomWidth: 1,
    borderBottomColor: THEME.borderMuted,
    backgroundColor: 'rgba(10, 14, 20, 0.6)',
  },
  opsRibbonInner: {
    maxWidth: 1240,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
  },
  opsTile: { flex: 1, minWidth: 150, maxWidth: 240 },
  opsTileWide: { flex: 1, minWidth: 170, maxWidth: 260 },

  lockedChainShell: {
    flex: 1,
    width: '100%',
    maxWidth: 1240,
    alignSelf: 'center',
    padding: SPACE.md,
    overflow: 'hidden',
  },
  workspaceScroll: { flex: 1 },
  workspaceContent: { padding: SPACE.lg, paddingBottom: 64 },
  contentColumn: { maxWidth: 1240, width: '100%', alignSelf: 'center' },
  fullWidthColumn: { maxWidth: '100%' as any, width: '100%' },
});
