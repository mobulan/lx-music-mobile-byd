import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Easing,
  findNodeHandle,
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
import { getEffectiveLyricOffsetMs, type Line, useLrcPlay, useLrcSet } from '@/plugins/lyric'
import { getPosition } from '@/plugins/player'
import { useSettingValue } from '@/store/setting/hook'
import { usePlayerMusicInfo, useProgress } from '@/store/player/hook'
import { AppleIcon } from '@/components/common/AppleIcon'
import { AppleLyricText } from '@/components/common/AppleLyricText'
import { BlurBox, isHardwareBlurSupported } from '@/components/common/BlurBox'
import Text from '@/components/common/Text'
import playerState from '@/store/player/state'
import { setSpText } from '@/utils/pixelRatio'
import { cancelCascadeScrollLyric, cascadeScrollLyric } from '@/utils/nativeModules/utils'
import { useApplePalette } from './AmbientBackdrop'
import { useSettledIsPlay } from './AppleControls'
import { type LineWordTiming, mapLxLyricWordTimings, WORD_SWEEP_TAIL_MS } from './lxLyricParser'

type FlatListType = FlatListProps<Line>
type LyricAlign = 'left' | 'center' | 'right'

const MAX_SCROLLVIEW_LINES = 220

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

const getLineDurationMs = (
  lines: Line[],
  wordTimingsMap: Array<LineWordTiming | null>,
  index: number,
): number => {
  const wt = wordTimingsMap[index]
  if (wt && wt.totalMs > 0) {
    return Math.max(400, wt.totalMs + WORD_SWEEP_TAIL_MS)
  }
  return computeEffectiveLineDurationMs(lines, index)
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
  const show = firstLineTime > 1200 && (nowPlayTime * 1000 + getEffectiveLyricOffsetMs()) < firstLineTime - 1200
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
  wordTimings: string
  fontSize: number
  align: LyricAlign
  compact: boolean
  isDark: boolean
  inkColor: string
  subColor: string
  pressBg: string
  onSeek: (timeSec: number, index: number) => void
}

