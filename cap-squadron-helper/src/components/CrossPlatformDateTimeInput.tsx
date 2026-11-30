import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

interface DateInputProps {
  value: string; // YYYY-MM-DD
  onChange: (val: string) => void;
}

interface TimeInputProps {
  value: string; // HH:MM
  onChange: (val: string) => void;
  placeholder?: string;
}

function parseYmd(ymd: string): Date {
  const parts = ymd.split('-').map(Number);
  if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  }
  return new Date();
}

function formatYmd(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

function parseHm(hm: string): Date {
  const d = new Date();
  const parts = hm.split(':').map(Number);
  if (parts.length >= 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
    d.setHours(parts[0], parts[1], 0, 0);
  } else {
    d.setHours(18, 30, 0, 0);
  }
  return d;
}

function formatHm(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function CrossPlatformDateInput({ value, onChange }: DateInputProps) {
  const [showNativePicker, setShowNativePicker] = useState(false);

  if (Platform.OS === 'web') {
    return React.createElement('input', {
      type: 'date',
      value,
      onChange: (e: any) => onChange(e.target.value),
      style: {
        width: '100%',
        padding: '9px 12px',
        borderRadius: 8,
        border: '1px solid #CBD5E1',
        fontSize: 16,
        color: '#0F172A',
        backgroundColor: '#FFFFFF',
        boxSizing: 'border-box',
      },
    });
  }

  const handleNativeChange = (_event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === 'android') setShowNativePicker(false);
    if (selected) {
      onChange(formatYmd(selected));
    }
  };

  return (
    <View>
      <View style={styles.nativeRow}>
        <TextInput
          style={[styles.nativeInput, { flex: 1 }]}
          value={value}
          onChangeText={onChange}
          placeholder="YYYY-MM-DD"
          placeholderTextColor="#94A3B8"
        />
        <Pressable
          onPress={() => setShowNativePicker((v) => !v)}
          style={styles.pickerTriggerBtn}
        >
          <Text style={styles.pickerTriggerText}>📅 Pick</Text>
        </Pressable>
      </View>
      {showNativePicker && (
        <View style={styles.nativePickerWrap}>
          <DateTimePicker
            value={parseYmd(value)}
            mode="date"
            display={Platform.OS === 'ios' ? 'inline' : 'default'}
            onChange={handleNativeChange}
          />
          {Platform.OS === 'ios' && (
            <Pressable onPress={() => setShowNativePicker(false)} style={styles.doneBtn}>
              <Text style={styles.doneBtnText}>Done</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

export function CrossPlatformTimeInput({ value, onChange, placeholder = '18:30' }: TimeInputProps) {
  const [showNativePicker, setShowNativePicker] = useState(false);

  if (Platform.OS === 'web') {
    return React.createElement('input', {
      type: 'time',
      value,
      onChange: (e: any) => onChange(e.target.value),
      style: {
        width: '100%',
        padding: '9px 10px',
        borderRadius: 8,
        border: '1px solid #CBD5E1',
        fontSize: 16,
        color: '#0F172A',
        backgroundColor: '#FFFFFF',
        boxSizing: 'border-box',
      },
    });
  }

  const handleNativeChange = (_event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === 'android') setShowNativePicker(false);
    if (selected) {
      onChange(formatHm(selected));
    }
  };

  return (
    <View>
      <View style={styles.nativeRow}>
        <TextInput
          style={[styles.nativeInput, { flex: 1 }]}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor="#94A3B8"
        />
        <Pressable
          onPress={() => setShowNativePicker((v) => !v)}
          style={styles.pickerTriggerBtn}
        >
          <Text style={styles.pickerTriggerText}>🕒</Text>
        </Pressable>
      </View>
      {showNativePicker && (
        <View style={styles.nativePickerWrap}>
          <DateTimePicker
            value={parseHm(value)}
            mode="time"
            is24Hour
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={handleNativeChange}
          />
          {Platform.OS === 'ios' && (
            <Pressable onPress={() => setShowNativePicker(false)} style={styles.doneBtn}>
              <Text style={styles.doneBtnText}>Done</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  nativeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nativeInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 15,
    color: '#0F172A',
  },
  pickerTriggerBtn: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  pickerTriggerText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  nativePickerWrap: {
    marginTop: 8,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 8,
  },
  doneBtn: {
    alignSelf: 'flex-end',
    backgroundColor: '#1D4ED8',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 6,
    marginTop: 4,
  },
  doneBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
