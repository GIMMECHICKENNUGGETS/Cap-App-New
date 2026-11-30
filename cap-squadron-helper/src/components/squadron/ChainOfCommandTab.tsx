import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { ChainNode, Squadron, SquadronMember } from '@/types/squadron';

interface ChainOfCommandTabProps {
  squadron: Squadron;
  setSquadron: React.Dispatch<React.SetStateAction<Squadron | null>>;
  squadronId: string;
  members?: SquadronMember[];
  isAdmin: boolean;
}

const PAN_THRESHOLD = 6;
const LINE_COLOR = '#64748B';

const PRESET_BILLETS = [
  'Squadron Commander',
  'Deputy Commander for Cadets',
  'Deputy Commander for Seniors',
  'Cadet Commander',
  'Cadet Deputy Commander',
  'Cadet First Sergeant',
  'Flight Commander',
  'Flight Sergeant',
  'Element Leader',
  'Aerospace Education Officer',
  'Emergency Services Officer',
];

const clampZoom = (val: number) => Math.min(2.2, Math.max(0.45, val));

const getPinchDistance = (
  t1: { pageX: number; pageY: number },
  t2: { pageX: number; pageY: number }
) => {
  const dx = t1.pageX - t2.pageX;
  const dy = t1.pageY - t2.pageY;
  return Math.sqrt(dx * dx + dy * dy);
};

