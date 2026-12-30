import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Easing,
  FlatList,
  type FlatListProps,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  View,
} from 'react-native'
import { type Line, useLrcPlay, useLrcSet } from '@/plugins/lyric'
import { useSettingValue } from '@/store/setting/hook'
import { useProgress } from '@/store/player/hook'
import { AppleIcon } from '@/components/common/AppleIcon'
import { BlurBox, isHardwareBlurSupported } from '@/components/common/BlurBox'
import Text from '@/components/common/Text'
import playerState from '@/store/player/state'
import { setSpText } from '@/utils/pixelRatio'
import { useApplePalette } from './AmbientBackdrop'

type FlatListType = FlatListProps<Line>
type LyricAlign = 'left' | 'center' | 'right'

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
                outputRange: i === 1 ? [0.35, 0.85, 0.35] : [0.22 + i * 0.14, 0.65, 0.22 + (2 - i) * 0.14],
              }),
              transform: [{
                scale: pulse.interpolate({
                  inputRange: [0, 0.5, 1],
                  outputRange: i === 1 ? [0.92, 1.12, 0.92] : [0.9, 1.05, 0.9],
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
  dist: number
  isActive: boolean
  isPast: boolean
  isBrowsing: boolean
  fontSize: number
  align: LyricAlign
  compact: boolean
  inkColor: string
  subColor: string
  pressBg: string
  onSeek: (timeSec: number) => void
}

const AppleLyricLine = memo(({
  line,
  dist,
  isActive,
  isPast,
  isBrowsing,
  fontSize,
  align,
  compact,
  inkColor,
  subColor,
  pressBg,
  onSeek,
}: LineRowProps) => {
  const pressScale = useRef(new Animated.Value(1)).current
  const pressBgOpacity = useRef(new Animated.Value(0)).current

  const subSize = Math.max(12, Math.round(fontSize * 0.72))
  const mainLineHeight = Math.round(setSpText(fontSize) * 1.38)
  const subLineHeight = Math.round(setSpText(subSize) * 1.34)

  const blurRadius = useMemo(() => {
    if (!isHardwareBlurSupported || isActive || isBrowsing) return 0
    if (dist === 1) return 1.5
    if (dist === 2) return 2.5
    return 3.4
  }, [isActive, isBrowsing, dist])

  const targetOpacity = useMemo(() => {
    if (isActive) return 1
    if (isBrowsing) return 0.84
    if (isHardwareBlurSupported) {
      if (isPast) return dist === 1 ? 0.34 : 0.24
      return dist === 1 ? 0.58 : (dist === 2 ? 0.44 : 0.34)
    }
    // Android <= 11 graceful opacity depth fallback
    if (isPast) return dist === 1 ? 0.32 : 0.22
    return dist === 1 ? 0.56 : (dist === 2 ? 0.40 : 0.28)
  }, [isActive, isBrowsing, isPast, dist])

  const handlePressIn = useCallback(() => {
    Animated.parallel([
      Animated.timing(pressScale, {
        toValue: 0.95,
        duration: 110,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(pressBgOpacity, {
        toValue: 1,
        duration: 110,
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
    <Pressable
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={() => { onSeek(line.time / 1000) }}
    >
      <Animated.View
        style={[
          styles.lineTouchWrap,
          {
            paddingVertical: compact ? 7.5 : 10,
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
        <BlurBox
          blurRadius={blurRadius}
          style={{
            opacity: targetOpacity,
            transform: [{ scale: isActive ? 1 : 0.98 }],
          }}
        >
          <Text
            size={fontSize}
            color={inkColor}
            style={{
              fontWeight: isActive ? '700' : '600',
              lineHeight: mainLineHeight,
              textAlign: align,
              letterSpacing: isActive ? -0.25 : 0,
            }}
            textBreakStrategy="simple"
          >
            {line.text}
          </Text>
          {line.extendedLyrics.map((ext, idx) => (
            <Text
              key={idx}
              size={subSize}
              color={isActive ? inkColor : subColor}
              style={{
                marginTop: 4,
                fontWeight: isActive ? '600' : '500',
                lineHeight: subLineHeight,
                textAlign: align,
                opacity: isActive ? 0.86 : 0.78,
              }}
              textBreakStrategy="simple"
            >
              {ext}
            </Text>
          ))}
        </BlurBox>
      </Animated.View>
    </Pressable>
  )
}, (prev, next) => {
  return (
    prev.line === next.line &&
    prev.dist === next.dist &&
    prev.isActive === next.isActive &&
    prev.isPast === next.isPast &&
    prev.isBrowsing === next.isBrowsing &&
    prev.fontSize === next.fontSize &&
    prev.align === next.align &&
    prev.compact === next.compact &&
    prev.inkColor === next.inkColor
  )
})

export default memo(({
  compact = false,
  bottomInset = 0,
  onTapBlank,
  onUserInteract,
}: {
  compact?: boolean
  bottomInset?: number
  onTapBlank?: () => void
  onUserInteract?: () => void
}) => {
  const palette = useApplePalette()
  const lyricLines = useLrcSet()
  const { line: activeLine } = useLrcPlay()
  const verticalSettingSize = useSettingValue('playDetail.vertical.style.lrcFontSize')
  const horizontalSettingSize = useSettingValue('playDetail.horizontal.style.lrcFontSize')
  const lyricAlign = useSettingValue('playDetail.style.align') || 'left'

  const flatListRef = useRef<FlatList<Line>>(null)
  const isUserScrollingRef = useRef(false)
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryCountRef = useRef(0)
  const activeLineRef = useRef(activeLine)
  const lyricLenRef = useRef(lyricLines.length)
  activeLineRef.current = activeLine
  lyricLenRef.current = lyricLines.length

  const [viewportHeight, setViewportHeight] = useState(260)
  const [isBrowsing, setIsBrowsing] = useState(false)

  const fontSize = useMemo(() => {
    const raw = (compact ? verticalSettingSize : horizontalSettingSize) / 10
    return Math.max(15, Math.min(compact ? 26 : 30, Math.round(raw)))
  }, [compact, verticalSettingSize, horizontalSettingSize])

  const topSpacerHeight = useMemo(
    () => Math.max(24, Math.round(viewportHeight * 0.22)),
    [viewportHeight],
  )
  const bottomSpacerHeight = useMemo(
    () => Math.max(48, Math.round(viewportHeight * 0.30)) + bottomInset,
    [viewportHeight, bottomInset],
  )

  const firstLineTime = lyricLines.length > 0 ? lyricLines[0].time : 0

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height)
    if (h > 40) {
      setViewportHeight(prev => (Math.abs(h - prev) > 8 ? h : prev))
    }
  }, [])

  const scrollToLine = useCallback((targetIndex: number, animated = true) => {
    if (!flatListRef.current || targetIndex < 0 || targetIndex >= lyricLenRef.current) return
    try {
      flatListRef.current.scrollToIndex({
        index: targetIndex,
        animated,
        viewPosition: 0.28,
      })
    } catch {}
  }, [])

  useEffect(() => {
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
      scrollToLine(Math.max(0, activeLineRef.current), false)
    }, 80)
    return () => { clearTimeout(timer) }
  }, [lyricLines, scrollToLine])

  useEffect(() => {
    retryCountRef.current = 0
    if (activeLine < 0 || isUserScrollingRef.current) return
    scrollToLine(activeLine, true)
  }, [activeLine, scrollToLine])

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
    setIsBrowsing(true)
    onUserInteract?.()
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current)
      resumeTimerRef.current = null
    }
  }, [onUserInteract])

  const handleScrollEndDrag = useCallback(() => {
    if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current)
    resumeTimerRef.current = setTimeout(() => {
      resumeTimerRef.current = null
      isUserScrollingRef.current = false
      setIsBrowsing(false)
      const current = activeLineRef.current
      if (playerState.isPlay && current >= 0) {
        scrollToLine(current, true)
      }
    }, 2400)
  }, [scrollToLine])

  const handleSeek = useCallback((timeSec: number) => {
    if (!Number.isFinite(timeSec) || timeSec < 0) return
    isUserScrollingRef.current = false
    setIsBrowsing(false)
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current)
      resumeTimerRef.current = null
    }
    onUserInteract?.()
    global.app_event.setProgress(timeSec)
  }, [onUserInteract])

  const handleScrollToIndexFailed: NonNullable<FlatListType['onScrollToIndexFailed']> = useCallback((info) => {
    const fallbackOffset = Math.max(0, topSpacerHeight + info.averageItemLength * info.index - viewportHeight * 0.28)
    flatListRef.current?.scrollToOffset({ offset: fallbackOffset, animated: false })
    if (retryCountRef.current >= 2) return
    retryCountRef.current += 1
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null
      scrollToLine(info.index, true)
    }, 100)
  }, [scrollToLine, topSpacerHeight, viewportHeight])

  const renderItem: NonNullable<FlatListType['renderItem']> = useCallback(({ item, index }) => {
    const dist = activeLine < 0 ? Math.min(3, index) : Math.min(3, Math.abs(index - activeLine))
    return (
      <AppleLyricLine
        line={item}
        dist={dist}
        isActive={index === activeLine}
        isPast={activeLine >= 0 && index < activeLine}
        isBrowsing={isBrowsing}
        fontSize={fontSize}
        align={lyricAlign}
        compact={compact}
        inkColor={palette.ink}
        subColor={palette.inkSub}
        pressBg={palette.surfaceCard}
        onSeek={handleSeek}
      />
    )
  }, [activeLine, isBrowsing, fontSize, lyricAlign, compact, palette.ink, palette.inkSub, palette.surfaceCard, handleSeek])

  const headerSpacer = useMemo(() => (
    <Pressable onPress={onTapBlank} style={{ minHeight: topSpacerHeight, justifyContent: 'flex-end' }}>
      {firstLineTime > 1200 ? <IntroDotsSlot firstLineTime={firstLineTime} color={palette.ink} /> : null}
    </Pressable>
  ), [topSpacerHeight, firstLineTime, palette.ink, onTapBlank])

  const footerSpacer = useMemo(() => (
    <Pressable onPress={onTapBlank} style={{ height: bottomSpacerHeight }} />
  ), [bottomSpacerHeight, onTapBlank])

  return (
    <View style={styles.wrapper} onLayout={handleLayout}>
      {lyricLines.length === 0
        ? (
          <Pressable style={styles.emptyBox} onPress={onTapBlank}>
            <AppleIcon name="lyrics" size={30} color={palette.inkMuted} />
            <Text size={compact ? 15 : 16.5} color={palette.inkMuted} style={styles.emptyText}>
              暂无歌词
            </Text>
          </Pressable>
          )
        : (
          <FlatList
            ref={flatListRef}
            data={lyricLines}
            keyExtractor={(item, idx) => `${idx}_${item.time}`}
            renderItem={renderItem}
            contentContainerStyle={{ paddingHorizontal: compact ? 16 : 32 }}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={headerSpacer}
            ListFooterComponent={footerSpacer}
            onScrollBeginDrag={handleScrollBeginDrag}
            onScrollEndDrag={handleScrollEndDrag}
            onMomentumScrollBegin={handleScrollBeginDrag}
            onMomentumScrollEnd={handleScrollEndDrag}
            onScrollToIndexFailed={handleScrollToIndexFailed}
            fadingEdgeLength={64}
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
