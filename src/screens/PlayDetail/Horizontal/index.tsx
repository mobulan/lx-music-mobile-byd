import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Animated, AppState, Easing, type LayoutChangeEvent, StyleSheet, TouchableOpacity, View } from 'react-native'
import { pop } from '@/navigation'
import { AppleIcon } from '@/components/common/AppleIcon'
import { QueuePanel } from '@/plugins/playQueue'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { useStatusbarHeight } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import { useApplePalette } from '../AppleMusic/AmbientBackdrop'
import AppleLyricView from '../AppleMusic/AppleLyricView'
import {
  AppleArtworkCard,
  AppleBottomToolbar,
  AppleProgressSection,
  AppleTrackMetaRow,
  AppleTransportRow,
} from '../AppleMusic/AppleControls'

type RightPaneMode = 'lyrics' | 'queue'

const HORIZONTAL_INSET = 26

export default memo(({
  componentId: _componentId,
  onOpenMore,
}: {
  componentId: string
  onOpenMore: () => void
}) => {
  const palette = useApplePalette()
  const statusBarHeight = useStatusbarHeight()
  const windowSize = useWindowSize()

  const [rightPane, setRightPane] = useState<RightPaneMode>('lyrics')
  const [artBoxSize, setArtBoxSize] = useState({ width: 0, height: 0 })
  const paneFade = useRef(new Animated.Value(1)).current

  useEffect(() => {
    screenkeepAwake()
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (!commonState.componentIds.comment) screenkeepAwake()
      } else if (state === 'background') {
        screenUnkeepAwake()
      }
    })

    const handleComponentIdsChange = (ids: CommonState['componentIds']) => {
      if (ids.comment) screenUnkeepAwake()
      else if (AppState.currentState === 'active') screenkeepAwake()
    }

    global.state_event.on('componentIdsUpdated', handleComponentIdsChange)
    return () => {
      global.state_event.off('componentIdsUpdated', handleComponentIdsChange)
      appStateSub.remove()
      screenUnkeepAwake()
    }
  }, [])

  useEffect(() => {
    paneFade.setValue(0.84)
    Animated.timing(paneFade, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }, [rightPane, paneFade])

  const handleBack = useCallback(() => {
    if (commonState.componentIds.playDetail) {
      void pop(commonState.componentIds.playDetail)
    }
  }, [])

  const handleToggleLyrics = useCallback(() => {
    setRightPane('lyrics')
  }, [])

  const handleToggleQueue = useCallback(() => {
    setRightPane(prev => (prev === 'queue' ? 'lyrics' : 'queue'))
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

  const coverSize = artBoxSize.width > 0 && artBoxSize.height > 0
    ? Math.min(350, Math.floor(Math.min(artBoxSize.width - HORIZONTAL_INSET * 2, artBoxSize.height - 16)))
    : 0

  return (
    <View style={{ ...styles.container, paddingTop: statusBarHeight }}>
      {/* Left Pane (44%): Apple Music iPad / macOS artwork + bold metadata + transport */}
      <View style={styles.leftPane}>
        <View style={styles.leftTopBar} nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_header}>
          <TouchableOpacity
            style={styles.backBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 12 }}
            activeOpacity={0.55}
            onPress={handleBack}
          >
            <AppleIcon name="back" size={22} color={palette.inkSub} />
          </TouchableOpacity>
        </View>

        <View style={styles.leftInner}>
          <View style={styles.artContainer} onLayout={handleArtBoxLayout}>
            {coverSize >= 48
              ? (
                <AppleArtworkCard
                  size={coverSize}
                  nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_pic}
                />
                )
              : null}
          </View>

          <View style={styles.leftControls} nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_player}>
            <AppleTrackMetaRow
              variant="large"
              horizontalInset={HORIZONTAL_INSET}
              onPressMore={onOpenMore}
            />
            <AppleProgressSection horizontalInset={HORIZONTAL_INSET} />
            <AppleTransportRow horizontalInset={HORIZONTAL_INSET} />
            <AppleBottomToolbar
              lyricsActive={rightPane === 'lyrics'}
              queueActive={rightPane === 'queue'}
              horizontalInset={HORIZONTAL_INSET}
              onToggleLyrics={handleToggleLyrics}
              onToggleQueue={handleToggleQueue}
            />
          </View>
        </View>
      </View>

      {/* Subtle inset vertical divider */}
      <View style={[styles.subtleDivider, { backgroundColor: palette.hairline }]} />

      {/* Right Pane (56%): GPU-blurred Lyrics OR Apple Music Queue */}
      <Animated.View style={[styles.rightPane, { opacity: paneFade }]}>
        {rightPane === 'queue'
          ? (
            <QueuePanel
              initialTab="queue"
              embedded
              compact={windowSize.width < 920}
            />
            )
          : <AppleLyricView />}
      </Animated.View>
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
  },
  leftPane: {
    width: '44%',
    flexDirection: 'column',
    paddingBottom: 6,
  },
  leftTopBar: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  backBtn: {
    width: 38,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leftInner: {
    flex: 1,
    minHeight: 0,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    justifyContent: 'space-between',
  },
  artContainer: {
    flex: 1,
    minHeight: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  leftControls: {
    flexGrow: 0,
    flexShrink: 0,
  },
  subtleDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 26,
  },
  rightPane: {
    flex: 1,
    minWidth: 0,
  },
})
