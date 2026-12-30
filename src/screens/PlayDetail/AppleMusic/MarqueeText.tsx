import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Animated, Easing, type LayoutChangeEvent, type StyleProp, StyleSheet, type TextStyle, View } from 'react-native'
import Text from '@/components/common/Text'

interface MarqueeTextProps {
  text: string
  size: number
  color: string
  style?: StyleProp<TextStyle>
  pauseMs?: number
  speedPxPerSec?: number
}

const GAP = 42

/**
 * Apple Music style smooth horizontal marquee for overflowing song titles.
 * Uses explicit wide track sizing so Android never ellipsizes scrolling text,
 * and keys the measurer on text+size so equal-width title switches always re-measure cleanly.
 */
export default memo(({
  text,
  size,
  color,
  style,
  pauseMs = 2200,
  speedPxPerSec = 34,
}: MarqueeTextProps) => {
  const [containerW, setContainerW] = useState(0)
  const [textW, setTextW] = useState(0)
  const translateX = useRef(new Animated.Value(0)).current

  const overflow = containerW > 20 && textW > containerW + 3

  const handleContainerLayout = useCallback((e: LayoutChangeEvent) => {
    const w = Math.floor(e.nativeEvent.layout.width)
    if (w > 0) setContainerW(prev => (Math.abs(prev - w) > 1 ? w : prev))
  }, [])

  const handleTextLayout = useCallback((e: LayoutChangeEvent) => {
    const w = Math.ceil(e.nativeEvent.layout.width)
    if (w > 0) setTextW(w)
  }, [])

  useEffect(() => {
    translateX.stopAnimation()
    translateX.setValue(0)
    if (!overflow) return

    const travel = textW + 4 + GAP
    const duration = Math.max(2400, Math.round((travel / speedPxPerSec) * 1000))
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(pauseMs),
        Animated.timing(translateX, {
          toValue: -travel,
          duration,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.timing(translateX, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    )
    loop.start()
    return () => {
      loop.stop()
      translateX.setValue(0)
    }
  }, [text, size, overflow, textW, pauseMs, speedPxPerSec, translateX])

  const itemW = textW + 4
  const trackW = itemW * 2 + GAP

  return (
    <View style={styles.clip} onLayout={handleContainerLayout}>
      {/* Unconstrained measurer keyed on text+size so equal-width switches still re-measure */}
      <View style={styles.measurer} pointerEvents="none">
        <Text
          key={`${text}_${size}`}
          size={size}
          color={color}
          style={[style, styles.noWrap]}
          numberOfLines={1}
          onLayout={handleTextLayout}
        >
          {text}
        </Text>
      </View>

      {overflow
        ? (
          <Animated.View
            style={[
              styles.track,
              { width: trackW, transform: [{ translateX }] },
            ]}
          >
            <Text size={size} color={color} style={[style, styles.noWrap, { width: itemW }]} numberOfLines={1}>
              {text}
            </Text>
            <View style={{ width: GAP }} />
            <Text size={size} color={color} style={[style, styles.noWrap, { width: itemW }]} numberOfLines={1}>
              {text}
            </Text>
          </Animated.View>
          )
        : (
          <Text size={size} color={color} style={style} numberOfLines={1}>
            {text}
          </Text>
          )}
    </View>
  )
})

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
    width: '100%',
    position: 'relative',
  },
  measurer: {
    position: 'absolute',
    left: 0,
    top: 0,
    opacity: 0,
    flexDirection: 'row',
    width: 4000,
  },
  track: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  noWrap: {
    flexShrink: 0,
  },
})
