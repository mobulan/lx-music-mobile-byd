import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import { AppleIcon, type AppleIconName } from '@/components/common/AppleIcon'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import MusicAddModal, { type MusicAddModalType } from '@/components/MusicAddModal'
import DesktopLyricEnable, { type DesktopLyricEnableType } from '@/components/DesktopLyricEnable'
import TimeoutExitEditModal, { type TimeoutExitEditModalType, useTimeInfo } from '@/components/TimeoutExitEditModal'
import SettingPopup, { type SettingPopupType } from '../components/SettingPopup'
import { useIsPlay, usePlayerMusicInfo } from '@/store/player/hook'
import { useSettingValue } from '@/store/setting/hook'
import { collectMusic, pause, playNext, playPrev, togglePlay, uncollectMusic } from '@/core/player/player'
import { setPlaybackRate, updateMetaData } from '@/plugins/player'
import { setPlaybackRate as setLyricPlaybackRate } from '@/core/lyric'
import { updateSetting } from '@/core/common'
import { getListMusics } from '@/utils/listManage'
import { LIST_IDS } from '@/config/constant'
import { toast } from '@/utils/tools'
import { navigations } from '@/navigation'
import playerState from '@/store/player/state'
import commonState from '@/store/common/state'
import { useStatusbarHeight } from '@/store/common/hook'
import { APPLE_ACCENT_RED, useApplePalette } from './AmbientBackdrop'
import MarqueeText from './MarqueeText'
import AppleProgressBar from './AppleProgressBar'
import {
  clearTrackSwitchGuard,
  emitModeHud,
  FOUR_PLAY_MODES,
  getPlayModeMeta,
  getRemainingTrackSwitchGuardMs,
  getTrackSwitchDirection,
  isTrackSwitchGuardActive,
  type ModeHudPayload,
  normalizePlayMode,
  subscribeModeHud,
  subscribeSkipButtonPulse,
  subscribeTrackSwitchGuard,
} from './trackTransition'
import {
  FAVORITE_POP_CURVE,
  interpolateKnot,
  PAUSE_COVER_CURVE,
  PLAY_MORPH_CURVE,
  PLAY_MORPH_SWAP_MS,
  RESUME_COVER_CURVE,
  runKnotClock,
  SKIP_CONVEYOR_DURATION_MS,
  SKIP_HALO_OPACITY,
  SKIP_L_SCALE,
  SKIP_L_TX,
  SKIP_N_OPACITY,
  SKIP_N_SCALE,
  SKIP_N_TX,
  SKIP_R_OPACITY,
  SKIP_R_SCALE,
  SKIP_R_TX,
} from './motionCurves'

const ICON_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 }
const SPEED_PRESETS = [0.75, 0.85, 1.0, 1.15, 1.25, 1.5, 1.75, 2.0]

export type MoreMenuAnchor = 'top' | 'bottom'

export interface AppleMoreMenuType {
  show: (anchor?: MoreMenuAnchor) => void
  hide: () => void
}

export const useIsCurrentLoved = () => {
  const musicInfo = usePlayerMusicInfo()
  const [loved, setLoved] = useState(false)

  const refresh = useCallback(async() => {
    const id = musicInfo.id
    if (!id) {
      setLoved(false)
      return
    }
    const list = await getListMusics(LIST_IDS.LOVE).catch(() => [])
    if (playerState.musicInfo.id !== id) return
    setLoved(list.some(m => m.id === id))
  }, [musicInfo.id])

  useEffect(() => {
    void refresh()
    const onUpdated = (ids: string[]) => {
      if (ids.includes(LIST_IDS.LOVE)) void refresh()
    }
    global.app_event.on('myListMusicUpdate', onUpdated)
    return () => {
      global.app_event.off('myListMusicUpdate', onUpdated)
    }
  }, [refresh])

  const toggleLove = useCallback((): boolean => {
    if (!playerState.playMusicInfo.musicInfo) return false
    if (loved) {
      uncollectMusic()
      setLoved(false)
      toast('已取消收藏')
      return false
    } else {
      collectMusic()
      setLoved(true)
      toast('已添加到我喜欢')
      return true
    }
  }, [loved])

  return { loved, toggleLove }
}

/**
 * Suppresses transient TrackPlayer `isPlay: true -> false -> true` drops during track switching
 * (steering-wheel RemoteNext/RemotePrevious, UI skip buttons, auto-advance) while preserving
 * instant 0ms response on explicit user Pause/Stop.
 */
export const useSettledIsPlay = (): boolean => {
  const isPlay = useIsPlay()
  const [settled, setSettled] = useState(isPlay)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestIsPlayRef = useRef(isPlay)
  latestIsPlayRef.current = isPlay

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(() => {
    clearTimer()
    if (isPlay) {
      setSettled(true)
      return
    }
    const remaining = getRemainingTrackSwitchGuardMs()
    if (remaining > 0) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        if (!latestIsPlayRef.current) {
          setSettled(false)
        }
      }, remaining + 40)
    } else {
      setSettled(false)
    }
    return clearTimer
  }, [isPlay, clearTimer])

  useEffect(() => {
    return subscribeTrackSwitchGuard(() => {
      if (!latestIsPlayRef.current && !isTrackSwitchGuardActive()) {
        clearTimer()
        setSettled(false)
      }
    })
  }, [clearTimer])

  return settled
}

export const usePlayModeToggle = () => {
  const rawTogglePlayMethod = useSettingValue('player.togglePlayMethod')
  const togglePlayMethod = normalizePlayMode(rawTogglePlayMethod)

  useEffect(() => {
    if (rawTogglePlayMethod !== togglePlayMethod) {
      updateSetting({ 'player.togglePlayMethod': togglePlayMethod })
    }
  }, [rawTogglePlayMethod, togglePlayMethod])

  const toggleNextPlayMode = useCallback(() => {
    const idx = FOUR_PLAY_MODES.indexOf(togglePlayMethod)
    const nextMode = FOUR_PLAY_MODES[(idx + 1) % FOUR_PLAY_MODES.length]
    updateSetting({ 'player.togglePlayMethod': nextMode })
    const meta = getPlayModeMeta(nextMode)
    emitModeHud(meta.icon, meta.label)
  }, [togglePlayMethod])

  const modeMeta = useMemo(() => getPlayModeMeta(togglePlayMethod), [togglePlayMethod])

  return {
    modeIcon: modeMeta.icon,
    modeLabel: modeMeta.label,
    toggleNextPlayMode,
    togglePlayMethod,
  }
}

interface CoverSnapshot {
  id: string | null
  pic: string | null
}

/**
 * Asymmetric Apple Music cover card + smooth left/right track-switch slide:
 * - Track switch (steering-wheel or UI next/prev): slides outgoing cover left/right and brings incoming cover in cleanly (NO fake pause shrink!)
 * - Pause: critically damped 1.0 -> 0.7308x (633ms, zero bounce)
 * - Resume: underdamped spring 0.7308 -> 1.0296x (@350ms) -> 0.9961x -> 1.000x (633ms)
 */
