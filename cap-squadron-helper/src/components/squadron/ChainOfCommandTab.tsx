import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { AnimatedButton } from '@/components/AnimatedButton';
import { showAppAlert } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { THEME } from '@/lib/theme';
import { ChainNode, Squadron, SquadronMember } from '@/types/squadron';

interface ChainOfCommandTabProps {
  squadron: Squadron;
  setSquadron: React.Dispatch<React.SetStateAction<Squadron | null>>;
  squadronId: string;
  members?: SquadronMember[];
  isAdmin: boolean;
}

const PAN_THRESHOLD = 6;
const WEB_PAN_THRESHOLD = 4;
const LINE_COLOR = THEME.border;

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
  const isMouseDraggingRef = useRef(false);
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

  // Release the drag lock if the mouse is released outside the canvas/window.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handleUp = () => {
      if (!isMouseDownRef.current && !isMouseDraggingRef.current) return;
      isMouseDownRef.current = false;
      isMouseDraggingRef.current = false;
      if (typeof document !== 'undefined') {
        const style = document.body.style as any;
        style.userSelect = '';
        style.webkitUserSelect = '';
        style.cursor = '';
      }
    };
    window.addEventListener('mouseup', handleUp);
    window.addEventListener('blur', handleUp);
    return () => {
      window.removeEventListener('mouseup', handleUp);
      window.removeEventListener('blur', handleUp);
      handleUp();
    };
  }, []);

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

  /**
   * Web pan-drag.
   *
   * Dragging a canvas used to trigger the browser's native text selection, which
   * highlighted every role title it crossed and made the chart feel broken. Now:
   *  - mousedown is only armed for the left button over non-interactive canvas space
   *  - the default selection/dragstart behaviour is cancelled
   *  - document selection is locked while dragging and restored on release
   *  - a 4px threshold keeps simple clicks from nudging the chart
   *  - a window-level mouseup ends the drag even outside the viewport
   */
  const setGlobalDragLock = (locked: boolean) => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const style = document.body.style as any;
    if (locked) {
      style.userSelect = 'none';
      style.webkitUserSelect = 'none';
      style.cursor = 'grabbing';
    } else {
      style.userSelect = '';
      style.webkitUserSelect = '';
      style.cursor = '';
    }
  };

  const endWebDrag = () => {
    if (!isMouseDownRef.current && !isMouseDraggingRef.current) return;
    isMouseDownRef.current = false;
    isMouseDraggingRef.current = false;
    setGlobalDragLock(false);
  };

  const isInteractiveTarget = (target: any) => {
    if (!target || typeof target.closest !== 'function') return false;
    return Boolean(
      target.closest(
        'button, a, input, textarea, select, label, [role="button"], [data-chain-interactive="true"]'
      )
    );
  };

  const webMouseHandlers =
    Platform.OS === 'web'
      ? {
          onMouseDown: (e: any) => {
            if (e.button !== 0) return;
            if (isInteractiveTarget(e.target)) return;
            // Stop the browser from starting a text selection / native drag.
            e.preventDefault();
            isMouseDownRef.current = true;
            isMouseDraggingRef.current = false;
            mouseStartRef.current = { x: e.clientX, y: e.clientY };
            panStartRef.current = { ...panRef.current };
            setGlobalDragLock(true);
          },
          onMouseMove: (e: any) => {
            if (!isMouseDownRef.current) return;
            e.preventDefault();
            const dx = e.clientX - mouseStartRef.current.x;
            const dy = e.clientY - mouseStartRef.current.y;
            if (!isMouseDraggingRef.current && Math.hypot(dx, dy) < WEB_PAN_THRESHOLD) {
              return;
            }
            isMouseDraggingRef.current = true;
            setPan({ x: panStartRef.current.x + dx, y: panStartRef.current.y + dy });
          },
          onMouseUp: () => {
            endWebDrag();
          },
          onMouseLeave: () => {
            endWebDrag();
          },
          onDragStart: (e: any) => {
            e.preventDefault();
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
                  <AnimatedButton
                    onPress={(e) => {
                      stopEventPropagation(e);
                      void handleToggleSubordinatesLayout(node);
                    }}
                    style={[
                      styles.nodeMiniBtn,
                      isVerticalStack
                        ? styles.nodeMiniLayoutActiveBtn
                        : styles.nodeMiniLayoutBtn,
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
                  </AnimatedButton>
                )}
                {isAdmin && (
                  <>
                    <AnimatedButton
                      onPress={(e) => {
                        stopEventPropagation(e);
                        openAddModal(node.id);
                      }}
                      style={[styles.nodeMiniBtn, styles.nodeMiniAddBtn]}
                    >
                      <Text style={styles.nodeMiniAddText}>+ Subordinate</Text>
                    </AnimatedButton>
                    <AnimatedButton
                      onPress={(e) => {
                        stopEventPropagation(e);
                        openEditModal(node);
                      }}
                      style={styles.nodeMiniBtn}
                    >
                      <Text style={styles.nodeMiniBtnText}>Assign / Edit</Text>
                    </AnimatedButton>
                    <AnimatedButton
                      onPress={(e) => {
                        stopEventPropagation(e);
                        handleRemoveNode(node.id);
                      }}
                      style={[styles.nodeMiniBtn, styles.nodeMiniDeleteBtn]}
                    >
                      <Text style={styles.nodeMiniDeleteText}>Remove</Text>
                    </AnimatedButton>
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
            <AnimatedButton
              onPress={() => setZoom((z) => clampZoom(Number((z - 0.15).toFixed(2))))}
              style={styles.zoomBtn}
            >
              <Text style={styles.zoomBtnText}>−</Text>
            </AnimatedButton>
            <Text style={styles.zoomPercent}>{Math.round(zoom * 100)}%</Text>
            <AnimatedButton
              onPress={() => setZoom((z) => clampZoom(Number((z + 0.15).toFixed(2))))}
              style={styles.zoomBtn}
            >
              <Text style={styles.zoomBtnText}>+</Text>
            </AnimatedButton>
            <AnimatedButton
              onPress={() => {
                setZoom(isMobileLayout ? 0.85 : 1);
                setPan({ x: 0, y: 0 });
              }}
              style={styles.resetZoomBtn}
            >
              <Text style={styles.resetZoomText}>Reset</Text>
            </AnimatedButton>
          </View>

          {isAdmin && (
            <AnimatedButton
              elevated
              shadowOffset={2}
              onPress={() => openAddModal(null)}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>+ Add Position</Text>
            </AnimatedButton>
          )}
        </View>
      </View>

      {saving && (
        <View style={styles.savingBanner}>
          <ActivityIndicator size="small" color={THEME.oliveDark} />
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
              <AnimatedButton
                elevated
                shadowOffset={3}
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
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>Use CAP Template</Text>
              </AnimatedButton>
              <AnimatedButton
                elevated
                shadowOffset={3}
                onPress={() => openAddModal(null)}
                style={styles.secondaryBtn}
              >
                <Text style={styles.secondaryBtnText}>+ Custom Position</Text>
              </AnimatedButton>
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
            <View style={styles.rootsRow}>
              {rootNodes.map((root) => renderTreeBranch(root, 0))}
            </View>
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
                  placeholderTextColor={THEME.textMuted}
                />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.presetScroll}
                >
                  {PRESET_BILLETS.map((preset) => {
                    const active = roleTitle === preset;
                    return (
                      <AnimatedButton
                        key={preset}
                        onPress={() => setRoleTitle(preset)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {preset}
                        </Text>
                      </AnimatedButton>
                    );
                  })}
                </ScrollView>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Reports To (Superior Position)</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <AnimatedButton
                    onPress={() => setParentId(null)}
                    style={[styles.chip, parentId === null && styles.chipActive]}
                  >
                    <Text
                      style={[styles.chipText, parentId === null && styles.chipTextActive]}
                    >
                      Top Level (None)
                    </Text>
                  </AnimatedButton>
                  {nodes
                    .filter((n) => n.id !== editingNodeId)
                    .map((n) => {
                      const active = parentId === n.id;
                      return (
                        <AnimatedButton
                          key={n.id}
                          onPress={() => setParentId(n.id)}
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {n.roleTitle}
                          </Text>
                        </AnimatedButton>
                      );
                    })}
                </ScrollView>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>
                  Assign Squadron Member ({safeMembers.length})
                </Text>
                <ScrollView style={styles.memberPickerList} nestedScrollEnabled>
                  <AnimatedButton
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
                  </AnimatedButton>
                  {safeMembers.map((member) => {
                    const active = memberUserId === member.user_id;
                    return (
                      <AnimatedButton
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
                      </AnimatedButton>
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
                    placeholderTextColor={THEME.textMuted}
                  />
                </View>
              )}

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
  container: { flex: 1, width: '100%' },
  headerCard: {
    backgroundColor: THEME.surface,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 14,
    marginBottom: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  headerTextCol: { flex: 1, minWidth: 200 },
  title: { fontSize: 18, fontWeight: '900', color: THEME.ink },
  subtitle: { fontSize: 12, fontWeight: '600', color: THEME.textSecondary, marginTop: 2 },
  headerControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  zoomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 7,
    padding: 3,
    gap: 4,
  },
  zoomBtn: {
    width: 30,
    height: 30,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBtnText: { fontSize: 16, fontWeight: '900', color: THEME.ink },
  zoomPercent: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ink,
    minWidth: 44,
    textAlign: 'center',
  },
  resetZoomBtn: {
    paddingHorizontal: 9,
    height: 30,
    borderRadius: 7,
    backgroundColor: THEME.ochreLight,
    borderWidth: 1.5,
    borderColor: THEME.ochre,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetZoomText: { fontSize: 11, fontWeight: '800', color: THEME.ochreDark },
  primaryBtn: {
    backgroundColor: THEME.olive,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 7,
  },
  primaryBtnText: { color: THEME.textOnDark, fontSize: 13, fontWeight: '800' },
  secondaryBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 2,
    borderColor: THEME.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 7,
  },
  secondaryBtnText: { color: THEME.oliveDark, fontSize: 13, fontWeight: '800' },
  savingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.oliveLight,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 7,
    marginBottom: 10,
  },
  savingText: { fontSize: 12, fontWeight: '800', color: THEME.oliveDark },
  emptyCard: {
    backgroundColor: THEME.surface,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: THEME.border,
    padding: 32,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: THEME.ink, marginBottom: 4 },
  emptySubtitle: {
    fontSize: 13,
    color: THEME.textSecondary,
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
    backgroundColor: THEME.bgSubtle,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: THEME.border,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    // Dragging must never start a text selection on web
    ...(Platform.OS === 'web'
      ? ({ userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' } as any)
      : null),
  },
  canvasStage: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 36,
    ...(Platform.OS === 'web'
      ? ({ userSelect: 'none', WebkitUserSelect: 'none' } as any)
      : null),
  },
  rootsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 32 },
  branchColumn: { alignItems: 'center' },
  nodeCard: {
    width: 236,
    backgroundColor: THEME.surface,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: THEME.border,
    overflow: 'hidden',
    shadowColor: THEME.shadow,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 2,
  },
  nodeCardCommand: { borderColor: THEME.ochre },
  nodeAccentBar: {
    height: 7,
    width: '100%',
    borderBottomWidth: 1.5,
    borderBottomColor: THEME.border,
  },
  accentCommand: { backgroundColor: THEME.ochre },
  accentStaff: { backgroundColor: THEME.olive },
  nodeBody: { padding: 12, alignItems: 'center' },
  nodeRoleTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: THEME.ochreDark,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    textAlign: 'center',
  },
  nodeHolderName: {
    fontSize: 15,
    fontWeight: '800',
    color: THEME.ink,
    marginTop: 4,
    textAlign: 'center',
  },
  nodeHolderVacant: { color: THEME.textMuted, fontWeight: '600', fontStyle: 'italic' },
  nodeActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: THEME.borderMuted,
    width: '100%',
  },
  nodeMiniBtn: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1.5,
    borderColor: THEME.border,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
  },
  nodeMiniAddBtn: { backgroundColor: THEME.oliveLight },
  nodeMiniAddText: { fontSize: 11, fontWeight: '800', color: THEME.oliveDark },
  nodeMiniLayoutBtn: {
    backgroundColor: THEME.surface,
    borderWidth: 1.5,
    borderColor: THEME.border,
  },
  nodeMiniLayoutText: { fontSize: 11, fontWeight: '800', color: THEME.ink },
  nodeMiniLayoutActiveBtn: {
    backgroundColor: THEME.ochreLight,
    borderWidth: 1.5,
    borderColor: THEME.ochre,
  },
  nodeMiniLayoutActiveText: { fontSize: 11, fontWeight: '900', color: THEME.ochreDark },
  nodeMiniBtnText: { fontSize: 11, fontWeight: '800', color: THEME.ink },
  nodeMiniDeleteBtn: { backgroundColor: THEME.terracottaLight, borderColor: THEME.terracotta },
  nodeMiniDeleteText: { fontSize: 11, fontWeight: '800', color: THEME.terracottaDark },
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
    backgroundColor: 'rgba(4, 10, 20, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '88%',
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
  modalTitle: { fontSize: 18, fontWeight: '900', color: THEME.ink, marginBottom: 14 },
  inputGroup: { marginBottom: 14 },
  inputLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.ochreDark,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  textInput: {
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 7,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '600',
    color: THEME.ink,
    backgroundColor: THEME.bgSubtle,
  },
  presetScroll: { marginTop: 8 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: THEME.border,
    backgroundColor: THEME.surfaceMuted,
    marginRight: 8,
  },
  chipActive: { backgroundColor: THEME.olive, borderColor: THEME.ochre },
  chipText: { fontSize: 12, fontWeight: '800', color: THEME.ink },
  chipTextActive: { color: THEME.textOnDark },
  memberPickerList: {
    maxHeight: 170,
    borderWidth: 2,
    borderColor: THEME.border,
    borderRadius: 7,
    backgroundColor: THEME.bgSubtle,
    overflow: 'hidden',
  },
  memberPickerRow: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.borderMuted,
  },
  memberPickerRowActive: { backgroundColor: THEME.oliveLight },
  memberPickerText: { fontSize: 13, fontWeight: '600', color: THEME.ink },
  memberPickerTextActive: { color: THEME.oliveDark, fontWeight: '900' },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
  cancelBtn: {
    backgroundColor: THEME.surfaceMuted,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: THEME.border,
  },
  cancelBtnText: { fontSize: 13, fontWeight: '800', color: THEME.ink },
});
