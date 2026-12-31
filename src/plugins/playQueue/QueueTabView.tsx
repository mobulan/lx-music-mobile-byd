import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  type CellRendererProps,
  Easing,
  FlatList,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  PanResponder,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import Text from '@/components/common/Text'
import { AppleIcon } from '@/components/common/AppleIcon'
import { toast } from '@/utils/tools'
import { useApplePalette } from '@/screens/PlayDetail/AppleMusic/AmbientBackdrop'
import { playQueueEngine } from './engine'
import { usePlayQueue } from './hooks'
import { toPlainMusicInfo } from './smartPlaylists'
import TrackThumb from './TrackThumb'
import type { QueueItem } from './types'

type SectionKind = 'played' | 'upnext' | 'upcoming'

interface ItemRow {
  kind: 'item'
  key: string
  item: QueueItem
  queueIndex: number
  section: SectionKind
  slotIndex: number
  sectionIndices: number[]
}

type FlatRow =
  | { kind: 'playedToggle', key: string, count: number }
  | { kind: 'section', key: string, title: string, subtitle?: string, icon?: 'trash' | 'reshuffle', onAction?: () => void }
  | ItemRow

interface ActiveDragState {
  uid: string
  section: SectionKind
  fromSlot: number
  hoverSlot: number
  sectionIndices: number[]
}

const DRAG_ACTIVATION_PX = 6

interface DraggableQueueRowProps {
  row: ItemRow
  rowHeight: number
  thumbSize: number
  thumbRadius: number
  compact: boolean
  currentIndex: number
  isExpanded: boolean
  isDraggingThis: boolean
  isAnyDragging: boolean
  siblingShiftPx: number
  dragTranslateY: Animated.Value
  onHandleGrant: (uid: string) => void
  onToggleExpand: (uid: string) => void
  onDragStart: (row: ItemRow) => void
  onDragMove: (dy: number) => void
  onDragEnd: (commit: boolean) => void
}

