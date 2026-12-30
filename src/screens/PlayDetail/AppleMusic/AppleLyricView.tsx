import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Easing,
  FlatList,
  type FlatListProps,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { type Line, useLrcPlay, useLrcSet } from '@/plugins/lyric'
import { useSettingValue } from '@/store/setting/hook'
import { useProgress } from '@/store/player/hook'
import { AppleIcon } from '@/components/common/AppleIcon'
import { AppleLyricText } from '@/components/common/AppleLyricText'
import { BlurBox, isHardwareBlurSupported } from '@/components/common/BlurBox'
import Text from '@/components/common/Text'
import playerState from '@/store/player/state'
import { setSpText } from '@/utils/pixelRatio'
import { useApplePalette } from './AmbientBackdrop'
import { useSettledIsPlay } from './AppleControls'
import { LYRIC_STEP_CURVE } from './motionCurves'

type FlatListType = FlatListProps<Line>
type LyricAlign = 'left' | 'center' | 'right'

interface CascadeWave {
  id: number
  targetY: number
  deltaY: number
  anchorIndex: number
  direction: 1 | -1
}

const MAX_SCROLLVIEW_LINES = 220
const STAGGER_STEP_MS = 48
const MAX_STAGGER_SLOTS = 9
const LYRIC_DECAY_OUTPUT = LYRIC_STEP_CURVE.outputRange.map(p => 1 - p)

const computeEffectiveLineDurationMs = (lines: Line[], index: number): number => {
  const cur = lines[index]
  if (!cur) return 3800
  const next = lines[index + 1]
  const fallbackEndMs = playerState.progress.maxPlayTime > 0
    ? playerState.progress.maxPlayTime * 1000
    : cur.time + 4800
  const rawGapMs = next ? Math.max(800, next.time - cur.time) : Math.max(1800, fallbackEndMs - cur.time)

  // Prevent long instrumental pauses after a short line from dragging the sweep sluggishly
  const charCount = Math.max(4, cur.text.trim().length)
  const naturalCapMs = Math.max(2600, Math.min(11500, charCount * 460))
  return Math.max(900, Math.min(rawGapMs * 0.94, naturalCapMs))
}

const IntroDots = memo(({ color }: { color: string }) => {
  const pulse = useRef(new Animated.Value(0)).current

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => { loop.stop() }
  }, [pulse])

  return (
    <View style={styles.introDotsRow}>
      {[0, 1, 2].map(i => (
        <Animated.View
          key={i}
          style={[
            styles.introDot,
            {
              backgroundColor: color,
              opacity: pulse.interpolate({
                inputRange: [0, 0.5, 1],
                outputRange: i === 1 ? [0.35, 0.88, 0.35] : [0.24 + i * 0.14, 0.68, 0.24 + (2 - i) * 0.14],
              }),
              transform: [{
                scale: pulse.interpolate({
                  inputRange: [0, 0.5, 1],
                  outputRange: i === 1 ? [0.92, 1.14, 0.92] : [0.9, 1.06, 0.9],
                }),
              }],
            },
          ]}
        />
      ))}
    </View>
  )
})

const IntroDotsSlot = memo(({ firstLineTime, color }: { firstLineTime: number, color: string }) => {
  const { nowPlayTime } = useProgress()
  const show = firstLineTime > 1200 && nowPlayTime * 1000 < firstLineTime - 1200
  if (!show) return null
  return <IntroDots color={color} />
})

interface LineRowProps {
  line: Line
  index: number
  dist: number
  isActive: boolean
  isPast: boolean
  isBrowsing: boolean
  isPlaying: boolean
  playbackRate: number
  lineDurationMs: number
  progressSync: string
  fontSize: number
  align: LyricAlign
  compact: boolean
  isDark: boolean
  inkColor: string
  subColor: string
  pressBg: string
  wave: CascadeWave | null
  cancelWaveId: number
  onMeasure?: (index: number, y: number, height: number) => void
  onSeek: (timeSec: number, index: number) => void
}