export const AppleArtworkCard = memo(({
  size,
  nativeID,
  onPress,
}: {
  size: number
  nativeID?: string
  onPress?: () => void
}) => {
  const palette = useApplePalette()
  const musicInfo = usePlayerMusicInfo()
  const settledIsPlay = useSettledIsPlay()

  const [animMode, setAnimMode] = useState<'pause' | 'resume'>(settledIsPlay ? 'resume' : 'pause')
  const pauseClock = useRef(new Animated.Value(PAUSE_COVER_CURVE.durationMs)).current
  const resumeClock = useRef(new Animated.Value(RESUME_COVER_CURVE.durationMs)).current
  const prevPlayRef = useRef(settledIsPlay)

  const [coverState, setCoverState] = useState<{
    current: CoverSnapshot
    outgoing: CoverSnapshot | null
    dir: 1 | -1
    token: number
  }>({
    current: { id: musicInfo.id, pic: musicInfo.pic ?? null },
    outgoing: null,
    dir: 1,
    token: 0,
  })
  const currentCoverRef = useRef<CoverSnapshot>({ id: musicInfo.id, pic: musicInfo.pic ?? null })
  const slideAnim = useRef(new Animated.Value(1)).current
  const slideTokenRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      slideAnim.stopAnimation()
    }
  }, [slideAnim])

  useEffect(() => {
    if (prevPlayRef.current === settledIsPlay) return
    prevPlayRef.current = settledIsPlay

    if (settledIsPlay) {
      pauseClock.stopAnimation()
      resumeClock.setValue(0)
      setAnimMode('resume')
      const anim = runKnotClock(resumeClock, RESUME_COVER_CURVE.durationMs)
      return () => { anim.stop() }
    } else {
      resumeClock.stopAnimation()
      pauseClock.setValue(0)
      setAnimMode('pause')
      const anim = runKnotClock(pauseClock, PAUSE_COVER_CURVE.durationMs)
      return () => { anim.stop() }
    }
  }, [settledIsPlay, pauseClock, resumeClock])

  useEffect(() => {
    const prev = currentCoverRef.current
    const normPic = musicInfo.pic ?? null
    if (musicInfo.id === prev.id) {
      if (normPic !== prev.pic) {
        const updated: CoverSnapshot = { id: musicInfo.id, pic: normPic }
        currentCoverRef.current = updated
        setCoverState(s => ({ ...s, current: updated }))
      }
      return
    }

    const nextSnap: CoverSnapshot = { id: musicInfo.id, pic: normPic }
    currentCoverRef.current = nextSnap

    if (!prev.id || !musicInfo.id) {
      slideTokenRef.current += 1
      setCoverState({ current: nextSnap, outgoing: null, dir: 1, token: 0 })
      slideAnim.stopAnimation()
      slideAnim.setValue(1)
      return
    }

    const dir = getTrackSwitchDirection()
    const tok = ++slideTokenRef.current
    setCoverState({ current: nextSnap, outgoing: prev, dir, token: tok })
  }, [musicInfo.id, musicInfo.pic, slideAnim])

  // Start slide synchronously after coverState commits so slideDir & outgoingCover are already mounted (zero 1-frame flash)
  useLayoutEffect(() => {
    if (coverState.token === 0 || !coverState.outgoing) return
    const tok = coverState.token
    slideAnim.stopAnimation()
    slideAnim.setValue(0)
    const anim = Animated.timing(slideAnim, {
      toValue: 1,
      duration: 320,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    })
    anim.start(({ finished }) => {
      if (finished && mountedRef.current && slideTokenRef.current === tok) {
        setCoverState(s => (s.token === tok ? { ...s, outgoing: null } : s))
      }
    })
    return () => { anim.stop() }
  }, [coverState.token, coverState.outgoing, slideAnim])

  const coverScale = useMemo(
    () => (animMode === 'resume'
      ? interpolateKnot(resumeClock, RESUME_COVER_CURVE)
      : interpolateKnot(pauseClock, PAUSE_COVER_CURVE)),
    [animMode, pauseClock, resumeClock],
  )

  const slideDist = Math.max(48, Math.round(size * 0.46))
  const slideDir = coverState.dir

  const incomingTranslateX = useMemo(
    () => slideAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [slideDir * slideDist, 0],
    }),
    [slideAnim, slideDir, slideDist],
  )
  const incomingOpacity = useMemo(
    () => slideAnim.interpolate({
      inputRange: [0, 0.35, 1],
      outputRange: [0.15, 0.85, 1],
    }),
    [slideAnim],
  )
  const incomingScale = useMemo(
    () => slideAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [0.92, 1],
    }),
    [slideAnim],
  )

  const outgoingTranslateX = useMemo(
    () => slideAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [0, -slideDir * slideDist],
    }),
    [slideAnim, slideDir, slideDist],
  )
  const outgoingOpacity = useMemo(
    () => slideAnim.interpolate({
      inputRange: [0, 0.75, 1],
      outputRange: [1, 0.12, 0],
    }),
    [slideAnim],
  )
  const outgoingScale = useMemo(
    () => slideAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [1, 0.90],
    }),
    [slideAnim],
  )

  const radius = Math.min(18, Math.max(10, Math.round(size * 0.056)))
  const surfaceBg = palette.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(21,24,31,0.07)'

  const renderFace = (snap: CoverSnapshot, faceNativeID?: string) => (
    <View
      style={[
        styles.artShadow,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: surfaceBg,
          elevation: settledIsPlay ? 14 : 4,
        },
      ]}
    >
      <View
        style={[styles.artClip, { borderRadius: radius }]}
        nativeID={faceNativeID}
      >
        {snap.pic
          ? (
            <Image
              key={snap.pic}
              url={snap.pic}
              resizeMode="cover"
              style={styles.artImage}
            />
            )
          : (
            <View style={styles.artPlaceholder}>
              <Icon name="album" rawSize={Math.round(size * 0.34)} color={palette.inkMuted} />
            </View>
            )}
      </View>
    </View>
  )

  const inner = (
    <Animated.View
      style={[
        styles.artStage,
        {
          width: size,
          height: size,
          transform: [{ scale: coverScale }],
        },
      ]}
    >
      {coverState.outgoing
        ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.artSlideLayer,
              {
                opacity: outgoingOpacity,
                transform: [
                  { translateX: outgoingTranslateX },
                  { scale: outgoingScale },
                ],
              },
            ]}
          >
            {renderFace(coverState.outgoing)}
          </Animated.View>
          )
        : null}
      <Animated.View
        style={[
          styles.artSlideLayer,
          {
            opacity: incomingOpacity,
            transform: [
              { translateX: incomingTranslateX },
              { scale: incomingScale },
            ],
          },
        ]}
      >
        {renderFace(coverState.current, nativeID)}
      </Animated.View>
    </Animated.View>
  )

  if (!onPress) return inner
  return (
    <TouchableOpacity activeOpacity={0.94} onPress={onPress}>
      {inner}
    </TouchableOpacity>
  )
})

