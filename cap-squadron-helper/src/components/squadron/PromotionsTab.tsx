import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AnimatedButton } from '@/components/AnimatedButton';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { THEME } from '@/lib/theme';
import { CadetProgressRecord, SquadronMember } from '@/types/squadron';

interface PromotionsTabProps {
  squadronId: string;
  members?: SquadronMember[];
  currentUserId: string;
  isAdmin: boolean;
  isDevUser?: boolean;
}

const CAP_ACHIEVEMENTS: Array<{ grade: string; next: string }> = [
  { grade: 'Cadet', next: 'Achievement 1 — Curry (C/Amn)' },
  { grade: 'C/Amn', next: 'Achievement 2 — Arnold (C/A1C)' },
  { grade: 'C/A1C', next: 'Achievement 3 — Feik (C/SrA)' },
  { grade: 'C/SrA', next: 'Wright Brothers Award (C/SSgt)' },
  { grade: 'C/SSgt', next: 'Achievement 4 — Rickenbacker (C/TSgt)' },
  { grade: 'C/TSgt', next: 'Achievement 5 — Lindbergh (C/MSgt)' },
  { grade: 'C/MSgt', next: 'Achievement 6 — Doolittle (C/SMSgt)' },
  { grade: 'C/SMSgt', next: 'Achievement 7 — Goddard (C/CMSgt)' },
  { grade: 'C/CMSgt', next: 'Achievement 8 — Armstrong / Mitchell (C/2dLt)' },
  { grade: 'C/2dLt', next: 'Achievement 9 — Mitchell Phase III (C/1stLt)' },
  { grade: 'C/1stLt', next: 'Earhart Award (C/Capt)' },
  { grade: 'C/Capt', next: 'Eaker Award (C/LtCol)' },
  { grade: 'C/LtCol', next: 'Spaatz Award (C/Col)' },
];

type PillarField =
  | 'leadership_done'
  | 'aerospace_done'
  | 'fitness_done'
  | 'character_done'
  | 'drill_done';

const PILLARS: Array<{ key: PillarField; label: string; short: string }> = [
  { key: 'leadership_done', label: 'Leadership Test', short: 'Leadership' },
  { key: 'aerospace_done', label: 'Aerospace Test', short: 'Aerospace' },
  { key: 'fitness_done', label: 'CPFT Fitness', short: 'CPFT' },
  { key: 'character_done', label: 'Character Forum', short: 'Character' },
  { key: 'drill_done', label: 'Drill & Ceremonies', short: 'Drill' },
];

function detectGradeFromName(name: string): { grade: string; next: string } {
  const found = CAP_ACHIEVEMENTS.slice()
    .reverse()
    .find((entry) =>
      entry.grade !== 'Cadet'
        ? new RegExp(`\\b${entry.grade.replace('/', '\\/')}\\b`, 'i').test(name)
        : false
    );
  return found || CAP_ACHIEVEMENTS[0];
}

