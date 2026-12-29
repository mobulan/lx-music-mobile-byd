import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import ProgressBar from '@/components/player/ProgressBar'
import Popup, { type PopupType } from '@/components/common/Popup'
import MusicAddModal, { type MusicAddModalType } from '@/components/MusicAddModal'
import DesktopLyricEnable, { type DesktopLyricEnableType } from '@/components/DesktopLyricEnable'
import TimeoutExitEditModal, { type TimeoutExitEditModalType, useTimeInfo } from '@/components/TimeoutExitEditModal'
import SettingPopup, { type SettingPopupType } from '../components/SettingPopup'
import { useTheme } from '@/store/theme/hook'
import { useIsPlay, usePlayerMusicInfo, useProgress, useStatusText } from '@/store/player/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useBufferProgress } from '@/plugins/player'
import { collectMusic, playNext, playPrev, togglePlay, uncollectMusic } from '@/core/player/player'
import { updateSetting } from '@/core/common'
import { getListMusics } from '@/utils/listManage'
import { LIST_IDS, MUSIC_TOGGLE_MODE, MUSIC_TOGGLE_MODE_LIST } from '@/config/constant'
import { formatPlayTime2 } from '@/utils/common'
import { toast } from '@/utils/tools'
import { navigations } from '@/navigation'
import playerState from '@/store/player/state'
import commonState from '@/store/common/state'
import { useI18n } from '@/lang'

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

export const AppleTrackMetaRow = memo(({
  variant = 'large',
  onPressThumb,
  onPressMore,
}: {
  variant?: 'large' | 'mini'
  onPressThumb?: () => void
  onPressMore: () => void
}) => {
  const theme = useTheme()
  const musicInfo = usePlayerMusicInfo()
  const { loved, toggleLove } = useIsCurrentLoved()

  if (variant === 'mini') {
    return (
      <View style={styles.miniRow}>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={onPressThumb}
          style={{ ...styles.miniThumbWrap, backgroundColor: theme['c-button-background'] }}
        >
          <Image url={musicInfo.pic} style={styles.miniThumb} />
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
            style={{ ...styles.circleIconBtn, backgroundColor: theme['c-button-background'] }}
            activeOpacity={0.65}
            onPress={toggleLove}
          >
            <Icon name="love" size={15} color={loved ? theme['c-primary'] : theme['c-font-label']} />
          </TouchableOpacity>
          <TouchableOpacity
            style={{ ...styles.circleIconBtn, backgroundColor: theme['c-button-background'] }}
            activeOpacity={0.65}
            onPress={onPressMore}
          >
            <Icon name="dots-vertical" size={15} color={theme['c-font-label']} />
          </TouchableOpacity>
        </View>
      </View>
    )
  }

  return (
    <View style={styles.largeRow}>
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
          style={{ ...styles.circleIconBtn, backgroundColor: theme['c-button-background'] }}
          activeOpacity={0.65}
          onPress={toggleLove}
        >
          <Icon name="love" size={16} color={loved ? theme['c-primary'] : theme['c-font-label']} />
        </TouchableOpacity>
        <TouchableOpacity
          style={{ ...styles.circleIconBtn, backgroundColor: theme['c-button-background'] }}
          activeOpacity={0.65}
          onPress={onPressMore}
        >
          <Icon name="dots-vertical" size={16} color={theme['c-font-label']} />
        </TouchableOpacity>
      </View>
    </View>
  )
})

export const AppleProgressSection = memo(() => {
  const theme = useTheme()
  const { nowPlayTime, maxPlayTime, nowPlayTimeStr, progress } = useProgress()
  const buffered = useBufferProgress()
  const statusText = useStatusText()

  const remainingStr = useMemo(() => {
    if (!maxPlayTime || maxPlayTime <= 0) return '-00:00'
    const rem = Math.max(0, Math.floor(maxPlayTime - nowPlayTime))
    return `-${formatPlayTime2(rem)}`
  }, [maxPlayTime, nowPlayTime])

  return (
    <View style={styles.progressSection}>
      <ProgressBar progress={progress} duration={maxPlayTime} buffered={buffered} />
      <View style={styles.timeRow}>
        <Text size={11} color={theme['c-font-label']}>{nowPlayTimeStr}</Text>
        <View style={styles.statusWrap}>
          {statusText
            ? <Text size={11} color={theme['c-font-label']} numberOfLines={1}>{statusText}</Text>
            : null}
        </View>
        <Text size={11} color={theme['c-font-label']}>{remainingStr}</Text>
      </View>
    </View>
  )
})

