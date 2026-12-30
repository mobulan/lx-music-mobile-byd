import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type LayoutChangeEvent, PanResponder, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useProgress, useStatusText } from '@/store/player/hook'
import { useBufferProgress } from '@/plugins/player'
import { formatPlayTime2 } from '@/utils/common'

const clamp01 = (v: number): number => {
  if (!Number.isFinite(v)) return 0
  return Math.max(0, Math.min(1, v))
}

/**
 * Apple Music 风格极简进度条：
 * - 静置态为 4.5dp 纤细圆角胶囊轨道，无突兀圆点
 * - 按压/拖动时平滑增粗至 8dp，并实时刷新左右已播/剩余时间
 */
export default memo(({ horizontalInset = 24 }: { horizontalInset?: number }) => {
  const theme = useTheme()
  const { nowPlayTime, maxPlayTime, progress } = useProgress()
  const buffered = useBufferProgress()
  const statusText = useStatusText()

  const [dragging, setDragging] = useState(false)
  const [dragRatio, setDragRatio] = useState(0)

  const trackWidthRef = useRef(0)
  const durationRef = useRef(maxPlayTime)
  const startRatioRef = useRef(0)
  const latestRatioRef = useRef(0)

  useEffect(() => {
    durationRef.current = maxPlayTime
  }, [maxPlayTime])

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width
    if (w > 0) trackWidthRef.current = w
  }, [])

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => durationRef.current > 0,
      onStartShouldSetPanResponderCapture: () => durationRef.current > 0,
      onMoveShouldSetPanResponder: () => durationRef.current > 0,
      onMoveShouldSetPanResponderCapture: () => durationRef.current > 0,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: (evt) => {
        const w = trackWidthRef.current
        const ratio = w > 0 ? clamp01(evt.nativeEvent.locationX / w) : 0
        startRatioRef.current = ratio
        latestRatioRef.current = ratio
        setDragRatio(ratio)
        setDragging(true)
      },
      onPanResponderMove: (_evt, gestureState) => {
        const w = trackWidthRef.current
        if (w <= 0) return
        const ratio = clamp01(startRatioRef.current + gestureState.dx / w)
        latestRatioRef.current = ratio
        setDragRatio(ratio)
      },
      onPanResponderRelease: () => {
        if (durationRef.current > 0) {
          global.app_event.setProgress(latestRatioRef.current * durationRef.current)
        }
        setDragging(false)
      },
      onPanResponderTerminate: () => {
        setDragging(false)
      },
    }),
  ).current

  const displayRatio = dragging ? dragRatio : clamp01(progress)
  const displayBuffered = clamp01(buffered)
  const displayTime = dragging ? displayRatio * maxPlayTime : nowPlayTime

  const elapsedSec = Math.max(0, Math.floor(displayTime || 0))
  const totalSec = Math.max(0, Math.floor(maxPlayTime || 0))

  const elapsedStr = useMemo(() => {
    return formatPlayTime2(elapsedSec)
  }, [elapsedSec])

  const remainingStr = useMemo(() => {
    if (totalSec <= 0) return '-00:00'
    const rem = Math.max(0, totalSec - elapsedSec)
    return `-${formatPlayTime2(rem)}`
  }, [totalSec, elapsedSec])

  const trackHeight = dragging ? 8 : 4.5
  const trackRadius = trackHeight / 2
  const fillWidth: `${number}%` = `${displayRatio * 100}%`
  const bufferedWidth: `${number}%` = `${displayBuffered * 100}%`

  const displayStatusText = useMemo(() => {
    if (!statusText) return ''
    const lyricErr = global.i18n?.t('lyric__load_error')
    if (statusText === lyricErr || statusText.includes('歌词')) return ''
    return statusText
  }, [statusText])

  return (
    <View style={[styles.container, { paddingHorizontal: horizontalInset }]}>
      <View
        style={styles.touchArea}
        pointerEvents="box-only"
        onLayout={handleLayout}
        {...panResponder.panHandlers}
      >
        <View
          pointerEvents="none"
          style={[
            styles.trackBase,
            {
              height: trackHeight,
              borderRadius: trackRadius,
            },
          ]}
        >
          <View
            style={[
              styles.trackBg,
              {
                backgroundColor: theme['c-font'],
                opacity: dragging ? 0.18 : 0.13,
              },
            ]}
          />
          <View
            style={[
              styles.trackLayer,
              {
                width: bufferedWidth,
                backgroundColor: theme['c-font'],
                opacity: 0.18,
              },
            ]}
          />
          <View
            style={[
              styles.trackLayer,
              {
                width: fillWidth,
                backgroundColor: theme['c-font'],
                opacity: dragging ? 0.92 : 0.62,
              },
            ]}
          />
        </View>
      </View>

      <View style={styles.timeRow}>
        <Text
          size={11}
          color={theme['c-font-label']}
          style={styles.timeText}
        >
          {elapsedStr}
        </Text>
        <View style={styles.statusWrap}>
          {displayStatusText
            ? (
              <Text
                size={11}
                color={theme['c-font-label']}
                style={styles.statusText}
                numberOfLines={1}
              >
                {displayStatusText}
              </Text>
              )
            : null}
        </View>
        <Text
          size={11}
          color={theme['c-font-label']}
          style={styles.timeText}
        >
          {remainingStr}
        </Text>
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingTop: 2,
  },
  touchArea: {
    height: 26,
    justifyContent: 'center',
  },
  trackBase: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  trackBg: {
    ...StyleSheet.absoluteFillObject,
  },
  trackLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 1,
  },
  timeText: {
    fontVariant: ['tabular-nums'],
    opacity: 0.66,
    fontWeight: '500',
  },
  statusWrap: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  statusText: {
    opacity: 0.62,
  },
})