export default function PromotionsTab({
  squadronId,
  members = [],
  currentUserId,
  isAdmin,
  isDevUser = false,
}: PromotionsTabProps) {
  const safeMembers = Array.isArray(members) ? members : [];
  const [records, setRecords] = useState<CadetProgressRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'ready'>('all');

  const [editingCadet, setEditingCadet] = useState<SquadronMember | null>(null);
  const [draftGrade, setDraftGrade] = useState('Cadet');
  const [draftNext, setDraftNext] = useState(CAP_ACHIEVEMENTS[0].next);
  const [draftNotes, setDraftNotes] = useState('');
  const [savingModal, setSavingModal] = useState(false);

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
      showAppAlert('Error', err?.message || 'Failed to load cadet promotion tracker.', 'error');
    } finally {
      setLoading(false);
    }
  }, [squadronId]);

  useEffect(() => {
    fetchProgress();
  }, [fetchProgress]);

  const getRecordForCadet = (member: SquadronMember): CadetProgressRecord => {
    const existing = records.find((r) => r.user_id === member.user_id);
    if (existing) return existing;
    const detected = detectGradeFromName(member.full_name);
    return {
      squadron_id: squadronId,
      user_id: member.user_id,
      current_grade: detected.grade,
      next_achievement: detected.next,
      leadership_done: false,
      aerospace_done: false,
      fitness_done: false,
      character_done: false,
      drill_done: false,
      ready_for_review: false,
      testing_officer_notes: '',
    };
  };

  const upsertRecord = async (nextRec: CadetProgressRecord) => {
    try {
      setSavingUserId(nextRec.user_id);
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
            ready_for_review: nextRec.ready_for_review,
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
      showAppAlert('Update Failed', err?.message || 'Could not update promotion checklist.', 'error');
    } finally {
      setSavingUserId(null);
    }
  };

  const handleTogglePillar = async (member: SquadronMember, key: PillarField) => {
    const canModify = isAdmin || isDevUser || member.user_id === currentUserId;
    if (!canModify) return;
    const current = getRecordForCadet(member);
    await upsertRecord({ ...current, [key]: !current[key] });
  };

  const handleToggleBoardReady = async (member: SquadronMember) => {
    const canModify = isAdmin || isDevUser || member.user_id === currentUserId;
    if (!canModify) return;
    const current = getRecordForCadet(member);
    const nextReady = !current.ready_for_review;
    await upsertRecord({ ...current, ready_for_review: nextReady });
    showAppAlert(
      nextReady ? 'PRB Requested' : 'PRB Request Cleared',
      nextReady
        ? `${member.full_name} marked Ready for Promotion Review Board.`
        : `Cleared board-ready flag for ${member.full_name}.`,
      'info'
    );
  };

  const openEditCadetModal = (member: SquadronMember) => {
    const rec = getRecordForCadet(member);
    setEditingCadet(member);
    setDraftGrade(rec.current_grade);
    setDraftNext(rec.next_achievement);
    setDraftNotes(rec.testing_officer_notes || '');
  };

  const handleSaveCadetModal = async () => {
    if (!editingCadet) return;
    const rec = getRecordForCadet(editingCadet);
    try {
      setSavingModal(true);
      await upsertRecord({
        ...rec,
        current_grade: draftGrade.trim() || 'Cadet',
        next_achievement: draftNext.trim() || CAP_ACHIEVEMENTS[0].next,
        testing_officer_notes: draftNotes.trim(),
      });
      setEditingCadet(null);
      showAppAlert('Saved', 'Cadet achievement target updated.', 'success');
    } finally {
      setSavingModal(false);
    }
  };

  const displayedCadets = useMemo(() => {
    if (filterMode === 'ready') {
      return cadetMembers.filter((m) => getRecordForCadet(m).ready_for_review);
    }
    return cadetMembers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cadetMembers, records, filterMode]);

  const readyCount = cadetMembers.filter(
    (m) => getRecordForCadet(m).ready_for_review
  ).length;

  return (
    <View style={styles.container}>
      <View style={styles.headerCard}>
        <View style={{ flex: 1 }}>
          <Text style={styles.overline}>CAPR 60-1 • SUPER CHART</Text>
          <Text style={styles.title}>Cadet Promotions &amp; Achievement Tracker</Text>
          <Text style={styles.subtitle}>
            Track the 5 CAP advancement pillars (Leadership, Aerospace, CPFT Fitness,
            Character Forum, and Drill) and flag cadets ready for a Promotion Review Board.
          </Text>
        </View>
        <View style={styles.filterPills}>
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
          <AnimatedButton
            elevated={filterMode === 'ready'}
            shadowOffset={2}
            onPress={() => setFilterMode('ready')}
            style={[
              styles.filterBtn,
              filterMode === 'ready' && styles.filterBtnActive,
            ]}
          >
            <Text
              style={[
                styles.filterBtnText,
                filterMode === 'ready' && styles.filterBtnTextActive,
              ]}
            >
              PRB Ready ({readyCount})
            </Text>
          </AnimatedButton>
        </View>
      </View>

      {loading ? (
        <View style={styles.centeredBox}>
          <ActivityIndicator size="large" color={THEME.olive} />
        </View>
      ) : displayedCadets.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>
            {filterMode === 'ready'
              ? 'No Cadets Flagged for Review Board Yet'
              : 'No Cadet Accounts in Squadron Roster'}
          </Text>
          <Text style={styles.emptySubtitle}>
            {filterMode === 'ready'
              ? 'Cadets who complete their pillars can click "Request Promotion Board" to appear here.'
              : 'Members with Cadet account type (or C/ rank) automatically appear on the advancement board.'}
          </Text>
        </View>
      ) : (
        displayedCadets.map((cadet) => {
          const rec = getRecordForCadet(cadet);
          const completedCount = PILLARS.filter((p) => rec[p.key]).length;
          const pct = Math.round((completedCount / PILLARS.length) * 100);
          const canEdit = isAdmin || isDevUser || cadet.user_id === currentUserId;
          const isSaving = savingUserId === cadet.user_id;

          return (
            <View key={cadet.user_id} style={styles.cadetCard}>
              <View style={styles.cadetTopRow}>
                <View style={styles.gradeBadge}>
                  <Text style={styles.gradeBadgeText}>{rec.current_grade}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <View style={styles.nameRow}>
                    <Text style={styles.cadetName}>{cadet.full_name}</Text>
                    {rec.ready_for_review && (
                      <View style={styles.prbBadge}>
                        <Text style={styles.prbBadgeText}>PRB READY</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.nextTargetText}>
                    Working Toward: {rec.next_achievement}
                  </Text>
                </View>

                <View style={styles.progressSummaryBox}>
                  <Text style={styles.progressFraction}>
                    {completedCount}/5 Pillars ({pct}%)
                  </Text>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${pct}%` }]} />
                  </View>
                </View>
              </View>

              <View style={styles.pillarsRow}>
                {PILLARS.map((pillar) => {
                  const done = rec[pillar.key];
                  return (
                    <AnimatedButton
                      key={pillar.key}
                      disabled={!canEdit || isSaving}
                      onPress={() => handleTogglePillar(cadet, pillar.key)}
                      style={[styles.pillarChip, done && styles.pillarChipDone]}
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
                          styles.pillarChipText,
                          done && styles.pillarChipTextDone,
                        ]}
                      >
                        {pillar.short}
                      </Text>
                    </AnimatedButton>
                  );
                })}
              </View>

              {Boolean(rec.testing_officer_notes) && (
                <View style={styles.notesBox}>
                  <Text style={styles.notesLabel}>Leadership / Testing Note:</Text>
                  <Text style={styles.notesBody}>{rec.testing_officer_notes}</Text>
                </View>
              )}

              {canEdit && (
                <View style={styles.cardFooterActions}>
                  <AnimatedButton
                    elevated
                    shadowOffset={2}
                    disabled={isSaving}
                    onPress={() => handleToggleBoardReady(cadet)}
                    style={[
                      styles.prbToggleBtn,
                      rec.ready_for_review && styles.prbToggleBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.prbToggleBtnText,
                        rec.ready_for_review && styles.prbToggleBtnTextActive,
                      ]}
                    >
                      {rec.ready_for_review
                        ? '✓ PRB Requested'
                        : 'Request Promotion Board'}
                    </Text>
                  </AnimatedButton>

                  <AnimatedButton
                    elevated
                    shadowOffset={2}
                    disabled={isSaving}
                    onPress={() => openEditCadetModal(cadet)}
                    style={styles.setTargetBtn}
                  >
                    <Text style={styles.setTargetBtnText}>
                      Set Achievement / Notes
                    </Text>
                  </AnimatedButton>
                </View>
              )}
            </View>
          );
        })
      )}

      <Modal
        animationType="fade"
        transparent
        visible={Boolean(editingCadet)}
        onRequestClose={() => setEditingCadet(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.modalTitle}>
                Cadet Advancement — {editingCadet?.full_name}
              </Text>
              <Text style={styles.modalSub}>
                Select current grade, next CAP achievement milestone, or leave testing /
                review board notes.
              </Text>

              <Text style={styles.inputLabel}>Quick Select CAP Milestone</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginBottom: 12 }}
              >
                {CAP_ACHIEVEMENTS.map((ach) => {
                  const active =
                    draftGrade === ach.grade && draftNext === ach.next;
                  return (
                    <AnimatedButton
                      key={ach.next}
                      onPress={() => {
                        setDraftGrade(ach.grade);
                        setDraftNext(ach.next);
                      }}
                      style={[
                        styles.milestoneChip,
                        active && styles.milestoneChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.milestoneChipText,
                          active && styles.milestoneChipTextActive,
                        ]}
                      >
                        {ach.grade} → {ach.next.split('—')[0].trim()}
                      </Text>
                    </AnimatedButton>
                  );
                })}
              </ScrollView>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Current Grade</Text>
                <TextInput
                  style={styles.textInput}
                  value={draftGrade}
                  onChangeText={setDraftGrade}
                  placeholder="e.g., C/2dLt"
                  placeholderTextColor={THEME.textMuted}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Next Achievement / Award</Text>
                <TextInput
                  style={styles.textInput}
                  value={draftNext}
                  onChangeText={setDraftNext}
                  placeholder="e.g., Achievement 9 — Mitchell Phase III"
                  placeholderTextColor={THEME.textMuted}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>
                  Testing / Leadership Feedback Notes (Optional)
                </Text>
                <TextInput
                  style={[styles.textInput, { minHeight: 68 }]}
                  multiline
                  value={draftNotes}
                  onChangeText={setDraftNotes}
                  placeholder="e.g., Drill test scheduled Tuesday; SDAs completed."
                  placeholderTextColor={THEME.textMuted}
                />
              </View>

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
                    <Text style={styles.saveBtnText}>Save Milestone</Text>
                  )}
                </AnimatedButton>
              </View>
            </ScrollView>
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
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: THEME.border,
    padding: 18,
    marginBottom: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 10,
  },
  overline: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.9,
    color: THEME.slate,
    marginBottom: 2,
  },
  title: { fontSize: 19, fontWeight: '900', color: THEME.ink },
  subtitle: {
    fontSize: 13,
    fontWeight: '500',
    color: THEME.textSecondary,
    marginTop: 3,
    lineHeight: 19,
  },
  filterPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 10,
  },
  filterBtnActive: {
    backgroundColor: THEME.olive,
    borderColor: THEME.oliveDark,
  },
  filterBtnText: { fontSize: 12, fontWeight: '800', color: THEME.ink },
  filterBtnTextActive: { color: THEME.textOnDark },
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
  cadetCard: {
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
  cadetTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  gradeBadge: {
    backgroundColor: THEME.oliveLight,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    minWidth: 64,
    alignItems: 'center',
  },
  gradeBadgeText: { fontSize: 12, fontWeight: '900', color: THEME.oliveDark },
  nameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  cadetName: { fontSize: 16, fontWeight: '900', color: THEME.ink },
  prbBadge: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1,
    borderColor: THEME.ochre,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  prbBadgeText: { fontSize: 10, fontWeight: '900', color: THEME.ochreDark },
  nextTargetText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.slate,
    marginTop: 2,
  },
  progressSummaryBox: {
    minWidth: 130,
    alignItems: 'flex-end',
  },
  progressFraction: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.textSecondary,
    marginBottom: 4,
  },
  progressTrack: {
    width: 130,
    height: 8,
    backgroundColor: THEME.surfaceMuted,
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: THEME.borderMuted,
  },
  progressFill: {
    height: '100%',
    backgroundColor: THEME.moss,
    borderRadius: 6,
  },
  pillarsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pillarChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  pillarChipDone: {
    backgroundColor: THEME.mossLight,
    borderColor: THEME.moss,
  },
  pillarCheckCircle: {
    width: 17,
    height: 17,
    borderRadius: 9,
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
  pillarCheckMark: { color: THEME.textOnDark, fontSize: 10, fontWeight: '900' },
  pillarChipText: { fontSize: 12, fontWeight: '800', color: THEME.textSecondary },
  pillarChipTextDone: { color: THEME.ink },
  notesBox: {
    marginTop: 12,
    backgroundColor: THEME.surfaceMuted,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: THEME.borderMuted,
  },
  notesLabel: { fontSize: 11, fontWeight: '800', color: THEME.oliveDark },
  notesBody: { fontSize: 13, color: THEME.ink, marginTop: 2, fontWeight: '500' },
  cardFooterActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: THEME.surfaceMuted,
  },
  prbToggleBtn: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1.5,
    borderColor: THEME.ochre,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
  },
  prbToggleBtnActive: {
    backgroundColor: THEME.ochre,
  },
  prbToggleBtnText: { fontSize: 12, fontWeight: '800', color: THEME.ochreDark },
  prbToggleBtnTextActive: { color: THEME.ink },
  setTargetBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
  },
  setTargetBtnText: { fontSize: 12, fontWeight: '800', color: THEME.ink },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(19, 38, 64, 0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '88%',
    backgroundColor: THEME.surface,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: THEME.border,
    padding: 22,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 1,
    shadowRadius: 20,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
  modalSub: { fontSize: 13, color: THEME.textSecondary, marginBottom: 14 },
  milestoneChip: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginRight: 8,
  },
  milestoneChipActive: {
    backgroundColor: THEME.olive,
    borderColor: THEME.oliveDark,
  },
  milestoneChipText: { fontSize: 11, fontWeight: '800', color: THEME.ink },
  milestoneChipTextActive: { color: THEME.textOnDark },
  inputGroup: { marginBottom: 12 },
  inputLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.ink,
    textTransform: 'uppercase',
    marginBottom: 5,
  },
  textInput: {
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
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  cancelBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  cancelBtnText: { fontSize: 13, fontWeight: '800', color: THEME.ink },
  saveBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 1.5,
    borderColor: THEME.oliveDark,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
  },
  saveBtnText: { fontSize: 13, fontWeight: '800', color: THEME.textOnDark },
});
