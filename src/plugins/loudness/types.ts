export type LoudnessMode = 'playlist' | 'standard'

export interface TrackLoudnessRecord {
  lufs: number
  peak: number
  fileSize: number
  lastModified: number
  durationMs: number
  sampleRate: number
  analyzedAt: number
}

export interface LoudnessCachePayload {
  version: number
  records: Record<string, TrackLoudnessRecord>
}

export interface LoudnessStatusSnapshot {
  enabled: boolean
  mode: LoudnessMode
  targetLufs: number
  currentTrackLufs: number | null
  currentTrackPeak: number | null
  appliedGainDb: number
  analyzedCount: number
  totalLocalCount: number
  isScanning: boolean
}
