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
import { SkeletonStack } from '@/components/ui/primitives';
import { getCadetRankTier } from '@/lib/capFormat';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { THEME } from '@/lib/theme';
import {
  CadetProgressRecord,
  PromotionRequestType,
  SquadronMember,
} from '@/types/squadron';

interface PromotionsTabProps {
  squadronId: string;
  members?: SquadronMember[];
  currentUserId: string;
  isAdmin: boolean;
  isDevUser?: boolean;
  canManagePromotions?: boolean;
}

export interface SuperChartStage {
  id: string;
  phase: string;
  grade: string;
  gradeTitle: string;
  currentStepLabel: string;
  nextStepLabel: string;
  requiresDrill: boolean;
  requiresSda: boolean;
}

/**
 * Official CAP Cadet Super Chart (VA 60-100 / CAPR 60-1) progression steps:
 * Phase I (The Learning Phase) — Airman Ranks
 * Phase II (The Leadership Phase) — NCO Ranks
 * Phase III (The Command Phase) — Cadet Junior Officer Ranks (C/2dLt -> C/1stLt -> C/Capt)
 * Phase IV (The Executive Phase) — Cadet Field Grade / Executive Officer Ranks (C/Capt -> C/Maj -> C/LtCol -> C/Col)
 */
export const OFFICIAL_CAP_SUPER_CHART: SuperChartStage[] = [
  {
    id: 'cadet_basic',
    phase: 'Phase I • Learning',
    grade: 'Cadet',
    gradeTitle: 'Cadet Basic (C/AB)',
    currentStepLabel: 'Prospective / New Cadet',
    nextStepLabel: 'Achievement 1 — Gen J.F. Curry (→ C/Amn)',
    requiresDrill: true,
    requiresSda: false,
  },
  {
    id: 'achv_1_amn',
    phase: 'Phase I • Learning',
    grade: 'C/Amn',
    gradeTitle: 'Cadet Airman',
    currentStepLabel: 'Achievement 1 — Curry',
    nextStepLabel: 'Achievement 2 — Gen H.H. Arnold (→ C/A1C)',
    requiresDrill: true,
    requiresSda: false,
  },
  {
    id: 'achv_2_a1c',
    phase: 'Phase I • Learning',
    grade: 'C/A1C',
    gradeTitle: 'Cadet Airman First Class',
    currentStepLabel: 'Achievement 2 — Arnold',
    nextStepLabel: 'Achievement 3 — Mary Feik (→ C/SrA)',
    requiresDrill: true,
    requiresSda: false,
  },
  {
    id: 'achv_3_sra',
    phase: 'Phase I • Learning',
    grade: 'C/SrA',
    gradeTitle: 'Cadet Senior Airman',
    currentStepLabel: 'Achievement 3 — Mary Feik',
    nextStepLabel: 'Wright Brothers Award Milestone (→ C/SSgt)',
    requiresDrill: true,
    requiresSda: false,
  },
  {
    id: 'wb_ssgt',
    phase: 'Phase II • Leadership',
    grade: 'C/SSgt',
    gradeTitle: 'Cadet Staff Sergeant',
    currentStepLabel: 'Wright Brothers Award',
    nextStepLabel: 'Achievement 4 — Capt Eddie Rickenbacker (→ C/TSgt)',
    requiresDrill: true,
    requiresSda: false,
  },
  {
    id: 'achv_4_tsgt',
    phase: 'Phase II • Leadership',
    grade: 'C/TSgt',
    gradeTitle: 'Cadet Technical Sergeant',
    currentStepLabel: 'Achievement 4 — Rickenbacker',
    nextStepLabel: 'Achievement 5 — Charles Lindbergh (→ C/MSgt)',
    requiresDrill: true,
    requiresSda: false,
  },
  {
    id: 'achv_5_msgt',
    phase: 'Phase II • Leadership',
    grade: 'C/MSgt',
    gradeTitle: 'Cadet Master Sergeant',
    currentStepLabel: 'Achievement 5 — Lindbergh',
    nextStepLabel: 'Achievement 6 — Gen Jimmy Doolittle (→ C/SMSgt)',
    requiresDrill: true,
    requiresSda: false,
  },
  {
    id: 'achv_6_smsgt',
    phase: 'Phase II • Leadership',
    grade: 'C/SMSgt',
    gradeTitle: 'Cadet Senior Master Sergeant',
    currentStepLabel: 'Achievement 6 — Doolittle',
    nextStepLabel: 'Achievement 7 — Dr. Robert Goddard (→ C/CMSgt)',
    requiresDrill: true,
    requiresSda: false,
  },
  {
    id: 'achv_7_cmsgt_goddard',
    phase: 'Phase II • Leadership',
    grade: 'C/CMSgt',
    gradeTitle: 'Cadet Chief Master Sergeant (Goddard)',
    currentStepLabel: 'Achievement 7 — Goddard',
    nextStepLabel: 'Achievement 8 — Neil Armstrong (C/CMSgt)',
    requiresDrill: true,
    requiresSda: false,
  },
  {
    id: 'achv_8_cmsgt_armstrong',
    phase: 'Phase II • Leadership',
    grade: 'C/CMSgt',
    gradeTitle: 'Cadet Chief Master Sergeant (Armstrong)',
    currentStepLabel: 'Achievement 8 — Neil Armstrong',
    nextStepLabel: 'Gen Billy Mitchell Award Milestone (→ C/2dLt)',
    requiresDrill: false,
    requiresSda: false,
  },
  {
    id: 'mitchell_2dlt_1',
    phase: 'Phase III • Command',
    grade: 'C/2dLt',
    gradeTitle: 'Cadet Second Lieutenant (Mitchell)',
    currentStepLabel: 'Gen Billy Mitchell Award',
    nextStepLabel: 'Achievement 9 — Officer Leadership & SDA (C/2dLt)',
    requiresDrill: false,
    requiresSda: true,
  },
  {
    id: 'achv_9_2dlt_2',
    phase: 'Phase III • Command',
    grade: 'C/2dLt',
    gradeTitle: 'Cadet Second Lieutenant (Achv 9)',
    currentStepLabel: 'Achievement 9 Completed',
    nextStepLabel: 'Achievement 10 — Officer Leadership & SDA (→ C/1stLt)',
    requiresDrill: false,
    requiresSda: true,
  },
  {
    id: 'achv_10_1stlt_1',
    phase: 'Phase III • Command',
    grade: 'C/1stLt',
    gradeTitle: 'Cadet First Lieutenant (Achv 10)',
    currentStepLabel: 'Achievement 10 Completed',
    nextStepLabel: 'Achievement 11 — Officer Leadership & SDA (C/1stLt)',
    requiresDrill: false,
    requiresSda: true,
  },
  {
    id: 'achv_11_1stlt_2',
    phase: 'Phase III • Command',
    grade: 'C/1stLt',
    gradeTitle: 'Cadet First Lieutenant (Achv 11)',
    currentStepLabel: 'Achievement 11 Completed',
    nextStepLabel: 'Amelia Earhart Award Milestone (→ C/Capt)',
    requiresDrill: false,
    requiresSda: false,
  },
  {
    id: 'earhart_capt_12',
    phase: 'Phase IV • Executive',
    grade: 'C/Capt',
    gradeTitle: 'Cadet Captain (Earhart)',
    currentStepLabel: 'Amelia Earhart Award',
    nextStepLabel: 'Achievement 12 — Executive Leadership & SDA (C/Capt)',
    requiresDrill: false,
    requiresSda: true,
  },
  {
    id: 'achv_12_capt_13',
    phase: 'Phase IV • Executive',
    grade: 'C/Capt',
    gradeTitle: 'Cadet Captain (Achv 12)',
    currentStepLabel: 'Achievement 12 Completed',
    nextStepLabel: 'Achievement 13 — Executive Leadership & SDA (C/Capt)',
    requiresDrill: false,
    requiresSda: true,
  },
  {
    id: 'achv_13_capt_maj',
    phase: 'Phase IV • Executive',
    grade: 'C/Capt',
    gradeTitle: 'Cadet Captain (Achv 13)',
    currentStepLabel: 'Achievement 13 Completed',
    nextStepLabel: 'Achievement 14 — Executive Leadership & SDA (→ C/Maj)',
    requiresDrill: false,
    requiresSda: true,
  },
  {
    id: 'achv_14_maj_15',
    phase: 'Phase IV • Executive',
    grade: 'C/Maj',
    gradeTitle: 'Cadet Major (Achv 14)',
    currentStepLabel: 'Achievement 14 Completed',
    nextStepLabel: 'Achievement 15 — Executive Leadership & SDA (C/Maj)',
    requiresDrill: false,
    requiresSda: true,
  },
  {
    id: 'achv_15_maj_16',
    phase: 'Phase IV • Executive',
    grade: 'C/Maj',
    gradeTitle: 'Cadet Major (Achv 15)',
    currentStepLabel: 'Achievement 15 Completed',
    nextStepLabel: 'Achievement 16 — Executive Leadership & SDA (C/Maj)',
    requiresDrill: false,
    requiresSda: true,
  },
  {
    id: 'achv_16_maj_eaker',
    phase: 'Phase IV • Executive',
    grade: 'C/Maj',
    gradeTitle: 'Cadet Major (Achv 16)',
    currentStepLabel: 'Achievement 16 Completed',
    nextStepLabel: 'Gen Ira C. Eaker Award Milestone (→ C/LtCol)',
    requiresDrill: false,
    requiresSda: false,
  },
  {
    id: 'eaker_ltcol',
    phase: 'Phase IV • Executive',
    grade: 'C/LtCol',
    gradeTitle: 'Cadet Lieutenant Colonel (Eaker)',
    currentStepLabel: 'Gen Ira C. Eaker Award',
    nextStepLabel: 'Gen Carl A. Spaatz Award Exam (→ C/Col)',
    requiresDrill: false,
    requiresSda: false,
  },
  {
    id: 'spaatz_col',
    phase: 'Phase IV • Executive',
    grade: 'C/Col',
    gradeTitle: 'Cadet Colonel (Spaatz)',
    currentStepLabel: 'Gen Carl A. Spaatz Award (#Summit)',
    nextStepLabel: 'Spaatz Cadet — Mentor & Command Leadership',
    requiresDrill: false,
    requiresSda: false,
  },
];

