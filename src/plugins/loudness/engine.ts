import { AppState } from 'react-native'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { playQueueEngine } from '@/plugins/playQueue'
import {
  analyzeAudioFileLoudness,
  getNativeFileSignature,
  isNativeLoudnessAvailable,
  setNativeLoudnessGain,
} from '@/utils/nativeModules/loudness'
import { loadLoudnessCache, saveLoudnessCache } from './storage'
import type { LoudnessMode, LoudnessStatusSnapshot, TrackLoudnessRecord } from './types'

type Listener = () => void

const STANDARD_TARGET_LUFS = -16.0
const PLAYLIST_MIN_LUFS = -18.0
const PLAYLIST_MAX_LUFS = -13.5
const HEADROOM_CEILING_LINEAR = 0.9440608762859234 // -0.5 dBFS true-peak margin
const MIN_GAIN_DB = -18.0
const MAX_GAIN_DB = 12.0
const MID_TRACK_UPDATE_EPS_DB = 0.35
const PERSIST_BATCH_SIZE = 15

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

const computeMedian = (values: number[]): number => {
  if (values.length === 0) return STANDARD_TARGET_LUFS
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return (sorted.length & 1) === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2
}

const extractLocalFilePath = (
  raw: LX.Music.MusicInfo | LX.Download.ListItem | null | undefined,
): string | null => {
  if (!raw) return null
  if ('progress' in raw) {
    return raw.metadata?.filePath || null
  }
  if (raw.source === 'local') {
    return raw.meta?.filePath || null
  }
  return null
}

const sleep = async(ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })

class PlaylistLoudnessEngine {
  private initialized = false
  private cache: Record<string, TrackLoudnessRecord> = {}
  private readonly verifiedSessionPaths = new Set<string>()
  private readonly failedSessionPaths = new Set<string>()
  private readonly listeners = new Set<Listener>()

  private enabled = true
  private mode: LoudnessMode = 'playlist'
  private targetLufs = STANDARD_TARGET_LUFS
  private currentFilePath: string | null = null
  private currentTrackLufs: number | null = null
  private currentTrackPeak: number | null = null
  private appliedGainDb = 0
  private analyzedCount = 0
  private totalLocalCount = 0
  private isScanning = false

  private scanGen = 0
  private cacheGen = 0
  private scanRunning = false
  private dirtySinceSave = 0
  private saveTimer: ReturnType<typeof setTimeout> | null = null

