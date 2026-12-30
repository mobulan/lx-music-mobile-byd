import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

/**
 * Apple Music 风格引号气泡歌词图标（替代生硬的 "LRC" 文字图标）
 * 使用整数/0.5dp 对齐坐标，避免 1.5x 车机密度下亚像素抖动；未激活态为空心描边尾角
 */
export const AppleLyricsIcon = memo(({
  active = false,
  color,
  cutoutColor = '#ffffff',
  scale = 1,
}: {
  active?: boolean
  color: string
  cutoutColor?: string
  scale?: number
}) => {
  const quoteColor = active ? cutoutColor : color

  return (
    <View
      style={[
        styles.lyricsWrap,
        scale !== 1 ? { transform: [{ scale }] } : undefined,
      ]}
    >
      <View
        style={[
          styles.lyricsBubble,
          active
            ? { backgroundColor: color, borderColor: color }
            : { backgroundColor: 'transparent', borderColor: color },
        ]}
      >
        <View style={styles.quotesRow}>
          <View style={styles.quoteGlyph}>
            <View style={[styles.quoteDot, { backgroundColor: quoteColor }]} />
            <View style={[styles.quoteTail, { backgroundColor: quoteColor }]} />
          </View>
          <View style={styles.quoteGlyph}>
            <View style={[styles.quoteDot, { backgroundColor: quoteColor }]} />
            <View style={[styles.quoteTail, { backgroundColor: quoteColor }]} />
          </View>
        </View>
      </View>
      <View style={[styles.lyricsTailOuter, { borderTopColor: color }]} />
      {!active
        ? <View style={[styles.lyricsTailInner, { borderTopColor: cutoutColor }]} />
        : null}
    </View>
  )
})

/**
 * Apple Music 风格播放队列图标（首行迷你三角 + 三条圆角横线）
 */
export const AppleQueueIcon = memo(({
  color,
  scale = 1,
}: {
  color: string
  scale?: number
}) => {
  return (
    <View
      style={[
        styles.queueWrap,
        scale !== 1 ? { transform: [{ scale }] } : undefined,
      ]}
    >
      <View style={styles.queueTopRow}>
        <View style={[styles.queuePlayTriangle, { borderLeftColor: color }]} />
        <View style={[styles.queueBarShort, { backgroundColor: color }]} />
      </View>
      <View style={[styles.queueBarFull, { backgroundColor: color }]} />
      <View style={[styles.queueBarFull, { backgroundColor: color }]} />
    </View>
  )
})

/**
 * Apple Music 风格横向三点更多图标（•••）
 */
export const AppleMoreDotsIcon = memo(({
  color,
  size = 4,
}: {
  color: string
  size?: number
}) => {
  const dotStyle = {
    width: size,
    height: size,
    borderRadius: size / 2,
    backgroundColor: color,
  }
  return (
    <View style={styles.dotsRow}>
      <View style={dotStyle} />
      <View style={dotStyle} />
      <View style={dotStyle} />
    </View>
  )
})

const styles = StyleSheet.create({
  lyricsWrap: {
    width: 22,
    height: 20,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  lyricsBubble: {
    width: 20,
    height: 15,
    borderRadius: 4,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quotesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2.5,
  },
  quoteGlyph: {
    width: 3,
    height: 5.5,
    alignItems: 'center',
  },
  quoteDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  quoteTail: {
    width: 1.5,
    height: 2.5,
    borderBottomLeftRadius: 1.5,
    borderBottomRightRadius: 0.5,
    marginTop: -0.5,
    marginLeft: -1,
    transform: [{ rotate: '15deg' }],
  },
  lyricsTailOuter: {
    position: 'absolute',
    left: 5,
    top: 14,
    width: 0,
    height: 0,
    borderTopWidth: 5,
    borderRightWidth: 6,
    borderRightColor: 'transparent',
  },
  lyricsTailInner: {
    position: 'absolute',
    left: 6.5,
    top: 12.5,
    width: 0,
    height: 0,
    borderTopWidth: 3.5,
    borderRightWidth: 4,
    borderRightColor: 'transparent',
  },

  queueWrap: {
    width: 20,
    height: 16,
    justifyContent: 'space-between',
    paddingVertical: 1,
  },
  queueTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  queuePlayTriangle: {
    width: 0,
    height: 0,
    borderLeftWidth: 4.8,
    borderTopWidth: 3.1,
    borderBottomWidth: 3.1,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
  },
  queueBarShort: {
    width: 12.5,
    height: 2,
    borderRadius: 1,
  },
  queueBarFull: {
    width: 20,
    height: 2,
    borderRadius: 1,
  },

  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3.5,
  },
})