const HeartActionButton = memo(({
  loved,
  size,
  color,
  onPress,
}: {
  loved: boolean
  size: number
  color: string
  onPress: () => boolean
}) => {
  const popClock = useRef(new Animated.Value(FAVORITE_POP_CURVE.durationMs)).current
  const pressScale = useRef(new Animated.Value(1)).current

  const popScale = useMemo(
    () => interpolateKnot(popClock, FAVORITE_POP_CURVE),
    [popClock],
  )
  const combinedScale = useMemo(
    () => Animated.multiply(popScale, pressScale),
    [popScale, pressScale],
  )

  const handlePress = useCallback(() => {
    const nextLoved = onPress()
    if (nextLoved) {
      runKnotClock(popClock, FAVORITE_POP_CURVE.durationMs)
    } else {
      Animated.sequence([
        Animated.timing(pressScale, { toValue: 0.84, duration: 85, useNativeDriver: true }),
        Animated.timing(pressScale, { toValue: 1, duration: 130, useNativeDriver: true }),
      ]).start()
    }
  }, [onPress, popClock, pressScale])

  return (
    <Pressable
      style={styles.framelessBtn}
      hitSlop={ICON_HIT_SLOP}
      onPress={handlePress}
    >
      <Animated.View style={{ transform: [{ scale: combinedScale }] }}>
        <AppleIcon
          name={loved ? 'heart-fill' : 'heart'}
          size={size}
          color={loved ? APPLE_ACCENT_RED : color}
        />
      </Animated.View>
    </Pressable>
  )
})

