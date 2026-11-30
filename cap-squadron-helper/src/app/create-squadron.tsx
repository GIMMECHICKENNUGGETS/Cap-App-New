import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedButton } from '@/components/AnimatedButton';
import {
  DEFAULT_MEMBER_TYPES,
  formatCapMemberName,
  inferCapAccountType,
} from '@/lib/capFormat';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { isDevAccessUser, THEME } from '@/lib/theme';

interface RegionState {
  code: string;
  name: string;
}

interface CapRegion {
  code: string;
  name: string;
  states: RegionState[];
}

const CAP_REGIONS: CapRegion[] = [
  {
    code: 'NER',
    name: 'Northeast Region',
    states: [
      { code: 'CT', name: 'Connecticut' },
      { code: 'ME', name: 'Maine' },
      { code: 'MA', name: 'Massachusetts' },
      { code: 'NH', name: 'New Hampshire' },
      { code: 'NJ', name: 'New Jersey' },
      { code: 'NY', name: 'New York' },
      { code: 'RI', name: 'Rhode Island' },
      { code: 'VT', name: 'Vermont' },
    ],
  },
  {
    code: 'MER',
    name: 'Middle East Region',
    states: [
      { code: 'DE', name: 'Delaware' },
      { code: 'DC', name: 'District of Columbia' },
      { code: 'MD', name: 'Maryland' },
      { code: 'NC', name: 'North Carolina' },
      { code: 'SC', name: 'South Carolina' },
      { code: 'VA', name: 'Virginia' },
      { code: 'WV', name: 'West Virginia' },
    ],
  },
  {
    code: 'SER',
    name: 'Southeast Region',
    states: [
      { code: 'AL', name: 'Alabama' },
      { code: 'FL', name: 'Florida' },
      { code: 'GA', name: 'Georgia' },
      { code: 'MS', name: 'Mississippi' },
      { code: 'PR', name: 'Puerto Rico' },
      { code: 'TN', name: 'Tennessee' },
    ],
  },
  {
    code: 'GLR',
    name: 'Great Lakes Region',
    states: [
      { code: 'IL', name: 'Illinois' },
      { code: 'IN', name: 'Indiana' },
      { code: 'KY', name: 'Kentucky' },
      { code: 'MI', name: 'Michigan' },
      { code: 'OH', name: 'Ohio' },
      { code: 'WI', name: 'Wisconsin' },
    ],
  },
  {
    code: 'NCR',
    name: 'North Central Region',
    states: [
      { code: 'IA', name: 'Iowa' },
      { code: 'KS', name: 'Kansas' },
      { code: 'MN', name: 'Minnesota' },
      { code: 'MO', name: 'Missouri' },
      { code: 'NE', name: 'Nebraska' },
      { code: 'ND', name: 'North Dakota' },
      { code: 'SD', name: 'South Dakota' },
    ],
  },
  {
    code: 'SWR',
    name: 'Southwest Region',
    states: [
      { code: 'AR', name: 'Arkansas' },
      { code: 'AZ', name: 'Arizona' },
      { code: 'NM', name: 'New Mexico' },
      { code: 'OK', name: 'Oklahoma' },
      { code: 'TX', name: 'Texas' },
    ],
  },
  {
    code: 'RMR',
    name: 'Rocky Mountain Region',
    states: [
      { code: 'CO', name: 'Colorado' },
      { code: 'ID', name: 'Idaho' },
      { code: 'MT', name: 'Montana' },
      { code: 'UT', name: 'Utah' },
      { code: 'WY', name: 'Wyoming' },
    ],
  },
  {
    code: 'PCR',
    name: 'Pacific Region',
    states: [
      { code: 'AK', name: 'Alaska' },
      { code: 'CA', name: 'California' },
      { code: 'HI', name: 'Hawaii' },
      { code: 'OR', name: 'Oregon' },
      { code: 'WA', name: 'Washington' },
    ],
  },
];

