import { clearPlayedList } from '@/core/player/playedList'
import { updateSetting } from '@/core/common'
import { pause, playNext } from '@/core/player/player'
import { setStatusText, setIsPlay } from '@/core/player/playStatus'
// import { resetPlayerMusicInfo } from '@/core/player/playInfo'
import { setStop } from '@/plugins/player'
import { delayUpdateMusicInfo } from '@/plugins/player/playList'
import { playQueueEngine } from '@/plugins/playQueue'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'


export default async(setting: LX.AppSetting) => {
  // Auto-migrate legacy 'none' ("禁用歌曲切换") mode to standard 'listLoop'
  if (setting['player.togglePlayMethod'] === 'none') {
    updateSetting({ 'player.togglePlayMethod': 'listLoop' })
  }
  let lastRecordedTrackKey = ''
  const setPlayStatus = () => {
    setIsPlay(true)
    const cur = playerState.playMusicInfo.musicInfo
    if (cur) {
      const key = `${playerState.playMusicInfo.listId ?? ''}_${cur.id}_${global.lx.playerTrackId}`
      if (key !== lastRecordedTrackKey) {
        lastRecordedTrackKey = key
        playQueueEngine.recordPlayed(cur, playerState.playMusicInfo.listId)
      }
    }
  }
  const setPauseStatus = () => {
    setIsPlay(false)
    if (global.lx.isPlayedStop) void pause()
  }

  const handleEnded = () => {
    // setTimeout(() => {
    if (global.lx.isPlayedStop) {
      setStatusText(global.i18n.t('player__end'))
      return
    }
    // resetPlayerMusicInfo()
    // global.app_event.stop()
    global.app_event.setProgress(0)
    setStatusText(global.i18n.t('player__end'))
    void playNext(true)
    // })
  }

  const setStopStatus = () => {
    setIsPlay(false)
    setStatusText('')
    void setStop()
  }

  const updatePic = () => {
    if (!settingState.setting['player.isShowNotificationImage']) return
    if (playerState.playMusicInfo.musicInfo && playerState.musicInfo.pic) {
      delayUpdateMusicInfo(playerState.musicInfo)
    }
  }

  const handleConfigUpdated: typeof global.state_event.configUpdated = (keys, settings) => {
    if (keys.includes('player.togglePlayMethod')) {
      const newValue = settings['player.togglePlayMethod']
      if (playerState.playedList.length) clearPlayedList()
      if (newValue) playQueueEngine.onPlayModeChanged(newValue)
    }
  }


  global.app_event.on('play', setPlayStatus)
  global.app_event.on('pause', setPauseStatus)
  global.app_event.on('error', setPauseStatus)
  global.app_event.on('stop', setStopStatus)
  global.app_event.on('playerEnded', handleEnded)
  global.app_event.on('picUpdated', updatePic)
  global.state_event.on('configUpdated', handleConfigUpdated)
}