const TactileIconButton = memo(({
  icon,
  size,
  color,
  onPress,
}: {
  icon: AppleIconName
  size: number
  color: string
  onPress: () => void
}) => {
  const scale = useRef(new Animated.Value(1)).current

  const handleIn = useCallback(() => {
    Animated.timing(scale, {
      toValue: 0.84,
      duration: 85,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start()
  }, [scale])

  const handleOut = useCallback(() => {
    Animated.spring(scale, {
      toValue: 1,
      tension: 260,
      friction: 18,
      useNativeDriver: true,
    }).start()
  }, [scale])

  return (
    <Pressable
      style={styles.framelessBtn}
      hitSlop={ICON_HIT_SLOP}
      onPressIn={handleIn}
      onPressOut={handleOut}
      onPress={onPress}
    >
      <Animated.View style={{ transform: [{ scale }] }}>
        <AppleIcon name={icon} size={size} color={color} />
      </Animated.View>
    </Pressable>
  )
})

export const AppleTrackMetaRow = memo(({
  variant = 'large',
  compact = false,
  horizontalInset = 24,
  onPressThumb,
  onPressMore,
  onUserInteract,
}: {
  variant?: 'large' | 'mini'
  compact?: boolean
  horizontalInset?: number
  onPressThumb?: () => void
  onPressMore: () => void
  onUserInteract?: () => void
}) => {
  const palette = useApplePalette()
  const musicInfo = usePlayerMusicInfo()
  const { loved, toggleLove } = useIsCurrentLoved()

  const handleToggleLove = useCallback(() => {
    onUserInteract?.()
    return toggleLove()
  }, [onUserInteract, toggleLove])

  const handlePressMore = useCallback(() => {
    onUserInteract?.()
    onPressMore()
  }, [onUserInteract, onPressMore])

  const titleText = musicInfo.name || '未在播放'
  const subtitleText = useMemo(() => {
    const singer = musicInfo.singer || '未知歌手'
    const album = musicInfo.album?.trim()
    if (album && album !== singer && album !== musicInfo.name) {
      return `${singer} · ${album}`
    }
    return singer
  }, [musicInfo.singer, musicInfo.album, musicInfo.name])

  if (variant === 'mini') {
    return (
      <View style={[styles.miniRow, { paddingHorizontal: horizontalInset }]}>
        <TouchableOpacity
          activeOpacity={0.78}
          onPress={onPressThumb}
          style={[styles.miniThumbWrap, { backgroundColor: palette.surfaceCard }]}
        >
          {musicInfo.pic
            ? <Image url={musicInfo.pic} style={styles.miniThumb} />
            : <Icon name="album" rawSize={18} color={palette.inkMuted} />}
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.78}
          onPress={onPressThumb}
          style={styles.metaTextCol}
        >
          <MarqueeText
            text={titleText}
            size={13}
            color={palette.ink}
            style={styles.titleBold}
          />
          <Text size={10.5} color={palette.inkSub} numberOfLines={1} style={styles.artistSub}>
            {subtitleText}
          </Text>
        </TouchableOpacity>
        <View style={styles.metaActions}>
          <HeartActionButton
            loved={loved}
            size={21}
            color={palette.inkSub}
            onPress={handleToggleLove}
          />
          <TactileIconButton
            icon="more"
            size={20}
            color={palette.inkSub}
            onPress={handlePressMore}
          />
        </View>
      </View>
    )
  }

  return (
    <View style={[styles.largeRow, { paddingHorizontal: horizontalInset }]}>
      <View style={styles.metaTextCol}>
        <MarqueeText
          text={titleText}
          size={compact ? 15.5 : 17}
          color={palette.ink}
          style={styles.titleBold}
        />
        <Text size={compact ? 11.5 : 12} color={palette.inkSub} numberOfLines={1} style={styles.artistLarge}>
          {subtitleText}
        </Text>
      </View>
      <View style={styles.metaActions}>
        <HeartActionButton
          loved={loved}
          size={compact ? 22 : 25}
          color={palette.inkSub}
          onPress={handleToggleLove}
        />
        <TactileIconButton
          icon="more"
          size={compact ? 21 : 23.5}
          color={palette.inkSub}
          onPress={handlePressMore}
        />
      </View>
    </View>
  )
})

export const AppleProgressSection = memo(({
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
  return (
    <AppleProgressBar
      horizontalInset={horizontalInset}
      compact={compact}
      onUserInteract={onUserInteract}
      onScrubChange={onScrubChange}
    />
  )
})

/**
 * Authentic Apple Music SF Symbols 3-triangle conveyor skip button (`<<` / `>>`):
 * - Touch-down: fixed-radius translucent circular halo snaps ON + subtle 0.88x press dip
 * - Release (or car steering-wheel RemoteNext/RemotePrevious):
 *   - R exits & vanishes over 100ms
 *   - L glides smoothly from inner slot to outer slot (dipping 0.85x mid-flight, overshooting 1.055x -> 1.00x)
 *   - N grows & fades in from behind (17ms..250ms) and locks in with matching 1.055x -> 1.00x settle
 *   - Fixed-diameter circular halo fades out smoothly over 383ms
 * - 100% GPU native driver driven by a single 417ms linear clock with exact 60fps measured knots.
 */
const SkipControlButton = memo(({
  icon,
  size,
  color,
  haloColor,
  onPress,
}: {
  icon: 'prev' | 'next'
  size: number
  color: string
  haloColor: string
  onPress: () => void
}) => {
  const dir = icon === 'next' ? 1 : -1
  const triGlyph: AppleIconName = icon === 'next' ? 'tri-right' : 'tri-left'
  const haloDiameter = Math.round(size * 1.48)

  const pressScale = useRef(new Animated.Value(1)).current
  const pressHalo = useRef(new Animated.Value(0)).current
  const conveyorClock = useRef(new Animated.Value(SKIP_CONVEYOR_DURATION_MS)).current
  const activeConveyorRef = useRef<Animated.CompositeAnimation | null>(null)
  const lastTriggerAtRef = useRef(0)
  const didPressRef = useRef(false)

  const triggerConveyor = useCallback(() => {
    const now = Date.now()
    if (now - lastTriggerAtRef.current < 90) return
    lastTriggerAtRef.current = now

    pressScale.stopAnimation()
    pressHalo.stopAnimation()
    pressScale.setValue(1)
    pressHalo.setValue(0)

    activeConveyorRef.current?.stop()
    activeConveyorRef.current = runKnotClock(conveyorClock, SKIP_CONVEYOR_DURATION_MS)
  }, [conveyorClock, pressScale, pressHalo])

  // Sync car steering-wheel RemoteNext / RemotePrevious with the on-screen << / >> conveyor animation
  useEffect(() => {
    const unsub = subscribeSkipButtonPulse((pulseDir) => {
      if (pulseDir === dir) {
        triggerConveyor()
      }
    })
    return () => {
      unsub()
      activeConveyorRef.current?.stop()
      pressScale.stopAnimation()
      pressHalo.stopAnimation()
    }
  }, [dir, triggerConveyor, pressScale, pressHalo])

  const rTx = useMemo(
    () => conveyorClock.interpolate({
      inputRange: SKIP_R_TX.inputRange,
      outputRange: SKIP_R_TX.outputRange.map(v => v * dir * size),
      extrapolate: 'clamp',
    }),
    [conveyorClock, dir, size],
  )
  const rScale = useMemo(() => interpolateKnot(conveyorClock, SKIP_R_SCALE), [conveyorClock])
  const rOpacity = useMemo(() => interpolateKnot(conveyorClock, SKIP_R_OPACITY), [conveyorClock])

  const lTx = useMemo(
    () => conveyorClock.interpolate({
      inputRange: SKIP_L_TX.inputRange,
      outputRange: SKIP_L_TX.outputRange.map(v => v * dir * size),
      extrapolate: 'clamp',
    }),
    [conveyorClock, dir, size],
  )
  const lScale = useMemo(() => interpolateKnot(conveyorClock, SKIP_L_SCALE), [conveyorClock])

  const nTx = useMemo(
    () => conveyorClock.interpolate({
      inputRange: SKIP_N_TX.inputRange,
      outputRange: SKIP_N_TX.outputRange.map(v => v * dir * size),
      extrapolate: 'clamp',
    }),
    [conveyorClock, dir, size],
  )
  const nScale = useMemo(() => interpolateKnot(conveyorClock, SKIP_N_SCALE), [conveyorClock])
  const nOpacity = useMemo(() => interpolateKnot(conveyorClock, SKIP_N_OPACITY), [conveyorClock])

  const conveyorHalo = useMemo(() => interpolateKnot(conveyorClock, SKIP_HALO_OPACITY), [conveyorClock])
  const combinedHaloOpacity = useMemo(
    () => Animated.add(pressHalo, conveyorHalo).interpolate({
      inputRange: [0, 1, 2],
      outputRange: [0, 1, 1],
      extrapolate: 'clamp',
    }),
    [pressHalo, conveyorHalo],
  )

  const handleIn = useCallback(() => {
    didPressRef.current = false
    Animated.parallel([
      Animated.timing(pressScale, { toValue: 0.88, duration: 65, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(pressHalo, { toValue: 1, duration: 28, useNativeDriver: true }),
    ]).start()
  }, [pressScale, pressHalo])

  const handleOut = useCallback(() => {
    if (didPressRef.current) return
    Animated.parallel([
      Animated.spring(pressScale, { toValue: 1, tension: 260, friction: 18, useNativeDriver: true }),
      Animated.timing(pressHalo, { toValue: 0, duration: 190, useNativeDriver: true }),
    ]).start()
  }, [pressScale, pressHalo])

  const handlePress = useCallback(() => {
    didPressRef.current = true
    triggerConveyor()
    onPress()
  }, [triggerConveyor, onPress])

  return (
    <Pressable
      style={styles.transportBtn}
      hitSlop={ICON_HIT_SLOP}
      onPressIn={handleIn}
      onPressOut={handleOut}
      onPress={handlePress}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.pressHalo,
          {
            width: haloDiameter,
            height: haloDiameter,
            borderRadius: haloDiameter / 2,
            backgroundColor: haloColor,
            opacity: combinedHaloOpacity,
          },
        ]}
      />
      <Animated.View
        style={[
          styles.skipConveyorStage,
          {
            width: size,
            height: size,
            transform: [{ scale: pressScale }],
          },
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.skipTriLayer,
            {
              opacity: rOpacity,
              transform: [{ translateX: rTx }, { scale: rScale }],
            },
          ]}
        >
          <AppleIcon name={triGlyph} size={size} color={color} />
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.skipTriLayer,
            {
              transform: [{ translateX: lTx }, { scale: lScale }],
            },
          ]}
        >
          <AppleIcon name={triGlyph} size={size} color={color} />
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.skipTriLayer,
            {
              opacity: nOpacity,
              transform: [{ translateX: nTx }, { scale: nScale }],
            },
          ]}
        >
          <AppleIcon name={triGlyph} size={size} color={color} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  )
})

