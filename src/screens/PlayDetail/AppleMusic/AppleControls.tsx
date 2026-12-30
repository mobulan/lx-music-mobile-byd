import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import Popup, { type PopupType } from '@/components/common/Popup'
import MusicAddModal, { type MusicAddModalType } from '@/components/MusicAddModal'
import DesktopLyricEnable, { type DesktopLyricEnableType } from '@/components/DesktopLyricEnable'
import TimeoutExitEditModal, { type TimeoutExitEditModalType, useTimeInfo } from '@/components/TimeoutExitEditModal'
import SettingPopup, { type SettingPopupType } from '../components/SettingPopup'
import { useTheme } from '@/store/theme/hook'
import { useIsPlay, usePlayerMusicInfo } from '@/store/player/hook'
import { useSettingValue } from '@/store/setting/hook'
import { collectMusic, playNext, playPrev, togglePlay, uncollectMusic } from '@/core/player/player'
import { updateSetting } from '@/core/common'
import { getListMusics } from '@/utils/listManage'
import { LIST_IDS, MUSIC_TOGGLE_MODE, MUSIC_TOGGLE_MODE_LIST } from '@/config/constant'
import { toast } from '@/utils/tools'
import { navigations } from '@/navigation'
import playerState from '@/store/player/state'
import commonState from '@/store/common/state'
import { useI18n } from '@/lang'
import { AppleLyricsIcon, AppleMoreDotsIcon, AppleQueueIcon } from './AppleIcons'
import AppleProgressBar from './AppleProgressBar'

