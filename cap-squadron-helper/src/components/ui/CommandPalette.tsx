import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { RADIUS, SHADOW, SPACE, THEME, TYPE } from '../../lib/theme';
import { EASE_OUT } from '../../lib/motion';
import { Kbd } from './primitives';

export interface PaletteItem {
  id: string;
  label: string;
  hint?: string;
  group: string;
  keywords?: string;
  onSelect: () => void;
}

/** Cheap fuzzy matcher: prefix > word start > substring > subsequence. */
function score(item: PaletteItem, query: string): number {
  if (!query) return 1;
  const haystack = `${item.label} ${item.group} ${item.hint ?? ''} ${item.keywords ?? ''}`.toLowerCase();
  const needle = query.toLowerCase().trim();
  if (!needle) return 1;

  if (haystack.startsWith(needle)) return 100;
  if (haystack.includes(` ${needle}`)) return 80;
  const direct = haystack.indexOf(needle);
  if (direct >= 0) return 60 - Math.min(direct, 20);

  // subsequence
  let cursor = 0;
  for (const char of needle) {
    cursor = haystack.indexOf(char, cursor);
    if (cursor === -1) return 0;
    cursor += 1;
  }
  return 22;
}

export function CommandPalette({
  open,
  items,
  onClose,
  placeholder = 'Search people, events, actions…',
}: {
  open: boolean;
  items: PaletteItem[];
  onClose: () => void;
  placeholder?: string;
}) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const progress = useRef(new Animated.Value(0)).current;
  const inputRef = useRef<any>(null);

  useEffect(() => {
    if (!open) {
      progress.setValue(0);
      setQuery('');
      setCursor(0);
      return;
    }
    Animated.timing(progress, {
      toValue: 1,
      duration: 160,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start();
    const timer = setTimeout(() => inputRef.current?.focus?.(), 40);
    return () => clearTimeout(timer);
  }, [open, progress]);

  const results = useMemo(() => {
    return items
      .map((item) => ({ item, value: score(item, query) }))
      .filter((entry) => entry.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 9)
      .map((entry) => entry.item);
  }, [items, query]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  useEffect(() => {
    if (!open || Platform.OS !== 'web') return;
    const handler = (event: any) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setCursor((current) => Math.min(current + 1, Math.max(results.length - 1, 0)));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setCursor((current) => Math.max(current - 1, 0));
      } else if (event.key === 'Enter') {
        const target = results[cursor];
        if (target) {
          event.preventDefault();
          target.onSelect();
          onClose();
        }
      }
    };
    const target: any = typeof window !== 'undefined' ? window : undefined;
    target?.addEventListener?.('keydown', handler);
    return () => target?.removeEventListener?.('keydown', handler);
  }, [open, results, cursor, onClose]);

  if (!open) return null;

  let activeGroup = '';

  return (
    <View style={styles.overlay} pointerEvents="box-none">
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close search" />
      <Animated.View
        style={[
          styles.panel,
          {
            opacity: progress,
            transform: [
              {
                translateY: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-10, 0],
                }),
              },
              {
                scale: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.985, 1],
                }),
              },
            ],
          },
        ]}
      >
        <View style={styles.searchRow}>
          <Text style={styles.searchGlyph}>⌕</Text>
          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={setQuery}
            placeholder={placeholder}
            placeholderTextColor={THEME.textMuted}
            style={styles.input}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="go"
            onSubmitEditing={() => {
              const target = results[cursor];
              if (target) {
                target.onSelect();
                onClose();
              }
            }}
          />
          <Kbd>ESC</Kbd>
        </View>

        <View style={styles.results}>
          {results.length === 0 ? (
            <Text style={styles.noResults}>Nothing matches “{query}”. Try a name or CAPID.</Text>
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 360 }}>
              {results.map((item, index) => {
                const showGroup = item.group !== activeGroup;
                activeGroup = item.group;
                const selected = index === cursor;
                return (
                  <View key={item.id}>
                    {showGroup && <Text style={styles.groupLabel}>{item.group}</Text>}
                    <Pressable
                      onPress={() => {
                        item.onSelect();
                        onClose();
                      }}
                      onHoverIn={() => setCursor(index)}
                      style={[styles.row, selected && styles.rowSelected]}
                    >
                      <Text
                        style={[styles.rowLabel, selected && styles.rowLabelSelected]}
                        numberOfLines={1}
                      >
                        {item.label}
                      </Text>
                      {Boolean(item.hint) && (
                        <Text style={styles.rowHint} numberOfLines={1}>
                          {item.hint}
                        </Text>
                      )}
                      {selected && <Text style={styles.enterHint}>↵</Text>}
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>↑↓ to move · ↵ to run</Text>
          <Text style={styles.footerText}>{results.length} result{results.length === 1 ? '' : 's'}</Text>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9000,
    alignItems: 'center',
    paddingTop: Platform.OS === 'web' ? 96 : 72,
    paddingHorizontal: SPACE.lg,
  },
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: THEME.overlay,
  },
  panel: {
    width: '100%',
    maxWidth: 560,
    backgroundColor: '#0C1219',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    overflow: 'hidden',
    ...SHADOW.lg,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md + 2,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
  },
  searchGlyph: { fontSize: 16, color: THEME.textMuted, fontWeight: '800' },
  input: {
    flex: 1,
    ...TYPE.body,
    fontSize: 15,
    color: THEME.ink,
    paddingVertical: 0,
    outlineStyle: 'none' as any,
  },
  results: { paddingVertical: SPACE.xs },
  groupLabel: {
    ...TYPE.micro,
    color: THEME.textMuted,
    letterSpacing: 1.1,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.md,
    paddingBottom: SPACE.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    marginHorizontal: SPACE.sm,
    paddingHorizontal: SPACE.sm + 2,
    paddingVertical: 9,
    borderRadius: RADIUS.sm,
  },
  rowSelected: { backgroundColor: THEME.surfaceAccent },
  rowLabel: { ...TYPE.bodyStrong, color: THEME.textSecondary, flexShrink: 1 },
  rowLabelSelected: { color: THEME.ink },
  rowHint: { ...TYPE.caption, color: THEME.textMuted, flex: 1, textAlign: 'right' },
  enterHint: { fontSize: 11, color: THEME.ochreDark, fontWeight: '800' },
  noResults: {
    ...TYPE.small,
    color: THEME.textMuted,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.lg,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: THEME.borderMuted,
    backgroundColor: THEME.bgSubtle,
  },
  footerText: { ...TYPE.caption, color: THEME.textMuted },
});
