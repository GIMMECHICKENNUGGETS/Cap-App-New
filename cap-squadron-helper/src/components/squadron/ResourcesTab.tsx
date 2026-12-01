import * as Linking from 'expo-linking';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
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
import { SquadronMember, SquadronResource } from '@/types/squadron';

interface ResourcesTabProps {
  squadronId: string;
  members?: SquadronMember[];
  currentUserId: string;
  isAdmin: boolean;
}

const normalizeExternalUrl = (rawUrl: string): string => {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return 'https://www.capnhq.gov/';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
};

const BUILTIN_CAP_QUICK_LINKS: Array<{
  title: string;
  category: string;
  url: string;
  description: string;
}> = [
  {
    title: 'eServices Portal & AXIS Learning',
    category: 'Official Portals',
    url: 'https://www.capnhq.gov/Auth/Identity/Account/eServicesLogin',
    description:
      'National Headquarters portal for AXIS tests, SQTRs, safety education, and personnel records.',
  },
  {
    title: 'CAPR 39-1 — Uniform Manual (PDF)',
    category: 'Regulations',
    url: 'https://www.gocivilairpatrol.com/media/cms/CAPR_391_90e08bf91538b.pdf',
    description:
      'Authorized wear, insignia placement, and grooming standards for Blues, OCPs, and PTs.',
  },
  {
    title: 'CAPP 60-33 — Drill & Ceremonies',
    category: 'Cadet Programs',
    url: 'https://www.gocivilairpatrol.com/programs/cadets/library/drill/',
    description:
      'Official CAP drill manual (CAPP 60-33) and practical drill test scorecards (CAPP 60-34) for Achievements 1–8.',
  },
  {
    title: 'CAP Cadet Super Chart & Stripes to Diamonds',
    category: 'Cadet Programs',
    url: 'https://www.gocivilairpatrol.com/programs/cadets/stripes-to-diamonds/',
    description:
      'Step-by-step promotion requirements, leadership expectations, and aerospace study guides.',
  },
  {
    title: 'CAPF 60-80 / CAPF 160 / CAPF 161 Forms',
    category: 'Forms & ES',
    url: 'https://www.gocivilairpatrol.com/members/publications/forms/',
    description:
      'Cadet Activity Permission Slips, Health History, and Emergency Information forms for field events.',
  },
  {
    title: 'FEMA IS-100 / IS-700 Emergency Services',
    category: 'Forms & ES',
    url: 'https://training.fema.gov/programs/independent-study/crslist.aspx',
    description:
      'Required NDEMU / FEMA NIMS & ICS Independent Study courses for GES 116 and ground team qualifications.',
  },
];

const RESOURCE_CATEGORIES = [
  'Squadron Docs',
  'Regulations',
  'Cadet Programs',
  'Forms & ES',
  'Aerospace',
];

