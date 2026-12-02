import { NativeModules } from 'react-native'

const { VoiceModule } = NativeModules

export interface VoiceCommand {
  type: 'searchPlay' | 'player' | 'playFavorite' | 'continuePlay' | 'openApp'
  keyword?: string
  artist?: string
  playerAction?: string
}

export const consumePendingCommand = async(): Promise<VoiceCommand | null> => {
  if (!VoiceModule?.consumePendingCommand) return null
  const raw = await VoiceModule.consumePendingCommand()
  if (!raw || typeof raw !== 'string') return null
  try {
    return JSON.parse(raw) as VoiceCommand
  } catch {
    return null
  }
}

export const clearPendingCommand = () => {
  try {
    VoiceModule?.clearPendingCommand?.()
  } catch {}
}

export const setVoiceTipEnabled = (enabled: boolean) => {
  try {
    VoiceModule?.setTipEnabled?.(enabled)
  } catch {}
}

export const reportVoiceState = (isPlaying: boolean, title: string, artist: string) => {
  try {
    VoiceModule?.reportState?.(isPlaying, title, artist)
  } catch {}
}

export const reregisterVoice = () => {
  try {
    VoiceModule?.reregisterVoice?.()
  } catch {}
}