const ICON_HIT_SLOP = { top: 8, bottom: 8, left: 6, right: 6 }
const APPLE_LOVE_RED = '#FA2D48'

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

  const toggleLove = useCallback(() => {
    if (!playerState.playMusicInfo.musicInfo) return
    if (loved) {
      uncollectMusic()
      setLoved(false)
      toast('已取消收藏')
    } else {
      collectMusic()
      setLoved(true)
      toast('已添加到我喜欢')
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

  const modeIcon = useMemo(() => {
    switch (togglePlayMethod) {
      case MUSIC_TOGGLE_MODE.listLoop:
        return 'list-loop'
      case MUSIC_TOGGLE_MODE.random:
        return 'list-random'
      case MUSIC_TOGGLE_MODE.list:
        return 'list-order'
      case MUSIC_TOGGLE_MODE.singleLoop:
        return 'single-loop'
      default:
        return 'single'
    }
  }, [togglePlayMethod])

  return { modeIcon, toggleNextPlayMode, togglePlayMethod }
}

export const AppleArtworkCard = memo(({
  size,
  nativeID,
  onPress,
}: {
  size: number
  nativeID?: string
  onPress?: () => void
}) => {
  const theme = useTheme()
  const musicInfo = usePlayerMusicInfo()
  const isPlay = useIsPlay()
  const scaleAnim = useRef(new Animated.Value(isPlay ? 1 : 0.91)).current

  useEffect(() => {
    const anim = Animated.spring(scaleAnim, {
      toValue: isPlay ? 1 : 0.91,
      useNativeDriver: true,
      tension: 120,
      friction: 14,
    })
    anim.start()
    return () => { anim.stop() }
  }, [isPlay, scaleAnim])

  const radius = Math.min(16, Math.max(10, Math.round(size * 0.055)))
  const surfaceBg = theme.isDark ? '#262628' : '#EFEFF4'

  const inner = (
    <Animated.View
      style={[
        styles.artShadow,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: surfaceBg,
          elevation: isPlay ? 10 : 4,
          transform: [{ scale: scaleAnim }],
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
              <Icon name="album" rawSize={Math.round(size * 0.34)} color={theme['c-font-label']} style={styles.artPlaceholderIcon} />
            </View>
            )}
      </View>
    </Animated.View>
  )

  if (!onPress) return inner
  return (
    <TouchableOpacity activeOpacity={0.92} onPress={onPress}>
      {inner}
    </TouchableOpacity>
  )
})

export const AppleTrackMetaRow = memo(({
  variant = 'large',
  horizontalInset = 24,
  onPressThumb,
  onPressMore,
}: {
  variant?: 'large' | 'mini'
  horizontalInset?: number
  onPressThumb?: () => void
  onPressMore: () => void
}) => {
  const theme = useTheme()
  const musicInfo = usePlayerMusicInfo()
  const { loved, toggleLove } = useIsCurrentLoved()

  if (variant === 'mini') {
    return (
      <View style={styles.miniWrap}>
        <View style={[styles.miniRow, { paddingHorizontal: horizontalInset }]}>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={onPressThumb}
            style={[styles.miniThumbWrap, { backgroundColor: theme.isDark ? '#262628' : '#EFEFF4' }]}
          >
            {musicInfo.pic
              ? <Image url={musicInfo.pic} style={styles.miniThumb} />
              : <Icon name="album" rawSize={20} color={theme['c-font-label']} style={styles.artPlaceholderIcon} />}
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={onPressThumb}
            style={styles.metaTextCol}
          >
            <Text size={15} color={theme['c-font']} style={styles.titleBold} numberOfLines={1}>
              {musicInfo.name || '未在播放'}
            </Text>
            <Text size={12} color={theme['c-font-label']} numberOfLines={1} style={styles.artistSub}>
              {musicInfo.singer || '未知歌手'}
            </Text>
          </TouchableOpacity>
          <View style={styles.metaActions}>
            <TouchableOpacity
              style={styles.plainIconBtn}
              hitSlop={ICON_HIT_SLOP}
              activeOpacity={0.55}
              onPress={toggleLove}
            >
              <Icon
                name="love"
                rawSize={19}
                color={loved ? APPLE_LOVE_RED : theme['c-font-label']}
                style={loved ? undefined : styles.mutedIcon}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.plainIconBtn}
              hitSlop={ICON_HIT_SLOP}
              activeOpacity={0.55}
              onPress={onPressMore}
            >
              <View style={styles.moreDotsOpacity}>
                <AppleMoreDotsIcon color={theme['c-font-label']} size={3.6} />
              </View>
            </TouchableOpacity>
          </View>
        </View>
        <View
          style={[
            styles.miniHairline,
            {
              marginHorizontal: horizontalInset,
              backgroundColor: theme['c-font'],
            },
          ]}
        />
      </View>
    )
  }

  return (
    <View style={[styles.largeRow, { paddingHorizontal: horizontalInset }]}>
      <View style={styles.metaTextCol}>
        <Text size={20} color={theme['c-font']} style={styles.titleBold} numberOfLines={1}>
          {musicInfo.name || '未在播放'}
        </Text>
        <Text size={15} color={theme['c-font-label']} numberOfLines={1} style={styles.artistLarge}>
          {musicInfo.singer || '未知歌手'}
        </Text>
      </View>
      <View style={styles.metaActions}>
        <TouchableOpacity
          style={styles.plainIconBtn}
          hitSlop={ICON_HIT_SLOP}
          activeOpacity={0.55}
          onPress={toggleLove}
        >
          <Icon
            name="love"
            rawSize={21}
            color={loved ? APPLE_LOVE_RED : theme['c-font-label']}
            style={loved ? undefined : styles.mutedIcon}
          />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.plainIconBtn}
          hitSlop={ICON_HIT_SLOP}
          activeOpacity={0.55}
          onPress={onPressMore}
        >
          <View style={styles.moreDotsOpacity}>
            <AppleMoreDotsIcon color={theme['c-font-label']} size={4} />
          </View>
        </TouchableOpacity>
      </View>
    </View>
  )
})

export const AppleProgressSection = memo(({ horizontalInset = 24 }: { horizontalInset?: number }) => {
  return <AppleProgressBar horizontalInset={horizontalInset} />
})

export const AppleTransportRow = memo(({
  compact = false,
  horizontalInset = 24,
}: {
  compact?: boolean
  horizontalInset?: number
}) => {
  const theme = useTheme()
  const isPlay = useIsPlay()
  const skipSize = compact ? 25 : 29
  const playSize = compact ? 36 : 42

  return (
    <View
      style={[
        styles.transportRow,
        {
          paddingHorizontal: horizontalInset,
          paddingVertical: compact ? 4 : 8,
        },
      ]}
    >
      <TouchableOpacity
        style={styles.transportBtn}
        hitSlop={ICON_HIT_SLOP}
        activeOpacity={0.5}
        onPress={() => { void playPrev() }}
      >
        <Icon name="prevMusic" color={theme['c-font']} rawSize={skipSize} />
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.playMainBtn}
        hitSlop={ICON_HIT_SLOP}
        activeOpacity={0.5}
        onPress={togglePlay}
      >
        <Icon name={isPlay ? 'pause' : 'play'} color={theme['c-font']} rawSize={playSize} />
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.transportBtn}
        hitSlop={ICON_HIT_SLOP}
        activeOpacity={0.5}
        onPress={() => { void playNext() }}
      >
        <Icon name="nextMusic" color={theme['c-font']} rawSize={skipSize} />
      </TouchableOpacity>
    </View>
  )
})