const PlayPauseControlButton = memo(({
  isPlay,
  size,
  color,
  haloColor,
  onPress,
}: {
  isPlay: boolean
  size: number
  color: string
  haloColor: string
  onPress: () => void
}) => {
  const [displayedPlay, setDisplayedPlay] = useState(isPlay)
  const morphClock = useRef(new Animated.Value(PLAY_MORPH_CURVE.durationMs)).current
  const pressScale = useRef(new Animated.Value(1)).current
  const haloOpacity = useRef(new Animated.Value(0)).current
  const prevPlayRef = useRef(isPlay)

  useEffect(() => {
    if (prevPlayRef.current === isPlay) return
    prevPlayRef.current = isPlay
    const anim = runKnotClock(morphClock, PLAY_MORPH_CURVE.durationMs)
    const swapTimer = setTimeout(() => {
      setDisplayedPlay(isPlay)
    }, PLAY_MORPH_SWAP_MS)
    return () => {
      clearTimeout(swapTimer)
      anim.stop()
    }
  }, [isPlay, morphClock])

  const morphScale = useMemo(
    () => interpolateKnot(morphClock, PLAY_MORPH_CURVE),
    [morphClock],
  )
  const combinedScale = useMemo(
    () => Animated.multiply(morphScale, pressScale),
    [morphScale, pressScale],
  )

  const handleIn = useCallback(() => {
    Animated.parallel([
      Animated.timing(pressScale, { toValue: 0.88, duration: 90, useNativeDriver: true }),
      Animated.timing(haloOpacity, { toValue: 1, duration: 90, useNativeDriver: true }),
    ]).start()
  }, [pressScale, haloOpacity])

  const handleOut = useCallback(() => {
    Animated.parallel([
      Animated.spring(pressScale, { toValue: 1, tension: 260, friction: 17, useNativeDriver: true }),
      Animated.timing(haloOpacity, { toValue: 0, duration: 220, useNativeDriver: true }),
    ]).start()
  }, [pressScale, haloOpacity])

  return (
    <Pressable
      style={styles.playMainBtn}
      hitSlop={ICON_HIT_SLOP}
      onPressIn={handleIn}
      onPressOut={handleOut}
      onPress={onPress}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.pressHaloLarge,
          {
            backgroundColor: haloColor,
            opacity: haloOpacity,
          },
        ]}
      />
      <Animated.View style={{ transform: [{ scale: combinedScale }] }}>
        <AppleIcon name={displayedPlay ? 'pause' : 'play'} size={size} color={color} />
      </Animated.View>
    </Pressable>
  )
})

export const AppleTransportRow = memo(({
  compact = false,
  horizontalInset = 24,
  onUserInteract,
}: {
  compact?: boolean
  horizontalInset?: number
  onUserInteract?: () => void
}) => {
  const palette = useApplePalette()
  const isPlay = useSettledIsPlay()
  const skipSize = compact ? 34 : 38
  const playSize = compact ? 32 : 36

  const handlePrev = useCallback(() => {
    onUserInteract?.()
    void playPrev()
  }, [onUserInteract])

  const handleToggle = useCallback(() => {
    onUserInteract?.()
    // When button shows Pause (including during track-switch handoff window), cancel pending load and pause immediately
    if (isPlay || playerState.isPlay) {
      clearTrackSwitchGuard()
      void pause()
    } else {
      togglePlay()
    }
  }, [onUserInteract, isPlay])

  const handleNext = useCallback(() => {
    onUserInteract?.()
    void playNext()
  }, [onUserInteract])

  return (
    <View
      style={[
        styles.transportRow,
        {
          paddingHorizontal: horizontalInset + 4,
          paddingVertical: compact ? 3 : 7,
        },
      ]}
    >
      <SkipControlButton
        icon="prev"
        size={skipSize}
        color={palette.ink}
        haloColor={palette.halo}
        onPress={handlePrev}
      />
      <PlayPauseControlButton
        isPlay={isPlay}
        size={playSize}
        color={palette.ink}
        haloColor={palette.halo}
        onPress={handleToggle}
      />
      <SkipControlButton
        icon="next"
        size={skipSize}
        color={palette.ink}
        haloColor={palette.halo}
        onPress={handleNext}
      />
    </View>
  )
})

const ToolbarCircleBtn = memo(({
  icon,
  size,
  circleSize,
  active,
  activeBg,
  haloColor,
  activeColor,
  inactiveColor,
  pulseKey,
  onPress,
}: {
  icon: AppleIconName
  size: number
  circleSize: number
  active: boolean
  activeBg: string
  haloColor: string
  activeColor: string
  inactiveColor: string
  pulseKey?: string
  onPress: () => void
}) => {
  const scale = useRef(new Animated.Value(1)).current
  const haloOpacity = useRef(new Animated.Value(0)).current
  const prevPulseRef = useRef(pulseKey)

  useEffect(() => {
    if (!pulseKey || prevPulseRef.current === pulseKey) return
    prevPulseRef.current = pulseKey
    scale.stopAnimation()
    scale.setValue(0.82)
    Animated.spring(scale, {
      toValue: 1,
      tension: 260,
      friction: 15,
      useNativeDriver: true,
    }).start()
  }, [pulseKey, scale])

  const handleIn = useCallback(() => {
    Animated.parallel([
      Animated.timing(scale, { toValue: 0.86, duration: 80, useNativeDriver: true }),
      Animated.timing(haloOpacity, { toValue: 1, duration: 80, useNativeDriver: true }),
    ]).start()
  }, [scale, haloOpacity])

  const handleOut = useCallback(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, tension: 260, friction: 18, useNativeDriver: true }),
      Animated.timing(haloOpacity, { toValue: 0, duration: 190, useNativeDriver: true }),
    ]).start()
  }, [scale, haloOpacity])

  return (
    <Pressable
      style={styles.toolbarSlot}
      hitSlop={ICON_HIT_SLOP}
      onPressIn={handleIn}
      onPressOut={handleOut}
      onPress={onPress}
    >
      {!active
        ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.bottomCircleBtn,
              styles.toolbarHalo,
              {
                width: circleSize,
                height: circleSize,
                borderRadius: circleSize / 2,
                backgroundColor: haloColor,
                opacity: haloOpacity,
              },
            ]}
          />
          )
        : null}
      <Animated.View
        style={[
          styles.bottomCircleBtn,
          {
            width: circleSize,
            height: circleSize,
            borderRadius: circleSize / 2,
            backgroundColor: active ? activeBg : 'transparent',
            transform: [{ scale }],
          },
        ]}
      >
        <AppleIcon
          name={icon}
          size={size}
          color={active ? activeColor : inactiveColor}
        />
      </Animated.View>
    </Pressable>
  )
})

