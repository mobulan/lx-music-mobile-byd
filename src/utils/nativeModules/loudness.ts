import { NativeModules } from 'react-native'

const { LoudnessModule } = NativeModules

export interface NativeLoudnessAnalysis {
  lufs: number
  peak: number
  durationMs: number
  fileSize: number
  lastModified: number
  sampleRate: number
}

export interface NativeFileSignature {
  exists: boolean
  size: number
  lastModified: number
}

export const isNativeLoudnessAvailable = (): boolean => {
  return Boolean(LoudnessModule?.setLoudnessGain && LoudnessModule?.analyzeFile)
}

export const setNativeLoudnessGain = (enabled: boolean, gainDb: number, peakLinear: number) => {
  try {
    LoudnessModule?.setLoudnessGain?.(enabled, gainDb, peakLinear)
  } catch {}
}

export const getNativeFileSignature = async(filePath: string): Promise<NativeFileSignature> => {
  if (!LoudnessModule?.getFileSignature) {
    return { exists: false, size: 0, lastModified: 0 }
  }
  return LoudnessModule.getFileSignature(filePath)
}

export const analyzeAudioFileLoudness = async(filePath: string): Promise<NativeLoudnessAnalysis> => {
  if (!LoudnessModule?.analyzeFile) {
    throw new Error('LoudnessModule unavailable')
  }
  return LoudnessModule.analyzeFile(filePath)
}