export const AppleBottomToolbar = memo(({
  lyricsActive,
  queueActive,
  horizontalInset = 24,
  onToggleLyrics,
  onToggleQueue,
}: {
  lyricsActive: boolean
  queueActive: boolean
  horizontalInset?: number
  onToggleLyrics: () => void
  onToggleQueue: () => void
}) => {
  const theme = useTheme()
  const { modeIcon, toggleNextPlayMode, togglePlayMethod } = usePlayModeToggle()
  const isSpecialMode = togglePlayMethod === MUSIC_TOGGLE_MODE.random || togglePlayMethod === MUSIC_TOGGLE_MODE.singleLoop
  const activeFg = theme.isDark ? '#181818' : '#ffffff'

  return (
    <View style={[styles.bottomBar, { paddingHorizontal: horizontalInset }]}>
      <TouchableOpacity
        style={[
          styles.bottomPillBtn,
          lyricsActive ? { backgroundColor: theme['c-primary'] } : undefined,
        ]}
        hitSlop={ICON_HIT_SLOP}
        activeOpacity={0.6}
        onPress={onToggleLyrics}
      >
        <View style={lyricsActive ? undefined : styles.toolbarInactiveOpacity}>
          <AppleLyricsIcon
            active={lyricsActive}
            color={lyricsActive ? activeFg : theme['c-font-label']}
            cutoutColor={lyricsActive ? theme['c-primary'] : theme['c-content-background']}
          />
        </View>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.bottomPillBtn}
        hitSlop={ICON_HIT_SLOP}
        activeOpacity={0.6}
        onPress={toggleNextPlayMode}
      >
        <Icon
          name={modeIcon}
          rawSize={19}
          color={isSpecialMode ? theme['c-primary'] : theme['c-font-label']}
          style={isSpecialMode ? undefined : styles.toolbarInactiveOpacity}
        />
        {isSpecialMode
          ? <View style={[styles.modeActiveDot, { backgroundColor: theme['c-primary'] }]} />
          : null}
      </TouchableOpacity>

      <TouchableOpacity
        style={[
          styles.bottomPillBtn,
          queueActive ? { backgroundColor: theme['c-primary'] } : undefined,
        ]}
        hitSlop={ICON_HIT_SLOP}
        activeOpacity={0.6}
        onPress={onToggleQueue}
      >
        <View style={queueActive ? undefined : styles.toolbarInactiveOpacity}>
          <AppleQueueIcon color={queueActive ? activeFg : theme['c-font-label']} />
        </View>
      </TouchableOpacity>
    </View>
  )
})

