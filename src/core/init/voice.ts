import { AppState, DeviceEventEmitter, ToastAndroid } from 'react-native'
import TrackPlayer from 'react-native-track-player'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import { updateSetting } from '@/core/common'
import { initial } from '@/plugins/player'
import { cancelPendingPlayMusic, clearTrackList } from '@/plugins/player/playList'
import { playQueueEngine } from '@/plugins/playQueue'
import { LIST_IDS } from '@/config/constant'
import { getListMusics } from '@/utils/listManage'
import { playList } from '@/core/player/player'
import { handlePlayerAction, type PlayerAction } from '@/core/init/deeplink/playerAction'
import { handleMusicAction } from '@/core/init/deeplink/musicAction'
import {
  clearPendingCommand,
  consumePendingCommand,
  reregisterVoice,
  setVoiceTipEnabled,
  type VoiceCommand,
} from '@/utils/nativeModules/voice'

let lastVoiceKey = ''
let lastVoiceTime = 0

const isTipEnabled = () => Boolean(settingState.setting['player.isShowVoiceTip'])

const PLAYER_ACTION_MAP: Record<string, PlayerAction> = {
  MEDIA_NEXT: 'skipNext',
  MEDIA_PRE: 'skipPrev',
  MEDIA_PLAY: 'play',
  MEDIA_PAUSE: 'pause',
  MEDIA_PLAY_PAUSE: 'togglePlay',
  MEDIA_COLLECT: 'collect',
  MEDIA_UNCOLLECT: 'uncollect',
}

const MODE_ACTION_MAP: Record<string, LX.AppSetting['player.togglePlayMethod']> = {
  MODE_LOOP: 'listLoop',
  MODE_RANDOM: 'random',
  MODE_SINGLE: 'singleLoop',
  MODE_ORDER: 'list',
}

const recoverPlayer = async() => {
  try {
    cancelPendingPlayMusic()
    clearTrackList()
    await TrackPlayer.destroy()
  } catch (err: any) {
    console.log('TrackPlayer.destroy error:', err?.message)
  }
  try {
    global.lx.playerStatus.isInitialized = false
    global.lx.playerStatus.isIniting = false
    const setting = settingState.setting
    await initial({
      volume: setting['player.volume'],
      playRate: setting['player.playbackRate'],
      cacheSize: setting['player.cacheSize'] ? parseInt(setting['player.cacheSize']) : 0,
      isHandleAudioFocus: setting['player.isHandleAudioFocus'],
      isEnableAudioOffload: setting['player.isEnableAudioOffload'],
    })
  } catch (err: any) {
    console.log('recoverPlayer error:', err?.message)
  }
}

const handleVoiceCommand = async(cmd: VoiceCommand, isRetry = false): Promise<void> => {
  if (!cmd?.type) return
  clearPendingCommand()

  if (!isRetry && cmd.type === 'searchPlay') {
    const keyWord = (cmd.keyword ?? '').trim() || (cmd.artist ?? '').trim()
    if (keyWord) {
      const dedupKey = `searchPlay|${keyWord}`
      const now = Date.now()
      if (dedupKey === lastVoiceKey && now - lastVoiceTime < 2000) {
        console.log('voice-command duplicate skipped:', keyWord)
        return
      }
      lastVoiceKey = dedupKey
      lastVoiceTime = now
    }
  }

  if (!isRetry) console.log('voice-command', cmd)

  try {
    switch (cmd.type) {
      case 'searchPlay': {
        const kw = cmd.keyword?.trim() ?? ''
        const artist = cmd.artist?.trim() ?? ''
        const name = kw || artist
        if (!name) return
        const singer = kw ? artist : ''
        if (isTipEnabled()) {
          ToastAndroid.show(`正在搜索: ${name}`, ToastAndroid.SHORT)
        }
        await handleMusicAction('searchPlay', {
          paths: [],
          data: { name, singer },
        })
        break
      }
      case 'player': {
        const actionName = cmd.playerAction ?? ''
        if (actionName === 'MEDIA_FORWARD' || actionName === 'MEDIA_REWIND') {
          const delta = actionName === 'MEDIA_FORWARD' ? 15 : -15
          const maxTime = playerState.progress.maxPlayTime || 0
          const target = Math.max(0, Math.min(maxTime > 0 ? maxTime - 1 : Number.MAX_SAFE_INTEGER, (playerState.progress.nowPlayTime || 0) + delta))
          global.app_event.setProgress(target)
          break
        }
        const modeTarget = MODE_ACTION_MAP[actionName]
        if (modeTarget) {
          updateSetting({ 'player.togglePlayMethod': modeTarget })
          break
        }
        const mapped = PLAYER_ACTION_MAP[actionName]
        if (mapped) {
          await handlePlayerAction(mapped)
        }
        break
      }
      case 'playFavorite': {
        const loveList = await getListMusics(LIST_IDS.LOVE)
        if (!loveList.length) {
          if (isTipEnabled()) {
            ToastAndroid.show('我喜欢列表为空', ToastAndroid.LONG)
          }
          return
        }
        await playList(LIST_IDS.LOVE, 0)
        break
      }
      case 'continuePlay': {
        if (playerState.playMusicInfo.musicInfo) {
          await handlePlayerAction('play')
        } else {
          const snap = playQueueEngine.getSnapshot()
          if (snap.queue.length > 0) {
            await playQueueEngine.jumpToIndex(Math.max(0, snap.currentIndex))
          } else {
            const loveList = await getListMusics(LIST_IDS.LOVE)
            if (loveList.length) await playList(LIST_IDS.LOVE, 0)
          }
        }
        break
      }
      default:
        break
    }
  } catch (err: any) {
    console.log('voice command error:', err?.message)
    const isPlaybackCmd = cmd.type === 'player' || cmd.type === 'playFavorite' || cmd.type === 'continuePlay'
    if (!isRetry && isPlaybackCmd) {
      await recoverPlayer()
      await handleVoiceCommand(cmd, true)
      return
    }
    if (isTipEnabled()) {
      ToastAndroid.show('语音指令执行失败', ToastAndroid.LONG)
    }
  }
}

export const initVoiceCommand = async() => {
  setVoiceTipEnabled(isTipEnabled())

  const sub = DeviceEventEmitter.addListener('voice-command', (cmd: VoiceCommand) => {
    void handleVoiceCommand(cmd)
  })

  const appStateSub = AppState.addEventListener('change', (nextState) => {
    if (nextState === 'active') {
      reregisterVoice()
    }
  })

  const pending = await consumePendingCommand()
  if (pending) {
    void handleVoiceCommand(pending)
  }

  return () => {
    sub.remove()
    appStateSub.remove()
  }
}
