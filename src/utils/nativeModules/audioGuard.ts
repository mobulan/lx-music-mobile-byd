import { NativeModules } from 'react-native'

const { AudioGuard } = NativeModules

export interface AudioGuardEvent {
  action: 'pause' | 'resume' | 'duck' | 'ignore'
  reason: 'call' | 'transient' | 'gain' | 'system'
}

export const startAudioGuard = () => {
  try {
    AudioGuard?.start?.()
  } catch {}
}

export const stopAudioGuard = () => {
  try {
    AudioGuard?.stop?.()
  } catch {}
}

export const retryAudioGuardFocus = () => {
  try {
    AudioGuard?.retryFocus?.()
  } catch {}
}

export const pauseKeepAudioGuardFocus = () => {
  try {
    AudioGuard?.pauseKeepFocus?.()
  } catch {}
}