type PillarField =
  | 'leadership_done'
  | 'aerospace_done'
  | 'fitness_done'
  | 'character_done'
  | 'drill_done';

function getDefaultStageForMemberName(name: string): SuperChartStage {
  const rankCheckOrder: Array<{ regex: RegExp; stageId: string }> = [
    { regex: /\bc\/\s*col\b/i, stageId: 'spaatz_col' },
    { regex: /\bc\/\s*lt\s*col\b/i, stageId: 'eaker_ltcol' },
    { regex: /\bc\/\s*maj\b/i, stageId: 'achv_14_maj_15' },
    { regex: /\bc\/\s*capt\b/i, stageId: 'earhart_capt_12' },
    { regex: /\bc\/\s*1st\s*lt\b/i, stageId: 'achv_10_1stlt_1' },
    { regex: /\bc\/\s*(?:2d|2nd)\s*lt\b/i, stageId: 'mitchell_2dlt_1' },
    { regex: /\bc\/\s*cmsgt\b/i, stageId: 'achv_7_cmsgt_goddard' },
    { regex: /\bc\/\s*smsgt\b/i, stageId: 'achv_6_smsgt' },
    { regex: /\bc\/\s*msgt\b/i, stageId: 'achv_5_msgt' },
    { regex: /\bc\/\s*tsgt\b/i, stageId: 'achv_4_tsgt' },
    { regex: /\bc\/\s*ssgt\b/i, stageId: 'wb_ssgt' },
    { regex: /\bc\/\s*sra\b/i, stageId: 'achv_3_sra' },
    { regex: /\bc\/\s*a1c\b/i, stageId: 'achv_2_a1c' },
    { regex: /\bc\/\s*amn\b/i, stageId: 'achv_1_amn' },
  ];

  for (const check of rankCheckOrder) {
    if (check.regex.test(name)) {
      return (
        OFFICIAL_CAP_SUPER_CHART.find((s) => s.id === check.stageId) ||
        OFFICIAL_CAP_SUPER_CHART[0]
      );
    }
  }
  return OFFICIAL_CAP_SUPER_CHART[0];
}

