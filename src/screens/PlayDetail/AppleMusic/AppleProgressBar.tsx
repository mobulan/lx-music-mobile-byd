import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing, type LayoutChangeEvent, PanResponder, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { usePlayMusicInfo, useProgress, useStatusText } from '@/store/player/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useBufferProgress } from '@/plugins/player'
import { formatPlayTime2 } from '@/utils/common'
import { useApplePalette } from './AmbientBackdrop'
import {
  interpolateKnot,
  runKnotClock,
  SEEK_ENGAGE_SCALE_Y,
  SEEK_RELEASE_SCALE_Y,
} from './motionCurves'
import { resolveTrackQuality } from './trackQuality'

const clamp01 = (v: number): number => {
  if (!Number.isFinite(v)) return 0
  return Math.max(0, Math.min(1, v))
}

const MAX_TRACK_HEIGHT = 12.5

/**
 * Apple Music style progress scrubber:
 * - Idle 5.5dp pill -> Drag 12.5dp (Codex 183ms engage knots + outward scaleX expansion)
 *   -> Release 12.5 -> 5.0 undershoot -> 5.5dp (Codex 433ms release knots) on native UI thread.
 * - Suppresses streaming buffer bar for local / downloaded tracks; preserves it for online streams.
 * - Displays true track audio quality badge (never fabricates Lossless).
 */