export default function ChainOfCommandTab({
  squadron,
  setSquadron,
  squadronId,
  members = [],
  isAdmin,
}: ChainOfCommandTabProps) {
  const { width } = useWindowDimensions();
  const isMobileLayout = width < 768;
  const safeMembers = Array.isArray(members) ? members : [];
  const targetSquadronId = squadron?.id || squadronId || '';

  const [nodes, setNodes] = useState<ChainNode[]>(() =>
    Array.isArray(squadron?.chain_of_command) ? squadron.chain_of_command : []
  );
  const [saving, setSaving] = useState(false);

  const [zoom, setZoom] = useState(isMobileLayout ? 0.85 : 1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;

  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef(1);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const panStartRef = useRef({ x: 0, y: 0 });
  const isDraggingTouchRef = useRef(false);

  const isMouseDownRef = useRef(false);
  const mouseStartRef = useRef({ x: 0, y: 0 });
  const viewportRef = useRef<any>(null);

  const [modalVisible, setModalVisible] = useState(false);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [roleTitle, setRoleTitle] = useState('');
  const [memberUserId, setMemberUserId] = useState<string | null>(null);
  const [customHolderName, setCustomHolderName] = useState('');
  const [parentId, setParentId] = useState<string | null>(null);

  useEffect(() => {
    if (Array.isArray(squadron?.chain_of_command)) {
      setNodes(squadron.chain_of_command);
    }
  }, [squadron?.chain_of_command]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = viewportRef.current;
    if (!el || typeof el.addEventListener !== 'function') return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = -e.deltaY * (e.ctrlKey ? 0.008 : 0.0018);
      setZoom((prev) => clampZoom(Number((prev + delta).toFixed(3))));
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [nodes.length]);

  const persistNodes = async (nextNodes: ChainNode[]) => {
    if (!targetSquadronId) return;
    try {
      setSaving(true);
      const { data, error } = await supabase
        .from('squadrons')
        .update({ chain_of_command: nextNodes })
        .eq('id', targetSquadronId)
        .select()
        .single();
      if (error) throw error;
      setNodes(nextNodes);
      if (data && setSquadron) setSquadron(data);
      showAppAlert('Saved', 'Chain of command updated.', 'success');
    } catch (err: any) {
      showAppAlert('Error', err?.message || 'Failed to save chain of command.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openAddModal = (defaultParentId: string | null = null) => {
    setEditingNodeId(null);
    setRoleTitle('');
    setMemberUserId(null);
    setCustomHolderName('');
    setParentId(defaultParentId);
    setModalVisible(true);
  };

  const openEditModal = (node: ChainNode) => {
    setEditingNodeId(node.id);
    setRoleTitle(node.roleTitle);
    setMemberUserId(node.memberUserId);
    setCustomHolderName(node.customHolderName || '');
    setParentId(node.parentId);
    setModalVisible(true);
  };

  const handleRemoveNode = async (nodeId: string) => {
    const target = nodes.find((n) => n.id === nodeId);
    const promotedParentId = target?.parentId ?? null;
    const nextNodes = nodes
      .filter((n) => n.id !== nodeId)
      .map((n) => (n.parentId === nodeId ? { ...n, parentId: promotedParentId } : n));
    await persistNodes(nextNodes);
  };

  const canAlignSubordinatesVertically = (nodeId: string) => {
    const directChildren = nodes.filter((n) => n.parentId === nodeId);
    if (directChildren.length <= 1) return false;
    return directChildren.every(
      (child) => !nodes.some((grandChild) => grandChild.parentId === child.id)
    );
  };

  const handleToggleSubordinatesLayout = async (node: ChainNode) => {
    const nextLayout: 'horizontal' | 'vertical' =
      node.subordinatesLayout === 'vertical' ? 'horizontal' : 'vertical';

    setNodes((prev) =>
      prev.map((n) =>
        n.id === node.id ? { ...n, subordinatesLayout: nextLayout } : n
      )
    );

    if (isAdmin) {
      const nextNodes = nodes.map((n) =>
        n.id === node.id ? { ...n, subordinatesLayout: nextLayout } : n
      );
      await persistNodes(nextNodes);
    }
  };

  const getHolderDisplayName = (node: ChainNode) => {
    if (node.memberUserId) {
      const member = safeMembers.find((m) => m.user_id === node.memberUserId);
      if (member) return member.full_name;
    }
    if (node.customHolderName?.trim()) return node.customHolderName.trim();
    return 'Vacant / Unassigned';
  };

  const stopEventPropagation = (e: any) => {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
  };

  const webMouseHandlers =
    Platform.OS === 'web'
      ? {
          onMouseDown: (e: any) => {
            if (e.button === 0) {
              isMouseDownRef.current = true;
              mouseStartRef.current = { x: e.clientX, y: e.clientY };
              panStartRef.current = { ...panRef.current };
            }
          },
          onMouseMove: (e: any) => {
            if (!isMouseDownRef.current) return;
            const dx = e.clientX - mouseStartRef.current.x;
            const dy = e.clientY - mouseStartRef.current.y;
            setPan({ x: panStartRef.current.x + dx, y: panStartRef.current.y + dy });
          },
          onMouseUp: () => {
            isMouseDownRef.current = false;
          },
          onMouseLeave: () => {
            isMouseDownRef.current = false;
          },
        }
      : {};

  const rootNodes = useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id));
    return nodes.filter((n) => !n.parentId || !ids.has(n.parentId));
  }, [nodes]);

  const renderTreeBranch = (node: ChainNode, depth = 0): React.ReactNode => {
    const children = nodes.filter((n) => n.parentId === node.id);
    const canAlignVertically = canAlignSubordinatesVertically(node.id);
    const isVerticalStack =
      canAlignVertically && node.subordinatesLayout === 'vertical';
    const holderName = getHolderDisplayName(node);
    const isCommand = depth === 0;
    const isAssigned =
      Boolean(node.memberUserId) ||
      Boolean(
        node.customHolderName?.trim() &&
          node.customHolderName.trim().toLowerCase() !== 'unassigned'
      );

    return (
      <View key={node.id} style={styles.branchColumn}>
        <View style={[styles.nodeCard, isCommand && styles.nodeCardCommand]}>
          <View
            style={[
              styles.nodeAccentBar,
              isCommand ? styles.accentCommand : styles.accentStaff,
            ]}
          />
          <View style={styles.nodeBody}>
            <Text style={styles.nodeRoleTitle}>{node.roleTitle}</Text>
            <Text style={[styles.nodeHolderName, !isAssigned && styles.nodeHolderVacant]}>
              {holderName}
            </Text>
            {(isAdmin || canAlignVertically) && (
              <View
                style={styles.nodeActionRow}
                onStartShouldSetResponder={() => true}
                {...(Platform.OS === 'web' ? { onMouseDown: stopEventPropagation } : {})}
              >
                {canAlignVertically && (
                  <Pressable
                    onPress={(e) => {
                      stopEventPropagation(e);
                      void handleToggleSubordinatesLayout(node);
                    }}
                    style={({ pressed }) => [
                      styles.nodeMiniBtn,
                      isVerticalStack
                        ? styles.nodeMiniLayoutActiveBtn
                        : styles.nodeMiniLayoutBtn,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={
                        isVerticalStack
                          ? styles.nodeMiniLayoutActiveText
                          : styles.nodeMiniLayoutText
                      }
                    >
                      {isVerticalStack ? '↔ Align Horizontally' : '↕ Align Vertically'}
                    </Text>
                  </Pressable>
                )}
                {isAdmin && (
                  <>
                    <Pressable
                      onPress={(e) => {
                        stopEventPropagation(e);
                        openAddModal(node.id);
                      }}
                      style={({ pressed }) => [
                        styles.nodeMiniBtn,
                        styles.nodeMiniAddBtn,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={styles.nodeMiniAddText}>+ Subordinate</Text>
                    </Pressable>
                    <Pressable
                      onPress={(e) => {
                        stopEventPropagation(e);
                        openEditModal(node);
                      }}
                      style={({ pressed }) => [
                        styles.nodeMiniBtn,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={styles.nodeMiniBtnText}>Assign / Edit</Text>
                    </Pressable>
                    <Pressable
                      onPress={(e) => {
                        stopEventPropagation(e);
                        handleRemoveNode(node.id);
                      }}
                      style={({ pressed }) => [
                        styles.nodeMiniBtn,
                        styles.nodeMiniDeleteBtn,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={styles.nodeMiniDeleteText}>Remove</Text>
                    </Pressable>
                  </>
                )}
              </View>
            )}
          </View>
        </View>

        {children.length > 0 && (
          <View style={styles.childrenWrapper}>
            <View style={styles.parentDropLine} />
            {isVerticalStack ? (
              <View style={styles.verticalTreeContainer}>
                {/* Horizontal jog from commander's center drop line slightly to the left spine */}
                <View style={styles.verticalTopJogLine} />
                <View style={styles.verticalChildrenList}>
                  {children.map((child, idx) => {
                    const isFirstChild = idx === 0;
                    const isLastChild = idx === children.length - 1;
                    return (
                      <View key={child.id} style={styles.verticalChildRow}>
                        <View style={styles.verticalSpineGutter}>
                          <View
                            style={[
                              styles.verticalSpineTopHalf,
                              isFirstChild && styles.verticalSpineFirstTop,
                            ]}
                          />
                          <View
                            style={[
                              styles.verticalSpineBottomHalf,
                              isLastChild && styles.verticalSpineHidden,
                            ]}
                          />
                          <View style={styles.verticalBranchArm} />
                        </View>
                        <View style={styles.verticalChildCardWrap}>
                          {renderTreeBranch(child, depth + 1)}
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : (
              <View style={styles.childrenRow}>
                {children.map((child, idx) => {
                  const isFirst = idx === 0;
                  const isLast = idx === children.length - 1;
                  const isSingle = children.length === 1;
                  return (
                    <View key={child.id} style={styles.childSlot}>
                      {!isSingle && (
                        <View style={styles.busBarRow}>
                          <View
                            style={[styles.busLeftHalf, !isFirst && styles.busLineVisible]}
                          />
                          <View
                            style={[styles.busRightHalf, !isLast && styles.busLineVisible]}
                          />
                        </View>
                      )}
                      <View style={styles.childDropLine} />
                      {renderTreeBranch(child, depth + 1)}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerCard}>
        <View style={styles.headerTextCol}>
          <Text style={styles.title}>Chain of Command</Text>
          <Text style={styles.subtitle}>
            {isMobileLayout
              ? 'Pinch with two fingers to zoom • Drag to pan'
              : 'Scroll or trackpad-pinch to zoom • Click and drag background to pan'}
          </Text>
        </View>
        <View style={styles.headerControls}>
          <View style={styles.zoomBar}>
            <Pressable
              onPress={() => setZoom((z) => clampZoom(Number((z - 0.15).toFixed(2))))}
              style={styles.zoomBtn}
            >
              <Text style={styles.zoomBtnText}>−</Text>
            </Pressable>
            <Text style={styles.zoomPercent}>{Math.round(zoom * 100)}%</Text>
            <Pressable
              onPress={() => setZoom((z) => clampZoom(Number((z + 0.15).toFixed(2))))}
              style={styles.zoomBtn}
            >
              <Text style={styles.zoomBtnText}>+</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setZoom(isMobileLayout ? 0.85 : 1);
                setPan({ x: 0, y: 0 });
              }}
              style={styles.resetZoomBtn}
            >
              <Text style={styles.resetZoomText}>Reset</Text>
            </Pressable>
          </View>

          {isAdmin && (
            <Pressable
              onPress={() => openAddModal(null)}
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
            >
              <Text style={styles.primaryBtnText}>+ Add Position</Text>
            </Pressable>
          )}
        </View>
      </View>

      {saving && (
        <View style={styles.savingBanner}>
          <ActivityIndicator size="small" color="#1A73E8" />
          <Text style={styles.savingText}>Saving chart changes...</Text>
        </View>
      )}

      {nodes.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No Chain of Command Configured</Text>
          <Text style={styles.emptySubtitle}>
            Build your squadron leadership chart or start from a standard CAP template.
          </Text>
          {isAdmin && (
            <View style={styles.emptyBtnRow}>
              <Pressable
                onPress={async () => {
                  await persistNodes([
                    {
                      id: 'cap_cc',
                      roleTitle: 'Squadron Commander',
                      memberUserId: null,
                      customHolderName: 'Unassigned',
                      parentId: null,
                    },
                    {
                      id: 'cap_cdc',
                      roleTitle: 'Deputy Commander for Cadets',
                      memberUserId: null,
                      customHolderName: 'Unassigned',
                      parentId: 'cap_cc',
                    },
                    {
                      id: 'cap_cac',
                      roleTitle: 'Cadet Commander',
                      memberUserId: null,
                      customHolderName: 'Unassigned',
                      parentId: 'cap_cdc',
                    },
                    {
                      id: 'cap_cdxo',
                      roleTitle: 'Cadet Deputy Commander',
                      memberUserId: null,
                      customHolderName: 'Unassigned',
                      parentId: 'cap_cac',
                    },
                    {
                      id: 'cap_ccf',
                      roleTitle: 'Cadet First Sergeant',
                      memberUserId: null,
                      customHolderName: 'Unassigned',
                      parentId: 'cap_cac',
                    },
                  ]);
                }}
                style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
              >
                <Text style={styles.primaryBtnText}>Use CAP Template</Text>
              </Pressable>
              <Pressable
                onPress={() => openAddModal(null)}
                style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryBtnText}>+ Custom Position</Text>
              </Pressable>
            </View>
          )}
        </View>
      ) : (
        <View
          ref={viewportRef}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onTouchStart={(e) => {
            const touches = e.nativeEvent?.touches || [];
            if (touches.length === 2) {
              pinchStartDistRef.current = getPinchDistance(touches[0], touches[1]);
              pinchStartZoomRef.current = zoomRef.current;
              touchStartPosRef.current = null;
              isDraggingTouchRef.current = false;
            } else if (touches.length === 1) {
              pinchStartDistRef.current = null;
              touchStartPosRef.current = { x: touches[0].pageX, y: touches[0].pageY };
              panStartRef.current = { ...panRef.current };
              isDraggingTouchRef.current = false;
            }
          }}
          onTouchMove={(e) => {
            const touches = e.nativeEvent?.touches || [];
            if (touches.length === 2 && pinchStartDistRef.current) {
              const ratio =
                getPinchDistance(touches[0], touches[1]) / pinchStartDistRef.current;
              const nextZoom = clampZoom(
                Number((pinchStartZoomRef.current * ratio).toFixed(3))
              );
              setZoom(nextZoom);
            } else if (touches.length === 1 && touchStartPosRef.current) {
              const dx = touches[0].pageX - touchStartPosRef.current.x;
              const dy = touches[0].pageY - touchStartPosRef.current.y;
              if (!isDraggingTouchRef.current && Math.hypot(dx, dy) < PAN_THRESHOLD) return;
              isDraggingTouchRef.current = true;
              setPan({ x: panStartRef.current.x + dx, y: panStartRef.current.y + dy });
            }
          }}
          onTouchEnd={() => {
            pinchStartDistRef.current = null;
            touchStartPosRef.current = null;
            isDraggingTouchRef.current = false;
          }}
          {...webMouseHandlers}
          style={[
            styles.canvasViewport,
            Platform.OS === 'web'
              ? ({ cursor: 'grab', touchAction: 'none' } as any)
              : undefined,
          ]}
        >
          <View
            style={[
              styles.canvasStage,
              {
                transform: [{ translateX: pan.x }, { translateY: pan.y }, { scale: zoom }],
              },
            ]}
          >
            <View style={styles.rootsRow}>{rootNodes.map((root) => renderTreeBranch(root, 0))}</View>
          </View>
        </View>
      )}

      <Modal
        animationType="fade"
        transparent
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <ScrollView showsVerticalScrollIndicator keyboardShouldPersistTaps="handled">
              <Text style={styles.modalTitle}>
                {editingNodeId ? 'Edit / Assign Position' : 'Add Leadership Position'}
              </Text>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Position / Billet Title</Text>
                <TextInput
                  style={styles.textInput}
                  value={roleTitle}
                  onChangeText={setRoleTitle}
                  placeholder="e.g., Cadet Commander, Flight Commander"
                  placeholderTextColor="#80868B"
                />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.presetScroll}
                >
                  {PRESET_BILLETS.map((preset) => {
                    const active = roleTitle === preset;
                    return (
                      <Pressable
                        key={preset}
                        onPress={() => setRoleTitle(preset)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {preset}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Reports To (Superior Position)</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <Pressable
                    onPress={() => setParentId(null)}
                    style={[styles.chip, parentId === null && styles.chipActive]}
                  >
                    <Text
                      style={[styles.chipText, parentId === null && styles.chipTextActive]}
                    >
                      Top Level (None)
                    </Text>
                  </Pressable>
                  {nodes
                    .filter((n) => n.id !== editingNodeId)
                    .map((n) => {
                      const active = parentId === n.id;
                      return (
                        <Pressable
                          key={n.id}
                          onPress={() => setParentId(n.id)}
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {n.roleTitle}
                          </Text>
                        </Pressable>
                      );
                    })}
                </ScrollView>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>
                  Assign Squadron Member ({safeMembers.length})
                </Text>
                <ScrollView style={styles.memberPickerList} nestedScrollEnabled>
                  <Pressable
                    onPress={() => setMemberUserId(null)}
                    style={[
                      styles.memberPickerRow,
                      memberUserId === null && styles.memberPickerRowActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.memberPickerText,
                        memberUserId === null && styles.memberPickerTextActive,
                      ]}
                    >
                      Vacant / Custom Name Below
                    </Text>
                  </Pressable>
                  {safeMembers.map((member) => {
                    const active = memberUserId === member.user_id;
                    return (
                      <Pressable
                        key={member.id || member.user_id}
                        onPress={() => setMemberUserId(member.user_id)}
                        style={[
                          styles.memberPickerRow,
                          active && styles.memberPickerRowActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.memberPickerText,
                            active && styles.memberPickerTextActive,
                          ]}
                        >
                          {member.full_name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              {!memberUserId && (
                <View style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>Custom Name / Label (Optional)</Text>
                  <TextInput
                    style={styles.textInput}
                    value={customHolderName}
                    onChangeText={setCustomHolderName}
                    placeholder="e.g., Vacant or Maj John Doe"
                    placeholderTextColor="#80868B"
                  />
                </View>
              )}

              <View style={styles.modalFooter}>
                <Pressable
                  onPress={() => setModalVisible(false)}
                  style={styles.cancelBtn}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    if (!roleTitle.trim()) {
                      showAppAlert(
                        'Missing Position',
                        'Enter or pick a position title.',
                        'error'
                      );
                      return;
                    }
                    if (editingNodeId) {
                      const nextNodes = nodes.map((n) =>
                        n.id === editingNodeId
                          ? {
                              ...n,
                              roleTitle: roleTitle.trim(),
                              memberUserId,
                              customHolderName: customHolderName.trim(),
                              parentId: parentId === editingNodeId ? null : parentId,
                            }
                          : n
                      );
                      setModalVisible(false);
                      await persistNodes(nextNodes);
                    } else {
                      const created: ChainNode = {
                        id: `node_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                        roleTitle: roleTitle.trim(),
                        memberUserId,
                        customHolderName: customHolderName.trim(),
                        parentId,
                      };
                      setModalVisible(false);
                      await persistNodes([...nodes, created]);
                    }
                  }}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.primaryBtnText}>Save Position</Text>
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, width: '100%' },
  headerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E0E4E8',
    padding: 14,
    marginBottom: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  headerTextCol: { flex: 1, minWidth: 200 },
  title: { fontSize: 17, fontWeight: '700', color: '#202124' },
  subtitle: { fontSize: 12, color: '#5F6368', marginTop: 2 },
  headerControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  zoomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F3F4',
    borderRadius: 8,
    padding: 3,
    gap: 4,
  },
  zoomBtn: {
    width: 30,
    height: 30,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBtnText: { fontSize: 16, fontWeight: '700', color: '#202124' },
  zoomPercent: {
    fontSize: 12,
    fontWeight: '600',
    color: '#3C4043',
    minWidth: 42,
    textAlign: 'center',
  },
  resetZoomBtn: {
    paddingHorizontal: 8,
    height: 30,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetZoomText: { fontSize: 12, fontWeight: '600', color: '#1A73E8' },
  primaryBtn: {
    backgroundColor: '#1A73E8',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  secondaryBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DADCE0',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  secondaryBtnText: { color: '#1A73E8', fontSize: 13, fontWeight: '600' },
  savingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#E8F0FE',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginBottom: 10,
  },
  savingText: { fontSize: 12, fontWeight: '600', color: '#1967D2' },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E0E4E8',
    padding: 32,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#202124', marginBottom: 4 },
  emptySubtitle: {
    fontSize: 13,
    color: '#5F6368',
    textAlign: 'center',
    marginBottom: 16,
  },
  emptyBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'center',
  },
  canvasViewport: {
    flex: 1,
    width: '100%',
    backgroundColor: '#F1F3F4',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DADCE0',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  canvasStage: { alignItems: 'center', justifyContent: 'center', padding: 36 },
  rootsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 32 },
  branchColumn: { alignItems: 'center' },
  nodeCard: {
    width: 236,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
    shadowColor: '#3C4043',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 2,
  },
  nodeCardCommand: { borderColor: '#93C5FD' },
  nodeAccentBar: { height: 5, width: '100%' },
  accentCommand: { backgroundColor: '#1A73E8' },
  accentStaff: { backgroundColor: '#1E8E3E' },
  nodeBody: { padding: 12, alignItems: 'center' },
  nodeRoleTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1967D2',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    textAlign: 'center',
  },
  nodeHolderName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#202124',
    marginTop: 4,
    textAlign: 'center',
  },
  nodeHolderVacant: { color: '#64748B', fontWeight: '500', fontStyle: 'italic' },
  nodeActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F3F4',
    width: '100%',
  },
  nodeMiniBtn: {
    backgroundColor: '#F1F3F4',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 5,
  },
  nodeMiniAddBtn: { backgroundColor: '#E8F0FE' },
  nodeMiniAddText: { fontSize: 11, fontWeight: '700', color: '#1967D2' },
  nodeMiniLayoutBtn: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  nodeMiniLayoutText: { fontSize: 11, fontWeight: '600', color: '#334155' },
  nodeMiniLayoutActiveBtn: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#818CF8',
  },
  nodeMiniLayoutActiveText: { fontSize: 11, fontWeight: '700', color: '#4338CA' },
  nodeMiniBtnText: { fontSize: 11, fontWeight: '600', color: '#3C4043' },
  nodeMiniDeleteBtn: { backgroundColor: '#FCE8E6' },
  nodeMiniDeleteText: { fontSize: 11, fontWeight: '600', color: '#C5221F' },
  childrenWrapper: { alignItems: 'center' },
  parentDropLine: { width: 2, height: 22, backgroundColor: LINE_COLOR },
  childrenRow: { flexDirection: 'row', alignItems: 'flex-start' },
  verticalTreeContainer: {
    width: 288,
    paddingHorizontal: 14,
  },
  verticalTopJogLine: {
    height: 2,
    width: 131,
    marginLeft: 0,
    marginTop: -1,
    backgroundColor: LINE_COLOR,
  },
  verticalChildrenList: {
    flexDirection: 'column',
    paddingTop: 4,
  },
  verticalChildRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  verticalSpineGutter: {
    width: 24,
    position: 'relative',
  },
  verticalSpineTopHalf: {
    flex: 1,
    width: 2,
    backgroundColor: LINE_COLOR,
  },
  verticalSpineFirstTop: {
    marginTop: -4,
  },
  verticalSpineBottomHalf: {
    flex: 1,
    width: 2,
    backgroundColor: LINE_COLOR,
  },
  verticalSpineHidden: {
    backgroundColor: 'transparent',
  },
  verticalBranchArm: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '50%',
    marginTop: -1,
    height: 2,
    backgroundColor: LINE_COLOR,
  },
  verticalChildCardWrap: {
    paddingVertical: 7,
  },
  childSlot: { alignItems: 'center', paddingHorizontal: 14 },
  busBarRow: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    height: 2,
    marginHorizontal: -14,
  },
  busLeftHalf: {
    flex: 1,
    height: 2,
    marginRight: -1,
    backgroundColor: 'transparent',
  },
  busRightHalf: {
    flex: 1,
    height: 2,
    marginLeft: -1,
    backgroundColor: 'transparent',
  },
  busLineVisible: { backgroundColor: LINE_COLOR },
  childDropLine: {
    width: 2,
    height: 22,
    marginTop: -1,
    backgroundColor: LINE_COLOR,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(32, 33, 36, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '88%',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 20,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#202124', marginBottom: 14 },
  inputGroup: { marginBottom: 14 },
  inputLabel: { fontSize: 12, fontWeight: '700', color: '#3C4043', marginBottom: 6 },
  textInput: {
    borderWidth: 1,
    borderColor: '#DADCE0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#202124',
    backgroundColor: '#FFFFFF',
  },
  presetScroll: { marginTop: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#DADCE0',
    backgroundColor: '#F8F9FA',
    marginRight: 8,
  },
  chipActive: { backgroundColor: '#E8F0FE', borderColor: '#1A73E8' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#5F6368' },
  chipTextActive: { color: '#1967D2' },
  memberPickerList: {
    maxHeight: 170,
    borderWidth: 1,
    borderColor: '#DADCE0',
    borderRadius: 8,
    overflow: 'hidden',
  },
  memberPickerRow: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F3F4',
  },
  memberPickerRowActive: { backgroundColor: '#E8F0FE' },
  memberPickerText: { fontSize: 13, fontWeight: '500', color: '#202124' },
  memberPickerTextActive: { color: '#1967D2', fontWeight: '700' },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
  cancelBtn: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#DADCE0',
  },
  cancelBtnText: { fontSize: 13, fontWeight: '600', color: '#5F6368' },
  pressed: { opacity: 0.8 },
});
