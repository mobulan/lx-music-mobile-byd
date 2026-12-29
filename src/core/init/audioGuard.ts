import { DeviceEventEmitter } from 'react-native'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { pause, play } from '@/core/player/player'
import { setVolume } from '@/plugins/player'
import {
  type AudioGuardEvent,
  pauseKeepAudioGuardFocus,
  startAudioGuard,
  stopAudioGuard,
} from '@/utils/nativeModules/audioGuard'

let isInited = false
let pausedByGuard = false
let isDucked = false

const isEnabled = () => Boolean(settingState.setting['player.isEnableAudioGuard'])

export const syncAudioGuardEnabled = (enabled: boolean) => {
  pausedByGuard = false
  if (isDucked) {
    isDucked = false
    void setVolume(settingState.setting['player.volume'])
  }
  if (enabled) {
    if (playerState.isPlay) startAudioGuard()
  } else {
    stopAudioGuard()
  }
}

export const initAudioGuard = () => {
  if (isInited) return
  isInited = true

  const onPlay = () => {
    if (!isEnabled()) return
    pausedByGuard = false
    if (isDucked) {
      isDucked = false
      void setVolume(settingState.setting['player.volume'])
    }
    startAudioGuard()
  }

  const onPause = () => {
    if (!isEnabled()) return
    if (!pausedByGuard) {
      pauseKeepAudioGuardFocus()
    }
  }

  const onStop = () => {
    pausedByGuard = false
    isDucked = false
    if (isEnabled()) stopAudioGuard()
  }

  global.app_event.on('play', onPlay)
  global.app_event.on('pause', onPause)
  global.app_event.on('stop', onStop)

  DeviceEventEmitter.addListener('audio-guard', (evt: AudioGuardEvent) => {
    if (!isEnabled() || !evt?.action) return
    switch (evt.action) {
      case 'duck': {
        if (!playerState.isPlay) return
        isDucked = true
        const baseVol = settingState.setting['player.volume'] ?? 1
        void setVolume(Math.max(0.15, baseVol * 0.3))
        break
      }
      case 'pause': {
        if (evt.reason === 'call' || evt.reason === 'transient') {
          if (playerState.isPlay) {
            pausedByGuard = true
            void pause()
          }
        } else {
          pausedByGuard = false
          if (playerState.isPlay) {
            void pause()
          }
        }
        break
      }
      case 'resume': {
        if (isDucked) {
          isDucked = false
          void setVolume(settingState.setting['player.volume'] ?? 1)
        }
        if (pausedByGuard) {
          pausedByGuard = false
          if (!playerState.isPlay && playerState.playMusicInfo.musicInfo) {
            play()
          }
        }
        break
      }
      default:
        break
    }
  })

  global.state_event.on('configUpdated', (keys, settings) => {
    if (keys.includes('player.isEnableAudioGuard')) {
      syncAudioGuardEnabled(Boolean(settings['player.isEnableAudioGuard']))
    }
  })
}
