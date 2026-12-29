import { memo, useCallback, useEffect, useState } from 'react'
import { AppState, type LayoutChangeEvent, StyleSheet, TouchableOpacity, View } from 'react-native'
import { pop } from '@/navigation'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import { QueuePanel } from '@/plugins/playQueue'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import AppleLyricView from '../AppleMusic/AppleLyricView'
import {
  AppleBottomToolbar,
  AppleProgressSection,
  AppleTrackMetaRow,
  AppleTransportRow,
} from '../AppleMusic/AppleControls'

type RightPaneMode = 'lyrics' | 'queue'

export default memo(({
  componentId: _componentId,
  onOpenMore,
}: {
  componentId: string
  onOpenMore: () => void
}) => {
  const theme = useTheme()
  const musicInfo = usePlayerMusicInfo()
  const statusBarHeight = useStatusbarHeight()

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
    ? Math.min(440, Math.floor(Math.min(artBoxSize.width * 0.84, artBoxSize.height * 0.90)))
    : 190

  return (
    <View style={{ ...styles.container, paddingTop: statusBarHeight }}>
      {/* Left Pane (44%): Apple Music iPad / macOS artwork + bold metadata + transport */}
      <View style={styles.leftPane}>
        <View style={styles.leftTopBar} nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_header}>
          <TouchableOpacity style={styles.backBtn} activeOpacity={0.6} onPress={handleBack}>
            <Icon name="chevron-left" size={20} color={theme['c-font-label']} />
          </TouchableOpacity>
        </View>

        <View style={styles.artContainer} onLayout={handleArtBoxLayout}>
          {coverSize >= 48
            ? (
              <View
                style={{
                  ...styles.artCard,
                  width: coverSize,
                  height: coverSize,
                  backgroundColor: theme['c-button-background'],
                }}
              >
                <Image
                  url={musicInfo.pic}
                  nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_pic}
                  style={{ width: coverSize, height: coverSize, borderRadius: 14 }}
                />
              </View>
              )
            : null}
        </View>

        <View style={styles.leftControls} nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_player}>
          <AppleTrackMetaRow variant="large" onPressMore={onOpenMore} />
          <AppleProgressSection />
          <AppleTransportRow />
          <AppleBottomToolbar
            lyricsActive={rightPane === 'lyrics'}
            queueActive={rightPane === 'queue'}
            onToggleLyrics={handleToggleLyrics}
            onToggleQueue={handleToggleQueue}
          />
        </View>
      </View>

      {/* Right Pane (56%): Apple Music bold left-aligned Lyrics OR Queue/History/Smart Lists */}
      <View style={{ ...styles.rightPane, borderLeftColor: theme['c-border-background'] }}>
        {rightPane === 'queue'
          ? <QueuePanel initialTab="queue" onClose={() => { setRightPane('lyrics') }} />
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
    justifyContent: 'space-between',
    paddingBottom: 4,
  },
  leftTopBar: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  backBtn: {
    width: 36,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  artContainer: {
    flex: 1,
    minHeight: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  artCard: {
    borderRadius: 14,
    overflow: 'hidden',
    elevation: 6,
  },
  leftControls: {
    flexGrow: 0,
    flexShrink: 0,
  },
  rightPane: {
    width: '56%',
    flexGrow: 0,
    flexShrink: 0,
    borderLeftWidth: 0.5,
  },
})
