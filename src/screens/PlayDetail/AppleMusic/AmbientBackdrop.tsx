import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing, Image, PixelRatio, Platform, StyleSheet, View } from 'react-native'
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
  pillSubtleBg: string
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
        inkSub: 'rgba(255,255,255,0.68)',
        inkMuted: 'rgba(255,255,255,0.46)',
        accent: APPLE_ACCENT_RED,
        pillBg: 'rgba(255,255,255,0.14)',
        pillSubtleBg: 'rgba(255,255,255,0.09)',
        pillActiveBg: 'rgba(238,242,247,0.94)',
        pillActiveInk: '#12151B',
        surfaceCard: 'rgba(255,255,255,0.08)',
        surfaceElevated: 'rgba(34,38,46,0.92)',
        glassBg: 'rgba(28,32,42,0.76)',
        glassTileBg: 'rgba(255,255,255,0.13)',
        glassBorder: 'rgba(255,255,255,0.20)',
        hairline: 'rgba(255,255,255,0.10)',
        halo: 'rgba(255,255,255,0.18)',
        trackBg: 'rgba(255,255,255,0.18)',
        trackBuffer: 'rgba(255,255,255,0.22)',
        trackFill: 'rgba(255,255,255,0.76)',
        trackFillActive: 'rgba(255,255,255,0.96)',
      }
    }
    return {
      isDark: false,
      ink: '#15181F',
      inkSub: 'rgba(21,24,31,0.62)',
      inkMuted: 'rgba(21,24,31,0.42)',
      accent: APPLE_ACCENT_RED,
      pillBg: 'rgba(21,24,31,0.08)',
      pillSubtleBg: 'rgba(21,24,31,0.05)',
      pillActiveBg: '#1D212B',
      pillActiveInk: '#FFFFFF',
      surfaceCard: 'rgba(21,24,31,0.05)',
      surfaceElevated: 'rgba(255,255,255,0.94)',
      glassBg: 'rgba(250,251,254,0.84)',
      glassTileBg: 'rgba(21,24,31,0.07)',
      glassBorder: 'rgba(21,24,31,0.12)',
      hairline: 'rgba(21,24,31,0.08)',
      halo: 'rgba(21,24,31,0.12)',
      trackBg: 'rgba(21,24,31,0.13)',
      trackBuffer: 'rgba(21,24,31,0.16)',
      trackFill: 'rgba(21,24,31,0.64)',
      trackFillActive: 'rgba(21,24,31,0.92)',
    }
  }, [theme.isDark])
}

const normalizePicUri = (pic: string | null | undefined): string | null => {
  if (!pic) return null
  return pic.startsWith('/') ? `file://${pic}` : pic
}

const buildBackdropSource = (uri: string) => {
  if (uri.startsWith('http://') || uri.startsWith('https://')) {
    return { uri, headers: defaultHeaders, cache: 'force-cache' as const }
  }
  return { uri }
}

/**
 * Keep Android Fresco IterativeBoxBlurPostProcessor strictly within its safe <=25px kernel radius
 * across ALL densities (1.5x BYD -> 22, 3.0x phone -> 16; ReactImageView divides pixelBlurRadius by 2).
 */
const SAFE_BLUR_RADIUS = Platform.OS === 'android'
  ? Math.max(8, Math.min(22, Math.floor(48 / Math.max(1, PixelRatio.get()))))
  : 46

/**
 * Seamless full-bleed ambient artwork backdrop using a permanent 2-slot A/B ping-pong crossfade:
 * - Never calls setPrevUri(null) mid/post-animation (eliminates RN Android Animated.Image alpha-drop to pure black)
 * - Never renders inline .interpolate() or half-screen scrim bands (zero horizontal seam)
 * - Holds the previous cover across transient pic=null song-switch gaps
 */