export const AppleBottomToolbar = memo(({
  lyricsActive,
  queueActive,
  compact = false,
  horizontalInset = 24,
  onToggleLyrics,
  onToggleQueue,
  onUserInteract,
}: {
  lyricsActive: boolean
  queueActive: boolean
  compact?: boolean
  horizontalInset?: number
  onToggleLyrics: () => void
  onToggleQueue: () => void
  onUserInteract?: () => void
}) => {
  const palette = useApplePalette()
  const { modeIcon, toggleNextPlayMode, togglePlayMethod } = usePlayModeToggle()

  const circleSize = compact ? 36 : 40
  const iconSize = compact ? 20 : 22

  const handleLyrics = useCallback(() => {
    onUserInteract?.()
    onToggleLyrics()
  }, [onUserInteract, onToggleLyrics])

  const handleMode = useCallback(() => {
    onUserInteract?.()
    toggleNextPlayMode()
  }, [onUserInteract, toggleNextPlayMode])

  const handleQueue = useCallback(() => {
    onUserInteract?.()
    onToggleQueue()
  }, [onUserInteract, onToggleQueue])

  return (
    <View style={[styles.bottomBar, { paddingHorizontal: horizontalInset + 4 }]}>
      <ToolbarCircleBtn
        icon={lyricsActive ? 'lyrics-fill' : 'lyrics'}
        size={iconSize}
        circleSize={circleSize}
        active={lyricsActive}
        activeBg={palette.pillActiveBg}
        haloColor={palette.halo}
        activeColor={palette.pillActiveInk}
        inactiveColor={palette.inkSub}
        onPress={handleLyrics}
      />

      <ToolbarCircleBtn
        icon={modeIcon}
        size={iconSize}
        circleSize={circleSize}
        active={false}
        activeBg={palette.pillActiveBg}
        haloColor={palette.halo}
        activeColor={palette.pillActiveInk}
        inactiveColor={palette.inkSub}
        pulseKey={togglePlayMethod}
        onPress={handleMode}
      />

      <ToolbarCircleBtn
        icon="queue"
        size={iconSize}
        circleSize={circleSize}
        active={queueActive}
        activeBg={palette.pillActiveBg}
        haloColor={palette.halo}
        activeColor={palette.pillActiveInk}
        inactiveColor={palette.inkSub}
        onPress={handleQueue}
      />
    </View>
  )
})

/**
 * Floating translucent Apple Liquid Glass HUD pill for unmistakable play-mode
 * switch confirmation inside PlayDetail (never clipped by BYD bottom climate bar).
 */
export const AppleModeToast = memo(() => {
  const palette = useApplePalette()
  const statusBarHeight = useStatusbarHeight()
  const [payload, setPayload] = useState<ModeHudPayload | null>(null)
  const opacity = useRef(new Animated.Value(0)).current
  const translateY = useRef(new Animated.Value(-8)).current
  const scale = useRef(new Animated.Value(0.94)).current
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestIdRef = useRef(0)

  useEffect(() => {
    const clearTimer = () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current)
        hideTimerRef.current = null
      }
    }
    const unsub = subscribeModeHud((next) => {
      clearTimer()
      latestIdRef.current = next.id
      setPayload(next)

      opacity.stopAnimation()
      translateY.stopAnimation()
      scale.stopAnimation()
      opacity.setValue(0)
      translateY.setValue(-8)
      scale.setValue(0.94)

      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 150, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.spring(translateY, { toValue: 0, tension: 220, friction: 20, useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, tension: 240, friction: 20, useNativeDriver: true }),
      ]).start()

      hideTimerRef.current = setTimeout(() => {
        hideTimerRef.current = null
        if (latestIdRef.current !== next.id) return
        Animated.parallel([
          Animated.timing(opacity, { toValue: 0, duration: 220, easing: Easing.in(Easing.quad), useNativeDriver: true }),
          Animated.timing(translateY, { toValue: -6, duration: 220, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        ]).start(({ finished }) => {
          if (finished && latestIdRef.current === next.id) {
            setPayload(null)
          }
        })
      }, 1350)
    })

    return () => {
      latestIdRef.current = -1
      clearTimer()
      opacity.stopAnimation()
      translateY.stopAnimation()
      scale.stopAnimation()
      unsub()
    }
  }, [opacity, translateY, scale])

  if (!payload) return null

  const topOffset = Math.max(statusBarHeight, 34) + 10

  return (
    <View pointerEvents="none" style={[styles.modeHudHost, { top: topOffset }]}>
      <Animated.View
        style={[
          styles.modeHudPill,
          {
            backgroundColor: palette.glassBg,
            borderColor: palette.glassBorder,
            opacity,
            transform: [{ translateY }, { scale }],
          },
        ]}
      >
        <AppleIcon name={payload.icon} size={17} color={palette.ink} />
        <Text size={12} color={palette.ink} style={styles.modeHudText}>
          {payload.label}
        </Text>
      </Animated.View>
    </View>
  )
})

/**
 * Anchored Apple Liquid Glass floating popover menu for `•••`.
 * Uses permanent borderRadius + pure GPU scale/opacity transitions (never animates borderRadius).
 */
interface AppleMoreMenuProps {
  direction: 'vertical' | 'horizontal'
  onVisibilityChange?: (open: boolean) => void
}

