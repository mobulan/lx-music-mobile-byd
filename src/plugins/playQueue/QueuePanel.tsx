import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Animated, Easing, type LayoutChangeEvent, Pressable, StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { AppleIcon } from '@/components/common/AppleIcon'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { MUSIC_TOGGLE_MODE } from '@/config/constant'
import { useApplePalette } from '@/screens/PlayDetail/AppleMusic/AmbientBackdrop'
import { emitModeHud, getPlayModeMeta } from '@/screens/PlayDetail/AppleMusic/trackTransition'
import QueueTabView from './QueueTabView'
import HistoryTabView from './HistoryTabView'
import AllSongsTabView, { type AllSongsTabViewRef } from './AllSongsTabView'
import SmartListsTabView, { type SmartListsTabViewRef } from './SmartListsTabView'
import type { QueuePanelTab } from './types'

type PanelView = 'queue' | 'history' | 'library'
type LibrarySubTab = 'all' | 'smart'

export interface QueuePanelProps {
  initialTab?: QueuePanelTab
  compact?: boolean
  embedded?: boolean
  onClose?: () => void
}

const CapsulePill = memo(({
  icon,
  active,
  compact,
  activeBg,
  inactiveBg,
  activeColor,
  inactiveColor,
  onPress,
}: {
  icon: 'shuffle' | 'repeat' | 'repeat-one' | 'history' | 'sparkles'
  active: boolean
  compact: boolean
  activeBg: string
  inactiveBg: string
  activeColor: string
  inactiveColor: string
  onPress: () => void
}) => {
  const scale = useRef(new Animated.Value(1)).current

  const handleIn = useCallback(() => {
    Animated.timing(scale, { toValue: 0.92, duration: 80, useNativeDriver: true }).start()
  }, [scale])

  const handleOut = useCallback(() => {
    Animated.spring(scale, { toValue: 1, tension: 260, friction: 18, useNativeDriver: true }).start()
  }, [scale])

  return (
    <Pressable
      style={styles.capsuleFlex}
      onPressIn={handleIn}
      onPressOut={handleOut}
      onPress={onPress}
    >
      <Animated.View
        style={[
          styles.capsulePill,
          {
            height: compact ? 32 : 36,
            borderRadius: compact ? 16 : 18,
            backgroundColor: active ? activeBg : inactiveBg,
            transform: [{ scale }],
          },
        ]}
      >
        <AppleIcon
          name={icon}
          size={compact ? 18 : 20}
          color={active ? activeColor : inactiveColor}
        />
      </Animated.View>
    </Pressable>
  )
})