const QueueTrackRow = memo(({
  row,
  rowHeight,
  thumbSize,
  thumbRadius,
  compact,
  currentIndex,
  isExpanded,
  isDraggingThis,
  isAnyDragging,
  siblingShiftPx,
  dragTranslateY,
  onHandleGrant,
  onToggleExpand,
  onDragStart,
  onDragMove,
  onDragEnd,
}: DraggableQueueRowProps) => {
  const palette = useApplePalette()
  const info = toPlainMusicInfo(row.item.musicInfo)
  const isPlayed = row.section === 'played'
  const isUpcoming = row.section === 'upnext' || row.section === 'upcoming'

  const shiftAnim = useRef(new Animated.Value(0)).current
  const rowRef = useRef(row)
  rowRef.current = row
  const callbacksRef = useRef({ onHandleGrant, onToggleExpand, onDragStart, onDragMove, onDragEnd })
  callbacksRef.current = { onHandleGrant, onToggleExpand, onDragStart, onDragMove, onDragEnd }

  useEffect(() => {
    // Snap immediately when drag finishes so committed layout doesn't double-shift
    if (!isAnyDragging && siblingShiftPx === 0) {
      shiftAnim.stopAnimation()
      shiftAnim.setValue(0)
      return
    }
    Animated.timing(shiftAnim, {
      toValue: isDraggingThis ? 0 : siblingShiftPx,
      duration: 140,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }, [siblingShiftPx, isDraggingThis, isAnyDragging, shiftAnim])

  const dragActiveRef = useRef(false)

  // Always release drag lock if this row unmounts mid-gesture (e.g. song auto-advances)
  useEffect(() => {
    return () => {
      if (dragActiveRef.current) {
        dragActiveRef.current = false
        callbacksRef.current.onDragEnd(false)
      }
    }
  }, [])

  const handlePanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => {
        dragActiveRef.current = false
        callbacksRef.current.onHandleGrant(rowRef.current.item.uid)
      },
      onPanResponderMove: (_evt, gs) => {
        if (!dragActiveRef.current && Math.abs(gs.dy) > DRAG_ACTIVATION_PX) {
          dragActiveRef.current = true
          callbacksRef.current.onDragStart(rowRef.current)
        }
        if (dragActiveRef.current) {
          callbacksRef.current.onDragMove(gs.dy)
        }
      },
      onPanResponderRelease: (_evt, gs) => {
        if (dragActiveRef.current) {
          dragActiveRef.current = false
          callbacksRef.current.onDragEnd(true)
        } else if (Math.abs(gs.dy) <= DRAG_ACTIVATION_PX && Math.abs(gs.dx) <= 12) {
          callbacksRef.current.onToggleExpand(rowRef.current.item.uid)
        }
      },
      onPanResponderTerminate: () => {
        if (dragActiveRef.current) {
          dragActiveRef.current = false
          callbacksRef.current.onDragEnd(false)
        }
      },
    }),
  ).current

  const canPinNext = isUpcoming && row.queueIndex > currentIndex + 1
  const canMoveUp = isUpcoming && row.slotIndex > 0
  const canMoveDown = isUpcoming && row.slotIndex < row.sectionIndices.length - 1

  const translateY = isDraggingThis ? dragTranslateY : shiftAnim

  return (
    <Animated.View
      style={[
        styles.rowOuter,
        {
          backgroundColor: isDraggingThis
            ? palette.surfaceElevated
            : (isExpanded ? palette.surfaceCard : 'transparent'),
          borderRadius: isDraggingThis || isExpanded ? 11 : 0,
          marginHorizontal: compact ? 8 : 10,
          opacity: isPlayed ? 0.56 : 1,
          transform: [
            { translateY },
            { scale: isDraggingThis ? 1.02 : 1 },
          ],
        },
      ]}
    >
      <View style={[styles.rowMainWrap, { height: rowHeight }]}>
        <TouchableOpacity
          style={styles.rowTapArea}
          activeOpacity={0.62}
          onPress={() => {
            if (isExpanded) {
              onToggleExpand(row.item.uid)
              return
            }
            void playQueueEngine.jumpToIndex(row.queueIndex)
          }}
        >
          <TrackThumb
            picUrl={info.meta?.picUrl}
            filePath={info.source === 'local' ? info.meta?.filePath : undefined}
            musicInfo={info}
            listId={row.item.listId}
            name={info.name}
            size={thumbSize}
            radius={thumbRadius}
          />
          <View style={styles.infoBox}>
            <Text
              size={compact ? 11 : 12}
              color={palette.ink}
              style={styles.trackTitle}
              numberOfLines={1}
            >
              {info.name}
            </Text>
            <Text
              size={compact ? 9 : 10}
              color={palette.inkSub}
              style={styles.trackArtist}
              numberOfLines={1}
            >
              {info.singer || '未知歌手'}
            </Text>
          </View>
        </TouchableOpacity>

        {/* Dual-mode ≡ handle: tap expands inline icon drawer; drag reorders smoothly */}
        {isUpcoming
          ? (
            <View
              style={[styles.dragHandle, { height: rowHeight }]}
              {...handlePanResponder.panHandlers}
            >
              <AppleIcon
                name="drag"
                size={compact ? 18 : 19.5}
                color={isDraggingThis || isExpanded ? palette.ink : palette.inkMuted}
              />
            </View>
            )
          : null}
      </View>

      {/* Inline icon-only action drawer on ≡ tap */}
      {isUpcoming && isExpanded && !isDraggingThis
        ? (
          <View style={[styles.actionDrawer, { borderTopColor: palette.hairline }]}>
            {canPinNext
              ? (
                <TouchableOpacity
                  style={[styles.drawerIconBtn, { backgroundColor: palette.pillBg }]}
                  activeOpacity={0.6}
                  onPress={() => {
                    onToggleExpand(row.item.uid)
                    playQueueEngine.pinItemNext(row.queueIndex)
                    toast(`下一首：${info.name}`)
                  }}
                >
                  <AppleIcon name="pin-top" size={16} color={palette.ink} />
                </TouchableOpacity>
                )
              : null}
            {canMoveUp
              ? (
                <TouchableOpacity
                  style={[styles.drawerIconBtn, { backgroundColor: palette.pillBg }]}
                  activeOpacity={0.6}
                  onPress={() => {
                    const targetIdx = row.sectionIndices[row.slotIndex - 1]
                    playQueueEngine.moveItem(row.queueIndex, targetIdx)
                  }}
                >
                  <AppleIcon name="arrow-up" size={16} color={palette.ink} />
                </TouchableOpacity>
                )
              : null}
            {canMoveDown
              ? (
                <TouchableOpacity
                  style={[styles.drawerIconBtn, { backgroundColor: palette.pillBg }]}
                  activeOpacity={0.6}
                  onPress={() => {
                    const targetIdx = row.sectionIndices[row.slotIndex + 1]
                    playQueueEngine.moveItem(row.queueIndex, targetIdx)
                  }}
                >
                  <AppleIcon name="arrow-down" size={16} color={palette.ink} />
                </TouchableOpacity>
                )
              : null}
            <TouchableOpacity
              style={[styles.drawerIconBtn, { backgroundColor: palette.pillBg }]}
              activeOpacity={0.6}
              onPress={() => {
                onToggleExpand(row.item.uid)
                playQueueEngine.removeItem(row.queueIndex)
              }}
            >
              <AppleIcon name="trash" size={16} color={palette.accent} />
            </TouchableOpacity>
          </View>
          )
        : null}
    </Animated.View>
  )
})