/**
 * Pure, rock-steady lyric row:
 * - Zero horizontal center-scale wiggle (left margin stays pixel-locked like Apple Music)
 * - Zero per-row JS wave timers (cascade wave runs atomically on Android UI thread via LyricCascadeHelper)
 * - 60fps native feathered sweep + upward float on active line via AppleLyricText
 */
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
  wordTimings,
  fontSize,
  align,
  compact,
  isDark,
  inkColor,
  subColor,
  pressBg,
  onSeek,
}: LineRowProps) => {
  const pressScale = useRef(new Animated.Value(1)).current
  const pressBgOpacity = useRef(new Animated.Value(0)).current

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

  const rowOpacity = useRef(new Animated.Value(targetOpacity)).current
  const prevTargetOpacityRef = useRef(targetOpacity)

  useEffect(() => {
    if (prevTargetOpacityRef.current === targetOpacity) return
    prevTargetOpacityRef.current = targetOpacity
    rowOpacity.stopAnimation()
    // Snap immediately to 1.0 when activating (AppleLyricText sweeps smoothly from unsung 0.42 -> 1.0)
    // and smoothly ease outgoing/distance opacity transitions over 240ms to eliminate harsh brightness pops.
    if (isActive) {
      rowOpacity.setValue(1)
    } else {
      Animated.timing(rowOpacity, {
        toValue: targetOpacity,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start()
    }
    return () => { rowOpacity.stopAnimation() }
  }, [targetOpacity, isActive, rowOpacity])

  const unsungColor = isDark ? 'rgba(255,255,255,0.42)' : 'rgba(21,24,31,0.36)'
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

  return (
    <View collapsable={false}>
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
              transform: [{ scale: pressScale }],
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
          <Animated.View style={{ opacity: rowOpacity }}>
            <BlurBox blurRadius={blurRadius}>
              <AppleLyricText
                text={line.text}
                fontSizeDp={scaledFontDp}
                fallbackTextSize={fontSize}
                lineHeightDp={mainLineHeight}
                fontBold
                textAlign={align}
                liftDp={2.6}
                activeColor={inkColor}
                // Non-active rows draw at full inkColor so parent Animated rowOpacity is the single opacity source (zero double-dim)
                inactiveColor={isActive ? unsungColor : inkColor}
                glowColor={glowColor}
                isActive={isActive}
                isPlaying={isActive && isPlaying}
                lineDurationMs={lineDurationMs}
                playbackRate={playbackRate}
                progressSync={progressSync}
                wordTimings={wordTimings}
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
    prev.wordTimings === next.wordTimings &&
    prev.fontSize === next.fontSize &&
    prev.align === next.align &&
    prev.compact === next.compact &&
    prev.isDark === next.isDark &&
    prev.inkColor === next.inkColor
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
  const musicInfo = usePlayerMusicInfo()
  const lyricLines = useLrcSet()
  const { line: rawActiveLine, text: activeText } = useLrcPlay()
  const settledIsPlay = useSettledIsPlay()
  const playbackRate = useSettingValue('player.playbackRate') || 1
  const verticalSettingSize = useSettingValue('playDetail.vertical.style.lrcFontSize')
  const horizontalSettingSize = useSettingValue('playDetail.horizontal.style.lrcFontSize')
  const lyricAlign = useSettingValue('playDetail.style.align') || 'left'

  const wordTimingsMap = useMemo(
    () => mapLxLyricWordTimings(musicInfo.lxlrc, lyricLines),
    [musicInfo.lxlrc, lyricLines],
  )
  const wordTimingsMapRef = useRef(wordTimingsMap)
  wordTimingsMapRef.current = wordTimingsMap

  const firstLineTime = lyricLines.length > 0 ? lyricLines[0].time : 0
  // Gate line 0 during instrumental intros even when lrc-file-parser emits onPlay(0, text) at t=0
  const [introGated, setIntroGated] = useState(false)
  const [introSeekRev, setIntroSeekRev] = useState(0)

  useEffect(() => {
    if (rawActiveLine !== 0 || firstLineTime <= 800) {
      setIntroGated(false)
      return
    }
    const offsetMs = getEffectiveLyricOffsetMs()
    const nowMs = playerState.progress.nowPlayTime * 1000 + offsetMs
    const remainMs = firstLineTime - nowMs
    if (remainMs <= 350) {
      setIntroGated(false)
      return
    }
    setIntroGated(true)
    if (!settledIsPlay) return
    let cancelled = false
    const rate = playbackRate > 0.1 ? playbackRate : 1
    let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      if (!cancelled) setIntroGated(false)
    }, Math.max(30, Math.round((remainMs - 60) / rate)))

    // Refine intro un-gate timer once against exact native ExoPlayer position
    // to eliminate up to ~1s polling quantization from playerState.progress.nowPlayTime.
    const expectedId = playerState.musicInfo.id
    void getPosition().then((posSec) => {
      if (cancelled) return
      const loadedTrackId = global.lx.playerTrackId ?? ''
      if (expectedId && !loadedTrackId.startsWith(`${expectedId}__//`)) return
      const exactRemainMs = firstLineTime - (posSec * 1000 + getEffectiveLyricOffsetMs())
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      if (exactRemainMs <= 120) {
        setIntroGated(false)
        return
      }
      timer = setTimeout(() => {
        if (!cancelled) setIntroGated(false)
      }, Math.max(16, Math.round((exactRemainMs - 40) / rate)))
    }).catch(() => {})

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [rawActiveLine, firstLineTime, settledIsPlay, playbackRate, lyricLines, introSeekRev])

  const activeLine = (rawActiveLine === 0 && introGated) ? -1 : rawActiveLine

  const useCascadeScroll = lyricLines.length > 0 && lyricLines.length <= MAX_SCROLLVIEW_LINES

  const scrollViewRef = useRef<ScrollView>(null)
  const linesBoxRef = useRef<View>(null)
  const flatListRef = useRef<FlatList<Line>>(null)
  const lastScrollYRef = useRef(0)
  const dragStartYRef = useRef(0)
  const touchStartPageYRef = useRef<number | null>(null)
  const lastTouchDyRef = useRef(0)
  const touchTriggeredRef = useRef<'none' | 'earlier' | 'later'>('none')
  const prevActiveRef = useRef(-1)
  const syncSeqRef = useRef(0)
  const recentSeekRef = useRef<{ timeMs: number, at: number } | null>(null)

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

  const syncActiveSweep = useCallback((idx: number, currentTimeMs?: number, isSequentialAdvance = false) => {
    const lines = lyricLinesRef.current
    if (idx < 0 || idx >= lines.length) return
    const curLine = lines[idx]
    const timings = wordTimingsMapRef.current
    const durMs = getLineDurationMs(lines, timings, idx)
    const offsetMs = getEffectiveLyricOffsetMs()
    const nowMs = currentTimeMs ?? (playerState.progress.nowPlayTime * 1000 + offsetMs)
    const deltaMs = nowMs - curLine.time
    // Sequential line transitions triggered by lrc-file-parser's rAF clock start crisply at 0
    // (avoiding 1s nowPlayTime polling quantization jitter).
    const initialProg = (currentTimeMs == null && (isSequentialAdvance || (deltaMs >= -350 && deltaMs <= 550)))
      ? 0
      : Math.max(0, Math.min(0.98, deltaMs / durMs))
    syncSeqRef.current += 1
    setActiveProgressSync({ line: idx, sync: `${syncSeqRef.current}:${initialProg.toFixed(4)}` })

    // When opening lyrics mid-line with beat-exact word timings, refine to exact native audio position
    if (currentTimeMs == null && !isSequentialAdvance && timings[idx]) {
      const expectedId = playerState.musicInfo.id
      void getPosition().then((posSec) => {
        if (activeLineRef.current !== idx || lyricLinesRef.current !== lines) return
        const loadedTrackId = global.lx.playerTrackId ?? ''
        if (expectedId && !loadedTrackId.startsWith(`${expectedId}__//`)) return
        const exactDelta = posSec * 1000 + getEffectiveLyricOffsetMs() - curLine.time
        if (exactDelta < -250) return
        const exactProg = Math.max(0, Math.min(0.98, exactDelta / durMs))
        syncSeqRef.current += 1
        setActiveProgressSync({ line: idx, sync: `${syncSeqRef.current}:${exactProg.toFixed(4)}` })
      }).catch(() => {})
    }
  }, [])

  // Snap feathered sweep immediately to whichever lyric line owns the seeked timestamp
  useEffect(() => {
    const handleExternalSeek = (timeSec: number) => {
      const lines = lyricLinesRef.current
      if (!lines.length) return
      const timeMs = timeSec * 1000 + getEffectiveLyricOffsetMs()
      recentSeekRef.current = { timeMs, at: Date.now() }
      setIntroSeekRev(v => v + 1)
      let targetIdx = -1
      for (let i = lines.length - 1; i >= 0; i--) {
        if (timeMs >= lines[i].time - 5) {
          targetIdx = i
          break
        }
      }
      if (targetIdx >= 0) {
        syncActiveSweep(targetIdx, timeMs, false)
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

  const handleScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y
    lastScrollYRef.current = y
    if (isUserScrollingRef.current) {
      const delta = y - dragStartYRef.current
      if (delta < -14 && touchTriggeredRef.current !== 'earlier') {
        touchTriggeredRef.current = 'earlier'
        onRevealDock?.()
      } else if (delta > 32 && touchTriggeredRef.current !== 'later') {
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

  const cancelNativeWave = useCallback((immediate = false) => {
    const boxTag = findNodeHandle(linesBoxRef.current)
    if (boxTag != null) {
      cancelCascadeScrollLyric(boxTag, immediate)
    }
  }, [])

  const scrollToLine = useCallback((targetIndex: number, animated = true, triggerWave = false) => {
    if (targetIndex < 0 || targetIndex >= lyricLinesRef.current.length) return

    if (useCascadeScroll && scrollViewRef.current && linesBoxRef.current) {
      const svTag = findNodeHandle(scrollViewRef.current)
      const boxTag = findNodeHandle(linesBoxRef.current)
      if (svTag != null && boxTag != null) {
        cascadeScrollLyric(svTag, boxTag, targetIndex, 0.22, animated && triggerWave)
        return
      }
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

  // Reset scroll cleanly when song lyrics change
  useEffect(() => {
    cancelNativeWave(true)
    lastScrollYRef.current = 0
    prevActiveRef.current = -1
    isUserScrollingRef.current = false
    setIsBrowsing(false)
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
      } else {
        scrollViewRef.current?.scrollTo({ y: 0, animated: false })
      }
    }, 90)
    return () => { clearTimeout(timer) }
  }, [lyricLines, scrollToLine, syncActiveSweep, cancelNativeWave])

  // Atomic UI-thread cascade on active line change (zero 1-frame snap or jitter)
  useEffect(() => {
    retryCountRef.current = 0
    const prev = prevActiveRef.current
    prevActiveRef.current = activeLine
    if (activeLine < 0) return
    const recentSeek = recentSeekRef.current
    const isPostSeek = recentSeek != null && (Date.now() - recentSeek.at) < 900
    if (isPostSeek) {
      // Preserve exact mid-line seek progress instead of treating seek to prev+1 as a sequential 0% start
      syncActiveSweep(activeLine, recentSeek.timeMs, false)
    } else {
      const isSequentialAdvance = prev >= 0 && activeLine === prev + 1
      syncActiveSweep(activeLine, undefined, isSequentialAdvance)
    }
    if (isUserScrollingRef.current) return
    const shouldWave = prev >= 0 && prev !== activeLine
    scrollToLine(activeLine, true, shouldWave)
  }, [activeLine, activeText, scrollToLine, syncActiveSweep])

  useEffect(() => {
    return () => {
      cancelNativeWave(true)
      if (resumeTimerRef.current) {
        clearTimeout(resumeTimerRef.current)
        resumeTimerRef.current = null
      }
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current)
        retryTimerRef.current = null
      }
    }
  }, [cancelNativeWave])

  const handleScrollBeginDrag = useCallback(() => {
    isUserScrollingRef.current = true
    dragStartYRef.current = lastScrollYRef.current
    touchTriggeredRef.current = 'none'
    setIsBrowsing(true)
    cancelNativeWave(false)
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
  }, [onRevealDock, cancelNativeWave])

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
    const offsetMs = getEffectiveLyricOffsetMs()
    const lines = lyricLinesRef.current
    const nextLine = lines[idx + 1]
    const gapMs = nextLine ? Math.max(0, nextLine.time - timeSec * 1000) : 1000
    // Add bounded positive epsilon so ExoPlayer MP3/AAC frame-aligned seeks (~5-26ms early)
    // never land below lines[idx].time and bounce back to idx - 1.
    const seekEpsSec = Math.min(0.03, (gapMs * 0.4) / 1000)
    const maxSec = playerState.progress.maxPlayTime
    const rawAudioSeekSec = Math.max(0, timeSec - offsetMs / 1000 + seekEpsSec)
    const audioSeekSec = maxSec > 0 ? Math.min(rawAudioSeekSec, Math.max(0, maxSec - 0.1)) : rawAudioSeekSec
    const targetLyricMs = audioSeekSec * 1000 + offsetMs
    recentSeekRef.current = { timeMs: targetLyricMs, at: Date.now() }
    global.app_event.setProgress(audioSeekSec)
    scrollToLine(idx, true, true)
  }, [scrollToLine])

  const handleScrollToIndexFailed: NonNullable<FlatListType['onScrollToIndexFailed']> = useCallback((info) => {
    const fallbackOffset = Math.max(0, topSpacerHeight + info.averageItemLength * info.index - viewportHeightRef.current * 0.25)
    flatListRef.current?.scrollToOffset({ offset: fallbackOffset, animated: false })
    if (retryCountRef.current >= 2) return
    retryCountRef.current += 1
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null
      scrollToLine(info.index, true, false)
    }, 100)
  }, [scrollToLine, topSpacerHeight])

  const renderFlatItem: NonNullable<FlatListType['renderItem']> = useCallback(({ item, index }) => {
    const isAct = index === activeLine
    const dist = activeLine < 0 ? Math.min(3, index) : Math.min(3, Math.abs(index - activeLine))
    const durMs = isAct ? getLineDurationMs(lyricLines, wordTimingsMap, index) : 4000
    const wtEncoded = isAct ? (wordTimingsMap[index]?.encoded ?? '') : ''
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
        wordTimings={wtEncoded}
        fontSize={fontSize}
        align={lyricAlign}
        compact={compact}
        isDark={palette.isDark}
        inkColor={palette.ink}
        subColor={palette.inkSub}
        pressBg={palette.surfaceCard}
        onSeek={handleSeek}
      />
    )
  }, [activeLine, lyricLines, wordTimingsMap, isBrowsing, settledIsPlay, playbackRate, activeProgressSync, fontSize, lyricAlign, compact, palette.isDark, palette.ink, palette.inkSub, palette.surfaceCard, handleSeek])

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
              <View ref={linesBoxRef} collapsable={false}>
                {lyricLines.map((item, index) => {
                  const isAct = index === activeLine
                  const dist = activeLine < 0 ? Math.min(3, index) : Math.min(3, Math.abs(index - activeLine))
                  const durMs = isAct ? getLineDurationMs(lyricLines, wordTimingsMap, index) : 4000
                  const wtEncoded = isAct ? (wordTimingsMap[index]?.encoded ?? '') : ''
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
                      wordTimings={wtEncoded}
                      fontSize={fontSize}
                      align={lyricAlign}
                      compact={compact}
                      isDark={palette.isDark}
                      inkColor={palette.ink}
                      subColor={palette.inkSub}
                      pressBg={palette.surfaceCard}
                      onSeek={handleSeek}
                    />
                  )
                })}
              </View>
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