export default function CreateSquadronScreen() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [charterDigits, setCharterDigits] = useState('');
  const [selectedRegion, setSelectedRegion] = useState<CapRegion | null>(null);
  const [selectedState, setSelectedState] = useState<RegionState | null>(null);
  const [regionMenuOpen, setRegionMenuOpen] = useState(false);
  const [stateMenuOpen, setStateMenuOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const selectRegion = (region: CapRegion) => {
    setSelectedRegion(region);
    setSelectedState(null);
    setRegionMenuOpen(false);
  };

  const handleSubmit = async () => {
    const trimmedName = name.trim();
    const trimmedDigits = charterDigits.trim();

    if (!selectedRegion || !selectedState) {
      showAppAlert(
        'Incomplete Location',
        'Please select both a CAP Region and Wing State.',
        'error'
      );
      return;
    }
    if (!trimmedName || !trimmedDigits) {
      showAppAlert(
        'Missing Fields',
        'Please enter both the squadron name and charter digits.',
        'error'
      );
      return;
    }
    if (!/^\d+$/.test(trimmedDigits)) {
      showAppAlert(
        'Invalid Charter',
        'The charter number must contain numbers only.',
        'error'
      );
      return;
    }

    const charterNumber = `${selectedRegion.code}-${selectedState.code}-${trimmedDigits}`;

    try {
      setSubmitting(true);
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated.');

      const { data: created, error: createErr } = await supabase
        .from('squadrons')
        .insert({
          charter_number: charterNumber,
          name: trimmedName,
          region: `${selectedRegion.code} - ${selectedRegion.name}`,
          wing: `${selectedState.code}WG`,
          state: selectedState.code,
          created_by: user.id,
          member_types: DEFAULT_MEMBER_TYPES,
        })
        .select('id')
        .single();

      if (createErr) {
        if (createErr.code === '23505') {
          throw new Error('A squadron with this charter number already exists.');
        }
        throw createErr;
      }

      const rawAdminName =
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        user.email ||
        'Squadron Admin';
      const rawAdminRank = user.user_metadata?.rank || null;
      const adminName = formatCapMemberName(rawAdminName, rawAdminRank);
      const adminType = isDevAccessUser(user)
        ? 'senior'
        : inferCapAccountType(user.email, adminName, rawAdminRank);

      const { error: memberErr } = await supabase.from('squadron_members').insert({
        squadron_id: created.id,
        user_id: user.id,
        role: 'admin',
        account_type: adminType,
        can_create_events: true,
        full_name: adminName,
        email: user.email,
      });
      if (memberErr) throw memberErr;

      router.replace(`/squadron/${created.id}`);
    } catch (err: any) {
      showAppAlert(
        'Creation Error',
        err?.message || 'Failed to create squadron.',
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <View style={styles.headerBand}>
            <Text style={styles.overline}>CHARTER CONFIGURATION</Text>
            <Text style={styles.title}>Create Squadron</Text>
          </View>

          <View style={styles.cardBody}>
            <Text style={styles.subtitle}>
              Pick your CAP Region and Wing State to format your official charter number.
            </Text>

            <View style={[styles.inputGroup, { zIndex: 30 }]}>
              <Text style={styles.label}>CAP Region</Text>
              <AnimatedButton
                elevated
                shadowOffset={2}
                style={styles.dropdownTrigger}
                onPress={() => {
                  setRegionMenuOpen((prev) => !prev);
                  setStateMenuOpen(false);
                }}
              >
                <Text style={styles.dropdownTriggerText}>
                  {selectedRegion
                    ? `${selectedRegion.code} — ${selectedRegion.name}`
                    : 'Select Region...'}
                </Text>
                <Text style={styles.dropdownArrow}>{regionMenuOpen ? '▲' : '▼'}</Text>
              </AnimatedButton>
              {regionMenuOpen && (
                <View style={styles.dropdownMenu}>
                  {CAP_REGIONS.map((region) => {
                    const active = selectedRegion?.code === region.code;
                    return (
                      <AnimatedButton
                        key={region.code}
                        style={[styles.dropdownItem, active && styles.dropdownItemActive]}
                        onPress={() => selectRegion(region)}
                      >
                        <Text
                          style={[
                            styles.dropdownItemText,
                            active && styles.dropdownItemTextActive,
                          ]}
                        >
                          {region.code} — {region.name}
                        </Text>
                      </AnimatedButton>
                    );
                  })}
                </View>
              )}
            </View>

            {selectedRegion && (
              <View style={[styles.inputGroup, { zIndex: 20 }]}>
                <Text style={styles.label}>Wing State</Text>
                <AnimatedButton
                  elevated
                  shadowOffset={2}
                  style={styles.dropdownTrigger}
                  onPress={() => {
                    setStateMenuOpen((prev) => !prev);
                    setRegionMenuOpen(false);
                  }}
                >
                  <Text style={styles.dropdownTriggerText}>
                    {selectedState
                      ? `${selectedState.name} (${selectedState.code})`
                      : 'Select State...'}
                  </Text>
                  <Text style={styles.dropdownArrow}>{stateMenuOpen ? '▲' : '▼'}</Text>
                </AnimatedButton>
                {stateMenuOpen && (
                  <ScrollView
                    style={[styles.dropdownMenu, { maxHeight: 190 }]}
                    nestedScrollEnabled
                  >
                    {selectedRegion.states.map((st) => {
                      const active = selectedState?.code === st.code;
                      return (
                        <AnimatedButton
                          key={st.code}
                          style={[styles.dropdownItem, active && styles.dropdownItemActive]}
                          onPress={() => {
                            setSelectedState(st);
                            setStateMenuOpen(false);
                          }}
                        >
                          <Text
                            style={[
                              styles.dropdownItemText,
                              active && styles.dropdownItemTextActive,
                            ]}
                          >
                            {st.name} ({st.code})
                          </Text>
                        </AnimatedButton>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            )}

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Squadron Name</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g., San Francisco Cadet Squadron 86"
                placeholderTextColor={THEME.textMuted}
                value={name}
                onChangeText={setName}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Charter Number (Numbers Only)</Text>
              <View
                style={[
                  styles.charterInputWrapper,
                  !selectedState && { backgroundColor: THEME.surfaceMuted },
                ]}
              >
                <Text style={styles.charterPrefix}>
                  {selectedRegion ? selectedRegion.code : '---'}-
                  {selectedState ? selectedState.code : '--'}-
                </Text>
                <TextInput
                  style={styles.charterNumericInput}
                  placeholder="036"
                  placeholderTextColor={THEME.textMuted}
                  value={charterDigits}
                  onChangeText={(txt) => setCharterDigits(txt.replace(/[^0-9]/g, ''))}
                  keyboardType="number-pad"
                  maxLength={6}
                  editable
                />
              </View>
            </View>

            <View style={styles.buttonRow}>
              <AnimatedButton
                elevated
                shadowOffset={2}
                style={styles.cancelButton}
                onPress={() => router.back()}
                disabled={submitting}
              >
                <Text style={styles.cancelButtonText}>← Back</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={3}
                style={styles.submitButton}
                onPress={handleSubmit}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color={THEME.textOnDark} />
                ) : (
                  <Text style={styles.submitButtonText}>Create Squadron</Text>
                )}
              </AnimatedButton>
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.bg },
  scrollContent: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  card: {
    width: '100%',
    maxWidth: 540,
    alignSelf: 'center',
    backgroundColor: THEME.surface,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: THEME.border,
    overflow: 'hidden',
    shadowColor: THEME.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 1,
    shadowRadius: 18,
    elevation: 4,
  },
  headerBand: {
    backgroundColor: THEME.olive,
    borderBottomWidth: 1.5,
    borderBottomColor: THEME.oliveDark,
    paddingHorizontal: 26,
    paddingVertical: 18,
  },
  overline: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    color: THEME.ochreLight,
    marginBottom: 2,
  },
  title: { fontSize: 24, fontWeight: '900', color: THEME.textOnDark },
  cardBody: { padding: 26 },
  subtitle: {
    fontSize: 14,
    color: THEME.textSecondary,
    marginBottom: 22,
    lineHeight: 20,
    fontWeight: '500',
  },
  inputGroup: { marginBottom: 18 },
  label: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  input: {
    backgroundColor: THEME.surface,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: '600',
    color: THEME.ink,
  },
  charterInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.surface,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  charterPrefix: {
    fontSize: 15,
    fontWeight: '800',
    color: THEME.oliveDark,
    marginRight: 4,
  },
  charterNumericInput: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: '700',
    color: THEME.ink,
  },
  dropdownTrigger: {
    backgroundColor: THEME.surface,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dropdownTriggerText: { fontSize: 15, color: THEME.ink, fontWeight: '700' },
  dropdownArrow: { fontSize: 11, color: THEME.textSecondary, fontWeight: '900' },
  dropdownMenu: {
    position: 'absolute',
    top: 74,
    left: 0,
    right: 0,
    backgroundColor: THEME.surface,
    borderWidth: 1.5,
    borderColor: THEME.border,
    borderRadius: 12,
    overflow: 'hidden',
    zIndex: 99,
    shadowColor: THEME.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 1,
    shadowRadius: 14,
  },
  dropdownItem: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: THEME.surfaceMuted,
  },
  dropdownItemActive: { backgroundColor: THEME.oliveLight },
  dropdownItemText: { fontSize: 14, color: THEME.ink, fontWeight: '600' },
  dropdownItemTextActive: { color: THEME.oliveDark, fontWeight: '800' },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 14,
  },
  cancelButton: {
    backgroundColor: THEME.surfaceMuted,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: THEME.border,
  },
  cancelButtonText: { fontSize: 14, fontWeight: '800', color: THEME.ink },
  submitButton: {
    backgroundColor: THEME.olive,
    borderWidth: 1.5,
    borderColor: THEME.oliveDark,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonText: { fontSize: 14, fontWeight: '800', color: THEME.textOnDark },
});