export const AppleMoreMenu = memo(({
  direction,
  popupRef,
}: {
  direction: 'vertical' | 'horizontal'
  popupRef: React.RefObject<PopupType>
}) => {
  const theme = useTheme()
  const settingPopupRef = useRef<SettingPopupType>(null)
  const musicAddModalRef = useRef<MusicAddModalType>(null)
  const desktopLyricEnableRef = useRef<DesktopLyricEnableType>(null)
  const timeoutModalRef = useRef<TimeoutExitEditModalType>(null)
  const enabledDesktopLyric = useSettingValue('desktopLyric.enable')
  const timeInfo = useTimeInfo()

  const closeMenu = () => {
    popupRef.current?.setVisible(false)
  }

  const handleAddToPlaylist = () => {
    closeMenu()
    const musicInfo = playerState.playMusicInfo.musicInfo
    if (!musicInfo) return
    musicAddModalRef.current?.show({
      musicInfo: 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo,
      isMove: false,
      listId: playerState.playMusicInfo.listId ?? LIST_IDS.DEFAULT,
    })
  }

  const handleOpenSettings = () => {
    closeMenu()
    requestAnimationFrame(() => {
      settingPopupRef.current?.show()
    })
  }

  const handleToggleDesktopLyric = () => {
    closeMenu()
    desktopLyricEnableRef.current?.setEnabled(!enabledDesktopLyric)
  }

  const handleOpenTimeout = () => {
    closeMenu()
    requestAnimationFrame(() => {
      timeoutModalRef.current?.show()
    })
  }

  const handleOpenComments = () => {
    closeMenu()
    if (commonState.componentIds.playDetail) {
      navigations.pushCommentScreen(commonState.componentIds.playDetail)
    }
  }

  return (
    <>
      <Popup
        ref={popupRef}
        position={direction === 'horizontal' ? 'left' : 'bottom'}
        title="更多选项"
      >
        <ScrollView style={styles.moreList} showsVerticalScrollIndicator={false}>
          <TouchableOpacity
            style={{ ...styles.moreItem, borderBottomColor: theme['c-border-background'] }}
            activeOpacity={0.6}
            onPress={handleAddToPlaylist}
          >
            <View style={styles.moreIconTile}>
              <Icon name="add-music" rawSize={18} color={theme['c-font']} />
            </View>
            <Text size={14} style={styles.moreLabel}>添加到歌单</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={{ ...styles.moreItem, borderBottomColor: direction === 'horizontal' ? theme['c-border-background'] : 'transparent' }}
            activeOpacity={0.6}
            onPress={handleOpenSettings}
          >
            <View style={styles.moreIconTile}>
              <Icon name="slider" rawSize={18} color={theme['c-font']} />
            </View>
            <Text size={14} style={styles.moreLabel}>播放与歌词设置（音量 / 倍速 / 字号）</Text>
          </TouchableOpacity>

          {direction === 'horizontal'
            ? (
              <>
                <TouchableOpacity
                  style={{ ...styles.moreItem, borderBottomColor: theme['c-border-background'] }}
                  activeOpacity={0.6}
                  onPress={handleToggleDesktopLyric}
                >
                  <View style={styles.moreIconTile}>
                    <AppleLyricsIcon
                      active={enabledDesktopLyric}
                      color={enabledDesktopLyric ? theme['c-primary'] : theme['c-font']}
                      cutoutColor={theme['c-content-background']}
                    />
                  </View>
                  <Text size={14} style={styles.moreLabel}>
                    {enabledDesktopLyric ? '关闭悬浮桌面歌词' : '开启悬浮桌面歌词'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ ...styles.moreItem, borderBottomColor: theme['c-border-background'] }}
                  activeOpacity={0.6}
                  onPress={handleOpenTimeout}
                >
                  <View style={styles.moreIconTile}>
                    <Icon
                      name="music_time"
                      rawSize={18}
                      color={timeInfo.active ? theme['c-primary'] : theme['c-font']}
                    />
                  </View>
                  <Text size={14} style={styles.moreLabel}>
                    {timeInfo.active ? '定时退出（已开启）' : '定时退出'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ ...styles.moreItem, borderBottomColor: 'transparent' }}
                  activeOpacity={0.6}
                  onPress={handleOpenComments}
                >
                  <View style={styles.moreIconTile}>
                    <Icon name="comment" rawSize={18} color={theme['c-font']} />
                  </View>
                  <Text size={14} style={styles.moreLabel}>查看歌曲评论</Text>
                </TouchableOpacity>
              </>
              )
            : null}
        </ScrollView>
      </Popup>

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
})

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
  artPlaceholderIcon: {
    opacity: 0.42,
  },
  largeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  miniWrap: {
    width: '100%',
  },
  miniRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  miniHairline: {
    height: StyleSheet.hairlineWidth,
    opacity: 0.12,
  },
  miniThumbWrap: {
    width: 44,
    height: 44,
    borderRadius: 8,
    overflow: 'hidden',
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
  miniThumb: {
    width: 44,
    height: 44,
    borderRadius: 8,
  },
  metaTextCol: {
    flex: 1,
    minWidth: 0,
    paddingRight: 14,
  },
  titleBold: {
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  artistLarge: {
    marginTop: 3,
    opacity: 0.7,
    fontWeight: '500',
  },
  artistSub: {
    marginTop: 2,
    opacity: 0.68,
  },
  metaActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  plainIconBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mutedIcon: {
    opacity: 0.56,
  },
  moreDotsOpacity: {
    opacity: 0.74,
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  transportBtn: {
    width: 52,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playMainBtn: {
    width: 64,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    paddingBottom: 10,
  },
  bottomPillBtn: {
    width: 44,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolbarInactiveOpacity: {
    opacity: 0.68,
  },
  modeActiveDot: {
    position: 'absolute',
    bottom: 2,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  moreList: {
    paddingBottom: 12,
  },
  moreItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  moreIconTile: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreLabel: {
    marginLeft: 12,
    flexShrink: 1,
  },
})