export default memo(() => {
  const theme = useTheme()
  const musicInfo = usePlayerMusicInfo()
  const rawUri = normalizePicUri(musicInfo.pic)
  const artOpacity = theme.isDark ? 0.58 : 0.25

  const [slotA, setSlotA] = useState<string | null>(rawUri)
  const [slotB, setSlotB] = useState<string | null>(null)
  const activeSlotRef = useRef<'A' | 'B'>('A')
  const currentUriRef = useRef<string | null>(rawUri)
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const opacityA = useRef(new Animated.Value(rawUri ? artOpacity : 0)).current
  const opacityB = useRef(new Animated.Value(0)).current

  // Keep active slot opacity synced when dark/light theme flips
  useEffect(() => {
    if (currentUriRef.current) {
      if (activeSlotRef.current === 'A') {
        opacityA.setValue(artOpacity)
        opacityB.setValue(0)
      } else {
        opacityB.setValue(artOpacity)
        opacityA.setValue(0)
      }
    }
  }, [artOpacity, opacityA, opacityB])

  useEffect(() => {
    if (clearTimerRef.current) {
      clearTimeout(clearTimerRef.current)
      clearTimerRef.current = null
    }

    // Hold previous ambient art briefly while next track extracts its embedded cover
    if (!rawUri) {
      if (!currentUriRef.current) return
      clearTimerRef.current = setTimeout(() => {
        clearTimerRef.current = null
        currentUriRef.current = null
        Animated.parallel([
          Animated.timing(opacityA, { toValue: 0, duration: 360, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.timing(opacityB, { toValue: 0, duration: 360, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        ]).start()
      }, 900)
      return () => {
        if (clearTimerRef.current) {
          clearTimeout(clearTimerRef.current)
          clearTimerRef.current = null
        }
      }
    }

    if (rawUri === currentUriRef.current) return
    currentUriRef.current = rawUri

    const nextSlot: 'A' | 'B' = activeSlotRef.current === 'A' ? 'B' : 'A'
    activeSlotRef.current = nextSlot

    if (nextSlot === 'A') {
      setSlotA(rawUri)
      opacityA.stopAnimation()
      opacityB.stopAnimation()
      opacityA.setValue(0)
      Animated.parallel([
        Animated.timing(opacityA, { toValue: artOpacity, duration: 480, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(opacityB, { toValue: 0, duration: 480, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]).start()
    } else {
      setSlotB(rawUri)
      opacityA.stopAnimation()
      opacityB.stopAnimation()
      opacityB.setValue(0)
      Animated.parallel([
        Animated.timing(opacityB, { toValue: artOpacity, duration: 480, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(opacityA, { toValue: 0, duration: 480, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]).start()
    }
  }, [rawUri, artOpacity, opacityA, opacityB])

  const baseColor = theme.isDark ? '#0E1117' : '#ECEFF4'
  const scrimColor = theme.isDark ? 'rgba(11,14,21,0.46)' : 'rgba(248,249,252,0.72)'

  return (
    <View style={[StyleSheet.absoluteFill, styles.clipRoot, { backgroundColor: baseColor }]} pointerEvents="none">
      {slotA
        ? (
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: opacityA }]}>
            <Image
              key={slotA}
              source={buildBackdropSource(slotA)}
              style={styles.artLayer}
              resizeMode="cover"
              blurRadius={SAFE_BLUR_RADIUS}
              fadeDuration={0}
            />
          </Animated.View>
          )
        : null}

      {slotB
        ? (
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: opacityB }]}>
            <Image
              key={slotB}
              source={buildBackdropSource(slotB)}
              style={styles.artLayer}
              resizeMode="cover"
              blurRadius={SAFE_BLUR_RADIUS}
              fadeDuration={0}
            />
          </Animated.View>
          )
        : null}

      {/* Single uniform full-screen eye-friendly scrim (zero horizontal seam) */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: scrimColor }]} />
    </View>
  )
})

const styles = StyleSheet.create({
  clipRoot: {
    overflow: 'hidden',
  },
  artLayer: {
    ...StyleSheet.absoluteFillObject,
    transform: [{ scale: 1.28 }],
  },
})