export const AppleMoreMenu = memo(forwardRef<AppleMoreMenuType, AppleMoreMenuProps>(({ direction, onVisibilityChange }, ref) => {
  const palette = useApplePalette()
  const settingPopupRef = useRef<SettingPopupType>(null)
  const musicAddModalRef = useRef<MusicAddModalType>(null)
  const desktopLyricEnableRef = useRef<DesktopLyricEnableType>(null)
  const timeoutModalRef = useRef<TimeoutExitEditModalType>(null)

  const enabledDesktopLyric = useSettingValue('desktopLyric.enable')
  const playbackRate = useSettingValue('player.playbackRate')
  const lrcSizeKey = direction === 'horizontal'
    ? 'playDetail.horizontal.style.lrcFontSize'
    : 'playDetail.vertical.style.lrcFontSize'
  const lrcFontSize = useSettingValue(lrcSizeKey)
  const timeInfo = useTimeInfo()

  const [mounted, setMounted] = useState(false)
  const [closing, setClosing] = useState(false)
  const [anchor, setAnchor] = useState<MoreMenuAnchor>('bottom')
  const visibleRef = useRef(false)
  const tokenRef = useRef(0)
  const rafIdRef = useRef<number | null>(null)
  const afterCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const animScale = useRef(new Animated.Value(0.9)).current
  const animOpacity = useRef(new Animated.Value(0)).current
  const onVisChangeRef = useRef(onVisibilityChange)
  onVisChangeRef.current = onVisibilityChange

  const cancelPendingRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => {
      cancelPendingRaf()
      if (afterCloseTimerRef.current) {
        clearTimeout(afterCloseTimerRef.current)
        afterCloseTimerRef.current = null
      }
    }
  }, [cancelPendingRaf])

  const hideMenu = useCallback((afterClose?: () => void) => {
    if (!visibleRef.current) return
    visibleRef.current = false
    const tok = ++tokenRef.current
    cancelPendingRaf()
    setClosing(true)
    onVisChangeRef.current?.(false)

    animScale.stopAnimation()
    animOpacity.stopAnimation()
    Animated.parallel([
      Animated.timing(animScale, {
        toValue: 0.93,
        duration: 140,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(animOpacity, {
        toValue: 0,
        duration: 135,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(() => {
      if (tokenRef.current !== tok || visibleRef.current) return
      setClosing(false)
      setMounted(false)
      if (afterClose) {
        if (afterCloseTimerRef.current) clearTimeout(afterCloseTimerRef.current)
        afterCloseTimerRef.current = setTimeout(() => {
          afterCloseTimerRef.current = null
          afterClose()
        }, 60)
      }
    })
  }, [animScale, animOpacity, cancelPendingRaf])

  const showMenu = useCallback((nextAnchor: MoreMenuAnchor = 'bottom') => {
    visibleRef.current = true
    const tok = ++tokenRef.current
    cancelPendingRaf()
    setAnchor(nextAnchor)
    setClosing(false)
    setMounted(true)
    onVisChangeRef.current?.(true)

    animScale.stopAnimation()
    animOpacity.stopAnimation()
    animScale.setValue(0.9)
    animOpacity.setValue(0)
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null
      if (!visibleRef.current || tokenRef.current !== tok) return
      Animated.parallel([
        Animated.spring(animScale, {
          toValue: 1,
          tension: 240,
          friction: 22,
          useNativeDriver: true,
        }),
        Animated.timing(animOpacity, {
          toValue: 1,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start()
    })
  }, [animScale, animOpacity, cancelPendingRaf])

  useImperativeHandle(ref, () => ({
    show: showMenu,
    hide: () => { hideMenu() },
  }), [showMenu, hideMenu])

  const applyRate = useCallback((rate: number) => {
    const rounded = parseFloat(rate.toFixed(2))
    void setPlaybackRate(rounded).then(() => {
      void setLyricPlaybackRate(rounded)
      void updateMetaData(playerState.musicInfo, playerState.isPlay, true)
    })
    updateSetting({ 'player.playbackRate': rounded })
  }, [])

  const stepRate = useCallback((delta: -1 | 1) => {
    let idx = SPEED_PRESETS.findIndex(r => Math.abs(r - playbackRate) < 0.03)
    if (idx < 0) {
      idx = SPEED_PRESETS.findIndex(r => r >= playbackRate)
      if (idx < 0) idx = SPEED_PRESETS.length - 1
    }
    const nextIdx = Math.max(0, Math.min(SPEED_PRESETS.length - 1, idx + delta))
    applyRate(SPEED_PRESETS[nextIdx])
  }, [playbackRate, applyRate])

  const lrcMinSetting = 150
  const lrcMaxSetting = direction === 'horizontal' ? 300 : 260
  const displayLrcSize = Math.max(15, Math.min(direction === 'horizontal' ? 30 : 26, Math.round(lrcFontSize / 10)))

  const stepLrcSize = useCallback((delta: number) => {
    const clampedCur = Math.max(lrcMinSetting, Math.min(lrcMaxSetting, lrcFontSize))
    const next = Math.max(lrcMinSetting, Math.min(lrcMaxSetting, clampedCur + delta))
    if (next !== lrcFontSize) {
      updateSetting({ [lrcSizeKey]: next })
    }
  }, [lrcFontSize, lrcSizeKey, lrcMaxSetting])

  const handleAddToPlaylist = useCallback(() => {
    hideMenu(() => {
      const musicInfo = playerState.playMusicInfo.musicInfo
      if (!musicInfo) return
      musicAddModalRef.current?.show({
        musicInfo: 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo,
        isMove: false,
        listId: playerState.playMusicInfo.listId ?? LIST_IDS.DEFAULT,
      })
    })
  }, [hideMenu])

  const handleOpenSettings = useCallback(() => {
    hideMenu(() => {
      requestAnimationFrame(() => {
        settingPopupRef.current?.show()
      })
    })
  }, [hideMenu])

  const handleToggleDesktopLyric = useCallback(() => {
    hideMenu(() => {
      desktopLyricEnableRef.current?.setEnabled(!enabledDesktopLyric)
    })
  }, [hideMenu, enabledDesktopLyric])

  const handleOpenTimeout = useCallback(() => {
    hideMenu(() => {
      requestAnimationFrame(() => {
        timeoutModalRef.current?.show()
      })
    })
  }, [hideMenu])

  const handleOpenComments = useCallback(() => {
    hideMenu(() => {
      if (commonState.componentIds.playDetail) {
        navigations.pushCommentScreen(commonState.componentIds.playDetail)
      }
    })
  }, [hideMenu])

  return (
    <>
      {mounted
        ? (
          <Modal
            transparent
            visible
            animationType="none"
            statusBarTranslucent
            onRequestClose={() => { hideMenu() }}
          >
            <Pressable
              pointerEvents={closing ? 'none' : 'auto'}
              style={[
                styles.popoverBackdrop,
                direction === 'horizontal'
                  ? styles.popoverAlignHorizontal
                  : (anchor === 'top' ? styles.popoverAlignVerticalTop : styles.popoverAlignVertical),
              ]}
              onPress={() => { hideMenu() }}
            >
              <Animated.View
                style={[
                  styles.popoverCard,
                  {
                    backgroundColor: palette.glassBg,
                    borderColor: palette.glassBorder,
                    opacity: animOpacity,
                    transform: [{ scale: animScale }],
                  },
                ]}
                onStartShouldSetResponder={() => true}
              >
                {/* Top 2 Quick Action Tiles */}
                <View style={styles.quickTileRow}>
                  <TouchableOpacity
                    style={[styles.quickTile, { backgroundColor: palette.glassTileBg }]}
                    activeOpacity={0.65}
                    onPress={handleAddToPlaylist}
                  >
                    <AppleIcon name="plus" size={20} color={palette.ink} />
                    <Text size={11.5} color={palette.ink} style={styles.quickTileText}>加入歌单</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.quickTile, { backgroundColor: palette.glassTileBg }]}
                    activeOpacity={0.65}
                    onPress={handleOpenSettings}
                  >
                    <AppleIcon name="settings" size={20} color={palette.ink} />
                    <Text size={11.5} color={palette.ink} style={styles.quickTileText}>设置</Text>
                  </TouchableOpacity>
                </View>

                <View style={[styles.popoverDivider, { backgroundColor: palette.hairline }]} />

                {/* Inline Playback Speed Stepper */}
                <View style={styles.popoverRow}>
                  <View style={styles.popoverRowLeft}>
                    <View style={styles.popoverIconBox}>
                      <AppleIcon name="speed" size={18.5} color={palette.inkSub} />
                    </View>
                    <Text size={12.5} color={palette.ink} style={styles.popoverLabel}>倍速</Text>
                  </View>
                  <View style={[styles.stepperGroup, { backgroundColor: palette.glassTileBg }]}>
                    <TouchableOpacity
                      style={styles.stepperBtn}
                      activeOpacity={0.6}
                      onPress={() => { stepRate(-1) }}
                    >
                      <Text size={13} color={palette.ink} style={styles.stepperBtnTxt}>−</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.stepperValBtn}
                      activeOpacity={0.6}
                      onPress={() => { applyRate(1.0) }}
                    >
                      <Text size={11.5} color={palette.ink} style={styles.stepperValTxt}>
                        {playbackRate.toFixed(2).replace(/\.00$/, '.0')}×
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.stepperBtn}
                      activeOpacity={0.6}
                      onPress={() => { stepRate(1) }}
                    >
                      <Text size={13} color={palette.ink} style={styles.stepperBtnTxt}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Inline Lyric Font Size Stepper */}
                <View style={[styles.popoverRow, direction === 'horizontal' ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.hairline } : undefined]}>
                  <View style={styles.popoverRowLeft}>
                    <View style={styles.popoverIconBox}>
                      <AppleIcon name="text-size" size={18.5} color={palette.inkSub} />
                    </View>
                    <Text size={12.5} color={palette.ink} style={styles.popoverLabel}>歌词字号</Text>
                  </View>
                  <View style={[styles.stepperGroup, { backgroundColor: palette.glassTileBg }]}>
                    <TouchableOpacity
                      style={styles.stepperBtn}
                      activeOpacity={0.6}
                      onPress={() => { stepLrcSize(-20) }}
                    >
                      <Text size={13} color={palette.ink} style={styles.stepperBtnTxt}>−</Text>
                    </TouchableOpacity>
                    <View style={styles.stepperValBtn}>
                      <Text size={11.5} color={palette.ink} style={styles.stepperValTxt}>
                        {displayLrcSize}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.stepperBtn}
                      activeOpacity={0.6}
                      onPress={() => { stepLrcSize(20) }}
                    >
                      <Text size={13} color={palette.ink} style={styles.stepperBtnTxt}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* 7-Split Extra Rows */}
                {direction === 'horizontal'
                  ? (
                    <>
                      <TouchableOpacity
                        style={[styles.popoverRow, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.hairline }]}
                        activeOpacity={0.65}
                        onPress={handleToggleDesktopLyric}
                      >
                        <View style={styles.popoverRowLeft}>
                          <View style={styles.popoverIconBox}>
                            <AppleIcon
                              name={enabledDesktopLyric ? 'lyrics-fill' : 'lyrics'}
                              size={18.5}
                              color={enabledDesktopLyric ? APPLE_ACCENT_RED : palette.inkSub}
                            />
                          </View>
                          <Text size={12.5} color={palette.ink} style={styles.popoverLabel}>桌面歌词</Text>
                        </View>
                        <Text size={11.5} color={enabledDesktopLyric ? APPLE_ACCENT_RED : palette.inkMuted} style={styles.popoverRightMeta}>
                          {enabledDesktopLyric ? '开' : '关'}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.popoverRow, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.hairline }]}
                        activeOpacity={0.65}
                        onPress={handleOpenTimeout}
                      >
                        <View style={styles.popoverRowLeft}>
                          <View style={styles.popoverIconBox}>
                            <AppleIcon
                              name="timer"
                              size={18.5}
                              color={timeInfo.active ? APPLE_ACCENT_RED : palette.inkSub}
                            />
                          </View>
                          <Text size={12.5} color={palette.ink} style={styles.popoverLabel}>定时退出</Text>
                        </View>
                        <Text size={11.5} color={timeInfo.active ? APPLE_ACCENT_RED : palette.inkMuted} style={styles.popoverRightMeta}>
                          {timeInfo.active ? '已开' : ''}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.popoverRow}
                        activeOpacity={0.65}
                        onPress={handleOpenComments}
                      >
                        <View style={styles.popoverRowLeft}>
                          <View style={styles.popoverIconBox}>
                            <AppleIcon name="comment" size={18.5} color={palette.inkSub} />
                          </View>
                          <Text size={12.5} color={palette.ink} style={styles.popoverLabel}>评论</Text>
                        </View>
                        <AppleIcon name="chevron-right" size={16} color={palette.inkSub} />
                      </TouchableOpacity>
                    </>
                    )
                  : null}
              </Animated.View>
            </Pressable>
          </Modal>
          )
        : null}

      <SettingPopup
        ref={settingPopupRef}
        position={direction === 'horizontal' ? 'left' : 'bottom'}
        direction={direction}
      />
      <MusicAddModal ref={musicAddModalRef} />
      {direction === 'horizontal'
        ? (
          <>
            <DesktopLyricEnable ref={desktopLyricEnableRef} />
            <TimeoutExitEditModal ref={timeoutModalRef} timeInfo={timeInfo} />
          </>
          )
        : null}
    </>
  )
}))