export default memo(({
  horizontalInset = 24,
  compact = false,
  onUserInteract,
  onScrubChange,
}: {
  horizontalInset?: number
  compact?: boolean
  onUserInteract?: () => void
  onScrubChange?: (scrubbing: boolean) => void
}) => {
  const palette = useApplePalette()
  const { nowPlayTime, maxPlayTime, progress } = useProgress()
  const buffered = useBufferProgress()
  const statusText = useStatusText()
  const playMusicInfo = usePlayMusicInfo()
  const preferredQuality = useSettingValue('player.playQuality')
  const apiSource = useSettingValue('common.apiSource')

  const [dragging, setDragging] = useState(false)
  const [dragRatio, setDragRatio] = useState(0)
  const [phase, setPhase] = useState<'engage' | 'release'>('release')

  const engageClock = useRef(new Animated.Value(0)).current
  const releaseClock = useRef(new Animated.Value(SEEK_RELEASE_SCALE_Y.durationMs)).current
  const dragAmount = useRef(new Animated.Value(0)).current

  const trackWidthRef = useRef(0)
  const durationRef = useRef(maxPlayTime)
  const startRatioRef = useRef(0)
  const latestRatioRef = useRef(0)
  const onUserInteractRef = useRef(onUserInteract)
  onUserInteractRef.current = onUserInteract
  const onScrubChangeRef = useRef(onScrubChange)
  onScrubChangeRef.current = onScrubChange

  useEffect(() => {
    durationRef.current = maxPlayTime
  }, [maxPlayTime])

  useEffect(() => {
    return () => {
      onScrubChangeRef.current?.(false)
    }
  }, [])

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width
    if (w > 0) trackWidthRef.current = w
  }, [])

  const triggerEngage = useCallback(() => {
    releaseClock.stopAnimation()
    engageClock.setValue(0)
    setPhase('engage')
    runKnotClock(engageClock, SEEK_ENGAGE_SCALE_Y.durationMs)
    Animated.timing(dragAmount, {
      toValue: 1,
      duration: SEEK_ENGAGE_SCALE_Y.durationMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }, [engageClock, releaseClock, dragAmount])

  const triggerRelease = useCallback(() => {
    engageClock.stopAnimation()
    releaseClock.setValue(0)
    setPhase('release')
    runKnotClock(releaseClock, SEEK_RELEASE_SCALE_Y.durationMs)
    Animated.timing(dragAmount, {
      toValue: 0,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }, [engageClock, releaseClock, dragAmount])

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => durationRef.current > 0,
      onStartShouldSetPanResponderCapture: () => durationRef.current > 0,
      onMoveShouldSetPanResponder: () => durationRef.current > 0,
      onMoveShouldSetPanResponderCapture: () => durationRef.current > 0,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: (evt) => {
        onScrubChangeRef.current?.(true)
        onUserInteractRef.current?.()
        const w = trackWidthRef.current
        const ratio = w > 0 ? clamp01(evt.nativeEvent.locationX / w) : 0
        startRatioRef.current = ratio
        latestRatioRef.current = ratio
        setDragRatio(ratio)
        setDragging(true)
        triggerEngage()
      },
      onPanResponderMove: (_evt, gestureState) => {
        const w = trackWidthRef.current
        if (w <= 0) return
        const ratio = clamp01(startRatioRef.current + gestureState.dx / w)
        latestRatioRef.current = ratio
        setDragRatio(ratio)
      },
      onPanResponderRelease: () => {
        onScrubChangeRef.current?.(false)
        onUserInteractRef.current?.()
        if (durationRef.current > 0) {
          global.app_event.setProgress(latestRatioRef.current * durationRef.current)
        }
        setDragging(false)
        triggerRelease()
      },
      onPanResponderTerminate: () => {
        onScrubChangeRef.current?.(false)
        setDragging(false)
        triggerRelease()
      },
    }),
  ).current

  const scaleY = useMemo(
    () => (phase === 'engage'
      ? interpolateKnot(engageClock, SEEK_ENGAGE_SCALE_Y)
      : interpolateKnot(releaseClock, SEEK_RELEASE_SCALE_Y)),
    [phase, engageClock, releaseClock],
  )

  const scaleX = useMemo(
    () => dragAmount.interpolate({
      inputRange: [0, 1],
      outputRange: [1, 1.028],
      extrapolate: 'clamp',
    }),
    [dragAmount],
  )

  const timeTranslateY = useMemo(
    () => dragAmount.interpolate({
      inputRange: [0, 1],
      outputRange: [0, 2.5],
      extrapolate: 'clamp',
    }),
    [dragAmount],
  )

  const timeScale = useMemo(
    () => dragAmount.interpolate({
      inputRange: [0, 1],
      outputRange: [1, 1.06],
      extrapolate: 'clamp',
    }),
    [dragAmount],
  )

  const timeOpacity = useMemo(
    () => dragAmount.interpolate({
      inputRange: [0, 1],
      outputRange: [0.62, 0.96],
      extrapolate: 'clamp',
    }),
    [dragAmount],
  )

  const displayRatio = dragging ? dragRatio : clamp01(progress)
  const displayBuffered = clamp01(buffered)
  const displayTime = dragging ? displayRatio * maxPlayTime : nowPlayTime

  const elapsedSec = Math.max(0, Math.floor(displayTime || 0))
  const totalSec = Math.max(0, Math.floor(maxPlayTime || 0))

  const elapsedStr = useMemo(() => formatPlayTime2(elapsedSec), [elapsedSec])

  const remainingStr = useMemo(() => {
    if (totalSec <= 0) return '-00:00'
    const rem = Math.max(0, totalSec - elapsedSec)
    return `-${formatPlayTime2(rem)}`
  }, [totalSec, elapsedSec])

  const qualityInfo = useMemo(
    () => resolveTrackQuality(playMusicInfo.musicInfo, preferredQuality),
    // apiSource triggers re-evaluation once user API qualityList initializes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [playMusicInfo.musicInfo, preferredQuality, apiSource],
  )

  const displayStatusText = useMemo(() => {
    if (!statusText) return ''
    const lyricErr = global.i18n?.t('lyric__load_error')
    if (statusText === lyricErr || statusText.includes('歌词')) return ''
    return statusText
  }, [statusText])

  const fillWidth: `${number}%` = `${displayRatio * 100}%`
  const bufferedWidth: `${number}%` = `${displayBuffered * 100}%`

  return (
    <View style={[styles.container, { paddingHorizontal: horizontalInset }]}>
      <View
        style={styles.touchArea}
        pointerEvents="box-only"
        onLayout={handleLayout}
        {...panResponder.panHandlers}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.trackBase,
            {
              backgroundColor: palette.trackBg,
              transform: [{ scaleX }, { scaleY }],
            },
          ]}
        >
          {!qualityInfo.isLocal && displayBuffered > 0.005
            ? (
              <View
                style={[
                  styles.trackLayer,
                  {
                    width: bufferedWidth,
                    backgroundColor: palette.trackBuffer,
                  },
                ]}
              />
              )
            : null}
          <View
            style={[
              styles.trackLayer,
              {
                width: fillWidth,
                backgroundColor: dragging ? palette.trackFillActive : palette.trackFill,
              },
            ]}
          />
        </Animated.View>
      </View>

      <Animated.View
        style={[
          styles.timeRow,
          { transform: [{ translateY: timeTranslateY }] },
        ]}
      >
        <Animated.View style={{ opacity: timeOpacity, transform: [{ scale: timeScale }] }}>
          <Text size={compact ? 11 : 11.5} color={palette.ink} style={styles.timeText}>
            {elapsedStr}
          </Text>
        </Animated.View>

        <View style={styles.centerBadgeWrap}>
          {displayStatusText
            ? (
              <Text
                size={10.5}
                color={palette.inkSub}
                style={styles.statusText}
                numberOfLines={1}
              >
                {displayStatusText}
              </Text>
              )
            : qualityInfo.label
              ? (
                <View style={[styles.qualityPill, { backgroundColor: palette.pillBg }]}>
                  <Text size={9.5} color={palette.inkSub} style={styles.qualityText} numberOfLines={1}>
                    {qualityInfo.label}
                  </Text>
                </View>
                )
              : null}
        </View>

        <Animated.View style={{ opacity: timeOpacity, transform: [{ scale: timeScale }] }}>
          <Text size={compact ? 11 : 11.5} color={palette.ink} style={styles.timeText}>
            {remainingStr}
          </Text>
        </Animated.View>
      </Animated.View>
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingTop: 2,
  },
  touchArea: {
    height: 24,
    justifyContent: 'center',
  },
  trackBase: {
    width: '100%',
    height: MAX_TRACK_HEIGHT,
    borderRadius: MAX_TRACK_HEIGHT / 2,
    overflow: 'hidden',
    position: 'relative',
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
    minHeight: 16,
  },
  timeText: {
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  centerBadgeWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  qualityPill: {
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
  },
  qualityText: {
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  statusText: {
    fontWeight: '500',
  },
})
