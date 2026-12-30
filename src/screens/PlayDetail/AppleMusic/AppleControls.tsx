import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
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
import { collectMusic, playNext, playPrev, togglePlay, uncollectMusic } from '@/core/player/player'
import { setPlaybackRate, updateMetaData } from '@/plugins/player'
import { setPlaybackRate as setLyricPlaybackRate } from '@/core/lyric'
import { updateSetting } from '@/core/common'
import { getListMusics } from '@/utils/listManage'
import { LIST_IDS, MUSIC_TOGGLE_MODE, MUSIC_TOGGLE_MODE_LIST } from '@/config/constant'
import { toast } from '@/utils/tools'
import { navigations } from '@/navigation'
import playerState from '@/store/player/state'
import commonState from '@/store/common/state'
import { useI18n } from '@/lang'
import { APPLE_ACCENT_RED, useApplePalette } from './AmbientBackdrop'
import MarqueeText from './MarqueeText'
import AppleProgressBar from './AppleProgressBar'
import {
  FAVORITE_POP_CURVE,
  interpolateKnot,
  PAUSE_COVER_CURVE,
  PLAY_MORPH_CURVE,
  PLAY_MORPH_SWAP_MS,
  RESUME_COVER_CURVE,
  runKnotClock,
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

export const usePlayModeToggle = () => {
  const togglePlayMethod = useSettingValue('player.togglePlayMethod')
  const t = useI18n()

  const toggleNextPlayMode = useCallback(() => {
    let index = MUSIC_TOGGLE_MODE_LIST.indexOf(togglePlayMethod)
    if (++index >= MUSIC_TOGGLE_MODE_LIST.length) index = 0
    const mode = MUSIC_TOGGLE_MODE_LIST[index]
    updateSetting({ 'player.togglePlayMethod': mode })
    let modeName: 'play_list_loop' | 'play_list_random' | 'play_list_order' | 'play_single_loop' | 'play_single'
    switch (mode) {
      case MUSIC_TOGGLE_MODE.listLoop:
        modeName = 'play_list_loop'
        break
      case MUSIC_TOGGLE_MODE.random:
        modeName = 'play_list_random'
        break
      case MUSIC_TOGGLE_MODE.list:
        modeName = 'play_list_order'
        break
      case MUSIC_TOGGLE_MODE.singleLoop:
        modeName = 'play_single_loop'
        break
      default:
        modeName = 'play_single'
        break
    }
    toast(t(modeName))
  }, [togglePlayMethod, t])

  const modeIcon = useMemo<AppleIconName>(() => {
    switch (togglePlayMethod) {
      case MUSIC_TOGGLE_MODE.listLoop:
        return 'repeat'
      case MUSIC_TOGGLE_MODE.random:
        return 'shuffle'
      case MUSIC_TOGGLE_MODE.list:
        return 'order'
      case MUSIC_TOGGLE_MODE.singleLoop:
        return 'repeat-one'
      default:
        return 'single-stop'
    }
  }, [togglePlayMethod])

  return { modeIcon, toggleNextPlayMode, togglePlayMethod }
}

/**
 * Asymmetric Apple Music cover card:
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
  const isPlay = useIsPlay()

  const [animMode, setAnimMode] = useState<'pause' | 'resume'>(isPlay ? 'resume' : 'pause')
  const pauseClock = useRef(new Animated.Value(PAUSE_COVER_CURVE.durationMs)).current
  const resumeClock = useRef(new Animated.Value(RESUME_COVER_CURVE.durationMs)).current
  const prevPlayRef = useRef(isPlay)

  useEffect(() => {
    if (prevPlayRef.current === isPlay) return
    prevPlayRef.current = isPlay

    if (isPlay) {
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
  }, [isPlay, pauseClock, resumeClock])

  const coverScale = useMemo(
    () => (animMode === 'resume'
      ? interpolateKnot(resumeClock, RESUME_COVER_CURVE)
      : interpolateKnot(pauseClock, PAUSE_COVER_CURVE)),
    [animMode, pauseClock, resumeClock],
  )

  const radius = Math.min(18, Math.max(10, Math.round(size * 0.056)))
  const surfaceBg = palette.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(21,24,31,0.07)'

  const inner = (
    <Animated.View
      style={[
        styles.artShadow,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: surfaceBg,
          elevation: isPlay ? 14 : 4,
          transform: [{ scale: coverScale }],
        },
      ]}
    >
      <View
        style={[styles.artClip, { borderRadius: radius }]}
        nativeID={nativeID}
      >
        {musicInfo.pic
          ? (
            <Image
              url={musicInfo.pic}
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
  const scaleX = useRef(new Animated.Value(1)).current
  const scaleY = useRef(new Animated.Value(1)).current
  const haloOpacity = useRef(new Animated.Value(0)).current
  const haloScale = useRef(new Animated.Value(0.84)).current

  const handleIn = useCallback(() => {
    Animated.parallel([
      Animated.timing(scaleX, { toValue: 0.85, duration: 90, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(scaleY, { toValue: 0.94, duration: 90, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(haloOpacity, { toValue: 1, duration: 90, useNativeDriver: true }),
      Animated.timing(haloScale, { toValue: 1, duration: 120, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start()
  }, [scaleX, scaleY, haloOpacity, haloScale])

  const handleOut = useCallback(() => {
    Animated.parallel([
      Animated.spring(scaleX, { toValue: 1, tension: 260, friction: 16, useNativeDriver: true }),
      Animated.spring(scaleY, { toValue: 1, tension: 260, friction: 16, useNativeDriver: true }),
      Animated.timing(haloOpacity, { toValue: 0, duration: 220, useNativeDriver: true }),
      Animated.timing(haloScale, { toValue: 0.86, duration: 220, useNativeDriver: true }),
    ]).start()
  }, [scaleX, scaleY, haloOpacity, haloScale])

  return (
    <Pressable
      style={styles.transportBtn}
      hitSlop={ICON_HIT_SLOP}
      onPressIn={handleIn}
      onPressOut={handleOut}
      onPress={onPress}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.pressHalo,
          {
            backgroundColor: haloColor,
            opacity: haloOpacity,
            transform: [{ scale: haloScale }],
          },
        ]}
      />
      <Animated.View style={{ transform: [{ scaleX }, { scaleY }] }}>
        <AppleIcon name={icon} size={size} color={color} />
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
  const isPlay = useIsPlay()
  const skipSize = compact ? 34 : 38
  const playSize = compact ? 32 : 36

  const handlePrev = useCallback(() => {
    onUserInteract?.()
    void playPrev()
  }, [onUserInteract])

  const handleToggle = useCallback(() => {
    onUserInteract?.()
    togglePlay()
  }, [onUserInteract])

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
  showDot,
  activeBg,
  inactiveBg,
  activeColor,
  inactiveColor,
  dotColor,
  onPress,
}: {
  icon: AppleIconName
  size: number
  circleSize: number
  active: boolean
  showDot?: boolean
  activeBg: string
  inactiveBg: string
  activeColor: string
  inactiveColor: string
  dotColor: string
  onPress: () => void
}) => {
  const scale = useRef(new Animated.Value(1)).current

  const handleIn = useCallback(() => {
    Animated.timing(scale, { toValue: 0.88, duration: 80, useNativeDriver: true }).start()
  }, [scale])

  const handleOut = useCallback(() => {
    Animated.spring(scale, { toValue: 1, tension: 260, friction: 18, useNativeDriver: true }).start()
  }, [scale])

  return (
    <Pressable
      style={styles.toolbarSlot}
      hitSlop={ICON_HIT_SLOP}
      onPressIn={handleIn}
      onPressOut={handleOut}
      onPress={onPress}
    >
      <Animated.View
        style={[
          styles.bottomCircleBtn,
          {
            width: circleSize,
            height: circleSize,
            borderRadius: circleSize / 2,
            backgroundColor: active ? activeBg : inactiveBg,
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
      {showDot
        ? <View style={[styles.modeActiveDot, { backgroundColor: dotColor }]} />
        : null}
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
  const isSpecialMode = togglePlayMethod === MUSIC_TOGGLE_MODE.random || togglePlayMethod === MUSIC_TOGGLE_MODE.singleLoop

  const circleSize = compact ? 36 : 40
  const iconSize = compact ? 19.5 : 22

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
        inactiveBg={palette.pillSubtleBg}
        activeColor={palette.pillActiveInk}
        inactiveColor={palette.inkSub}
        dotColor={palette.ink}
        onPress={handleLyrics}
      />

      <ToolbarCircleBtn
        icon={modeIcon}
        size={iconSize}
        circleSize={circleSize}
        active={false}
        showDot={isSpecialMode}
        activeBg={palette.pillActiveBg}
        inactiveBg={palette.pillSubtleBg}
        activeColor={palette.pillActiveInk}
        inactiveColor={isSpecialMode ? palette.ink : palette.inkSub}
        dotColor={palette.ink}
        onPress={handleMode}
      />

      <ToolbarCircleBtn
        icon="queue"
        size={iconSize}
        circleSize={circleSize}
        active={queueActive}
        activeBg={palette.pillActiveBg}
        inactiveBg={palette.pillSubtleBg}
        activeColor={palette.pillActiveInk}
        inactiveColor={palette.inkSub}
        dotColor={palette.ink}
        onPress={handleQueue}
      />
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
    width: 60,
    height: 52,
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
  bottomCircleBtn: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeActiveDot: {
    position: 'absolute',
    bottom: -1,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  popoverBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.40)',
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
