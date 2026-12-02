import { AppState, DeviceEventEmitter, ToastAndroid } from 'react-native'
import TrackPlayer from 'react-native-track-player'
import settingState from '@/store/setting/state'
import { initial } from '@/plugins/player'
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
}

const recoverPlayer = async() => {
  try {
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
  if (!cmd || !cmd.type) return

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
  clearPendingCommand()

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
        const mapped = cmd.playerAction ? PLAYER_ACTION_MAP[cmd.playerAction] : undefined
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
        await handlePlayerAction('play')
        break
      }
      default:
        break
    }
  } catch (err: any) {
    console.log('voice command error:', err?.message)
    if (!isRetry) {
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

  AppState.addEventListener('change', (nextState) => {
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
  }
}
