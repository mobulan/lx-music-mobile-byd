import { memo, useCallback, useEffect, useState } from 'react'
import { AppState, type LayoutChangeEvent, StyleSheet, TouchableOpacity, View } from 'react-native'
import { pop } from '@/navigation'
import { Icon } from '@/components/common/Icon'
import { QueuePanel } from '@/plugins/playQueue'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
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
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const windowSize = useWindowSize()

  const [rightPane, setRightPane] = useState<RightPaneMode>('lyrics')
  const [artBoxSize, setArtBoxSize] = useState({ width: 0, height: 0 })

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
    ? Math.min(360, Math.floor(Math.min(artBoxSize.width - HORIZONTAL_INSET * 2, artBoxSize.height - 20)))
    : 0

  return (
    <View style={{ ...styles.container, paddingTop: statusBarHeight }}>
      {/* Left Pane (44%): Apple Music iPad / macOS artwork + bold metadata + transport */}
      <View style={styles.leftPane}>
        <View style={styles.leftTopBar} nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_header}>
          <TouchableOpacity
            style={styles.backBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            activeOpacity={0.55}
            onPress={handleBack}
          >
            <Icon name="chevron-left" rawSize={20} color={theme['c-font-label']} style={styles.backIcon} />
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
              horizontalInset={HORIZONTAL_INSET + 6}
              onToggleLyrics={handleToggleLyrics}
              onToggleQueue={handleToggleQueue}
            />
          </View>
        </View>
      </View>

      {/* Subtle inset vertical divider (never a stark harsh box border) */}
      <View style={[styles.subtleDivider, { backgroundColor: theme['c-font'] }]} />

      {/* Right Pane (56%): Apple Music bold left-aligned Lyrics OR Queue/History/Smart Lists */}
      <View style={styles.rightPane}>
        {rightPane === 'queue'
          ? <QueuePanel initialTab="queue" compact={windowSize.width < 960} onClose={() => { setRightPane('lyrics') }} />
          : <AppleLyricView />}
      </View>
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
    paddingHorizontal: 14,
  },
  backBtn: {
    width: 36,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backIcon: {
    opacity: 0.68,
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
    paddingVertical: 6,
  },
  leftControls: {
    flexGrow: 0,
    flexShrink: 0,
  },
  subtleDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 28,
    opacity: 0.1,
  },
  rightPane: {
    flex: 1,
    minWidth: 0,
  },
})