const AppleLyricLine = memo(({
  line,
  index,
  dist,
  isActive,
  isPast,
  isBrowsing,
  isPlaying,
  playbackRate,
  lineDurationMs,
  progressSync,
  fontSize,
  align,
  compact,
  isDark,
  inkColor,
  subColor,
  pressBg,
  wave,
  cancelWaveId,
  onMeasure,
  onSeek,
}: LineRowProps) => {
  const pressScale = useRef(new Animated.Value(1)).current
  const pressBgOpacity = useRef(new Animated.Value(0)).current
  const focusScale = useRef(new Animated.Value(isActive ? 1 : 0.97)).current
  const waveClock = useRef(new Animated.Value(LYRIC_STEP_CURVE.durationMs)).current
  const waveAmp = useRef(new Animated.Value(0)).current
  const waveDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastWaveIdRef = useRef(0)
  const waveActiveRef = useRef(false)
  const focusMountedRef = useRef(false)

  const waveDecay = useMemo(
    () => waveClock.interpolate({
      inputRange: LYRIC_STEP_CURVE.inputRange,
      outputRange: LYRIC_DECAY_OUTPUT,
      extrapolate: 'clamp',
    }),
    [waveClock],
  )
  const waveTranslateY = useMemo(
    () => Animated.multiply(waveAmp, waveDecay),
    [waveAmp, waveDecay],
  )
  const combinedScale = useMemo(
    () => Animated.multiply(pressScale, focusScale),
    [pressScale, focusScale],
  )

  useEffect(() => {
    if (!focusMountedRef.current) {
      focusMountedRef.current = true
      return
    }
    Animated.spring(focusScale, {
      toValue: isActive ? 1 : 0.97,
      tension: 170,
      friction: 20,
      useNativeDriver: true,
    }).start()
  }, [isActive, focusScale])

  useEffect(() => {
    if (cancelWaveId <= 0) return
    if (waveDelayTimerRef.current) {
      clearTimeout(waveDelayTimerRef.current)
      waveDelayTimerRef.current = null
    }
    waveClock.stopAnimation()
    waveClock.setValue(LYRIC_STEP_CURVE.durationMs)
    waveAmp.setValue(0)
    waveActiveRef.current = false
  }, [cancelWaveId, waveClock, waveAmp])

  useLayoutEffect(() => {
    if (!wave || wave.id === lastWaveIdRef.current) return
    lastWaveIdRef.current = wave.id

    if (waveDelayTimerRef.current) {
      clearTimeout(waveDelayTimerRef.current)
      waveDelayTimerRef.current = null
    }

    const rel = index - wave.anchorIndex
    if (rel < -5 || rel > 12 || Math.abs(wave.deltaY) < 2) {
      if (waveActiveRef.current) {
        waveClock.stopAnimation()
        waveClock.setValue(LYRIC_STEP_CURVE.durationMs)
        waveAmp.setValue(0)
        waveActiveRef.current = false
      }
      return
    }

    const slot = wave.direction > 0
      ? Math.min(MAX_STAGGER_SLOTS, Math.max(0, rel + 1))
      : Math.min(MAX_STAGGER_SLOTS, Math.max(0, -rel + 1))
    const delayMs = slot * STAGGER_STEP_MS

    waveActiveRef.current = true
    waveClock.stopAnimation()
    waveAmp.setValue(wave.deltaY)
    waveClock.setValue(0)

    const startAnim = () => {
      Animated.timing(waveClock, {
        toValue: LYRIC_STEP_CURVE.durationMs,
        duration: LYRIC_STEP_CURVE.durationMs,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) waveActiveRef.current = false
      })
    }

    if (delayMs > 0) {
      waveDelayTimerRef.current = setTimeout(() => {
        waveDelayTimerRef.current = null
        startAnim()
      }, delayMs)
    } else {
      startAnim()
    }

    return () => {
      if (waveDelayTimerRef.current) {
        clearTimeout(waveDelayTimerRef.current)
        waveDelayTimerRef.current = null
      }
    }
  }, [wave, index, waveClock, waveAmp])

  useEffect(() => {
    return () => {
      if (waveDelayTimerRef.current) {
        clearTimeout(waveDelayTimerRef.current)
        waveDelayTimerRef.current = null
      }
    }
  }, [])

  const scaledFontDp = setSpText(fontSize)
  const subSize = Math.max(11, Math.round(fontSize * 0.72))
  const mainLineHeight = Math.round(scaledFontDp * 1.36)
  const subLineHeight = Math.round(setSpText(subSize) * 1.32)

  // Match Apple Music progressive distance blur (clears to 0dp immediately while browsing)
  const blurRadius = useMemo(() => {
    if (!isHardwareBlurSupported || isActive || isBrowsing) return 0
    if (isPast) return dist === 1 ? 2.0 : 3.2
    if (dist === 1) return 1.6
    if (dist === 2) return 2.8
    return 4.2
  }, [isActive, isBrowsing, isPast, dist])

  // Match Apple Music: while scrolling/browsing, all non-active lines stay translucent unplayed style (NOT solid white!)
  const targetOpacity = useMemo(() => {
    if (isActive) return 1
    if (isBrowsing) return 0.42
    if (isPast) return dist === 1 ? 0.36 : 0.26
    return dist === 1 ? 0.46 : (dist === 2 ? 0.36 : 0.28)
  }, [isActive, isBrowsing, isPast, dist])

  const unsungColor = isDark ? 'rgba(255,255,255,0.38)' : 'rgba(21,24,31,0.34)'
  const glowColor = isDark ? 'rgba(255,255,255,0.30)' : 'rgba(0,0,0,0)'

  const handlePressIn = useCallback(() => {
    Animated.parallel([
      Animated.timing(pressScale, {
        toValue: 0.96,
        duration: 100,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(pressBgOpacity, {
        toValue: 1,
        duration: 100,
        useNativeDriver: true,
      }),
    ]).start()
  }, [pressScale, pressBgOpacity])

  const handlePressOut = useCallback(() => {
    Animated.parallel([
      Animated.spring(pressScale, {
        toValue: 1,
        tension: 240,
        friction: 18,
        useNativeDriver: true,
      }),
      Animated.timing(pressBgOpacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start()
  }, [pressScale, pressBgOpacity])

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    if (!onMeasure) return
    const { y, height } = e.nativeEvent.layout
    onMeasure(index, y, height)
  }, [onMeasure, index])

  return (
    <View onLayout={onMeasure ? handleLayout : undefined}>
      <Pressable
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={() => { onSeek(line.time / 1000, index) }}
      >
        <Animated.View
          style={[
            styles.lineTouchWrap,
            {
              paddingVertical: compact ? 7 : 10,
              transform: [
                { translateY: waveTranslateY },
                { scale: combinedScale },
              ],
            },
          ]}
        >
          <Animated.View
            pointerEvents="none"
            style={[
              styles.linePressPill,
              { backgroundColor: pressBg, opacity: pressBgOpacity },
            ]}
          />
          <BlurBox blurRadius={blurRadius} style={{ opacity: targetOpacity }}>
            <AppleLyricText
              text={line.text}
              fontSizeDp={scaledFontDp}
              fallbackTextSize={fontSize}
              lineHeightDp={mainLineHeight}
              fontBold
              textAlign={align}
              liftDp={2.0}
              activeColor={inkColor}
              // Non-active rows draw at full inkColor so parent BlurBox targetOpacity is the single opacity source (zero double-dim)
              inactiveColor={isActive ? unsungColor : inkColor}
              glowColor={glowColor}
              isActive={isActive}
              isPlaying={isActive && isPlaying}
              lineDurationMs={lineDurationMs}
              playbackRate={playbackRate}
              progressSync={progressSync}
            />
            {line.extendedLyrics.map((ext, idx) => (
              <Text
                key={idx}
                size={subSize}
                color={isActive ? inkColor : subColor}
                style={{
                  marginTop: 3,
                  fontWeight: isActive ? '600' : '500',
                  lineHeight: subLineHeight,
                  textAlign: align,
                  opacity: isActive ? 0.86 : 0.82,
                }}
                textBreakStrategy="simple"
              >
                {ext}
              </Text>
            ))}
          </BlurBox>
        </Animated.View>
      </Pressable>
    </View>
  )
}, (prev, next) => {
  return (
    prev.line === next.line &&
    prev.dist === next.dist &&
    prev.isActive === next.isActive &&
    prev.isPast === next.isPast &&
    prev.isBrowsing === next.isBrowsing &&
    prev.isPlaying === next.isPlaying &&
    prev.playbackRate === next.playbackRate &&
    prev.lineDurationMs === next.lineDurationMs &&
    prev.progressSync === next.progressSync &&
    prev.fontSize === next.fontSize &&
    prev.align === next.align &&
    prev.compact === next.compact &&
    prev.isDark === next.isDark &&
    prev.inkColor === next.inkColor &&
    prev.wave === next.wave &&
    prev.cancelWaveId === next.cancelWaveId
  )
})

export default memo(({
  compact = false,
  bottomInset = 0,
  onRevealDock,
  onDismissDock,
  onHasLyricsChange,
}: {
  compact?: boolean
  bottomInset?: number
  onRevealDock?: () => void
  onDismissDock?: () => void
  onHasLyricsChange?: (hasLyrics: boolean) => void
}) => {
  const palette = useApplePalette()
  const lyricLines = useLrcSet()
  const { line: rawActiveLine, text: activeText } = useLrcPlay()
  const settledIsPlay = useSettledIsPlay()
  const playbackRate = useSettingValue('player.playbackRate') || 1
  const verticalSettingSize = useSettingValue('playDetail.vertical.style.lrcFontSize')
  const horizontalSettingSize = useSettingValue('playDetail.horizontal.style.lrcFontSize')
  const lyricAlign = useSettingValue('playDetail.style.align') || 'left'

  const firstLineTime = lyricLines.length > 0 ? lyricLines[0].time : 0
  // Prevent line 0 from prematurely sweeping during instrumental intros before firstLineTime:
  // useLrcPlay() initializes { line: 0, text: '' } on lyric load before onPlay(0, text) fires.
  const isPreIntro = rawActiveLine === 0 && !activeText && firstLineTime > 600 &&
    playerState.progress.nowPlayTime * 1000 < firstLineTime - 350
  const activeLine = isPreIntro ? -1 : rawActiveLine

  const useCascadeScroll = lyricLines.length > 0 && lyricLines.length <= MAX_SCROLLVIEW_LINES

  const scrollViewRef = useRef<ScrollView>(null)
  const flatListRef = useRef<FlatList<Line>>(null)
  const lineLayoutsRef = useRef<Record<number, { y: number, height: number }>>({})
  const lastScrollYRef = useRef(0)
  const dragStartYRef = useRef(0)
  const touchStartPageYRef = useRef<number | null>(null)
  const lastTouchDyRef = useRef(0)
  const touchTriggeredRef = useRef<'none' | 'earlier' | 'later'>('none')
  const prevActiveRef = useRef(-1)
  const waveSeqRef = useRef(0)
  const syncSeqRef = useRef(0)

  const isUserScrollingRef = useRef(false)
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryCountRef = useRef(0)
  const activeLineRef = useRef(activeLine)
  const lyricLinesRef = useRef(lyricLines)
  activeLineRef.current = activeLine
  lyricLinesRef.current = lyricLines

  const [viewportHeight, setViewportHeight] = useState(260)
  const viewportHeightRef = useRef(260)
  viewportHeightRef.current = viewportHeight
  const [isBrowsing, setIsBrowsing] = useState(false)
  const [wave, setWave] = useState<CascadeWave | null>(null)
  const [cancelWaveId, setCancelWaveId] = useState(0)
  const [activeProgressSync, setActiveProgressSync] = useState<{ line: number, sync: string }>({ line: -1, sync: '0:0' })

  const hasLyrics = lyricLines.length > 0
  useEffect(() => {
    onHasLyricsChange?.(hasLyrics)
  }, [hasLyrics, onHasLyricsChange])

  // Calibrated to 1920x1080 BYD dpScale (1.3x): prevents 1-char CJK orphan wraps while staying bold & clear
  const fontSize = useMemo(() => {
    const raw = (compact ? verticalSettingSize : horizontalSettingSize) / 10
    const scaled = Math.round(raw * 0.86)
    return Math.max(13, Math.min(compact ? 22 : 25, scaled))
  }, [compact, verticalSettingSize, horizontalSettingSize])

  const topSpacerHeight = useMemo(
    () => Math.max(20, Math.round(viewportHeight * 0.18)),
    [viewportHeight],
  )
  const bottomSpacerHeight = useMemo(
    () => Math.max(68, Math.round(viewportHeight * 0.44)) + bottomInset,
    [viewportHeight, bottomInset],
  )

  const syncActiveSweep = useCallback((idx: number, currentTimeMs?: number) => {
    if (idx < 0 || idx >= lyricLinesRef.current.length) return
    const curLine = lyricLinesRef.current[idx]
    const durMs = computeEffectiveLineDurationMs(lyricLinesRef.current, idx)
    const nowMs = currentTimeMs ?? (playerState.progress.nowPlayTime * 1000)
    const deltaMs = nowMs - curLine.time
    // On normal sequential line transition (within 550ms of line start), start sweep crisply at 0
    const initialProg = (currentTimeMs == null && deltaMs >= -350 && deltaMs <= 550)
      ? 0
      : Math.max(0, Math.min(0.98, deltaMs / durMs))
    syncSeqRef.current += 1
    setActiveProgressSync({ line: idx, sync: `${syncSeqRef.current}:${initialProg.toFixed(4)}` })
  }, [])

  // Snap feathered sweep immediately to whichever lyric line owns the seeked timestamp
  useEffect(() => {
    const handleExternalSeek = (timeSec: number) => {
      const lines = lyricLinesRef.current
      if (!lines.length) return
      const timeMs = timeSec * 1000
      let targetIdx = -1
      for (let i = lines.length - 1; i >= 0; i--) {
        if (timeMs >= lines[i].time - 200) {
          targetIdx = i
          break
        }
      }
      if (targetIdx >= 0) {
        syncActiveSweep(targetIdx, timeMs)
      }
    }
    global.app_event.on('setProgress', handleExternalSeek)
    return () => {
      global.app_event.off('setProgress', handleExternalSeek)
    }
  }, [syncActiveSweep])

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height)
    if (h > 40) {
      setViewportHeight(prev => (Math.abs(h - prev) > 8 ? h : prev))
    }
  }, [])

  const handleMeasureLine = useCallback((index: number, y: number, height: number) => {
    lineLayoutsRef.current[index] = { y, height }
  }, [])

  const handleScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y
    lastScrollYRef.current = y
    if (isUserScrollingRef.current) {
      const delta = y - dragStartYRef.current
      if (delta < -14 && touchTriggeredRef.current !== 'earlier') {
        // Scrolled upward toward earlier lyrics -> reveal feathered bottom dock
        touchTriggeredRef.current = 'earlier'
        onRevealDock?.()
      } else if (delta > 32 && touchTriggeredRef.current !== 'later') {
        // Scrolled further downward into upcoming lyrics -> tuck dock away
        touchTriggeredRef.current = 'later'
        onDismissDock?.()
      }
    }
  }, [onRevealDock, onDismissDock])

  // Passive touch observer so pulling down toward earlier lyrics works even when ScrollView is already at y=0
  const handleTouchStart = useCallback((e: GestureResponderEvent) => {
    touchStartPageYRef.current = e.nativeEvent.pageY
    lastTouchDyRef.current = 0
    touchTriggeredRef.current = 'none'
  }, [])

  const handleTouchMove = useCallback((e: GestureResponderEvent) => {
    if (touchStartPageYRef.current == null) return
    const dy = e.nativeEvent.pageY - touchStartPageYRef.current
    lastTouchDyRef.current = dy
    if (dy > 26 && touchTriggeredRef.current !== 'earlier') {
      touchTriggeredRef.current = 'earlier'
      onRevealDock?.()
    } else if (dy < -44 && touchTriggeredRef.current !== 'later') {
      touchTriggeredRef.current = 'later'
      onDismissDock?.()
    }
  }, [onRevealDock, onDismissDock])

  const handleTouchEnd = useCallback(() => {
    touchStartPageYRef.current = null
  }, [])

  const scrollToLine = useCallback((targetIndex: number, animated = true, triggerWave = false) => {
    if (targetIndex < 0 || targetIndex >= lyricLinesRef.current.length) return

    const vh = viewportHeightRef.current
    if (useCascadeScroll && scrollViewRef.current) {
      const box = lineLayoutsRef.current[targetIndex]
      if (!box) return
      const anchorOffset = Math.round(vh * 0.22)
      const targetY = Math.max(0, box.y - anchorOffset)
      const prevY = lastScrollYRef.current
      const rawDelta = targetY - prevY

      if (triggerWave && animated && Math.abs(rawDelta) >= 3) {
        const clampedDelta = Math.max(-vh * 0.85, Math.min(vh * 0.85, rawDelta))
        const dir: 1 | -1 = rawDelta >= 0 ? 1 : -1
        waveSeqRef.current += 1
        setWave({
          id: waveSeqRef.current,
          targetY,
          deltaY: clampedDelta,
          anchorIndex: targetIndex,
          direction: dir,
        })
      } else {
        lastScrollYRef.current = targetY
        scrollViewRef.current.scrollTo({ y: targetY, animated })
      }
      return
    }

    if (flatListRef.current) {
      try {
        flatListRef.current.scrollToIndex({
          index: targetIndex,
          animated,
          viewPosition: 0.25,
        })
      } catch {}
    }
  }, [useCascadeScroll])

  useLayoutEffect(() => {
    if (!wave || !useCascadeScroll || !scrollViewRef.current) return
    lastScrollYRef.current = wave.targetY
    scrollViewRef.current.scrollTo({ y: wave.targetY, animated: false })
  }, [wave, useCascadeScroll])

  useEffect(() => {
    lineLayoutsRef.current = {}
    lastScrollYRef.current = 0
    prevActiveRef.current = -1
    isUserScrollingRef.current = false
    setIsBrowsing(false)
    setWave(null)
    retryCountRef.current = 0
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current)
      resumeTimerRef.current = null
    }
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
    if (!lyricLines.length) return
    const timer = setTimeout(() => {
      const idx = activeLineRef.current
      if (idx >= 0) {
        scrollToLine(idx, false, false)
        syncActiveSweep(idx)
      }
    }, 90)
    return () => { clearTimeout(timer) }
  }, [lyricLines, scrollToLine, syncActiveSweep])

  useEffect(() => {
    retryCountRef.current = 0
    const prev = prevActiveRef.current
    prevActiveRef.current = activeLine
    if (activeLine < 0) return
    syncActiveSweep(activeLine)
    if (isUserScrollingRef.current) return
    const shouldWave = prev >= 0 && prev !== activeLine
    scrollToLine(activeLine, true, shouldWave)
  }, [activeLine, activeText, scrollToLine, syncActiveSweep])

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current) {
        clearTimeout(resumeTimerRef.current)
        resumeTimerRef.current = null
      }
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current)
        retryTimerRef.current = null
      }
    }
  }, [])

  const handleScrollBeginDrag = useCallback(() => {
    isUserScrollingRef.current = true
    dragStartYRef.current = lastScrollYRef.current
    touchTriggeredRef.current = 'none'
    setIsBrowsing(true)
    setCancelWaveId(id => id + 1)
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current)
      resumeTimerRef.current = null
    }
    // At y=0 on Android, ScrollView intercepts pull-down after touchSlop (~8dp) and cancels JS touchMove
    // before dy>26; detect downward pull directly here without conflicting with lyric taps.
    if (lastScrollYRef.current <= 2 && lastTouchDyRef.current > 4) {
      touchTriggeredRef.current = 'earlier'
      onRevealDock?.()
    }
  }, [onRevealDock])

  const handleMomentumBegin = useCallback(() => {
    isUserScrollingRef.current = true
    setIsBrowsing(true)
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current)
      resumeTimerRef.current = null
    }
  }, [])

  const handleScrollEndDrag = useCallback(() => {
    if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current)
    resumeTimerRef.current = setTimeout(() => {
      resumeTimerRef.current = null
      isUserScrollingRef.current = false
      setIsBrowsing(false)
      const current = activeLineRef.current
      if (playerState.isPlay && current >= 0) {
        scrollToLine(current, true, true)
      }
    }, 2400)
  }, [scrollToLine])

  const handleSeek = useCallback((timeSec: number, idx: number) => {
    if (!Number.isFinite(timeSec) || timeSec < 0) return
    isUserScrollingRef.current = false
    setIsBrowsing(false)
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current)
      resumeTimerRef.current = null
    }
    syncActiveSweep(idx, timeSec * 1000)
    global.app_event.setProgress(timeSec)
    scrollToLine(idx, true, true)
  }, [scrollToLine, syncActiveSweep])

  const handleScrollToIndexFailed: NonNullable<FlatListType['onScrollToIndexFailed']> = useCallback((info) => {
    const fallbackOffset = Math.max(0, topSpacerHeight + info.averageItemLength * info.index - viewportHeight * 0.25)
    flatListRef.current?.scrollToOffset({ offset: fallbackOffset, animated: false })
    if (retryCountRef.current >= 2) return
    retryCountRef.current += 1
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null
      scrollToLine(info.index, true, false)
    }, 100)
  }, [scrollToLine, topSpacerHeight, viewportHeight])

  const renderFlatItem: NonNullable<FlatListType['renderItem']> = useCallback(({ item, index }) => {
    const isAct = index === activeLine
    const dist = activeLine < 0 ? Math.min(3, index) : Math.min(3, Math.abs(index - activeLine))
    const durMs = isAct ? computeEffectiveLineDurationMs(lyricLines, index) : 4000
    return (
      <AppleLyricLine
        line={item}
        index={index}
        dist={dist}
        isActive={isAct}
        isPast={activeLine >= 0 && index < activeLine}
        isBrowsing={isBrowsing}
        isPlaying={isAct && settledIsPlay}
        playbackRate={playbackRate}
        lineDurationMs={durMs}
        progressSync={isAct && activeProgressSync.line === index ? activeProgressSync.sync : '0:0'}
        fontSize={fontSize}
        align={lyricAlign}
        compact={compact}
        isDark={palette.isDark}
        inkColor={palette.ink}
        subColor={palette.inkSub}
        pressBg={palette.surfaceCard}
        wave={null}
        cancelWaveId={cancelWaveId}
        onSeek={handleSeek}
      />
    )
  }, [activeLine, lyricLines, isBrowsing, settledIsPlay, playbackRate, activeProgressSync, fontSize, lyricAlign, compact, palette.isDark, palette.ink, palette.inkSub, palette.surfaceCard, cancelWaveId, handleSeek])

  const headerSpacer = useMemo(() => (
    <View style={{ minHeight: topSpacerHeight, justifyContent: 'flex-end' }}>
      {firstLineTime > 1200 ? <IntroDotsSlot firstLineTime={firstLineTime} color={palette.ink} /> : null}
    </View>
  ), [topSpacerHeight, firstLineTime, palette.ink])

  const footerSpacer = useMemo(() => (
    <View style={{ height: bottomSpacerHeight }} />
  ), [bottomSpacerHeight])

  return (
    <View
      style={styles.wrapper}
      onLayout={handleLayout}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {lyricLines.length === 0
        ? (
          <View style={styles.emptyBox}>
            <AppleIcon name="lyrics" size={32} color={palette.inkMuted} />
            <Text size={compact ? 12.5 : 14} color={palette.inkMuted} style={styles.emptyText}>
              暂无歌词
            </Text>
          </View>
          )
        : useCascadeScroll
          ? (
            <ScrollView
              ref={scrollViewRef}
              contentContainerStyle={{ paddingHorizontal: compact ? 14 : 24 }}
              showsVerticalScrollIndicator={false}
              fadingEdgeLength={108}
              onScroll={handleScroll}
              scrollEventThrottle={16}
              onScrollBeginDrag={handleScrollBeginDrag}
              onScrollEndDrag={handleScrollEndDrag}
              onMomentumScrollBegin={handleMomentumBegin}
              onMomentumScrollEnd={handleScrollEndDrag}
            >
              {headerSpacer}
              {lyricLines.map((item, index) => {
                const isAct = index === activeLine
                const dist = activeLine < 0 ? Math.min(3, index) : Math.min(3, Math.abs(index - activeLine))
                const durMs = isAct ? computeEffectiveLineDurationMs(lyricLines, index) : 4000
                return (
                  <AppleLyricLine
                    key={`${index}_${item.time}`}
                    line={item}
                    index={index}
                    dist={dist}
                    isActive={isAct}
                    isPast={activeLine >= 0 && index < activeLine}
                    isBrowsing={isBrowsing}
                    isPlaying={isAct && settledIsPlay}
                    playbackRate={playbackRate}
                    lineDurationMs={durMs}
                    progressSync={isAct && activeProgressSync.line === index ? activeProgressSync.sync : '0:0'}
                    fontSize={fontSize}
                    align={lyricAlign}
                    compact={compact}
                    isDark={palette.isDark}
                    inkColor={palette.ink}
                    subColor={palette.inkSub}
                    pressBg={palette.surfaceCard}
                    wave={wave}
                    cancelWaveId={cancelWaveId}
                    onMeasure={handleMeasureLine}
                    onSeek={handleSeek}
                  />
                )
              })}
              {footerSpacer}
            </ScrollView>
            )
          : (
            <FlatList
              ref={flatListRef}
              data={lyricLines}
              keyExtractor={(item, idx) => `${idx}_${item.time}`}
              renderItem={renderFlatItem}
              contentContainerStyle={{ paddingHorizontal: compact ? 14 : 24 }}
              showsVerticalScrollIndicator={false}
              ListHeaderComponent={headerSpacer}
              ListFooterComponent={footerSpacer}
              onScroll={handleScroll}
              scrollEventThrottle={16}
              onScrollBeginDrag={handleScrollBeginDrag}
              onScrollEndDrag={handleScrollEndDrag}
              onMomentumScrollBegin={handleMomentumBegin}
              onMomentumScrollEnd={handleScrollEndDrag}
              onScrollToIndexFailed={handleScrollToIndexFailed}
              fadingEdgeLength={108}
              initialNumToRender={16}
              maxToRenderPerBatch={16}
              windowSize={7}
            />
            )}
    </View>
  )
})

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    width: '100%',
    minHeight: 0,
  },
  lineTouchWrap: {
    paddingHorizontal: 8,
    position: 'relative',
  },
  linePressPill: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 14,
  },
  introDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingBottom: 14,
  },
  introDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  emptyText: {
    fontWeight: '600',
  },
})
