import { DeviceEventEmitter } from 'react-native'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { pause, play } from '@/core/player/player'
import {
  type AudioGuardEvent,
  startAudioGuard,
  stopAudioGuard,
} from '@/utils/nativeModules/audioGuard'

let isInited = false
let pausedByCall = false
let wasPlaying = false
let lastPlayingAt = 0

const isEnabled = () => Boolean(settingState.setting['player.isEnableAudioGuard'])

export const syncAudioGuardEnabled = (enabled: boolean) => {
  pausedByCall = false
  if (enabled) {
    startAudioGuard()
  } else {
    stopAudioGuard()
  }
}

export const initAudioGuard = () => {
  if (isInited) return
  isInited = true

  if (isEnabled()) {
    startAudioGuard()
  }

  const onPlay = () => {
    pausedByCall = false
    wasPlaying = true
    lastPlayingAt = Date.now()
  }

  const onPause = () => {
    if (wasPlaying || playerState.isPlay) {
      lastPlayingAt = Date.now()
      wasPlaying = false
    }
  }

  const onStop = () => {
    pausedByCall = false
    wasPlaying = false
    lastPlayingAt = 0
  }

  global.app_event.on('play', onPlay)
  global.app_event.on('pause', onPause)
  global.app_event.on('stop', onStop)

  DeviceEventEmitter.addListener('audio-guard', (evt: AudioGuardEvent) => {
    if (!isEnabled() || !evt?.action || evt.reason !== 'call') return
    if (evt.action === 'pause') {
      const wasRecentlyPlaying = playerState.isPlay || (Date.now() - lastPlayingAt < 3000)
      if (wasRecentlyPlaying) {
        pausedByCall = true
        if (playerState.isPlay) void pause()
      }
    } else if (evt.action === 'resume') {
      if (pausedByCall) {
        pausedByCall = false
        if (!playerState.isPlay && playerState.playMusicInfo.musicInfo) {
          play()
        }
      }
    }
  })

  global.state_event.on('configUpdated', (keys, settings) => {
    if (keys.includes('player.isEnableAudioGuard')) {
      syncAudioGuardEnabled(Boolean(settings['player.isEnableAudioGuard']))
    }
  })
}
