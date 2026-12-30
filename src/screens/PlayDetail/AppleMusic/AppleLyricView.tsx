import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FlatList,
  type FlatListProps,
  type LayoutChangeEvent,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import { type Line, useLrcPlay, useLrcSet } from '@/plugins/lyric'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import Text from '@/components/common/Text'
import playerState from '@/store/player/state'
import { setSpText } from '@/utils/pixelRatio'
import { AppleLyricsIcon } from './AppleIcons'

type FlatListType = FlatListProps<Line>
type LyricAlign = 'left' | 'center' | 'right'

interface LineRowProps {
  line: Line
  index: number
  isActive: boolean
  isPast: boolean
  fontSize: number
  align: LyricAlign
  compact: boolean
  onSeek: (timeSec: number) => void
}

const AppleLyricLine = memo(({
  line,
  isActive,
  isPast,
  fontSize,
  align,
  compact,
  onSeek,
}: LineRowProps) => {
  const theme = useTheme()
  const baseColor = theme['c-font']
  const subSize = Math.max(12, Math.round(fontSize * 0.72))
  const mainLineHeight = Math.round(setSpText(fontSize) * 1.42)
  const subLineHeight = Math.round(setSpText(subSize) * 1.35)

  return (
    <TouchableOpacity
      activeOpacity={0.65}
      onPress={() => { onSeek(line.time / 1000) }}
      style={{
        paddingVertical: compact ? 8 : 11,
        opacity: isActive ? 1 : (isPast ? 0.36 : 0.56),
      }}
    >
      <Text
        size={fontSize}
        color={baseColor}
        style={{
          fontWeight: isActive ? '700' : '600',
          lineHeight: mainLineHeight,
          textAlign: align,
          letterSpacing: isActive ? -0.2 : 0,
        }}
        textBreakStrategy="simple"
      >
        {line.text}
      </Text>
      {line.extendedLyrics.map((ext, idx) => (
        <Text
          key={idx}
          size={subSize}
          color={isActive ? theme['c-primary'] : baseColor}
          style={{
            marginTop: 5,
            fontWeight: isActive ? '600' : '500',
            lineHeight: subLineHeight,
            textAlign: align,
          }}
          textBreakStrategy="simple"
        >
          {ext}
        </Text>
      ))}
    </TouchableOpacity>
  )
}, (prev, next) => {
  return (
    prev.line === next.line &&
    prev.isActive === next.isActive &&
    prev.isPast === next.isPast &&
    prev.fontSize === next.fontSize &&
    prev.align === next.align &&
    prev.compact === next.compact
  )
})

export default memo(({ compact = false }: { compact?: boolean }) => {
  const theme = useTheme()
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

  const fontSize = useMemo(() => {
    const raw = (compact ? verticalSettingSize : horizontalSettingSize) / 10
    return Math.max(14, Math.min(compact ? 28 : 32, Math.round(raw)))
  }, [compact, verticalSettingSize, horizontalSettingSize])

  const spacerHeight = useMemo(() => {
    return Math.max(32, Math.round(viewportHeight * 0.28))
  }, [viewportHeight])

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
        viewPosition: 0.32,
      })
    } catch {}
  }, [])

  useEffect(() => {
    isUserScrollingRef.current = false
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
      const current = activeLineRef.current
      if (playerState.isPlay && current >= 0) {
        scrollToLine(current, true)
      }
    }, 3000)
  }, [scrollToLine])

  const handleSeek = useCallback((timeSec: number) => {
    if (!Number.isFinite(timeSec) || timeSec < 0) return
    isUserScrollingRef.current = false
    global.app_event.setProgress(timeSec)
  }, [])

  const handleScrollToIndexFailed: NonNullable<FlatListType['onScrollToIndexFailed']> = useCallback((info) => {
    const fallbackOffset = Math.max(0, spacerHeight + info.averageItemLength * info.index - viewportHeight * 0.32)
    flatListRef.current?.scrollToOffset({ offset: fallbackOffset, animated: false })
    if (retryCountRef.current >= 2) return
    retryCountRef.current += 1
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null
      scrollToLine(info.index, true)
    }, 100)
  }, [scrollToLine, spacerHeight, viewportHeight])

  const renderItem: NonNullable<FlatListType['renderItem']> = useCallback(({ item, index }) => (
    <AppleLyricLine
      line={item}
      index={index}
      isActive={index === activeLine}
      isPast={index < activeLine}
      fontSize={fontSize}
      align={lyricAlign}
      compact={compact}
      onSeek={handleSeek}
    />
  ), [activeLine, fontSize, lyricAlign, compact, handleSeek])

  const spacer = useMemo(() => <View style={{ height: spacerHeight }} />, [spacerHeight])

  return (
    <View style={styles.wrapper} onLayout={handleLayout}>
      {lyricLines.length === 0
        ? (
          <View style={styles.emptyBox}>
            <View style={styles.emptyIconWrap}>
              <AppleLyricsIcon
                color={theme['c-font-label']}
                cutoutColor={theme['c-content-background']}
              />
            </View>
            <Text size={compact ? 15 : 17} color={theme['c-font-label']} style={styles.emptyText}>
              暂无歌词
            </Text>
          </View>
          )
        : (
          <FlatList
            ref={flatListRef}
            data={lyricLines}
            keyExtractor={(item, idx) => `${idx}_${item.time}`}
            renderItem={renderItem}
            contentContainerStyle={{ paddingHorizontal: compact ? 22 : 36 }}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={spacer}
            ListFooterComponent={spacer}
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
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  emptyIconWrap: {
    opacity: 0.35,
    transform: [{ scale: 1.35 }],
    marginBottom: 4,
  },
  emptyText: {
    fontWeight: '600',
    opacity: 0.55,
  },
})
