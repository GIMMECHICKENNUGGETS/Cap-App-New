import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatCapMemberName } from '@/lib/capFormat';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';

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
        })
        .select('id')
        .single();

      if (createErr) {
        if (createErr.code === '23505') {
          throw new Error('A squadron with this charter number already exists.');
        }
        throw createErr;
      }

      const adminName = formatCapMemberName(
        user.user_metadata?.full_name ||
          user.user_metadata?.name ||
          user.email ||
          'Squadron Admin'
      );

      const { error: memberErr } = await supabase.from('squadron_members').insert({
        squadron_id: created.id,
        user_id: user.id,
        role: 'admin',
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
          <Text style={styles.title}>Create Squadron</Text>
          <Text style={styles.subtitle}>
            Select your CAP Region and Wing State to configure your charter number.
          </Text>

          <View style={[styles.inputGroup, { zIndex: 30 }]}>
            <Text style={styles.label}>CAP Region</Text>
            <Pressable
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
            </Pressable>
            {regionMenuOpen && (
              <View style={styles.dropdownMenu}>
                {CAP_REGIONS.map((region) => {
                  const active = selectedRegion?.code === region.code;
                  return (
                    <Pressable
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
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>

          {selectedRegion && (
            <View style={[styles.inputGroup, { zIndex: 20 }]}>
              <Text style={styles.label}>Wing State</Text>
              <Pressable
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
              </Pressable>
              {stateMenuOpen && (
                <ScrollView
                  style={[styles.dropdownMenu, { maxHeight: 180 }]}
                  nestedScrollEnabled
                >
                  {selectedRegion.states.map((st) => {
                    const active = selectedState?.code === st.code;
                    return (
                      <Pressable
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
                      </Pressable>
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
              placeholderTextColor="#94A3B8"
              value={name}
              onChangeText={setName}
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Charter Number (Numbers Only)</Text>
            <View
              style={[
                styles.charterInputWrapper,
                !selectedState && { backgroundColor: '#F1F5F9' },
              ]}
            >
              <Text style={styles.charterPrefix}>
                {selectedRegion ? selectedRegion.code : '---'}-
                {selectedState ? selectedState.code : '--'}-
              </Text>
              <TextInput
                style={styles.charterNumericInput}
                placeholder="036"
                placeholderTextColor="#94A3B8"
                value={charterDigits}
                onChangeText={(txt) => setCharterDigits(txt.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                maxLength={6}
                editable
              />
            </View>
          </View>

          <View style={styles.buttonRow}>
            <Pressable
              style={({ pressed }) => [styles.cancelButton, pressed && styles.pressed]}
              onPress={() => router.back()}
              disabled={submitting}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.submitButton,
                pressed && styles.pressed,
                submitting && styles.disabled,
              ]}
              onPress={handleSubmit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.submitButtonText}>Create Squadron</Text>
              )}
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  scrollContent: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  card: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 32,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
  title: { fontSize: 24, fontWeight: '700', color: '#0F172A', marginBottom: 8 },
  subtitle: {
    fontSize: 14,
    color: '#64748B',
    marginBottom: 24,
    lineHeight: 20,
  },
  inputGroup: { marginBottom: 18 },
  label: { fontSize: 13, fontWeight: '600', color: '#334155', marginBottom: 6 },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: '#0F172A',
  },
  charterInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
  },
  charterPrefix: {
    fontSize: 15,
    fontWeight: '600',
    color: '#64748B',
    marginRight: 4,
  },
  charterNumericInput: { flex: 1, paddingVertical: 12, fontSize: 15, color: '#0F172A' },
  dropdownTrigger: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dropdownTriggerText: { fontSize: 15, color: '#0F172A', fontWeight: '500' },
  dropdownArrow: { fontSize: 11, color: '#64748B' },
  dropdownMenu: {
    position: 'absolute',
    top: 74,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    overflow: 'hidden',
    zIndex: 99,
  },
  dropdownItem: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dropdownItemActive: { backgroundColor: '#EFF6FF' },
  dropdownItemText: { fontSize: 14, color: '#334155' },
  dropdownItemTextActive: { color: '#1D4ED8', fontWeight: '600' },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 12,
  },
  cancelButton: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  cancelButtonText: { fontSize: 15, fontWeight: '600', color: '#475569' },
  submitButton: {
    backgroundColor: '#1D4ED8',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.6 },
});
