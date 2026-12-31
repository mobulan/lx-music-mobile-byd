import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, AppState, Easing, type LayoutChangeEvent, PanResponder, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { usePlayMusicInfo, useProgress, useStatusText } from '@/store/player/hook'
import { useSettingValue } from '@/store/setting/hook'
import { getPosition, useBufferProgress } from '@/plugins/player'
import { formatPlayTime2 } from '@/utils/common'
import { useApplePalette } from './AmbientBackdrop'
import { useSettledIsPlay } from './AppleControls'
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
 * Isolated memoized native-driver fill bar:
 * Prevents 1Hz useProgress() parent re-renders from tearing down & re-attaching
 * Paper's AnimatedProps node (which would otherwise cause a 1-frame flicker each second).
 */
const AnimatedFillBar = memo(({
  fillProgress,
  trackWidth,
  fillColor,
}: {
  fillProgress: Animated.Value
  trackWidth: number
  fillColor: string
}) => {
  const fillTranslateX = useMemo(
    () => fillProgress.interpolate({
      inputRange: [0, 1],
      outputRange: [-Math.max(1, trackWidth), 0],
      extrapolate: 'clamp',
    }),
    [fillProgress, trackWidth],
  )

  const animStyle = useMemo(
    () => [
      styles.trackLayer,
      {
        width: trackWidth,
        backgroundColor: fillColor,
        transform: [{ translateX: fillTranslateX }],
      },
    ],
    [trackWidth, fillColor, fillTranslateX],
  )

  return <Animated.View style={animStyle} />
})