  async init(): Promise<void> {
    if (this.initialized) return
    this.initialized = true

    this.enabled = Boolean(settingState.setting['player.isEnableVolumeLeveling'])
    this.mode = settingState.setting['player.volumeLevelingMode'] === 'standard' ? 'standard' : 'playlist'

    this.cache = await loadLoudnessCache()

    playQueueEngine.subscribeQueue(() => {
      this.onPlaylistOrTrackChanged(false)
    })

    global.state_event.on('playMusicInfoChanged', () => {
      this.onPlaylistOrTrackChanged(true)
    })

    global.state_event.on('playStateChanged', (isPlay) => {
      if (isPlay && this.enabled) {
        this.kickScan()
      }
    })

    global.state_event.on('configUpdated', (_keys, setting) => {
      let changed = false
      if (typeof setting['player.isEnableVolumeLeveling'] === 'boolean') {
        const nextEn = setting['player.isEnableVolumeLeveling']
        if (nextEn !== this.enabled) {
          this.enabled = nextEn
          changed = true
        }
      }
      if (setting['player.volumeLevelingMode']) {
        const nextMode: LoudnessMode = setting['player.volumeLevelingMode'] === 'standard' ? 'standard' : 'playlist'
        if (nextMode !== this.mode) {
          this.mode = nextMode
          changed = true
        }
      }
      if (changed) {
        this.recomputeAndApply(true)
        if (this.enabled) this.kickScan()
        else this.stopScan()
      }
    })

    AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') {
        this.flushSaveNow()
      } else if (state === 'active' && this.enabled) {
        this.kickScan()
      }
    })

    this.onPlaylistOrTrackChanged(true)
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private notify() {
    this.listeners.forEach(fn => {
      try { fn() } catch {}
    })
  }

  getSnapshot(): LoudnessStatusSnapshot {
    return {
      enabled: this.enabled,
      mode: this.mode,
      targetLufs: this.targetLufs,
      currentTrackLufs: this.currentTrackLufs,
      currentTrackPeak: this.currentTrackPeak,
      appliedGainDb: this.appliedGainDb,
      analyzedCount: this.analyzedCount,
      totalLocalCount: this.totalLocalCount,
      isScanning: this.isScanning,
    }
  }

  async clearCacheAndRescan(): Promise<void> {
    this.cacheGen += 1
    this.stopScan()
    this.cache = {}
    this.verifiedSessionPaths.clear()
    this.failedSessionPaths.clear()
    this.dirtySinceSave = 0
    await saveLoudnessCache({})
    this.recomputeAndApply(true)
    if (this.enabled) this.kickScan()
  }

  private collectPlaylistLocalPaths(): { paths: string[], priorityPaths: string[] } {
    const snap = playQueueEngine.getSnapshot()
    const seen = new Set<string>()
    const paths: string[] = []
    const priorityPaths: string[] = []

    const addPath = (p: string | null, isPriority: boolean) => {
      if (!p) return
      if (!seen.has(p)) {
        seen.add(p)
        paths.push(p)
      }
      if (isPriority && !priorityPaths.includes(p)) {
        priorityPaths.push(p)
      }
    }

    // Priority 0: Currently playing track
    const activePath = extractLocalFilePath(playerState.playMusicInfo.musicInfo)
    addPath(activePath, true)

    // Priority 1: Current + next 12 tracks in active playlist queue
    const { queue, currentIndex } = snap
    const startIdx = Math.max(0, currentIndex)
    const urgentEnd = Math.min(queue.length, startIdx + 13)
    for (let i = startIdx; i < urgentEnd; i++) {
      addPath(extractLocalFilePath(queue[i].musicInfo), true)
    }

    // Priority 2: Remaining full playlist songs
    for (let i = urgentEnd; i < queue.length; i++) {
      addPath(extractLocalFilePath(queue[i].musicInfo), false)
    }
    for (let i = 0; i < startIdx; i++) {
      addPath(extractLocalFilePath(queue[i].musicInfo), false)
    }

    return { paths, priorityPaths }
  }

  private computeTargetLufs(playlistPaths: string[]): { target: number, analyzed: number } {
    const lufsList: number[] = []
    for (let i = 0; i < playlistPaths.length; i++) {
      const rec = this.cache[playlistPaths[i]]
      if (rec && Number.isFinite(rec.lufs)) {
        lufsList.push(rec.lufs)
      }
    }
    const analyzed = lufsList.length
    if (this.mode === 'standard') {
      return { target: STANDARD_TARGET_LUFS, analyzed }
    }
    if (analyzed === 0) {
      return { target: STANDARD_TARGET_LUFS, analyzed: 0 }
    }
    const median = clamp(computeMedian(lufsList), PLAYLIST_MIN_LUFS, PLAYLIST_MAX_LUFS)
    if (analyzed < 3) {
      const w = analyzed / 3
      return {
        target: STANDARD_TARGET_LUFS * (1 - w) + median * w,
        analyzed,
      }
    }
    return { target: median, analyzed }
  }

  private onPlaylistOrTrackChanged(trackChanged: boolean) {
    const activePath = extractLocalFilePath(playerState.playMusicInfo.musicInfo)
    const pathSwitched = activePath !== this.currentFilePath
    this.currentFilePath = activePath

    this.recomputeAndApply(trackChanged || pathSwitched)

    if (this.enabled) {
      this.kickScan()
    } else {
      this.stopScan()
    }
  }

  private recomputeAndApply(forceApply: boolean) {
    const { paths } = this.collectPlaylistLocalPaths()
    const { target, analyzed } = this.computeTargetLufs(paths)

    this.totalLocalCount = paths.length
    this.analyzedCount = analyzed
    this.targetLufs = Number(target.toFixed(2))

    if (!this.enabled || !isNativeLoudnessAvailable()) {
      this.currentTrackLufs = this.currentFilePath ? (this.cache[this.currentFilePath]?.lufs ?? null) : null
      this.currentTrackPeak = this.currentFilePath ? (this.cache[this.currentFilePath]?.peak ?? null) : null
      this.appliedGainDb = 0
      setNativeLoudnessGain(false, 0, 1)
      this.notify()
      return
    }

    const rec = this.currentFilePath ? this.cache[this.currentFilePath] : undefined
    if (!rec) {
      this.currentTrackLufs = null
      this.currentTrackPeak = null
      this.appliedGainDb = 0
      // Use true bit-exact unity bypass when track has no loudness measurement (online or pending scan)
      setNativeLoudnessGain(false, 0, 1)
      this.notify()
      return
    }

    const rawGainDb = this.targetLufs - rec.lufs
    const peakHeadroomDb = 20 * Math.log10(HEADROOM_CEILING_LINEAR / Math.max(rec.peak, 1e-6))
    const safeGainDb = Number(clamp(Math.min(rawGainDb, peakHeadroomDb), MIN_GAIN_DB, MAX_GAIN_DB).toFixed(2))

    this.currentTrackLufs = Number(rec.lufs.toFixed(2))
    this.currentTrackPeak = rec.peak

    if (forceApply || Math.abs(safeGainDb - this.appliedGainDb) >= MID_TRACK_UPDATE_EPS_DB) {
      this.appliedGainDb = safeGainDb
      setNativeLoudnessGain(true, safeGainDb, rec.peak)
    }
    this.notify()
  }

  private scheduleSave() {
    this.dirtySinceSave += 1
    if (this.dirtySinceSave >= PERSIST_BATCH_SIZE) {
      this.flushSaveNow()
      return
    }
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.flushSaveNow()
    }, 3000)
  }

  private flushSaveNow() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    if (this.dirtySinceSave <= 0) return
    this.dirtySinceSave = 0
    void saveLoudnessCache(this.cache)
  }

  private stopScan() {
    this.scanGen += 1
    if (this.isScanning) {
      this.isScanning = false
      this.notify()
    }
  }

  private kickScan() {
    if (!this.enabled || !isNativeLoudnessAvailable()) return
    this.scanGen += 1
    if (!this.scanRunning) {
      void this.runScanLoop()
    }
  }

  private async verifyCachedSignature(filePath: string): Promise<boolean> {
    const cached = this.cache[filePath]
    if (!cached) return false
    if (this.verifiedSessionPaths.has(filePath)) return true
    try {
      const sig = await getNativeFileSignature(filePath)
      if (!sig.exists) {
        delete this.cache[filePath]
        return false
      }
      const matches =
        (cached.fileSize === 0 || Math.abs(sig.size - cached.fileSize) < 1) &&
        (cached.lastModified === 0 || Math.abs(sig.lastModified - cached.lastModified) < 2000)
      if (matches) {
        this.verifiedSessionPaths.add(filePath)
        return true
      }
      delete this.cache[filePath]
      return false
    } catch {
      return true
    }
  }

  private async runScanLoop() {
    if (this.scanRunning) return
    this.scanRunning = true
    try {
      while (this.enabled) {
        const myGen = this.scanGen
        const { paths, priorityPaths } = this.collectPlaylistLocalPaths()
        const prioritySet = new Set(priorityPaths)

        // Pick next track to analyze: priority first, then rest of playlist
        let nextPath: string | null = null
        let isUrgent = false

        for (let i = 0; i < priorityPaths.length; i++) {
          const p = priorityPaths[i]
          if (this.failedSessionPaths.has(p)) continue
          if (this.cache[p]) {
            const ok = await this.verifyCachedSignature(p)
            if (myGen !== this.scanGen || !this.enabled) break
            if (ok) continue
          }
          nextPath = p
          isUrgent = true
          break
        }
        if (myGen !== this.scanGen || !this.enabled) continue

        if (!nextPath) {
          // Only run non-urgent full-playlist scan when foregrounded or actively playing
          if (AppState.currentState !== 'active' && !playerState.isPlay) {
            break
          }
          for (let i = 0; i < paths.length; i++) {
            const p = paths[i]
            if (prioritySet.has(p) || this.failedSessionPaths.has(p)) continue
            if (this.cache[p]) continue
            nextPath = p
            isUrgent = false
            break
          }
        }

        if (!nextPath) {
          break
        }

        if (!this.isScanning) {
          this.isScanning = true
          this.notify()
        }

        const myCacheGen = this.cacheGen
        try {
          const res = await analyzeAudioFileLoudness(nextPath)
          if (myCacheGen !== this.cacheGen) continue
          if (Number.isFinite(res.lufs) && Number.isFinite(res.peak) && res.peak > 0) {
            this.cache[nextPath] = {
              lufs: res.lufs,
              peak: res.peak,
              fileSize: res.fileSize,
              lastModified: res.lastModified,
              durationMs: res.durationMs,
              sampleRate: res.sampleRate,
              analyzedAt: Date.now(),
            }
            this.verifiedSessionPaths.add(nextPath)
            this.scheduleSave()
            const isCurrentTrack = nextPath === this.currentFilePath
            this.recomputeAndApply(isCurrentTrack)
          } else {
            this.failedSessionPaths.add(nextPath)
          }
        } catch {
          if (myCacheGen === this.cacheGen) {
            this.failedSessionPaths.add(nextPath)
          }
        }

        if (!this.enabled) break
        // Gentle yield so BYD car audio/UI threads keep 100% priority
        await sleep(isUrgent ? 35 : 120)
      }
    } finally {
      this.scanRunning = false
      this.flushSaveNow()
      if (this.isScanning) {
        this.isScanning = false
        this.notify()
      }
    }
  }
}

export const loudnessEngine = new PlaylistLoudnessEngine()

export const initLoudnessPlugin = async(): Promise<void> => {
  await loudnessEngine.init()
}