export default memo(({ compact = false }: { compact?: boolean }) => {
  const palette = useApplePalette()
  const { queue, currentIndex } = usePlayQueue()

  const [showPlayed, setShowPlayed] = useState(false)
  const [expandedUid, setExpandedUid] = useState<string | null>(null)
  const [dragState, setDragState] = useState<ActiveDragState | null>(null)

  const dragTranslateY = useRef(new Animated.Value(0)).current
  const pullOffset = useRef(new Animated.Value(0)).current
  const dragSessionRef = useRef<ActiveDragState | null>(null)
  const draggingUidRef = useRef<string | null>(null)
  draggingUidRef.current = dragState?.uid ?? null
  const scrollOffsetRef = useRef(0)
  const pullStartYRef = useRef<number | null>(null)
  const pullStartXRef = useRef<number | null>(null)
  const lastPullDyRef = useRef(0)
  const pullTriggeredRef = useRef(false)
  const handleActiveRef = useRef(false)

  const rowHeight = compact ? 54 : 62
  const thumbSize = compact ? 40 : 46
  const thumbRadius = compact ? 6 : 8

  const abortDrag = useCallback(() => {
    if (!dragSessionRef.current) return
    dragSessionRef.current = null
    dragTranslateY.stopAnimation()
    dragTranslateY.setValue(0)
    setDragState(null)
  }, [dragTranslateY])

  // Abort any active drag immediately if queue or current track mutates externally
  useEffect(() => {
    abortDrag()
  }, [queue, currentIndex, abortDrag])

  const handleReshuffle = useCallback(() => {
    setExpandedUid(null)
    playQueueEngine.reshuffleUpcoming()
    toast('已重排待播')
  }, [])

  const handleClearUpNext = useCallback(() => {
    setExpandedUid(null)
    playQueueEngine.clearUpNextOnly()
  }, [])

  const handleClearPlayed = useCallback(() => {
    setShowPlayed(false)
    playQueueEngine.clearPlayedInQueue()
  }, [])

  const handleGrant = useCallback((uid: string) => {
    handleActiveRef.current = true
    pullStartYRef.current = null
    lastPullDyRef.current = 0
    // Collapse any OTHER expanded row immediately before dy movement begins
    setExpandedUid(prev => (prev && prev !== uid ? null : prev))
  }, [])

  const handleToggleExpand = useCallback((uid: string) => {
    setExpandedUid(prev => (prev === uid ? null : uid))
  }, [])

  const handleDragStart = useCallback((row: ItemRow) => {
    setExpandedUid(null)
    dragTranslateY.setValue(0)
    const session: ActiveDragState = {
      uid: row.item.uid,
      section: row.section,
      fromSlot: row.slotIndex,
      hoverSlot: row.slotIndex,
      sectionIndices: row.sectionIndices,
    }
    dragSessionRef.current = session
    setDragState(session)
  }, [dragTranslateY])

  const handleDragMove = useCallback((rawDy: number) => {
    const s = dragSessionRef.current
    if (!s) return
    const maxSlot = s.sectionIndices.length - 1
    const minDy = -s.fromSlot * rowHeight
    const maxDy = (maxSlot - s.fromSlot) * rowHeight
    const clampedDy = Math.max(minDy, Math.min(maxDy, rawDy))
    dragTranslateY.setValue(clampedDy)

    const deltaSlots = Math.round(clampedDy / rowHeight)
    const nextHover = Math.max(0, Math.min(maxSlot, s.fromSlot + deltaSlots))
    if (nextHover !== s.hoverSlot) {
      const updated: ActiveDragState = { ...s, hoverSlot: nextHover }
      dragSessionRef.current = updated
      setDragState(updated)
    }
  }, [rowHeight, dragTranslateY])

  const handleDragEnd = useCallback((commit: boolean) => {
    const s = dragSessionRef.current
    dragSessionRef.current = null
    dragTranslateY.setValue(0)
    setDragState(null)
    if (commit && s && s.hoverSlot !== s.fromSlot) {
      const fromIdx = s.sectionIndices[s.fromSlot]
      const toIdx = s.sectionIndices[s.hoverSlot]
      if (fromIdx !== undefined && toIdx !== undefined && fromIdx !== toIdx) {
        playQueueEngine.moveItem(fromIdx, toIdx)
      }
    }
  }, [dragTranslateY])

  useEffect(() => {
    return () => {
      dragSessionRef.current = null
      dragTranslateY.stopAnimation()
      pullOffset.stopAnimation()
    }
  }, [dragTranslateY, pullOffset])

  const playedCount = useMemo(() => (currentIndex > 0 ? Math.min(currentIndex, queue.length) : 0), [currentIndex, queue.length])

  const springPullReset = useCallback(() => {
    Animated.spring(pullOffset, {
      toValue: 0,
      tension: 240,
      friction: 22,
      useNativeDriver: true,
    }).start()
  }, [pullOffset])

  const revealPlayedHistory = useCallback(() => {
    if (showPlayed || playedCount <= 0) return
    pullTriggeredRef.current = true
    pullStartYRef.current = null
    lastPullDyRef.current = 0
    setShowPlayed(true)
    springPullReset()
  }, [showPlayed, playedCount, springPullReset])

  const handleListScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffsetRef.current = e.nativeEvent.contentOffset.y
  }, [])

  const handleListScrollBeginDrag = useCallback(() => {
    if (
      !showPlayed &&
      playedCount > 0 &&
      scrollOffsetRef.current <= 4 &&
      !dragSessionRef.current &&
      !handleActiveRef.current &&
      lastPullDyRef.current > 4
    ) {
      revealPlayedHistory()
    }
    lastPullDyRef.current = 0
  }, [showPlayed, playedCount, revealPlayedHistory])

  // Capture-phase touch observer (always returns false on start so taps & ≡ handles work normally)
  const handleStartShouldSetCapture = useCallback((e: GestureResponderEvent) => {
    handleActiveRef.current = false
    pullTriggeredRef.current = false
    lastPullDyRef.current = 0
    if (!showPlayed && playedCount > 0 && scrollOffsetRef.current <= 4 && !dragSessionRef.current) {
      pullStartYRef.current = e.nativeEvent.pageY
      pullStartXRef.current = e.nativeEvent.pageX
    } else {
      pullStartYRef.current = null
      pullStartXRef.current = null
    }
    return false
  }, [showPlayed, playedCount])

  // Intercept dead downward pull at y=0 BEFORE Android FlatList steals & cancels it at touchSlop (~8dp)
  const handleMoveShouldSetCapture = useCallback((e: GestureResponderEvent) => {
    if (
      handleActiveRef.current ||
      dragSessionRef.current !== null ||
      showPlayed ||
      playedCount <= 0 ||
      scrollOffsetRef.current > 4 ||
      pullStartYRef.current === null ||
      pullStartXRef.current === null
    ) {
      return false
    }
    const dy = e.nativeEvent.pageY - pullStartYRef.current
    const dx = Math.abs(e.nativeEvent.pageX - pullStartXRef.current)
    lastPullDyRef.current = dy
    return dy > 12 && dy > dx * 1.25
  }, [showPlayed, playedCount])

  const handlePullMove = useCallback((e: GestureResponderEvent) => {
    if (pullStartYRef.current === null || pullTriggeredRef.current) return
    const dy = Math.max(0, e.nativeEvent.pageY - pullStartYRef.current)
    lastPullDyRef.current = dy
    pullOffset.setValue(Math.min(44, dy * 0.48))
    if (dy >= 34) {
      revealPlayedHistory()
    }
  }, [pullOffset, revealPlayedHistory])

  const handlePullRelease = useCallback(() => {
    if (!pullTriggeredRef.current && lastPullDyRef.current >= 18) {
      revealPlayedHistory()
    } else {
      springPullReset()
    }
    pullStartYRef.current = null
    pullStartXRef.current = null
  }, [revealPlayedHistory, springPullReset])

  const rows = useMemo<FlatRow[]>(() => {
    const out: FlatRow[] = []
    if (!queue.length) return out

    const playedItems: Array<{ item: QueueItem, idx: number }> = []
    const upNextItems: Array<{ item: QueueItem, idx: number }> = []
    const regularUpcoming: Array<{ item: QueueItem, idx: number }> = []

    for (let i = 0; i < queue.length; i++) {
      if (i < currentIndex) {
        playedItems.push({ item: queue[i], idx: i })
      } else if (i > currentIndex) {
        if (queue[i].isUpNext) upNextItems.push({ item: queue[i], idx: i })
        else regularUpcoming.push({ item: queue[i], idx: i })
      }
    }

    if (playedItems.length > 0) {
      out.push({ kind: 'playedToggle', key: 'played_toggle', count: playedItems.length })
      if (showPlayed) {
        out.push({
          kind: 'section',
          key: 'sec_played',
          title: '已播',
          icon: 'trash',
          onAction: handleClearPlayed,
        })
        const revPlayed = [...playedItems].reverse()
        const playedIndices = revPlayed.map(p => p.idx)
        for (let s = 0; s < revPlayed.length; s++) {
          const p = revPlayed[s]
          out.push({
            kind: 'item',
            key: `p_${p.item.uid}`,
            item: p.item,
            queueIndex: p.idx,
            section: 'played',
            slotIndex: s,
            sectionIndices: playedIndices,
          })
        }
      }
    }

    if (upNextItems.length > 0) {
      out.push({
        kind: 'section',
        key: 'sec_upnext',
        title: '下一首播放',
        icon: 'trash',
        onAction: handleClearUpNext,
      })
      const upNextIndices = upNextItems.map(u => u.idx)
      for (let s = 0; s < upNextItems.length; s++) {
        const u = upNextItems[s]
        out.push({
          kind: 'item',
          key: `u_${u.item.uid}`,
          item: u.item,
          queueIndex: u.idx,
          section: 'upnext',
          slotIndex: s,
          sectionIndices: upNextIndices,
        })
      }
    }

    if (regularUpcoming.length > 0) {
      out.push({
        kind: 'section',
        key: 'sec_upcoming',
        title: '继续播放',
        subtitle: '待播',
        icon: 'reshuffle',
        onAction: handleReshuffle,
      })
      const regularIndices = regularUpcoming.map(r => r.idx)
      for (let s = 0; s < regularUpcoming.length; s++) {
        const r = regularUpcoming[s]
        out.push({
          kind: 'item',
          key: `r_${r.item.uid}`,
          item: r.item,
          queueIndex: r.idx,
          section: 'upcoming',
          slotIndex: s,
          sectionIndices: regularIndices,
        })
      }
    }

    return out
  }, [queue, currentIndex, showPlayed, handleClearPlayed, handleClearUpNext, handleReshuffle])

  // Elevate FlatList's CellRenderer itself so dragged row always paints above lower siblings
  const renderCell = useCallback(({ item, style, children, ...props }: CellRendererProps<FlatRow>) => {
    const isDraggedCell = item.kind === 'item' && item.item.uid === draggingUidRef.current
    return (
      <View
        {...props}
        style={[
          style,
          isDraggedCell ? styles.elevatedCell : undefined,
        ]}
      >
        {children}
      </View>
    )
  }, [])

  const renderRow = useCallback(({ item: row }: { item: FlatRow }) => {
    if (row.kind === 'playedToggle') {
      return (
        <TouchableOpacity
          style={styles.playedChevronBtn}
          hitSlop={{ top: 6, bottom: 6, left: 24, right: 24 }}
          activeOpacity={0.6}
          onPress={() => { setShowPlayed(v => !v) }}
        >
          <View style={[styles.playedChevronPill, { backgroundColor: palette.pillSubtleBg }]}>
            <AppleIcon
              name={showPlayed ? 'chevron-up' : 'chevron-down'}
              size={15}
              color={palette.inkSub}
            />
          </View>
        </TouchableOpacity>
      )
    }

    if (row.kind === 'section') {
      return (
        <View style={[styles.sectionHeader, { paddingHorizontal: compact ? 16 : 22 }]}>
          <View style={styles.sectionTitleWrap}>
            <Text size={compact ? 12 : 13} color={palette.ink} style={styles.sectionTitle} numberOfLines={1}>
              {row.title}
            </Text>
            {row.subtitle
              ? (
                <Text size={9.5} color={palette.inkMuted} style={styles.sectionSub} numberOfLines={1}>
                  {row.subtitle}
                </Text>
                )
              : null}
          </View>
          {row.icon && row.onAction
            ? (
              <TouchableOpacity
                style={styles.sectionIconBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                activeOpacity={0.6}
                onPress={row.onAction}
              >
                <AppleIcon name={row.icon} size={18} color={palette.inkSub} />
              </TouchableOpacity>
              )
            : null}
        </View>
      )
    }

    const isDraggingThis = dragState?.uid === row.item.uid
    let siblingShiftPx = 0
    if (dragState && !isDraggingThis && dragState.section === row.section) {
      const from = dragState.fromSlot
      const hover = dragState.hoverSlot
      const slot = row.slotIndex
      if (from < hover && slot > from && slot <= hover) {
        siblingShiftPx = -rowHeight
      } else if (from > hover && slot >= hover && slot < from) {
        siblingShiftPx = rowHeight
      }
    }

    return (
      <QueueTrackRow
        row={row}
        rowHeight={rowHeight}
        thumbSize={thumbSize}
        thumbRadius={thumbRadius}
        compact={compact}
        currentIndex={currentIndex}
        isExpanded={expandedUid === row.item.uid}
        isDraggingThis={isDraggingThis}
        isAnyDragging={dragState !== null}
        siblingShiftPx={siblingShiftPx}
        dragTranslateY={dragTranslateY}
        onHandleGrant={handleGrant}
        onToggleExpand={handleToggleExpand}
        onDragStart={handleDragStart}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
      />
    )
  }, [
    showPlayed,
    palette.ink,
    palette.inkSub,
    palette.inkMuted,
    palette.pillSubtleBg,
    compact,
    dragState,
    rowHeight,
    thumbSize,
    thumbRadius,
    currentIndex,
    expandedUid,
    dragTranslateY,
    handleGrant,
    handleToggleExpand,
    handleDragStart,
    handleDragMove,
    handleDragEnd,
  ])

  if (rows.length === 0) {
    return (
      <View style={styles.emptyBox}>
        <Text size={11.5} color={palette.inkMuted}>暂无待播曲目</Text>
      </View>
    )
  }

  return (
    <Animated.View
      style={[styles.listWrap, { transform: [{ translateY: pullOffset }] }]}
      onStartShouldSetResponderCapture={handleStartShouldSetCapture}
      onMoveShouldSetResponderCapture={handleMoveShouldSetCapture}
      onResponderMove={handlePullMove}
      onResponderRelease={handlePullRelease}
      onResponderTerminate={handlePullRelease}
      onResponderTerminationRequest={() => false}
    >
      <FlatList
        data={rows}
        extraData={dragState?.uid}
        keyExtractor={item => item.key}
        renderItem={renderRow}
        CellRendererComponent={renderCell}
        scrollEnabled={dragState === null}
        onScroll={handleListScroll}
        onScrollBeginDrag={handleListScrollBeginDrag}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        fadingEdgeLength={56}
        contentContainerStyle={styles.listContent}
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        windowSize={7}
        removeClippedSubviews={false}
      />
    </Animated.View>
  )
})

const styles = StyleSheet.create({
  listWrap: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 16,
  },
  elevatedCell: {
    zIndex: 30,
    elevation: 10,
  },
  playedChevronBtn: {
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playedChevronPill: {
    width: 44,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    paddingBottom: 6,
  },
  sectionTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  sectionTitle: {
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  sectionSub: {
    marginTop: 2,
    fontWeight: '500',
  },
  sectionIconBtn: {
    width: 34,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowOuter: {
    overflow: 'visible',
  },
  rowMainWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 10,
    paddingRight: 4,
  },
  rowTapArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    height: '100%',
  },
  infoBox: {
    flex: 1,
    minWidth: 0,
    marginLeft: 12,
    paddingRight: 6,
    justifyContent: 'center',
  },
  trackTitle: {
    fontWeight: '600',
    letterSpacing: -0.15,
  },
  trackArtist: {
    marginTop: 2,
  },
  dragHandle: {
    width: 42,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionDrawer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  drawerIconBtn: {
    width: 38,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
})
