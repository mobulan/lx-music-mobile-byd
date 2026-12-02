import settingState from '@/store/setting/state'
import { applyNativeEqualizer } from '@/utils/nativeModules/eq'

export const EQ_BAND_COUNT = 10
export const EQ_MIN_DB = -12
export const EQ_MAX_DB = 12
export const EQ_STEP = 1
export const EQ_CUSTOM_ID = 'custom'
export const EQ_ENTRY_VISIBLE = true

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const

export interface EqPreset {
  id: string
  bands: number[]
}

export const EQ_PRESETS: readonly EqPreset[] = [
  { id: 'flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'pop', bands: [-1, 2, 4, 4, 2, 0, -1, -1, 1, 2] },
  { id: 'rock', bands: [5, 4, 2, 0, -1, 0, 2, 4, 5, 5] },
  { id: 'jazz', bands: [3, 2, 1, 2, -2, -2, 0, 1, 2, 3] },
  { id: 'classical', bands: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4] },
  { id: 'dance', bands: [6, 5, 2, 0, 0, 2, 4, 4, 3, 2] },
  { id: 'hiphop', bands: [6, 5, 3, 1, -1, -1, 1, 1, 2, 3] },
  { id: 'vocal', bands: [-2, -2, -1, 2, 4, 4, 3, 1, 0, -1] },
  { id: 'acoustic', bands: [3, 2, 1, 1, 2, 1, 2, 3, 2, 1] },
]

export const clampBand = (val: number): number => {
  const num = Number.isFinite(val) ? val : 0
  return Math.max(EQ_MIN_DB, Math.min(EQ_MAX_DB, Math.round(num)))
}

export const normalizeBands = (bands?: number[] | null): number[] => {
  const res = Array<number>(EQ_BAND_COUNT).fill(0)
  if (Array.isArray(bands)) {
    for (let i = 0; i < EQ_BAND_COUNT; i++) {
      res[i] = clampBand(bands[i] ?? 0)
    }
  }
  return res
}

export const applyEqualizerFromSetting = (
  enabled = settingState.setting['player.equalizerEnabled'],
  bands = settingState.setting['player.equalizerBands'],
) => {
  applyNativeEqualizer(Boolean(enabled), normalizeBands(bands), EQ_FREQUENCIES)
}