/**
 * Apple Music style progress scrubber:
 * - 60fps native-driver continuous linear fill flow (zero 1-second stair-stepping or 1Hz Paper flicker).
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
  const isPlaying = useSettledIsPlay()
  const playbackRate = useSettingValue('player.playbackRate') || 1
  const buffered = useBufferProgress()
  const statusText = useStatusText()
  const playMusicInfo = usePlayMusicInfo()
  const preferredQuality = useSettingValue('player.playQuality')
  const apiSource = useSettingValue('common.apiSource')
  const trackId = playMusicInfo.musicInfo?.id ?? ''

  const [dragging, setDragging] = useState(false)
  const [dragRatio, setDragRatio] = useState(0)
  const [phase, setPhase] = useState<'engage' | 'release'>('release')
  const [trackWidth, setTrackWidth] = useState(0)

  const engageClock = useRef(new Animated.Value(0)).current
  const releaseClock = useRef(new Animated.Value(SEEK_RELEASE_SCALE_Y.durationMs)).current
  const dragAmount = useRef(new Animated.Value(0)).current
  const fillProgress = useRef(new Animated.Value(clamp01(progress))).current

  const trackWidthRef = useRef(0)
  const nowPlayTimeRef = useRef(nowPlayTime)
  const durationRef = useRef(maxPlayTime)
  const isPlayingRef = useRef(isPlaying)
  const playbackRateRef = useRef(playbackRate)
  const trackIdRef = useRef(trackId)
  const draggingRef = useRef(false)
  const startRatioRef = useRef(0)
  const latestRatioRef = useRef(0)
  const flowGenRef = useRef(0)
  const needsReanchorRef = useRef(false)
  const animStateRef = useRef({
    ratio: clamp01(progress),
    startedAt: 0,
    running: false,
    trackId: '',
    duration: 0,
    rate: 1,
  })
  const onUserInteractRef = useRef(onUserInteract)
  onUserInteractRef.current = onUserInteract
  const onScrubChangeRef = useRef(onScrubChange)
  onScrubChangeRef.current = onScrubChange

  nowPlayTimeRef.current = nowPlayTime
  durationRef.current = maxPlayTime
  isPlayingRef.current = isPlaying
  playbackRateRef.current = playbackRate
  trackIdRef.current = trackId

  const getEstimatedRatio = useCallback(() => {
    const s = animStateRef.current
    if (!s.running || s.duration <= 0) return s.ratio
    const elapsedSec = ((Date.now() - s.startedAt) / 1000) * s.rate
    return clamp01(s.ratio + elapsedSec / s.duration)
  }, [])

  const stopSmoothFlow = useCallback((freezeAt?: number) => {
    flowGenRef.current += 1
    const target = freezeAt != null ? clamp01(freezeAt) : getEstimatedRatio()
    fillProgress.stopAnimation()
    fillProgress.setValue(target)
    animStateRef.current.ratio = target
    animStateRef.current.running = false
  }, [fillProgress, getEstimatedRatio])

  const startSmoothFlow = useCallback((fromRatio: number, durationSec: number, rate: number, forTrackId: string) => {
    const gen = ++flowGenRef.current
    const start = clamp01(fromRatio)
    const safeRate = Number.isFinite(rate) && rate > 0.1 ? rate : 1
    fillProgress.stopAnimation()
    fillProgress.setValue(start)
    animStateRef.current = {
      ratio: start,
      startedAt: Date.now(),
      running: false,
      trackId: forTrackId,
      duration: durationSec,
      rate: safeRate,
    }
    if (!Number.isFinite(durationSec) || durationSec <= 0 || start >= 0.999) return
    const remainMs = Math.max(50, Math.round(((1 - start) * durationSec * 1000) / safeRate))
    animStateRef.current.running = true
    Animated.timing(fillProgress, {
      toValue: 1,
      duration: remainMs,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && flowGenRef.current === gen) {
        animStateRef.current.ratio = 1
        animStateRef.current.running = false
      }
    })
  }, [fillProgress])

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

  // Reset fill & cancel any active drag cleanly when track changes
  useEffect(() => {
    if (draggingRef.current) {
      draggingRef.current = false
      setDragging(false)
      onScrubChangeRef.current?.(false)
      triggerRelease()
    }
    needsReanchorRef.current = false
    stopSmoothFlow(0)
    animStateRef.current.trackId = trackId
    animStateRef.current.duration = 0
  }, [trackId, stopSmoothFlow, triggerRelease])

  // Snap immediately on external seek (e.g. lyric line tap / Bluetooth seek)
  useEffect(() => {
    const handleExternalSeek = (timeSec: number, maxTime?: number) => {
      if (draggingRef.current) return
      needsReanchorRef.current = false
      const dur = (maxTime != null && maxTime > 0) ? maxTime : durationRef.current
      if (dur <= 0) {
        stopSmoothFlow(0)
        return
      }
      const r = clamp01(timeSec / dur)
      if (isPlayingRef.current) {
        startSmoothFlow(r, dur, playbackRateRef.current, trackIdRef.current)
      } else {
        stopSmoothFlow(r)
      }
    }
    global.app_event.on('setProgress', handleExternalSeek)
    return () => {
      global.app_event.off('setProgress', handleExternalSeek)
    }
  }, [startSmoothFlow, stopSmoothFlow])

  // Re-anchor smoothly to LIVE native audio position when returning from background / screen sleep
  useEffect(() => {
    let alive = true
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active' || draggingRef.current) return
      needsReanchorRef.current = true
      const expectedTrack = trackIdRef.current
      void getPosition().then((livePosSec) => {
        if (!alive || draggingRef.current || trackIdRef.current !== expectedTrack) return
        const dur = durationRef.current
        if (!Number.isFinite(dur) || dur <= 0 || !Number.isFinite(livePosSec)) return
        needsReanchorRef.current = false
        const r = clamp01(livePosSec / dur)
        if (isPlayingRef.current) {
          startSmoothFlow(r, dur, playbackRateRef.current, expectedTrack)
        } else {
          stopSmoothFlow(r)
        }
      }).catch(() => {})
    })
    return () => {
      alive = false
      sub.remove()
    }
  }, [startSmoothFlow, stopSmoothFlow])

  // Re-sync JS _value before resized AnimatedFillBar attaches on 3-split <-> 7-split resize
  useEffect(() => {
    if (trackWidth <= 0 || draggingRef.current) return
    if (animStateRef.current.running && isPlayingRef.current && durationRef.current > 0) {
      startSmoothFlow(getEstimatedRatio(), durationRef.current, playbackRateRef.current, trackIdRef.current)
    }
  }, [trackWidth, getEstimatedRatio, startSmoothFlow])

  // Drive continuous 60fps native fill while playing; avoid micro-restarts on normal 1Hz poll ticks
  useEffect(() => {
    if (draggingRef.current || dragging) return
    if (!Number.isFinite(maxPlayTime) || maxPlayTime <= 0) {
      stopSmoothFlow(0)
      return
    }
    const polledRatio = clamp01(nowPlayTime / maxPlayTime)
    if (!isPlaying) {
      needsReanchorRef.current = false
      stopSmoothFlow(polledRatio)
      return
    }
    const s = animStateRef.current
    const sameFlow =
      !needsReanchorRef.current &&
      s.running &&
      s.trackId === trackId &&
      Math.abs(s.duration - maxPlayTime) < 0.5 &&
      Math.abs(s.rate - playbackRate) < 0.005
    if (sameFlow) {
      const driftSec = Math.abs(polledRatio - getEstimatedRatio()) * maxPlayTime
      if (driftSec < 1.15) return
    }
    needsReanchorRef.current = false
    startSmoothFlow(polledRatio, maxPlayTime, playbackRate, trackId)
  }, [dragging, isPlaying, nowPlayTime, maxPlayTime, playbackRate, trackId, getEstimatedRatio, startSmoothFlow, stopSmoothFlow])

  useEffect(() => {
    return () => {
      fillProgress.stopAnimation()
      onScrubChangeRef.current?.(false)
    }
  }, [fillProgress])

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width
    if (w > 0) {
      trackWidthRef.current = w
      setTrackWidth(prev => (Math.abs(prev - w) > 0.5 ? w : prev))
    }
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
        draggingRef.current = true
        onScrubChangeRef.current?.(true)
        onUserInteractRef.current?.()
        const w = trackWidthRef.current
        const ratio = w > 0 ? clamp01(evt.nativeEvent.locationX / w) : 0
        startRatioRef.current = ratio
        latestRatioRef.current = ratio
        stopSmoothFlow(ratio)
        setDragRatio(ratio)
        setDragging(true)
        triggerEngage()
      },
      onPanResponderMove: (_evt, gestureState) => {
        if (!draggingRef.current) return
        const w = trackWidthRef.current
        if (w <= 0) return
        const ratio = clamp01(startRatioRef.current + gestureState.dx / w)
        latestRatioRef.current = ratio
        stopSmoothFlow(ratio)
        setDragRatio(ratio)
      },
      onPanResponderRelease: () => {
        if (!draggingRef.current) return
        onScrubChangeRef.current?.(false)
        onUserInteractRef.current?.()
        const dur = durationRef.current
        const finalRatio = latestRatioRef.current
        // Keep draggingRef true across setProgress so handleExternalSeek does not double-start startSmoothFlow
        if (dur > 0) {
          global.app_event.setProgress(finalRatio * dur)
        }
        draggingRef.current = false
        if (dur > 0) {
          if (isPlayingRef.current) {
            startSmoothFlow(finalRatio, dur, playbackRateRef.current, trackIdRef.current)
          } else {
            stopSmoothFlow(finalRatio)
          }
        }
        setDragging(false)
        triggerRelease()
      },
      onPanResponderTerminate: () => {
        draggingRef.current = false
        onScrubChangeRef.current?.(false)
        // Re-anchor fill back to live audio position when drag is cancelled/interrupted
        const dur = durationRef.current
        if (dur > 0) {
          const curRatio = clamp01(nowPlayTimeRef.current / dur)
          if (isPlayingRef.current) {
            startSmoothFlow(curRatio, dur, playbackRateRef.current, trackIdRef.current)
          } else {
            stopSmoothFlow(curRatio)
          }
        } else {
          stopSmoothFlow(0)
        }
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
  const activeFillColor = dragging ? palette.trackFillActive : palette.trackFill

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
          {trackWidth > 0
            ? (
              <AnimatedFillBar
                fillProgress={fillProgress}
                trackWidth={trackWidth}
                fillColor={activeFillColor}
              />
              )
            : (
              <View
                style={[
                  styles.trackLayer,
                  {
                    width: fillWidth,
                    backgroundColor: activeFillColor,
                  },
                ]}
              />
              )}
        </Animated.View>
      </View>

      <Animated.View
        style={[
          styles.timeRow,
          { transform: [{ translateY: timeTranslateY }] },
        ]}
      >
        <Animated.View style={{ opacity: timeOpacity, transform: [{ scale: timeScale }] }}>
          <Text size={compact ? 9.5 : 10} color={palette.ink} style={styles.timeText}>
            {elapsedStr}
          </Text>
        </Animated.View>

        <View style={styles.centerBadgeWrap}>
          {displayStatusText
            ? (
              <Text
                size={9}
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
                  <Text size={8.5} color={palette.inkSub} style={styles.qualityText} numberOfLines={1}>
                    {qualityInfo.label}
                  </Text>
                </View>
                )
              : null}
        </View>

        <Animated.View style={{ opacity: timeOpacity, transform: [{ scale: timeScale }] }}>
          <Text size={compact ? 9.5 : 10} color={palette.ink} style={styles.timeText}>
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