export default function ResourcesTab({
  squadronId,
  members = [],
  currentUserId,
  isAdmin,
}: ResourcesTabProps) {
  const safeMembers = Array.isArray(members) ? members : [];
  const currentMember = safeMembers.find((m) => m.user_id === currentUserId);
  const canManageResources = isAdmin || Boolean(currentMember?.can_create_events);

  const [resources, setResources] = useState<SquadronResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState('Squadron Docs');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchResources = useCallback(async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('squadron_resources')
        .select('*')
        .eq('squadron_id', squadronId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      setResources(Array.isArray(data) ? data : []);
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to load squadron resources.', 'error');
    } finally {
      setLoading(false);
    }
  }, [squadronId]);

  useEffect(() => {
    fetchResources();
  }, [fetchResources]);

  const openExternalLink = async (rawUrl: string) => {
    const target = normalizeExternalUrl(rawUrl);
    try {
      if (Platform.OS === 'web') {
        // When `href` + `hrefAttrs={{ target: '_blank' }}` is passed to AnimatedButton,
        // the browser already handles opening the `<a target="_blank">` link natively
        // without triggering popup blockers or iframe sandbox restrictions.
        return;
      }
      await Linking.openURL(target);
    } catch {
      showAppAlert('Invalid Link', 'Unable to open that URL.', 'error');
    }
  };

  const handleCreateResource = async () => {
    const cleanTitle = title.trim();
    const cleanUrl = url.trim();
    if (!cleanTitle || !cleanUrl) {
      showAppAlert('Missing Fields', 'Enter both a resource title and link URL.', 'error');
      return;
    }
    const normalizedUrl = /^https?:\/\//i.test(cleanUrl)
      ? cleanUrl
      : `https://${cleanUrl}`;

    try {
      setSaving(true);
      const { data, error } = await supabase
        .from('squadron_resources')
        .insert({
          squadron_id: squadronId,
          created_by: currentUserId,
          title: cleanTitle,
          url: normalizedUrl,
          category,
          description: description.trim(),
        })
        .select()
        .single();
      if (error) throw error;
      if (data) {
        setResources((prev) => [data, ...prev]);
      }
      setModalVisible(false);
      setTitle('');
      setUrl('');
      setDescription('');
      showAppAlert('Added', 'Squadron resource link saved.', 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to save resource link.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteResource = async (id: string) => {
    try {
      setDeletingId(id);
      const { error } = await supabase
        .from('squadron_resources')
        .delete()
        .eq('id', id);
      if (error) throw error;
      setResources((prev) => prev.filter((r) => r.id !== id));
      showAppAlert('Removed', 'Resource link deleted.', 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Could not delete resource.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>CAP Publications &amp; Squadron Resources</Text>
          <Text style={styles.subtitle}>
            Quick access to eServices, CAP regulations, permission forms, and custom
            squadron handbooks.
          </Text>
        </View>
        {canManageResources && (
          <AnimatedButton
            elevated
            shadowOffset={3}
            onPress={() => setModalVisible(true)}
            style={styles.addBtn}
          >
            <Text style={styles.addBtnText}>+ Add Unit Link</Text>
          </AnimatedButton>
        )}
      </View>

      {/* Custom Squadron Links */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionTitle}>
          Unit Pinned Links &amp; SOPs ({resources.length})
        </Text>
        {loading ? (
          <View style={styles.centeredBox}>
            <ActivityIndicator size="small" color={THEME.olive} />
          </View>
        ) : resources.length === 0 ? (
          <View style={styles.emptyUnitBox}>
            <Text style={styles.emptyUnitText}>
              {canManageResources
                ? 'No custom squadron links pinned yet. Add Google Drive folders, Cadet Staff SOPs, or local wing calendars using "+ Add Unit Link".'
                : 'No custom unit links pinned by leadership yet.'}
            </Text>
          </View>
        ) : (
          <View style={styles.grid}>
            {resources.map((item) => {
              const canDelete = isAdmin || item.created_by === currentUserId;
              const targetHref = normalizeExternalUrl(item.url);
              return (
                <View key={item.id} style={styles.resourceCard}>
                  <View>
                    <View style={styles.cardTopRow}>
                      <View style={styles.categoryPill}>
                        <Text style={styles.categoryPillText}>{item.category}</Text>
                      </View>
                      {canDelete && (
                        <AnimatedButton
                          onPress={() => handleDeleteResource(item.id)}
                          disabled={deletingId === item.id}
                          style={styles.deleteMiniBtn}
                        >
                          <Text style={styles.deleteMiniText}>Remove</Text>
                        </AnimatedButton>
                      )}
                    </View>
                    <Text style={styles.resourceTitle}>{item.title}</Text>
                    {Boolean(item.description) && (
                      <Text style={styles.resourceDesc}>{item.description}</Text>
                    )}
                  </View>
                  <AnimatedButton
                    elevated
                    shadowOffset={2}
                    href={targetHref}
                    hrefAttrs={{ target: '_blank', rel: 'noopener noreferrer' }}
                    onPress={
                      Platform.OS === 'web'
                        ? undefined
                        : () => openExternalLink(targetHref)
                    }
                    outerStyle={styles.openLinkOuter}
                    style={styles.openLinkBtn}
                  >
                    <Text style={styles.openLinkBtnText}>Open Resource ↗</Text>
                  </AnimatedButton>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* Built-in National CAP Quick Reference */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionTitle}>National CAP Reference Shelf</Text>
        <View style={styles.grid}>
          {BUILTIN_CAP_QUICK_LINKS.map((item) => {
            const targetHref = normalizeExternalUrl(item.url);
            return (
              <View key={item.title} style={styles.resourceCard}>
                <View>
                  <View style={styles.cardTopRow}>
                    <View style={[styles.categoryPill, styles.nationalPill]}>
                      <Text style={[styles.categoryPillText, styles.nationalPillText]}>
                        {item.category}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.resourceTitle}>{item.title}</Text>
                  <Text style={styles.resourceDesc}>{item.description}</Text>
                </View>
                <AnimatedButton
                  elevated
                  shadowOffset={2}
                  href={targetHref}
                  hrefAttrs={{ target: '_blank', rel: 'noopener noreferrer' }}
                  onPress={
                    Platform.OS === 'web'
                      ? undefined
                      : () => openExternalLink(targetHref)
                  }
                  outerStyle={styles.openLinkOuter}
                  style={styles.openLinkBtn}
                >
                  <Text style={styles.openLinkBtnText}>Open Reference ↗</Text>
                </AnimatedButton>
              </View>
            );
          })}
        </View>
      </View>

      <Modal
        animationType="fade"
        transparent
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.modalTitle}>Add Squadron Resource Link</Text>
              <Text style={styles.modalSub}>
                Share a unit Google Drive, training syllabus, wing calendar, or form link
                with the squadron.
              </Text>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Category</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {RESOURCE_CATEGORIES.map((cat) => {
                    const active = category === cat;
                    return (
                      <AnimatedButton
                        key={cat}
                        onPress={() => setCategory(cat)}
                        style={[styles.catChip, active && styles.catChipActive]}
                      >
                        <Text
                          style={[
                            styles.catChipText,
                            active && styles.catChipTextActive,
                          ]}
                        >
                          {cat}
                        </Text>
                      </AnimatedButton>
                    );
                  })}
                </ScrollView>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Resource Title</Text>
                <TextInput
                  style={styles.textInput}
                  value={title}
                  onChangeText={setTitle}
                  placeholder="e.g., Squadron Cadet Staff SOP / Wing Calendar"
                  placeholderTextColor={THEME.textMuted}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>URL</Text>
                <TextInput
                  style={styles.textInput}
                  value={url}
                  onChangeText={setUrl}
                  autoCapitalize="none"
                  placeholder="https://..."
                  placeholderTextColor={THEME.textMuted}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Short Description (Optional)</Text>
                <TextInput
                  style={[styles.textInput, { minHeight: 62 }]}
                  multiline
                  value={description}
                  onChangeText={setDescription}
                  placeholder="What cadets or senior members will find at this link..."
                  placeholderTextColor={THEME.textMuted}
                />
              </View>

              <View style={styles.modalFooter}>
                <AnimatedButton
                  elevated
                  shadowOffset={2}
                  onPress={() => setModalVisible(false)}
                  style={styles.cancelBtn}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </AnimatedButton>
                <AnimatedButton
                  elevated
                  shadowOffset={3}
                  disabled={saving}
                  onPress={handleCreateResource}
                  style={styles.addBtn}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color={THEME.textOnDark} />
                  ) : (
                    <Text style={styles.addBtnText}>Save Link</Text>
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
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 18,
  },
  title: { fontSize: 19, fontWeight: '900', color: THEME.ink },
  subtitle: {
    fontSize: 13,
    fontWeight: '500',
    color: THEME.textSecondary,
    marginTop: 2,
  },
  addBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 5,
  },
  addBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
  sectionBlock: { marginBottom: 22 },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: THEME.ochreDark,
    marginBottom: 10,
    letterSpacing: 0.2,
  },
  centeredBox: { paddingVertical: 20, alignItems: 'center' },
  emptyUnitBox: {
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 20,
  },
  emptyUnitText: {
    fontSize: 13,
    color: THEME.textSecondary,
    lineHeight: 19,
    fontWeight: '500',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
  },
  resourceCard: {
    flexGrow: 1,
    flexBasis: 300,
    minWidth: 280,
    backgroundColor: THEME.surface,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 15,
    justifyContent: 'space-between',
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  categoryPill: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1.5,
    borderColor: THEME.ochre,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 4,
  },
  categoryPillText: {
    fontSize: 10,
    fontWeight: '900',
    color: THEME.ochreDark,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  nationalPill: {
    backgroundColor: THEME.slateLight,
    borderColor: THEME.border,
  },
  nationalPillText: {
    color: THEME.slateDark,
  },
  deleteMiniBtn: {
    backgroundColor: THEME.terracottaLight,
    borderWidth: 1.5,
    borderColor: THEME.terracotta,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  deleteMiniText: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.terracottaDark,
  },
  resourceTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: THEME.ink,
    marginBottom: 5,
  },
  resourceDesc: {
    fontSize: 13,
    color: THEME.textSecondary,
    lineHeight: 19,
    marginBottom: 14,
    fontWeight: '500',
  },
  openLinkOuter: {
    alignSelf: 'flex-start',
  },
  openLinkBtn: {
    alignSelf: 'flex-start',
    backgroundColor: THEME.oliveLight,
    borderWidth: 1,
    borderColor: THEME.olive,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 3,
  },
  openLinkBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.oliveDark,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(4, 10, 20, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: THEME.surface,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 22,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
  modalSub: { fontSize: 13, color: THEME.textSecondary, marginBottom: 14 },
  inputGroup: { marginBottom: 12 },
  inputLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.ochreDark,
    textTransform: 'uppercase',
    marginBottom: 5,
  },
  textInput: {
    backgroundColor: THEME.bgSubtle,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    fontWeight: '600',
    color: THEME.ink,
  },
  catChip: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    marginRight: 8,
  },
  catChipActive: {
    backgroundColor: THEME.olive,
    borderColor: THEME.ochre,
  },
  catChipText: { fontSize: 12, fontWeight: '800', color: THEME.ink },
  catChipTextActive: { color: THEME.textOnDark },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  cancelBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 5,
  },
  cancelBtnText: { fontSize: 13, fontWeight: '800', color: THEME.ink },
});