export default memo(({
  initialTab = 'queue',
  compact = false,
  embedded = false,
  onClose,
}: QueuePanelProps) => {
  const palette = useApplePalette()
  const togglePlayMethod = useSettingValue('player.togglePlayMethod')

  const [panelView, setPanelView] = useState<PanelView>(() => {
    if (initialTab === 'history') return 'history'
    if (initialTab === 'all' || initialTab === 'smart') return 'library'
    return 'queue'
  })
  const [libTab, setLibTab] = useState<LibrarySubTab>(() => (initialTab === 'smart' ? 'smart' : 'all'))
  const [segWidth, setSegWidth] = useState(0)

  const allSongsRef = useRef<AllSongsTabViewRef>(null)
  const smartListsRef = useRef<SmartListsTabViewRef>(null)

  const viewOpacity = useRef(new Animated.Value(1)).current
  const viewSlideY = useRef(new Animated.Value(0)).current
  const segThumbX = useRef(new Animated.Value(0)).current
  const libOpacity = useRef(new Animated.Value(1)).current

  const isShuffleOn = togglePlayMethod === MUSIC_TOGGLE_MODE.random
  const isRepeatSingle = togglePlayMethod === MUSIC_TOGGLE_MODE.singleLoop
  const isRepeatActive = togglePlayMethod === MUSIC_TOGGLE_MODE.listLoop || isRepeatSingle

  const isFirstMountRef = useRef(true)

  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false
      return
    }
    viewOpacity.stopAnimation()
    viewSlideY.stopAnimation()
    viewOpacity.setValue(0.35)
    viewSlideY.setValue(7)
    Animated.parallel([
      Animated.timing(viewOpacity, {
        toValue: 1,
        duration: 185,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(viewSlideY, {
        toValue: 0,
        duration: 195,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start()
  }, [panelView, viewOpacity, viewSlideY])

  const switchPanelView = useCallback((target: PanelView) => {
    setPanelView(prev => (prev === target && target !== 'queue' ? 'queue' : target))
  }, [])

  const handleToggleShuffle = useCallback(() => {
    const nextMode = isShuffleOn
      ? MUSIC_TOGGLE_MODE.listLoop
      : MUSIC_TOGGLE_MODE.random
    updateSetting({ 'player.togglePlayMethod': nextMode })
    const meta = getPlayModeMeta(nextMode)
    emitModeHud(meta.icon, meta.label)
  }, [isShuffleOn])

  const handleCycleRepeat = useCallback(() => {
    let nextMode: LX.AppSetting['player.togglePlayMethod']
    if (togglePlayMethod === MUSIC_TOGGLE_MODE.listLoop) {
      nextMode = MUSIC_TOGGLE_MODE.singleLoop
    } else if (togglePlayMethod === MUSIC_TOGGLE_MODE.singleLoop) {
      nextMode = MUSIC_TOGGLE_MODE.list
    } else {
      nextMode = MUSIC_TOGGLE_MODE.listLoop
    }
    updateSetting({ 'player.togglePlayMethod': nextMode })
    const meta = getPlayModeMeta(nextMode)
    emitModeHud(meta.icon, meta.label)
  }, [togglePlayMethod])

  const handleSegLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width
    if (w > 20) setSegWidth(prev => (Math.abs(prev - w) > 1 ? w : prev))
  }, [])

  const halfSegW = segWidth > 4 ? (segWidth - 4) / 2 : 0

  useEffect(() => {
    if (halfSegW <= 0) return
    Animated.spring(segThumbX, {
      toValue: libTab === 'smart' ? halfSegW : 0,
      tension: 250,
      friction: 24,
      useNativeDriver: true,
    }).start()
  }, [libTab, halfSegW, segThumbX])

  const handleSelectLibTab = useCallback((next: LibrarySubTab) => {
    if (next === libTab) return
    setLibTab(next)
    libOpacity.setValue(0.35)
    Animated.timing(libOpacity, {
      toValue: 1,
      duration: 165,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }, [libTab, libOpacity])

  const handleLibAction = useCallback(() => {
    if (libTab === 'all') {
      allSongsRef.current?.playRandomAll()
    } else {
      smartListsRef.current?.openCreateForm()
    }
  }, [libTab])

  const containerBg = embedded
    ? 'transparent'
    : (palette.isDark ? '#14171F' : '#F4F6FA')

  return (
    <View style={[styles.container, { backgroundColor: containerBg }]}>
      {/* Top 4 Sleek Flat Apple Music Mode Capsules (positioned cleanly below BYD top grabber) */}
      <View
        style={[
          styles.capsuleRow,
          {
            paddingHorizontal: compact ? 16 : 22,
            paddingTop: embedded ? (compact ? 6 : 8) : 12,
            paddingBottom: compact ? 8 : 10,
          },
        ]}
      >
        <CapsulePill
          icon="shuffle"
          active={isShuffleOn}
          compact={compact}
          activeBg={palette.pillActiveBg}
          inactiveBg={palette.pillBg}
          activeColor={palette.pillActiveInk}
          inactiveColor={palette.ink}
          onPress={handleToggleShuffle}
        />
        <CapsulePill
          icon={isRepeatSingle ? 'repeat-one' : 'repeat'}
          active={isRepeatActive}
          compact={compact}
          activeBg={palette.pillActiveBg}
          inactiveBg={palette.pillBg}
          activeColor={palette.pillActiveInk}
          inactiveColor={palette.ink}
          onPress={handleCycleRepeat}
        />
        <CapsulePill
          icon="history"
          active={panelView === 'history'}
          compact={compact}
          activeBg={palette.pillActiveBg}
          inactiveBg={palette.pillBg}
          activeColor={palette.pillActiveInk}
          inactiveColor={palette.ink}
          onPress={() => { switchPanelView('history') }}
        />
        <CapsulePill
          icon="sparkles"
          active={panelView === 'library'}
          compact={compact}
          activeBg={palette.pillActiveBg}
          inactiveBg={palette.pillBg}
          activeColor={palette.pillActiveInk}
          inactiveColor={palette.ink}
          onPress={() => { switchPanelView('library') }}
        />

        {onClose
          ? (
            <TouchableOpacity
              style={[styles.closeBtn, { backgroundColor: palette.pillBg }]}
              onPress={onClose}
              activeOpacity={0.65}
            >
              <AppleIcon name="close" size={14} color={palette.inkSub} />
            </TouchableOpacity>
            )
          : null}
      </View>

      {/* Main Content Area with Smooth Crossfade/Slide */}
      <Animated.View
        style={[
          styles.body,
          {
            opacity: viewOpacity,
            transform: [{ translateY: viewSlideY }],
          },
        ]}
      >
        {panelView === 'queue'
          ? <QueueTabView compact={compact} />
          : null}

        {panelView === 'history'
          ? <HistoryTabView compact={compact} />
          : null}

        {panelView === 'library'
          ? (
            <View style={styles.libraryWrap}>
              {/* iOS Sliding-Thumb Segmented Control + Circular Icon Action */}
              <View style={[styles.libHeader, { paddingHorizontal: compact ? 16 : 20 }]}>
                <View
                  style={[styles.segTrack, { backgroundColor: palette.pillBg }]}
                  onLayout={handleSegLayout}
                >
                  {halfSegW > 0
                    ? (
                      <Animated.View
                        pointerEvents="none"
                        style={[
                          styles.segThumb,
                          {
                            width: halfSegW,
                            backgroundColor: palette.pillActiveBg,
                            transform: [{ translateX: segThumbX }],
                          },
                        ]}
                      />
                      )
                    : null}
                  <TouchableOpacity
                    style={styles.segBtn}
                    activeOpacity={0.75}
                    onPress={() => { handleSelectLibTab('all') }}
                  >
                    <Text
                      size={compact ? 10 : 10.5}
                      color={libTab === 'all' ? palette.pillActiveInk : palette.inkSub}
                      style={styles.segText}
                      numberOfLines={1}
                    >
                      全部歌曲
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.segBtn}
                    activeOpacity={0.75}
                    onPress={() => { handleSelectLibTab('smart') }}
                  >
                    <Text
                      size={compact ? 10 : 10.5}
                      color={libTab === 'smart' ? palette.pillActiveInk : palette.inkSub}
                      style={styles.segText}
                      numberOfLines={1}
                    >
                      智能列表
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={[styles.libCircleBtn, { backgroundColor: palette.pillBg }]}
                  activeOpacity={0.65}
                  onPress={handleLibAction}
                >
                  <AppleIcon
                    name={libTab === 'all' ? 'shuffle' : 'plus'}
                    size={17}
                    color={palette.ink}
                  />
                </TouchableOpacity>
              </View>

              <Animated.View style={[styles.body, { opacity: libOpacity }]}>
                {libTab === 'all'
                  ? <AllSongsTabView ref={allSongsRef} active compact={compact} />
                  : <SmartListsTabView ref={smartListsRef} active compact={compact} />}
              </Animated.View>
            </View>
            )
          : null}
      </Animated.View>
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: 'hidden',
  },
  capsuleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  capsuleFlex: {
    flex: 1,
  },
  capsulePill: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 2,
  },
  body: {
    flex: 1,
    minHeight: 0,
  },
  libraryWrap: {
    flex: 1,
    minHeight: 0,
  },
  libHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingTop: 2,
    paddingBottom: 8,
  },
  segTrack: {
    flex: 1,
    height: 34,
    borderRadius: 17,
    padding: 2,
    flexDirection: 'row',
    position: 'relative',
  },
  segThumb: {
    position: 'absolute',
    left: 2,
    top: 2,
    bottom: 2,
    borderRadius: 15,
  },
  segBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  segText: {
    fontWeight: '600',
  },
  libCircleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
})