const styles = StyleSheet.create({
  artStage: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  artSlideLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  artShadow: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  artClip: {
    width: '100%',
    height: '100%',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  artImage: {
    width: '100%',
    height: '100%',
  },
  artPlaceholder: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  largeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 6,
  },
  miniRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  miniThumbWrap: {
    width: 42,
    height: 42,
    borderRadius: 7,
    overflow: 'hidden',
    marginRight: 11,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
  miniThumb: {
    width: 42,
    height: 42,
    borderRadius: 7,
  },
  metaTextCol: {
    flex: 1,
    minWidth: 0,
    paddingRight: 10,
  },
  titleBold: {
    fontWeight: '700',
    letterSpacing: -0.25,
  },
  artistLarge: {
    marginTop: 2,
    fontWeight: '500',
  },
  artistSub: {
    marginTop: 1.5,
    fontWeight: '500',
  },
  metaActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  framelessBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  transportBtn: {
    width: 64,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipConveyorStage: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipTriLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playMainBtn: {
    width: 68,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressHalo: {
    position: 'absolute',
    width: 54,
    height: 54,
    borderRadius: 27,
  },
  pressHaloLarge: {
    position: 'absolute',
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    paddingBottom: 10,
  },
  toolbarSlot: {
    width: 46,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolbarHalo: {
    position: 'absolute',
  },
  bottomCircleBtn: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeHudHost: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 30,
  },
  modeHudPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1,
    elevation: 12,
  },
  modeHudText: {
    fontWeight: '600',
  },
  popoverBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  popoverAlignVertical: {
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    paddingRight: 16,
    paddingBottom: 164,
  },
  popoverAlignVerticalTop: {
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingRight: 16,
    paddingTop: 112,
  },
  popoverAlignHorizontal: {
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingLeft: '14%',
  },
  popoverCard: {
    width: 268,
    borderRadius: 22,
    borderWidth: 1,
    padding: 13,
    elevation: 20,
  },
  quickTileRow: {
    flexDirection: 'row',
    gap: 10,
  },
  quickTile: {
    flex: 1,
    height: 58,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  quickTileText: {
    fontWeight: '600',
  },
  popoverDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 10,
  },
  popoverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingHorizontal: 2,
  },
  popoverRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  popoverIconBox: {
    width: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  popoverLabel: {
    fontWeight: '500',
  },
  popoverRightMeta: {
    paddingRight: 2,
    fontWeight: '500',
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    overflow: 'hidden',
  },
  stepperBtn: {
    width: 32,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperBtnTxt: {
    fontWeight: '700',
  },
  stepperValBtn: {
    minWidth: 44,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  stepperValTxt: {
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
})