function getRequestBadgeInfo(requestType?: PromotionRequestType) {
  switch (requestType) {
    case 'drill_test':
      return {
        label: 'DRILL TEST REQUESTED',
        short: 'Drill Test',
        bg: THEME.slateLight,
        border: THEME.slate,
        text: THEME.slateDark,
      };
    case 'sda_review':
      return {
        label: 'SDA REVIEW REQUESTED',
        short: 'SDA Review',
        bg: THEME.oliveLight,
        border: THEME.olive,
        text: THEME.oliveDark,
      };
    case 'promotion':
      return {
        label: 'PROMOTION / PRB REQUESTED',
        short: 'Promotion',
        bg: THEME.ochreLight,
        border: THEME.ochre,
        text: THEME.ochreDark,
      };
    default:
      return null;
  }
}

function isRequestedThisWeek(isoDate?: string | null): boolean {
  if (!isoDate) return true; // treat active requests without timestamp as current week
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return true;
  const diffDays = (Date.now() - ts) / (1000 * 60 * 60 * 24);
  return diffDays <= 8;
}

export default function PromotionsTab({
  squadronId,
  members = [],
  currentUserId,
  isAdmin,
  isDevUser = false,
  canManagePromotions = false,
}: PromotionsTabProps) {
  const { height } = useWindowDimensions();
  const safeMembers = Array.isArray(members) ? members : [];
  const [records, setRecords] = useState<CadetProgressRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'week_requests' | 'mine'>(
    'all'
  );
  const [cadetSearch, setCadetSearch] = useState('');

  const hasPromotionPermission =
    isAdmin || isDevUser || Boolean(canManagePromotions);

  const [editingCadet, setEditingCadet] = useState<SquadronMember | null>(null);
  const [selectedStageId, setSelectedStageId] = useState<string>(
    OFFICIAL_CAP_SUPER_CHART[0].id
  );
  const [draftNotes, setDraftNotes] = useState('');
  const [savingModal, setSavingModal] = useState(false);
  const [superChartRefVisible, setSuperChartRefVisible] = useState(false);

  const cadetMembers = useMemo(
    () =>
      safeMembers.filter(
        (m) => m.account_type === 'cadet' || /\bc\//i.test(m.full_name)
      ),
    [safeMembers]
  );

  const fetchProgress = useCallback(async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('squadron_cadet_progress')
        .select('*')
        .eq('squadron_id', squadronId);
      if (error) throw error;
      setRecords(Array.isArray(data) ? data : []);
    } catch (err: any) {
      showAppAlert(
        'Error',
        err?.message || 'Failed to load cadet promotion tracker.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [squadronId]);

  useEffect(() => {
    fetchProgress();
  }, [fetchProgress]);

  const getRecordForCadet = useCallback(
    (member: SquadronMember): CadetProgressRecord => {
      const existing = records.find((r) => r.user_id === member.user_id);
      const detected = getDefaultStageForMemberName(member.full_name);

      if (existing) {
        // Normalize legacy "Mitchell Phase III" label if present
        const fixedNext =
          existing.next_achievement &&
          /mitchell phase iii/i.test(existing.next_achievement)
            ? detected.nextStepLabel
            : existing.next_achievement || detected.nextStepLabel;

        const inferredReq: PromotionRequestType =
          existing.request_type && existing.request_type !== 'none'
            ? existing.request_type
            : existing.ready_for_review
              ? 'promotion'
              : 'none';

        return {
          ...existing,
          current_grade: existing.current_grade || detected.grade,
          next_achievement: fixedNext,
          request_type: inferredReq,
        };
      }

      return {
        squadron_id: squadronId,
        user_id: member.user_id,
        current_grade: detected.grade,
        next_achievement: detected.nextStepLabel,
        leadership_done: false,
        aerospace_done: false,
        fitness_done: false,
        character_done: false,
        drill_done: false,
        ready_for_review: false,
        request_type: 'none',
        requested_at: null,
        testing_officer_notes: '',
      };
    },
    [records, squadronId]
  );

  const upsertRecord = async (nextRec: CadetProgressRecord) => {
    try {
      setSavingUserId(nextRec.user_id);
      const activeRequest: PromotionRequestType = nextRec.request_type || 'none';
      const isReady = activeRequest !== 'none';

      const { data, error } = await supabase
        .from('squadron_cadet_progress')
        .upsert(
          {
            squadron_id: squadronId,
            user_id: nextRec.user_id,
            current_grade: nextRec.current_grade,
            next_achievement: nextRec.next_achievement,
            leadership_done: nextRec.leadership_done,
            aerospace_done: nextRec.aerospace_done,
            fitness_done: nextRec.fitness_done,
            character_done: nextRec.character_done,
            drill_done: nextRec.drill_done,
            ready_for_review: isReady,
            request_type: activeRequest,
            requested_at: isReady
              ? nextRec.requested_at || new Date().toISOString()
              : null,
            testing_officer_notes: nextRec.testing_officer_notes,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'squadron_id,user_id' }
        )
        .select()
        .single();
      if (error) throw error;
      if (data) {
        setRecords((prev) => {
          const exists = prev.some((r) => r.user_id === data.user_id);
          return exists
            ? prev.map((r) => (r.user_id === data.user_id ? data : r))
            : [...prev, data];
        });
      }
    } catch (err: any) {
      showAppAlert(
        'Update Failed',
        err?.message || 'Could not update promotion checklist.',
        'error'
      );
    } finally {
      setSavingUserId(null);
    }
  };

  const handleTogglePillar = async (member: SquadronMember, key: PillarField) => {
    const canModify =
      hasPromotionPermission || member.user_id === currentUserId;
    if (!canModify) return;
    const current = getRecordForCadet(member);
    await upsertRecord({ ...current, [key]: !current[key] });
  };

  const handleSetRequestType = async (
    member: SquadronMember,
    targetType: PromotionRequestType
  ) => {
    const canModify =
      hasPromotionPermission || member.user_id === currentUserId;
    if (!canModify) return;

    const current = getRecordForCadet(member);
    const nextType: PromotionRequestType =
      current.request_type === targetType ? 'none' : targetType;

    await upsertRecord({
      ...current,
      request_type: nextType,
      ready_for_review: nextType !== 'none',
      requested_at: nextType !== 'none' ? new Date().toISOString() : null,
    });

    if (nextType === 'none') {
      showAppAlert(
        'Request Cleared',
        `Cleared weekly testing/promotion request for ${member.full_name}.`,
        'info'
      );
    } else {
      const label =
        nextType === 'drill_test'
          ? 'Drill Test'
          : nextType === 'sda_review'
            ? 'Staff Duty Analysis (SDA) Review'
            : 'Promotion / PRB';
      showAppAlert(
        `${label} Requested`,
        `${member.full_name} is now on this week's ${label} queue for Promotion Staff.`,
        'success'
      );
    }
  };

  const openEditCadetModal = (member: SquadronMember) => {
    const rec = getRecordForCadet(member);
    const matchedStage =
      OFFICIAL_CAP_SUPER_CHART.find(
        (s) =>
          s.nextStepLabel === rec.next_achievement ||
          s.grade === rec.current_grade
      ) || getDefaultStageForMemberName(member.full_name);

    setEditingCadet(member);
    setSelectedStageId(matchedStage.id);
    setDraftNotes(rec.testing_officer_notes || '');
  };

  const handleSaveCadetModal = async () => {
    if (!editingCadet) return;
    const rec = getRecordForCadet(editingCadet);
    const stage =
      OFFICIAL_CAP_SUPER_CHART.find((s) => s.id === selectedStageId) ||
      OFFICIAL_CAP_SUPER_CHART[0];

    // If switching between Airman/NCO and Officer, ensure request_type stays valid for that tier
    const tier = getCadetRankTier(stage.grade);
    let safeRequest: PromotionRequestType = rec.request_type || 'none';
    if (tier === 'officer' && safeRequest === 'drill_test') {
      safeRequest = 'none';
    } else if (tier === 'airman_nco' && safeRequest === 'sda_review') {
      safeRequest = 'none';
    }

    try {
      setSavingModal(true);
      await upsertRecord({
        ...rec,
        current_grade: stage.grade,
        next_achievement: stage.nextStepLabel,
        request_type: safeRequest,
        ready_for_review: safeRequest !== 'none',
        testing_officer_notes: draftNotes.trim(),
      });
      setEditingCadet(null);
      showAppAlert('Saved', 'Official Super Chart milestone updated.', 'success');
    } finally {
      setSavingModal(false);
    }
  };

  // Weekly Promotion / Testing Requests visible to users with Promotion Permission
  const weeklyRequests = useMemo(() => {
    return cadetMembers
      .map((member) => ({
        member,
        record: getRecordForCadet(member),
      }))
      .filter(
        ({ record }) =>
          record.request_type &&
          record.request_type !== 'none' &&
          isRequestedThisWeek(record.requested_at || record.updated_at)
      );
  }, [cadetMembers, getRecordForCadet]);

  const displayedCadets = useMemo(() => {
    let base = cadetMembers;
    if (filterMode === 'week_requests' && hasPromotionPermission) {
      const ids = new Set(weeklyRequests.map((w) => w.member.user_id));
      base = cadetMembers.filter((m) => ids.has(m.user_id));
    } else if (filterMode === 'mine') {
      base = cadetMembers.filter((m) => m.user_id === currentUserId);
    }

    const q = cadetSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((m) => {
      const rec = getRecordForCadet(m);
      return (
        m.full_name.toLowerCase().includes(q) ||
        rec.current_grade.toLowerCase().includes(q) ||
        rec.next_achievement.toLowerCase().includes(q)
      );
    });
  }, [
    cadetMembers,
    filterMode,
    hasPromotionPermission,
    weeklyRequests,
    currentUserId,
    cadetSearch,
    getRecordForCadet,
  ]);

  const getPillarsForStage = (grade: string) => {
    const tier = getCadetRankTier(grade);
    return [
      { key: 'leadership_done' as PillarField, short: 'Leadership' },
      { key: 'aerospace_done' as PillarField, short: 'Aerospace' },
      { key: 'fitness_done' as PillarField, short: 'CPFT Fitness' },
      { key: 'character_done' as PillarField, short: 'Character' },
      {
        key: 'drill_done' as PillarField,
        short: tier === 'officer' ? 'SDA / Essay' : 'Drill Test',
      },
    ];
  };

  const formatShortTime = (iso?: string | null) => {
    if (!iso) return 'This week';
    try {
      return new Date(iso).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return 'This week';
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerCard}>
        <View style={{ flex: 1 }}>
          <Text style={styles.overline}>
            CAPVA 60-100 • OFFICIAL CADET SUPER CHART
          </Text>
          <Text style={styles.title}>Cadet Promotions &amp; Testing</Text>
          <Text style={styles.subtitle}>
            Airman &amp; NCO cadets request Drill Tests or Promotions; Cadet Officers
            request Staff Duty Analysis (SDA) Reviews or Promotions.
          </Text>
        </View>
        <View style={styles.headerBtnGroup}>
          <AnimatedButton
            elevated
            shadowOffset={2}
            onPress={() => setSuperChartRefVisible(true)}
            style={styles.superChartRefBtn}
          >
            <Text style={styles.superChartRefBtnText}>Super Chart Guide</Text>
          </AnimatedButton>
        </View>
      </View>

      {/* Filter Bar */}
      <View style={styles.filterBarRow}>
        <AnimatedButton
          elevated={filterMode === 'all'}
          shadowOffset={2}
          onPress={() => setFilterMode('all')}
          style={[
            styles.filterBtn,
            filterMode === 'all' && styles.filterBtnActive,
          ]}
        >
          <Text
            style={[
              styles.filterBtnText,
              filterMode === 'all' && styles.filterBtnTextActive,
            ]}
          >
            All Cadets ({cadetMembers.length})
          </Text>
        </AnimatedButton>

        {cadetMembers.some((m) => m.user_id === currentUserId) && (
          <AnimatedButton
            elevated={filterMode === 'mine'}
            shadowOffset={2}
            onPress={() => setFilterMode('mine')}
            style={[
              styles.filterBtn,
              filterMode === 'mine' && styles.filterBtnActive,
            ]}
          >
            <Text
              style={[
                styles.filterBtnText,
                filterMode === 'mine' && styles.filterBtnTextActive,
              ]}
            >
              My Progression
            </Text>
          </AnimatedButton>
        )}

        {hasPromotionPermission && (
          <AnimatedButton
            onPress={() => setFilterMode('week_requests')}
            style={[
              styles.filterBtn,
              filterMode === 'week_requests' && styles.filterBtnReadyActive,
            ]}
          >
            <Text
              style={[
                styles.filterBtnText,
                filterMode === 'week_requests' && styles.filterBtnReadyTextActive,
              ]}
            >
              This Week&apos;s Requests ({weeklyRequests.length})
            </Text>
          </AnimatedButton>
        )}

        <View style={styles.cadetSearchBox}>
          <TextInput
            style={styles.cadetSearchInput}
            value={cadetSearch}
            onChangeText={setCadetSearch}
            placeholder="Filter cadet or achievement..."
            placeholderTextColor={THEME.textMuted}
          />
          {Boolean(cadetSearch) && (
            <AnimatedButton
              onPress={() => setCadetSearch('')}
              style={styles.clearCadetSearchBtn}
            >
              <Text style={styles.clearCadetSearchText}>✕</Text>
            </AnimatedButton>
          )}
        </View>
      </View>

      {/* This Week's Promotion / Drill / SDA Requests Queue — ONLY visible to users with Promotion Permission */}
      {hasPromotionPermission && (
        <View style={styles.weeklyQueueCard}>
          <View style={styles.weeklyQueueHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.weeklyQueueOverline}>
                PROMOTION STAFF QUEUE • THIS WEEK
              </Text>
              <Text style={styles.weeklyQueueTitle}>
                Week&apos;s Testing &amp; Promotion Requests ({weeklyRequests.length})
              </Text>
            </View>
            <View style={styles.permBadge}>
              <Text style={styles.permBadgeText}>PROMOTION PERMISSION</Text>
            </View>
          </View>

          {weeklyRequests.length === 0 ? (
            <Text style={styles.emptyQueueText}>
              No cadets have submitted a Drill Test, SDA Review, or Promotion request
              for this week yet.
            </Text>
          ) : (
            <View style={styles.queueList}>
              {weeklyRequests.map(({ member, record }) => {
                const badge = getRequestBadgeInfo(record.request_type);
                const busy = savingUserId === member.user_id;
                return (
                  <View key={`q-${member.user_id}`} style={styles.queueRow}>
                    <View style={{ flex: 1, minWidth: 180 }}>
                      <View style={styles.queueNameRow}>
                        <Text style={styles.queueCadetName}>
                          {member.full_name}
                        </Text>
                        {badge && (
                          <View
                            style={[
                              styles.queueTypePill,
                              {
                                backgroundColor: badge.bg,
                                borderColor: badge.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.queueTypePillText,
                                { color: badge.text },
                              ]}
                            >
                              {badge.label}
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.queueTargetText}>
                        Working toward: {record.next_achievement} • Requested{' '}
                        {formatShortTime(record.requested_at || record.updated_at)}
                      </Text>
                    </View>
                    <AnimatedButton
                      elevated
                      shadowOffset={2}
                      disabled={busy}
                      onPress={() => handleSetRequestType(member, 'none')}
                      style={styles.completeQueueBtn}
                    >
                      <Text style={styles.completeQueueBtnText}>Mark Complete ✓</Text>
                    </AnimatedButton>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}

      {loading ? (
        <View style={styles.centeredBox}>
          <SkeletonStack count={2} />
        </View>
      ) : displayedCadets.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>
            {filterMode === 'week_requests'
              ? "No Promotion Requests for This Week"
              : 'No Cadets Found'}
          </Text>
          <Text style={styles.emptySubtitle}>
            {filterMode === 'week_requests'
              ? 'When cadets request a Drill Test, SDA Review, or Promotion, they appear here.'
              : 'Cadet members in this squadron will appear here automatically.'}
          </Text>
        </View>
      ) : (
        displayedCadets.map((cadet) => {
          const rec = getRecordForCadet(cadet);
          const isSelf = cadet.user_id === currentUserId;
          const canEdit = hasPromotionPermission || isSelf;
          const canViewRequestStatus = hasPromotionPermission || isSelf;
          const busy = savingUserId === cadet.user_id;

          const tier = getCadetRankTier(rec.current_grade);
          const pillars = getPillarsForStage(rec.current_grade);
          const completedCount = pillars.filter((p) => rec[p.key]).length;
          const progressPct = Math.round((completedCount / pillars.length) * 100);
          const activeReq: PromotionRequestType = rec.request_type || 'none';
          const reqBadge = canViewRequestStatus
            ? getRequestBadgeInfo(activeReq)
            : null;

          const matchedStage = OFFICIAL_CAP_SUPER_CHART.find(
            (s) =>
              s.nextStepLabel === rec.next_achievement ||
              s.grade === rec.current_grade
          );

          return (
            <View key={cadet.user_id} style={styles.cadetCard}>
              <View style={styles.cadetTopRow}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {cadet.full_name.charAt(0).toUpperCase()}
                  </Text>
                </View>

                <View style={styles.cadetInfoCol}>
                  <View style={styles.nameBadgeRow}>
                    <Text style={styles.cadetName}>{cadet.full_name}</Text>
                    <View style={styles.gradeBadge}>
                      <Text style={styles.gradeBadgeText}>
                        {rec.current_grade}
                      </Text>
                    </View>
                    {matchedStage && (
                      <View style={styles.phaseBadge}>
                        <Text style={styles.phaseBadgeText}>
                          {matchedStage.phase}
                        </Text>
                      </View>
                    )}
                    {isSelf && (
                      <View style={styles.youBadge}>
                        <Text style={styles.youBadgeText}>YOU</Text>
                      </View>
                    )}
                    {reqBadge && (
                      <View
                        style={[
                          styles.activeRequestPill,
                          {
                            backgroundColor: reqBadge.bg,
                            borderColor: reqBadge.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.activeRequestPillText,
                            { color: reqBadge.text },
                          ]}
                        >
                          {reqBadge.label}
                        </Text>
                      </View>
                    )}
                  </View>

                  <Text style={styles.nextTargetLabel}>
                    Next Super Chart Step:{' '}
                    <Text style={styles.nextTargetStrong}>
                      {rec.next_achievement}
                    </Text>
                  </Text>
                </View>

                {canEdit && (
                  <AnimatedButton
                    elevated
                    shadowOffset={2}
                    onPress={() => openEditCadetModal(cadet)}
                    style={styles.editTargetBtn}
                  >
                    <Text style={styles.editTargetBtnText}>
                      Change Step / Notes
                    </Text>
                  </AnimatedButton>
                )}
              </View>

              {/* Progress Bar */}
              <View style={styles.progressTrackWrap}>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${progressPct}%` },
                      completedCount === 5 && styles.progressFillComplete,
                    ]}
                  />
                </View>
                <Text style={styles.progressFraction}>
                  {completedCount}/5 Requirements
                </Text>
              </View>

              {/* 5 CAPR 60-1 Pillars */}
              <View style={styles.pillarsGrid}>
                {pillars.map((pillar) => {
                  const done = Boolean(rec[pillar.key]);
                  return (
                    <AnimatedButton
                      key={pillar.key}
                      disabled={!canEdit || busy}
                      onPress={() => handleTogglePillar(cadet, pillar.key)}
                      style={[
                        styles.pillarChip,
                        done && styles.pillarChipDone,
                        !canEdit && styles.pillarChipReadOnly,
                      ]}
                    >
                      <View
                        style={[
                          styles.pillarCheckCircle,
                          done && styles.pillarCheckCircleDone,
                        ]}
                      >
                        {done && <Text style={styles.pillarCheckMark}>✓</Text>}
                      </View>
                      <Text
                        style={[
                          styles.pillarText,
                          done && styles.pillarTextDone,
                        ]}
                      >
                        {pillar.short}
                      </Text>
                    </AnimatedButton>
                  );
                })}
              </View>

              {/* Rank-Appropriate Weekly Request Buttons */}
              {canEdit && (
                <View style={styles.requestActionsSection}>
                  <Text style={styles.requestPromptLabel}>
                    {tier === 'officer'
                      ? 'CADET OFFICER WEEKLY REQUEST:'
                      : 'AIRMAN / NCO WEEKLY REQUEST:'}
                  </Text>
                  <View style={styles.requestButtonsRow}>
                    {tier === 'airman_nco' ? (
                      <>
                        <AnimatedButton
                          elevated
                          shadowOffset={2}
                          disabled={busy}
                          onPress={() =>
                            handleSetRequestType(cadet, 'drill_test')
                          }
                          style={[
                            styles.reqOptionBtn,
                            activeReq === 'drill_test' &&
                              styles.reqOptionBtnDrillActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.reqOptionBtnText,
                              activeReq === 'drill_test' &&
                                styles.reqOptionBtnTextActive,
                            ]}
                          >
                            {activeReq === 'drill_test'
                              ? '✓ Drill Test Requested'
                              : 'Request Drill Test'}
                          </Text>
                        </AnimatedButton>

                        <AnimatedButton
                          elevated
                          shadowOffset={2}
                          disabled={busy}
                          onPress={() =>
                            handleSetRequestType(cadet, 'promotion')
                          }
                          style={[
                            styles.reqOptionBtn,
                            activeReq === 'promotion' &&
                              styles.reqOptionBtnPromoActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.reqOptionBtnText,
                              activeReq === 'promotion' &&
                                styles.reqOptionBtnPromoTextActive,
                            ]}
                          >
                            {activeReq === 'promotion'
                              ? '★ Promotion Requested'
                              : 'Request Promotion'}
                          </Text>
                        </AnimatedButton>
                      </>
                    ) : (
                      <>
                        <AnimatedButton
                          elevated
                          shadowOffset={2}
                          disabled={busy}
                          onPress={() =>
                            handleSetRequestType(cadet, 'sda_review')
                          }
                          style={[
                            styles.reqOptionBtn,
                            activeReq === 'sda_review' &&
                              styles.reqOptionBtnDrillActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.reqOptionBtnText,
                              activeReq === 'sda_review' &&
                                styles.reqOptionBtnTextActive,
                            ]}
                          >
                            {activeReq === 'sda_review'
                              ? '✓ SDA Review Requested'
                              : 'Request SDA Review'}
                          </Text>
                        </AnimatedButton>

                        <AnimatedButton
                          elevated
                          shadowOffset={2}
                          disabled={busy}
                          onPress={() =>
                            handleSetRequestType(cadet, 'promotion')
                          }
                          style={[
                            styles.reqOptionBtn,
                            activeReq === 'promotion' &&
                              styles.reqOptionBtnPromoActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.reqOptionBtnText,
                              activeReq === 'promotion' &&
                                styles.reqOptionBtnPromoTextActive,
                            ]}
                          >
                            {activeReq === 'promotion'
                              ? '★ Promotion Requested'
                              : 'Request Promotion'}
                          </Text>
                        </AnimatedButton>
                      </>
                    )}

                    {activeReq !== 'none' && (
                      <AnimatedButton
                        disabled={busy}
                        onPress={() => handleSetRequestType(cadet, 'none')}
                        style={styles.clearReqBtn}
                      >
                        <Text style={styles.clearReqBtnText}>Clear</Text>
                      </AnimatedButton>
                    )}
                  </View>
                </View>
              )}

              {Boolean(rec.testing_officer_notes) && canViewRequestStatus && (
                <View style={styles.notesBox}>
                  <Text style={styles.notesLabel}>
                    TESTING / PROMOTION OFFICER NOTES:
                  </Text>
                  <Text style={styles.notesText}>
                    {rec.testing_officer_notes}
                  </Text>
                </View>
              )}
            </View>
          );
        })
      )}

      {/* Select Official Super Chart Step Modal */}
      <Modal
        animationType="fade"
        transparent
        visible={Boolean(editingCadet)}
        onRequestClose={() => setEditingCadet(null)}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              { maxHeight: Math.max(440, height * 0.86) },
            ]}
          >
            <Text style={styles.modalTitle}>
              Official Cadet Super Chart Progression
            </Text>
            <Text style={styles.modalSubtitle}>
              Select {editingCadet?.full_name}&apos;s current CAPVA 60-100 Super
              Chart grade &amp; achievement step.
            </Text>

            <Text style={styles.fieldLabel}>
              Official Super Chart Step (Curry → Spaatz)
            </Text>
            <ScrollView style={styles.presetList} nestedScrollEnabled>
              {OFFICIAL_CAP_SUPER_CHART.map((stage) => {
                const selected = selectedStageId === stage.id;
                return (
                  <AnimatedButton
                    key={stage.id}
                    onPress={() => setSelectedStageId(stage.id)}
                    style={[
                      styles.presetOption,
                      selected && styles.presetOptionActive,
                    ]}
                  >
                    <View style={styles.presetTopLine}>
                      <Text
                        style={[
                          styles.presetGrade,
                          selected && styles.presetGradeActive,
                        ]}
                      >
                        {stage.grade} • {stage.gradeTitle}
                      </Text>
                      <Text
                        style={[
                          styles.presetPhaseTag,
                          selected && styles.presetGradeActive,
                        ]}
                      >
                        {stage.phase}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.presetNext,
                        selected && styles.presetNextActive,
                      ]}
                    >
                      Next: {stage.nextStepLabel}
                    </Text>
                  </AnimatedButton>
                );
              })}
            </ScrollView>

            <Text style={styles.fieldLabel}>
              Testing / Leadership Officer Notes
            </Text>
            <TextInput
              style={styles.notesInput}
              placeholder="e.g., Honor Credit earned, SDA topic approved, scheduled for PRB..."
              placeholderTextColor={THEME.textMuted}
              multiline
              value={draftNotes}
              onChangeText={setDraftNotes}
            />

            <View style={styles.modalFooter}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => setEditingCadet(null)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={3}
                disabled={savingModal}
                onPress={handleSaveCadetModal}
                style={styles.saveBtn}
              >
                {savingModal ? (
                  <ActivityIndicator size="small" color={THEME.textOnDark} />
                ) : (
                  <Text style={styles.saveBtnText}>Save Step</Text>
                )}
              </AnimatedButton>
            </View>
          </View>
        </View>
      </Modal>

      {/* Official CAP Super Chart Reference Modal */}
      <Modal
        animationType="fade"
        transparent
        visible={superChartRefVisible}
        onRequestClose={() => setSuperChartRefVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              { maxWidth: 560, maxHeight: Math.max(440, height * 0.86) },
            ]}
          >
            <Text style={styles.modalTitle}>
              CAPVA 60-100 Cadet Super Chart Reference
            </Text>
            <Text style={styles.modalSubtitle}>
              Official Civil Air Patrol cadet grades, milestones, and sustained-grade
              achievements ( minimum 56 days / 8 weeks between achievements ).
            </Text>

            <ScrollView style={{ marginBottom: 14 }} nestedScrollEnabled>
              {OFFICIAL_CAP_SUPER_CHART.map((st, idx) => (
                <View key={st.id} style={styles.refRow}>
                  <View style={styles.refStepBadge}>
                    <Text style={styles.refStepBadgeText}>{idx + 1}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.refGradeTitle}>
                      {st.grade} — {st.currentStepLabel}
                    </Text>
                    <Text style={styles.refNextSub}>
                      Advances to: {st.nextStepLabel}
                    </Text>
                    <Text style={styles.refMetaSub}>
                      {st.phase} •{' '}
                      {getCadetRankTier(st.grade) === 'officer'
                        ? st.requiresSda
                          ? 'Requires Staff Duty Analysis (SDA) + Leadership/AE/CPFT/Character'
                          : 'Milestone Exam + CPFT + Character'
                        : st.requiresDrill
                          ? 'Requires Drill Test + Leadership/AE/CPFT/Character'
                          : 'Milestone Exam + CPFT + Character'}
                    </Text>
                  </View>
                </View>
              ))}
            </ScrollView>

            <View style={styles.modalFooter}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                onPress={() => setSuperChartRefVisible(false)}
                style={styles.saveBtn}
              >
                <Text style={styles.saveBtnText}>Close Guide</Text>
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
  headerCard: {
    backgroundColor: THEME.surface,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  overline: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: THEME.textMuted,
    marginBottom: 3,
  },
  title: { fontSize: 18, fontWeight: '800', color: THEME.ink },
  subtitle: {
    fontSize: 13,
    fontWeight: '500',
    color: THEME.textSecondary,
    marginTop: 4,
    lineHeight: 19,
  },
  headerBtnGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  superChartRefBtn: {
    backgroundColor: THEME.oliveLight,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: 7,
  },
  superChartRefBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.oliveDark,
  },
  filterBarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  cadetSearchBox: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 7,
    minWidth: 215,
    paddingRight: 5,
  },
  cadetSearchInput: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    color: THEME.ink,
  },
  clearCadetSearchBtn: {
    paddingHorizontal: 5,
    paddingVertical: 3,
  },
  clearCadetSearchText: {
    fontSize: 11,
    color: THEME.textMuted,
    fontWeight: '700',
  },
  filterBtn: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
  },
  filterBtnActive: {
    backgroundColor: THEME.olive,
    borderColor: '#4C8DFF',
  },
  filterBtnReadyActive: {
    backgroundColor: THEME.ochre,
    borderColor: THEME.ochre,
  },
  filterBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
  },
  filterBtnTextActive: {
    color: THEME.textOnDark,
  },
  filterBtnReadyTextActive: {
    color: '#08111F',
    fontWeight: '900',
  },
  weeklyQueueCard: {
    backgroundColor: THEME.surface,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: THEME.ochre,
    padding: 15,
    marginBottom: 14,
  },
  weeklyQueueHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  weeklyQueueOverline: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.8,
    color: THEME.ochreDark,
  },
  weeklyQueueTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: THEME.ink,
    marginTop: 2,
  },
  permBadge: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1.5,
    borderColor: THEME.ochre,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
  },
  permBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.ochreDark,
    letterSpacing: 0.4,
  },
  emptyQueueText: {
    fontSize: 13,
    fontWeight: '600',
    color: THEME.textSecondary,
  },
  queueList: {
    gap: 8,
  },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
    backgroundColor: THEME.bgSubtle,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: THEME.border,
    padding: 11,
  },
  queueNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  queueCadetName: {
    fontSize: 14,
    fontWeight: '900',
    color: THEME.ink,
  },
  queueTypePill: {
    borderWidth: 1.5,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 7,
  },
  queueTypePillText: {
    fontSize: 10,
    fontWeight: '900',
  },
  queueTargetText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.textSecondary,
    marginTop: 3,
  },
  completeQueueBtn: {
    backgroundColor: THEME.mossLight,
    borderWidth: 1.5,
    borderColor: THEME.moss,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 7,
  },
  completeQueueBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.moss,
  },
  centeredBox: { paddingVertical: 40, alignItems: 'center' },
  emptyCard: {
    backgroundColor: THEME.surface,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: THEME.ink, marginBottom: 4 },
  emptySubtitle: {
    fontSize: 13,
    color: THEME.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  cadetCard: {
    backgroundColor: THEME.surface,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 15,
    marginBottom: 12,
  },
  cadetTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: 12,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 7,
    backgroundColor: THEME.oliveLight,
    borderWidth: 2,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 16, fontWeight: '900', color: THEME.oliveDark },
  cadetInfoCol: { flex: 1, minWidth: 190 },
  nameBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  cadetName: { fontSize: 16, fontWeight: '900', color: THEME.ink },
  gradeBadge: {
    backgroundColor: THEME.oliveLight,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1.5,
    borderColor: THEME.border,
  },
  gradeBadgeText: { fontSize: 11, fontWeight: '800', color: THEME.oliveDark },
  phaseBadge: {
    backgroundColor: THEME.surfaceMuted,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1.5,
    borderColor: THEME.border,
  },
  phaseBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.slateDark,
  },
  youBadge: {
    backgroundColor: THEME.ochreLight,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: THEME.ochre,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  youBadgeText: { fontSize: 10, fontWeight: '900', color: THEME.ochreDark },
  activeRequestPill: {
    borderRadius: 7,
    borderWidth: 1.5,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  activeRequestPillText: {
    fontSize: 10,
    fontWeight: '900',
  },
  nextTargetLabel: {
    fontSize: 13,
    color: THEME.textSecondary,
    marginTop: 5,
    fontWeight: '600',
  },
  nextTargetStrong: { color: THEME.oliveDark, fontWeight: '800' },
  editTargetBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 7,
  },
  editTargetBtnText: { fontSize: 12, fontWeight: '800', color: THEME.ink },
  progressTrackWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    marginBottom: 12,
  },
  progressTrack: {
    flex: 1,
    height: 9,
    borderRadius: 6,
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.border,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: THEME.olive,
  },
  progressFillComplete: {
    backgroundColor: THEME.moss,
  },
  progressFraction: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.textSecondary,
  },
  pillarsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pillarChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: THEME.border,
    backgroundColor: THEME.surfaceMuted,
  },
  pillarChipDone: {
    backgroundColor: THEME.mossLight,
    borderColor: THEME.moss,
  },
  pillarChipReadOnly: {
    opacity: 0.92,
  },
  pillarCheckCircle: {
    width: 18,
    height: 18,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillarCheckCircleDone: {
    backgroundColor: THEME.moss,
    borderColor: THEME.moss,
  },
  pillarCheckMark: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  pillarText: { fontSize: 12, fontWeight: '800', color: THEME.ink },
  pillarTextDone: { color: THEME.moss },
  requestActionsSection: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1.5,
    borderTopColor: THEME.borderMuted,
  },
  requestPromptLabel: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.ochreDark,
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  requestButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  reqOptionBtn: {
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: THEME.border,
    backgroundColor: THEME.surfaceMuted,
  },
  reqOptionBtnDrillActive: {
    backgroundColor: THEME.olive,
    borderColor: THEME.ochre,
  },
  reqOptionBtnPromoActive: {
    backgroundColor: THEME.ochre,
    borderColor: '#08111F',
  },
  reqOptionBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
  },
  reqOptionBtnTextActive: {
    color: THEME.textOnDark,
  },
  reqOptionBtnPromoTextActive: {
    color: '#08111F',
    fontWeight: '900',
  },
  clearReqBtn: {
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
  },
  clearReqBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.textSecondary,
  },
  notesBox: {
    marginTop: 12,
    backgroundColor: THEME.bgSubtle,
    borderRadius: 7,
    padding: 10,
    borderWidth: 1.5,
    borderColor: THEME.borderMuted,
  },
  notesLabel: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.ochreDark,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  notesText: { fontSize: 13, color: THEME.ink, fontWeight: '500' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(4, 10, 20, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 500,
    backgroundColor: THEME.surface,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 20,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: THEME.ink },
  modalSubtitle: {
    fontSize: 13,
    color: THEME.textSecondary,
    marginTop: 4,
    marginBottom: 14,
    lineHeight: 18,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.ochreDark,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  presetList: {
    maxHeight: 240,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 7,
    marginBottom: 14,
    backgroundColor: THEME.bgSubtle,
  },
  presetOption: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.borderMuted,
  },
  presetOptionActive: {
    backgroundColor: THEME.olive,
  },
  presetTopLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetGrade: { fontSize: 13, fontWeight: '900', color: THEME.ink },
  presetGradeActive: { color: '#FFFFFF' },
  presetPhaseTag: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.ochreDark,
  },
  presetNext: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.textSecondary,
    marginTop: 2,
  },
  presetNextActive: { color: '#E2ECFA' },
  notesInput: {
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 7,
    backgroundColor: THEME.bgSubtle,
    padding: 12,
    minHeight: 72,
    fontSize: 14,
    color: THEME.ink,
    textAlignVertical: 'top',
    marginBottom: 16,
  },
  refRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: THEME.borderMuted,
  },
  refStepBadge: {
    width: 24,
    height: 24,
    borderRadius: 7,
    backgroundColor: THEME.oliveLight,
    borderWidth: 1,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  refStepBadgeText: {
    fontSize: 11,
    fontWeight: '900',
    color: THEME.oliveDark,
  },
  refGradeTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: THEME.ink,
  },
  refNextSub: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.oliveDark,
    marginTop: 1,
  },
  refMetaSub: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.textSecondary,
    marginTop: 2,
  },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: THEME.border,
    backgroundColor: THEME.surfaceMuted,
  },
  cancelBtnText: { fontSize: 13, fontWeight: '800', color: THEME.ink },
  saveBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: THEME.border,
    backgroundColor: THEME.olive,
  },
  saveBtnText: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
});