export const AppleTransportRow = memo(({ compact = false }: { compact?: boolean }) => {
  const theme = useTheme()
  const isPlay = useIsPlay()
  const skipSize = compact ? 24 : 28
  const playSize = compact ? 34 : 40

  return (
    <View style={{ ...styles.transportRow, paddingVertical: compact ? 2 : 6 }}>
      <TouchableOpacity
        style={styles.transportBtn}
        activeOpacity={0.55}
        onPress={() => { void playPrev() }}
      >
        <Icon name="prevMusic" color={theme['c-font']} rawSize={skipSize} />
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.playMainBtn}
        activeOpacity={0.55}
        onPress={togglePlay}
      >
        <Icon name={isPlay ? 'pause' : 'play'} color={theme['c-font']} rawSize={playSize} />
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.transportBtn}
        activeOpacity={0.55}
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
  onToggleLyrics,
  onToggleQueue,
}: {
  lyricsActive: boolean
  queueActive: boolean
  onToggleLyrics: () => void
  onToggleQueue: () => void
}) => {
  const theme = useTheme()
  const { modeIcon, toggleNextPlayMode } = usePlayModeToggle()

  return (
    <View style={styles.bottomBar}>
      <TouchableOpacity
        style={{
          ...styles.bottomPillBtn,
          backgroundColor: lyricsActive ? theme['c-primary'] : 'transparent',
        }}
        activeOpacity={0.65}
        onPress={onToggleLyrics}
      >
        <Icon
          name="lyric-on"
          size={19}
          color={lyricsActive ? '#ffffff' : theme['c-font-label']}
        />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.bottomPillBtn}
        activeOpacity={0.65}
        onPress={toggleNextPlayMode}
      >
        <Icon name={modeIcon} size={19} color={theme['c-font-label']} />
      </TouchableOpacity>

      <TouchableOpacity
        style={{
          ...styles.bottomPillBtn,
          backgroundColor: queueActive ? theme['c-primary'] : 'transparent',
        }}
        activeOpacity={0.65}
        onPress={onToggleQueue}
      >
        <Icon
          name="menu"
          size={19}
          color={queueActive ? '#ffffff' : theme['c-font-label']}
        />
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
            activeOpacity={0.65}
            onPress={handleAddToPlaylist}
          >
            <Icon name="add-music" size={17} color={theme['c-font']} />
            <Text size={14} style={styles.moreLabel}>添加到歌单</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={{ ...styles.moreItem, borderBottomColor: direction === 'horizontal' ? theme['c-border-background'] : 'transparent' }}
            activeOpacity={0.65}
            onPress={handleOpenSettings}
          >
            <Icon name="slider" size={17} color={theme['c-font']} />
            <Text size={14} style={styles.moreLabel}>播放与歌词设置（音量 / 倍速 / 字号）</Text>
          </TouchableOpacity>

          {direction === 'horizontal'
            ? (
              <>
                <TouchableOpacity
                  style={{ ...styles.moreItem, borderBottomColor: theme['c-border-background'] }}
                  activeOpacity={0.65}
                  onPress={handleToggleDesktopLyric}
                >
                  <Icon
                    name={enabledDesktopLyric ? 'lyric-on' : 'lyric-off'}
                    size={17}
                    color={enabledDesktopLyric ? theme['c-primary'] : theme['c-font']}
                  />
                  <Text size={14} style={styles.moreLabel}>
                    {enabledDesktopLyric ? '关闭悬浮桌面歌词' : '开启悬浮桌面歌词'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ ...styles.moreItem, borderBottomColor: theme['c-border-background'] }}
                  activeOpacity={0.65}
                  onPress={handleOpenTimeout}
                >
                  <Icon
                    name="music_time"
                    size={17}
                    color={timeInfo.active ? theme['c-primary'] : theme['c-font']}
                  />
                  <Text size={14} style={styles.moreLabel}>
                    {timeInfo.active ? '定时退出（已开启）' : '定时退出'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ ...styles.moreItem, borderBottomColor: 'transparent' }}
                  activeOpacity={0.65}
                  onPress={handleOpenComments}
                >
                  <Icon name="comment" size={17} color={theme['c-font']} />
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
  largeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 4,
  },
  miniRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  miniThumbWrap: {
    width: 44,
    height: 44,
    borderRadius: 8,
    overflow: 'hidden',
    marginRight: 10,
  },
  miniThumb: {
    width: 44,
    height: 44,
    borderRadius: 8,
  },
  metaTextCol: {
    flex: 1,
    minWidth: 0,
    paddingRight: 8,
  },
  titleBold: {
    fontWeight: '700',
  },
  artistLarge: {
    marginTop: 2,
    opacity: 0.8,
  },
  artistSub: {
    marginTop: 2,
    opacity: 0.78,
  },
  metaActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  circleIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressSection: {
    paddingHorizontal: 18,
    paddingTop: 0,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: -4,
  },
  statusWrap: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingHorizontal: 16,
  },
  transportBtn: {
    width: 48,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playMainBtn: {
    width: 58,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 20,
    paddingTop: 0,
    paddingBottom: 8,
  },
  bottomPillBtn: {
    width: 44,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreList: {
    paddingBottom: 10,
  },
  moreItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 0.5,
  },
  moreLabel: {
    marginLeft: 12,
    flexShrink: 1,
  },
})
