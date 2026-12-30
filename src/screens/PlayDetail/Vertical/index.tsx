import { memo, useCallback, useEffect, useRef, useState } from 'react'
import {
  Animated,
  AppState,
  Easing,
  type LayoutChangeEvent,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import { pop } from '@/navigation'
import { AppleIcon } from '@/components/common/AppleIcon'
import { FeatherGradient } from '@/components/common/FeatherGradient'
import { QueuePanel } from '@/plugins/playQueue'
import { useStatusbarHeight } from '@/store/common/hook'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import { useApplePalette } from '../AppleMusic/AmbientBackdrop'
import AppleLyricView from '../AppleMusic/AppleLyricView'
import {
  AppleArtworkCard,
  AppleBottomToolbar,
  AppleProgressSection,
  AppleTrackMetaRow,
  AppleTransportRow,
  type MoreMenuAnchor,
} from '../AppleMusic/AppleControls'

type VerticalViewMode = 'cover' | 'lyrics' | 'queue'

const HORIZONTAL_INSET = 22
const LYRIC_DOCK_IDLE_MS = 4000

export default memo(({
  componentId: _componentId,
  onOpenMore,
  moreMenuOpen = false,
}: {
  componentId: string
  onOpenMore: (anchor?: MoreMenuAnchor) => void
  moreMenuOpen?: boolean
}) => {
  const palette = useApplePalette()
  const statusBarHeight = useStatusbarHeight()

  const [viewMode, setViewMode] = useState<VerticalViewMode>('cover')
  const [artBoxSize, setArtBoxSize] = useState({ width: 0, height: 0 })
  const [dockHeight, setDockHeight] = useState(140)
  const [dockHidden, setDockHidden] = useState(false)

  const isLyricsRef = useRef(false)
  const hasLyricsRef = useRef(true)
  const dockHiddenRef = useRef(false)
  const dockHeightRef = useRef(140)
  const isScrubbingRef = useRef(false)
  const moreMenuOpenRef = useRef(moreMenuOpen)
  moreMenuOpenRef.current = moreMenuOpen
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const dockTranslateY = useRef(new Animated.Value(0)).current
  const dockOpacity = useRef(new Animated.Value(1)).current
  const modeFade = useRef(new Animated.Value(1)).current

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current)
      idleTimerRef.current = null
    }
  }, [])

  const hideDock = useCallback(() => {
    if (!isLyricsRef.current || !hasLyricsRef.current || dockHiddenRef.current || isScrubbingRef.current || moreMenuOpenRef.current) return
    dockHiddenRef.current = true
    setDockHidden(true)
    Animated.parallel([
      Animated.timing(dockTranslateY, {
        toValue: dockHeightRef.current + 74,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(dockOpacity, {
        toValue: 0,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start()
  }, [dockTranslateY, dockOpacity])

  const scheduleDockHide = useCallback(() => {
    clearIdleTimer()
    if (!isLyricsRef.current || !hasLyricsRef.current || isScrubbingRef.current || moreMenuOpenRef.current) return
    idleTimerRef.current = setTimeout(() => {
      idleTimerRef.current = null
      hideDock()
    }, LYRIC_DOCK_IDLE_MS)
  }, [clearIdleTimer, hideDock])

  const showDock = useCallback((reschedule = true) => {
    clearIdleTimer()
    if (dockHiddenRef.current) {
      dockHiddenRef.current = false
      setDockHidden(false)
      Animated.parallel([
        Animated.spring(dockTranslateY, {
          toValue: 0,
          tension: 155,
          friction: 19,
          useNativeDriver: true,
        }),
        Animated.timing(dockOpacity, {
          toValue: 1,
          duration: 200,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start()
    }
    if (reschedule && isLyricsRef.current && !isScrubbingRef.current && !moreMenuOpenRef.current) {
      scheduleDockHide()
    }
  }, [clearIdleTimer, dockTranslateY, dockOpacity, scheduleDockHide])

  const handleDockInteract = useCallback(() => {
    if (isLyricsRef.current) {
      showDock(true)
    }
  }, [showDock])

  const handleScrubChange = useCallback((scrubbing: boolean) => {
    isScrubbingRef.current = scrubbing
    if (!isLyricsRef.current) return
    if (scrubbing) {
      clearIdleTimer()
    } else {
      scheduleDockHide()
    }
  }, [clearIdleTimer, scheduleDockHide])

  useEffect(() => {
    if (!isLyricsRef.current) return
    if (moreMenuOpen) {
      clearIdleTimer()
    } else {
      scheduleDockHide()
    }
  }, [moreMenuOpen, clearIdleTimer, scheduleDockHide])

  const handleHasLyricsChange = useCallback((hasLyrics: boolean) => {
    hasLyricsRef.current = hasLyrics
    if (!isLyricsRef.current) return
    if (!hasLyrics) {
      showDock(false)
    } else if (!dockHiddenRef.current) {
      scheduleDockHide()
    }
  }, [showDock, scheduleDockHide])

  const handleRevealDock = useCallback(() => {
    if (!isLyricsRef.current) return
    showDock(true)
  }, [showDock])

  const handleDismissDock = useCallback(() => {
    if (!isLyricsRef.current || !hasLyricsRef.current) return
    clearIdleTimer()
    hideDock()
  }, [clearIdleTimer, hideDock])

  useEffect(() => {
    const enteringLyrics = viewMode === 'lyrics'
    isLyricsRef.current = enteringLyrics
    if (enteringLyrics) {
      screenkeepAwake()
      showDock(true)
    } else {
      screenUnkeepAwake()
      showDock(false)
    }
    modeFade.setValue(0.86)
    Animated.timing(modeFade, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }, [viewMode, showDock, modeFade])

  useEffect(() => {
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (isLyricsRef.current && !commonState.componentIds.comment) screenkeepAwake()
      } else if (state === 'background') {
        screenUnkeepAwake()
      }
    })

    const handleComponentIdsChange = (ids: CommonState['componentIds']) => {
      if (ids.comment) screenUnkeepAwake()
      else if (AppState.currentState === 'active' && isLyricsRef.current) screenkeepAwake()
    }

    global.state_event.on('componentIdsUpdated', handleComponentIdsChange)
    return () => {
      clearIdleTimer()
      global.state_event.off('componentIdsUpdated', handleComponentIdsChange)
      appStateSub.remove()
      screenUnkeepAwake()
    }
  }, [clearIdleTimer])

  const handleBack = useCallback(() => {
    if (commonState.componentIds.playDetail) {
      void pop(commonState.componentIds.playDetail)
    }
  }, [])

  const handleToggleLyrics = useCallback(() => {
    setViewMode(m => (m === 'lyrics' ? 'cover' : 'lyrics'))
  }, [])

  const handleToggleQueue = useCallback(() => {
    setViewMode(m => (m === 'queue' ? 'cover' : 'queue'))
  }, [])

  const handleReturnCover = useCallback(() => {
    setViewMode('cover')
  }, [])

  const handleArtBoxLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    if (width > 20 && height > 20) {
      setArtBoxSize(prev => (
        Math.abs(prev.width - width) > 2 || Math.abs(prev.height - height) > 2
          ? { width, height }
          : prev
      ))
    }
  }, [])

  const handleDockLayout = useCallback((e: LayoutChangeEvent) => {
    const h = Math.ceil(e.nativeEvent.layout.height)
    if (h > 60 && Math.abs(h - dockHeightRef.current) > 2) {
      dockHeightRef.current = h
      setDockHeight(h)
    }
  }, [])

  const topInset = Math.max(statusBarHeight, 34)
  const coverSize = artBoxSize.width > 0 && artBoxSize.height > 0
    ? Math.min(340, Math.floor(Math.min(artBoxSize.width - HORIZONTAL_INSET * 2, artBoxSize.height - 16)))
    : 0

  const featherTintColor = palette.isDark ? '#0B0E14' : '#ECEFF4'
  const featherMaxAlpha = palette.isDark ? 0.88 : 0.94

  return (
    <View style={{ ...styles.root, paddingTop: topInset }}>
      {/* Clean top bar clearly below BYD split-screen grabber */}
      <View style={styles.topBar} nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_header}>
        <TouchableOpacity
          style={styles.backBtn}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 16 }}
          activeOpacity={0.55}
          onPress={handleBack}
        >
          <AppleIcon name="back" size={24} color={palette.inkSub} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.grabberHitArea} activeOpacity={1} onPress={handleBack} />
        <View style={styles.topBarSpacer} />
      </View>

      {/* Main dynamic region: Cover | Persistent Mini Header + (Lyrics | Queue) */}
      <View
        style={[
          styles.mainRegion,
          viewMode !== 'lyrics' ? { paddingBottom: dockHeight } : undefined,
        ]}
      >
        {viewMode === 'cover'
          ? (
            <Animated.View style={[styles.coverView, { opacity: modeFade }]}>
              <View style={styles.artContainer} onLayout={handleArtBoxLayout}>
                {coverSize >= 48
                  ? (
                    <AppleArtworkCard
                      size={coverSize}
                      nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_pic}
                      onPress={handleToggleLyrics}
                    />
                    )
                  : null}
              </View>
              <AppleTrackMetaRow
                variant="large"
                compact
                horizontalInset={HORIZONTAL_INSET}
                onPressMore={() => { onOpenMore('bottom') }}
              />
            </Animated.View>
            )
          : (
            <View style={styles.subView}>
              {/* Single persistent mini header across Lyrics <-> Queue: zero unmount/flash */}
              <AppleTrackMetaRow
                variant="mini"
                horizontalInset={18}
                onPressThumb={handleReturnCover}
                onPressMore={() => { onOpenMore('top') }}
                onUserInteract={handleDockInteract}
              />
              <Animated.View style={[styles.subBody, { opacity: modeFade }]}>
                {viewMode === 'lyrics'
                  ? (
                    <AppleLyricView
                      compact
                      bottomInset={dockHeight}
                      onRevealDock={handleRevealDock}
                      onDismissDock={handleDismissDock}
                      onHasLyricsChange={handleHasLyricsChange}
                    />
                    )
                  : <QueuePanel initialTab="queue" compact embedded />}
              </Animated.View>
            </View>
            )}
      </View>

      {/* Rigid single-unit GPU overlay bottom dock with seamless feathered gradient in Lyrics mode */}
      <Animated.View
        pointerEvents={viewMode === 'lyrics' && dockHidden ? 'none' : 'box-none'}
        style={[
          styles.bottomDock,
          viewMode === 'lyrics' ? styles.bottomDockLyricsPad : undefined,
          {
            opacity: dockOpacity,
            transform: [{ translateY: dockTranslateY }],
          },
        ]}
        nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_player}
      >
        {viewMode === 'lyrics'
          ? (
            <FeatherGradient
              color={featherTintColor}
              maxAlpha={featherMaxAlpha}
              direction="bottomToTop"
              featherRatio={0.62}
              style={StyleSheet.absoluteFill}
            />
            )
          : null}
        <View onLayout={handleDockLayout} pointerEvents="auto">
          <AppleProgressSection
            compact
            horizontalInset={HORIZONTAL_INSET}
            onUserInteract={handleDockInteract}
            onScrubChange={handleScrubChange}
          />
          <AppleTransportRow
            compact
            horizontalInset={HORIZONTAL_INSET}
            onUserInteract={handleDockInteract}
          />
          <AppleBottomToolbar
            compact
            lyricsActive={viewMode === 'lyrics'}
            queueActive={viewMode === 'queue'}
            horizontalInset={HORIZONTAL_INSET}
            onToggleLyrics={handleToggleLyrics}
            onToggleQueue={handleToggleQueue}
            onUserInteract={handleDockInteract}
          />
        </View>
      </Animated.View>
    </View>
  )
})

const styles = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: 'column',
    position: 'relative',
  },
  topBar: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
  },
  backBtn: {
    width: 44,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grabberHitArea: {
    flex: 1,
    height: 38,
  },
  topBarSpacer: {
    width: 44,
  },
  mainRegion: {
    flex: 1,
    minHeight: 0,
  },
  coverView: {
    flex: 1,
    minHeight: 0,
    flexDirection: 'column',
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  artContainer: {
    flex: 1,
    minHeight: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  subView: {
    flex: 1,
    minHeight: 0,
    flexDirection: 'column',
  },
  subBody: {
    flex: 1,
    minHeight: 0,
  },
  bottomDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 4,
    zIndex: 5,
  },
  bottomDockLyricsPad: {
    paddingTop: 68,
  },
})
