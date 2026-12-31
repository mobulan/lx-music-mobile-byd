import { init as initLyricPlayer, toggleTranslation, toggleRoma, play, pause, seekPaused, stop, setLyric, setPlaybackRate } from '@/core/lyric'
import { updateSetting } from '@/core/common'
import { onDesktopLyricPositionChange, showDesktopLyric, onLyricLinePlay, showRemoteLyric } from '@/core/desktopLyric'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { updateNowPlayingTitles } from '@/plugins/player/utils'
import { setLastLyric, setLastLyricNext } from '@/core/player/playInfo'
import { getAdjacentLyricLines } from '@/plugins/lyric'

const formatBluetoothLyric = (text?: string) => {
  const trimmed = (text ?? '').trim()
  return trimmed.length > 12 ? trimmed.slice(0, 12) : trimmed
}

const restoreSongTitles = () => {
  setLastLyric()
  setLastLyricNext()
  void updateNowPlayingTitles({
    title: playerState.musicInfo.name,
    artist: playerState.musicInfo.singer ?? '',
    album: playerState.musicInfo.album ?? '',
    lyric: '',
  })
}

const updateRemoteLyric = async(lrc?: string, prevLyric?: string, nextLyric?: string) => {
  if (
    settingState.setting['player.isFixedNotificationTitle'] ||
    !settingState.setting['player.isShowBluetoothLyric']
  ) {
    restoreSongTitles()
    return
  }

  if (lrc == null) {
    restoreSongTitles()
    return
  }

  const adjacent = getAdjacentLyricLines()
  const prev = prevLyric ?? adjacent.prev
  const next = nextLyric ?? adjacent.next
  setLastLyric(lrc)
  setLastLyricNext(next)

  const threeLines = [prev, lrc, next].join('\n')
  void updateNowPlayingTitles({
    title: formatBluetoothLyric(lrc),
    artist: formatBluetoothLyric(next || `${playerState.musicInfo.name}${playerState.musicInfo.singer ? ` - ${playerState.musicInfo.singer}` : ''}`),
    album: '',
    lyric: threeLines,
  })
}

export default async(setting: LX.AppSetting) => {
  await initLyricPlayer()
  await Promise.all([
    setPlaybackRate(setting['player.playbackRate']),
    toggleTranslation(setting['player.isShowLyricTranslation']),
    toggleRoma(setting['player.isShowLyricRoma']),
  ])

  if (setting['desktopLyric.enable']) {
    showDesktopLyric().catch(() => {
      updateSetting({ 'desktopLyric.enable': false })
    })
  }
  if (!setting['player.isFixedNotificationTitle'] && setting['player.isShowBluetoothLyric']) {
    showRemoteLyric(true).catch(() => {
      updateSetting({ 'player.isShowBluetoothLyric': false })
    })
  }
  onDesktopLyricPositionChange(position => {
    updateSetting({
      'desktopLyric.position.x': position.x,
      'desktopLyric.position.y': position.y,
    })
  })
  onLyricLinePlay(({ text, prevLyric, nextLyric }) => {
    if (
      settingState.setting['player.isFixedNotificationTitle'] ||
      !settingState.setting['player.isShowBluetoothLyric']
    ) {
      return
    }
    if (!text && !playerState.isPlay) {
      void updateRemoteLyric()
    } else {
      void updateRemoteLyric(text, prevLyric, nextLyric)
    }
  })

  const handleSetProgress = (time: number) => {
    if (!playerState.isPlay && Number.isFinite(time) && time >= 0) {
      seekPaused(time * 1000)
    }
  }

  global.app_event.on('play', play)
  global.app_event.on('pause', pause)
  global.app_event.on('stop', stop)
  global.app_event.on('error', pause)
  global.app_event.on('musicToggled', stop)
  global.app_event.on('lyricUpdated', setLyric)
  global.app_event.on('setProgress', handleSetProgress)
}
