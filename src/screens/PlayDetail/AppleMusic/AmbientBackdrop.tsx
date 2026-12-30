import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { defaultHeaders } from '@/components/common/Image'

export interface ApplePalette {
  isDark: boolean
  ink: string
  inkSub: string
  inkMuted: string
  accent: string
  pillBg: string
  pillActiveBg: string
  pillActiveInk: string
  surfaceCard: string
  surfaceElevated: string
  glassBg: string
  glassTileBg: string
  glassBorder: string
  hairline: string
  halo: string
  trackBg: string
  trackBuffer: string
  trackFill: string
  trackFillActive: string
}

export const APPLE_ACCENT_RED = '#FA2D48'

export const useApplePalette = (): ApplePalette => {
  const theme = useTheme()
  return useMemo(() => {
    if (theme.isDark) {
      return {
        isDark: true,
        ink: '#FFFFFF',
        inkSub: 'rgba(255,255,255,0.66)',
        inkMuted: 'rgba(255,255,255,0.42)',
        accent: APPLE_ACCENT_RED,
        pillBg: 'rgba(255,255,255,0.14)',
        pillActiveBg: 'rgba(236,240,245,0.92)',
        pillActiveInk: '#12151B',
        surfaceCard: 'rgba(255,255,255,0.08)',
        surfaceElevated: 'rgba(34,38,46,0.92)',
        glassBg: 'rgba(32,35,43,0.94)',
        glassTileBg: 'rgba(255,255,255,0.10)',
        glassBorder: 'rgba(255,255,255,0.14)',
        hairline: 'rgba(255,255,255,0.10)',
        halo: 'rgba(255,255,255,0.18)',
        trackBg: 'rgba(255,255,255,0.18)',
        trackBuffer: 'rgba(255,255,255,0.22)',
        trackFill: 'rgba(255,255,255,0.72)',
        trackFillActive: 'rgba(255,255,255,0.96)',
      }
    }
    return {
      isDark: false,
      ink: '#15181F',
      inkSub: 'rgba(21,24,31,0.62)',
      inkMuted: 'rgba(21,24,31,0.40)',
      accent: APPLE_ACCENT_RED,
      pillBg: 'rgba(21,24,31,0.08)',
      pillActiveBg: '#1D212B',
      pillActiveInk: '#FFFFFF',
      surfaceCard: 'rgba(21,24,31,0.05)',
      surfaceElevated: 'rgba(255,255,255,0.95)',
      glassBg: 'rgba(250,251,253,0.96)',
      glassTileBg: 'rgba(21,24,31,0.06)',
      glassBorder: 'rgba(21,24,31,0.10)',
      hairline: 'rgba(21,24,31,0.08)',
      halo: 'rgba(21,24,31,0.12)',
      trackBg: 'rgba(21,24,31,0.13)',
      trackBuffer: 'rgba(21,24,31,0.16)',
      trackFill: 'rgba(21,24,31,0.62)',
      trackFillActive: 'rgba(21,24,31,0.90)',
    }
  }, [theme.isDark])
}

const normalizePicUri = (pic: string | null | undefined): string | null => {
  if (!pic) return null
  return pic.startsWith('/') ? `file://${pic}` : pic
}

const BLUR_RADIUS = Platform.OS === 'android' ? 42 : 55

/**
 * Shared eye-friendly desaturated ambient artwork backdrop across Cover, Lyrics, and Queue.
 * Crossfades smoothly whenever the active album artwork changes, avoiding hard background cuts.
 */
export default memo(() => {
  const theme = useTheme()
  const musicInfo = usePlayerMusicInfo()
  const nextUri = normalizePicUri(musicInfo.pic)

  const [currUri, setCurrUri] = useState<string | null>(nextUri)
  const [prevUri, setPrevUri] = useState<string | null>(null)
  const fadeAnim = useRef(new Animated.Value(1)).current
  const currUriRef = useRef<string | null>(nextUri)

  useEffect(() => {
    if (nextUri === currUriRef.current) return
    const previous = currUriRef.current
    currUriRef.current = nextUri
    setPrevUri(previous)
    setCurrUri(nextUri)

    fadeAnim.stopAnimation()
    fadeAnim.setValue(0)
    const anim = Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 520,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    anim.start(({ finished }) => {
      if (finished) setPrevUri(null)
    })
    return () => { anim.stop() }
  }, [nextUri, fadeAnim])

  const baseColor = theme.isDark ? '#0D1016' : '#ECEFF4'
  const artOpacity = theme.isDark ? 0.56 : 0.24
  const scrimTopColor = theme.isDark ? 'rgba(10,13,19,0.52)' : 'rgba(248,249,252,0.72)'
  const scrimLowerColor = theme.isDark ? 'rgba(8,10,15,0.34)' : 'rgba(245,247,250,0.22)'

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: baseColor }]} pointerEvents="none">
      {prevUri
        ? (
          <Animated.Image
            source={{ uri: prevUri, headers: defaultHeaders, cache: 'force-cache' }}
            style={[
              styles.artLayer,
              {
                opacity: fadeAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [artOpacity, 0],
                }),
              },
            ]}
            resizeMode="cover"
            blurRadius={BLUR_RADIUS}
          />
          )
        : null}

      {currUri
        ? (
          <Animated.Image
            source={{ uri: currUri, headers: defaultHeaders, cache: 'force-cache' }}
            style={[
              styles.artLayer,
              {
                opacity: fadeAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, artOpacity],
                }),
              },
            ]}
            resizeMode="cover"
            blurRadius={BLUR_RADIUS}
          />
          )
        : null}

      {/* Desaturated eye-friendly full-screen scrim */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: scrimTopColor }]} />
      {/* Subtle lower grounding band behind transport & bottom toolbar */}
      <View style={[styles.lowerGround, { backgroundColor: scrimLowerColor }]} />
    </View>
  )
})

const styles = StyleSheet.create({
  artLayer: {
    ...StyleSheet.absoluteFillObject,
    transform: [{ scale: 1.22 }],
  },
  lowerGround: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '44%',
  },
})
