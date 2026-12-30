import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { AppState, type LayoutChangeEvent, StyleSheet, TouchableOpacity, View } from 'react-native'
import { pop } from '@/navigation'
import { Icon } from '@/components/common/Icon'
import { QueuePanel } from '@/plugins/playQueue'
import { useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import AppleLyricView from '../AppleMusic/AppleLyricView'
import {
  AppleArtworkCard,
  AppleBottomToolbar,
  AppleProgressSection,
  AppleTrackMetaRow,
  AppleTransportRow,
} from '../AppleMusic/AppleControls'

type VerticalViewMode = 'cover' | 'lyrics' | 'queue'

const HORIZONTAL_INSET = 22

export default memo(({
  componentId: _componentId,
  onOpenMore,
}: {
  componentId: string
  onOpenMore: () => void
}) => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()

  const [viewMode, setViewMode] = useState<VerticalViewMode>('cover')
  const [artBoxSize, setArtBoxSize] = useState({ width: 0, height: 0 })
  const isLyricsRef = useRef(false)

  useEffect(() => {
    isLyricsRef.current = viewMode === 'lyrics'
    if (viewMode === 'lyrics') {
      screenkeepAwake()
    } else {
      screenUnkeepAwake()
    }
  }, [viewMode])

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

  const coverSize = artBoxSize.width > 0 && artBoxSize.height > 0
    ? Math.min(380, Math.floor(Math.min(artBoxSize.width - HORIZONTAL_INSET * 2, artBoxSize.height - 20)))
    : 0

  return (
    <View style={{ ...styles.root, paddingTop: statusBarHeight }}>
      {/* Minimal top bar (BYD split frame already renders its own system grabber pill above) */}
      <View style={styles.topBar} nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_header}>
        <TouchableOpacity
          style={styles.backBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          activeOpacity={0.55}
          onPress={handleBack}
        >
          <Icon name="chevron-left" rawSize={18} color={theme['c-font-label']} style={styles.backIcon} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.grabberHitArea} activeOpacity={1} onPress={handleBack} />
        <View style={styles.topBarSpacer} />
      </View>

      {/* Main dynamic region: Cover | Lyrics | Queue */}
      <View style={styles.mainRegion}>
        {viewMode === 'cover'
          ? (
            <View style={styles.coverView}>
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
                horizontalInset={HORIZONTAL_INSET}
                onPressMore={onOpenMore}
              />
            </View>
            )
          : null}

        {viewMode === 'lyrics'
          ? (
            <View style={styles.subView}>
              <AppleTrackMetaRow
                variant="mini"
                horizontalInset={20}
                onPressThumb={handleReturnCover}
                onPressMore={onOpenMore}
              />
              <AppleLyricView compact />
            </View>
            )
          : null}

        {viewMode === 'queue'
          ? (
            <View style={styles.subView}>
              <AppleTrackMetaRow
                variant="mini"
                horizontalInset={20}
                onPressThumb={handleReturnCover}
                onPressMore={onOpenMore}
              />
              <View style={styles.queueWrap}>
                <QueuePanel initialTab="queue" compact />
              </View>
            </View>
            )
          : null}
      </View>

      {/* Pixel-locked Apple Music bottom control dock across all 3 views */}
      <View style={styles.bottomDock} nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_player}>
        <AppleProgressSection horizontalInset={HORIZONTAL_INSET} />
        <AppleTransportRow compact horizontalInset={HORIZONTAL_INSET} />
        <AppleBottomToolbar
          lyricsActive={viewMode === 'lyrics'}
          queueActive={viewMode === 'queue'}
          horizontalInset={HORIZONTAL_INSET + 4}
          onToggleLyrics={handleToggleLyrics}
          onToggleQueue={handleToggleQueue}
        />
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: 'column',
  },
  topBar: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  backBtn: {
    width: 34,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backIcon: {
    opacity: 0.68,
  },
  grabberHitArea: {
    flex: 1,
    height: 28,
  },
  topBarSpacer: {
    width: 34,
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
  },
  artContainer: {
    flex: 1,
    minHeight: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  subView: {
    flex: 1,
    minHeight: 0,
    flexDirection: 'column',
  },
  queueWrap: {
    flex: 1,
    minHeight: 0,
  },
  bottomDock: {
    flexGrow: 0,
    flexShrink: 0,
    width: '100%',
    paddingTop: 2,
  },
})
