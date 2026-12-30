import { getData, saveData } from '@/plugins/storage'
import {
  existsFile,
  privateStorageDirectoryPath,
  readFile,
  writeFile,
} from '@/utils/fs'
import { writeFileAtomic as nativeWriteFileAtomic } from '@/utils/nativeModules/utils'
import type {
  PlayHistoryEntry,
  PlayQueueSnapshot,
  PlayStatRecord,
  QueueItem,
  SmartPlaylistRule,
} from './types'

const STORAGE_KEYS = {
  QUEUE: '@byd_play_queue_v1',
  HISTORY: '@byd_play_history_v1',
  STATS: '@byd_play_stats_v1',
  SMART_RULES: '@byd_smart_playlists_v1',
} as const

const FILES = {
  QUEUE: `${privateStorageDirectoryPath}/byd_play_queue_v2.json`,
  HISTORY: `${privateStorageDirectoryPath}/byd_play_history_v2.json`,
  STATS: `${privateStorageDirectoryPath}/byd_play_stats_v2.json`,
} as const

export const MAX_HISTORY_ITEMS = 2000
export const MAX_STATS_ITEMS = 20000

const writeJsonAtomic = async(filePath: string, value: unknown): Promise<void> => {
  if (!privateStorageDirectoryPath) {
    throw new Error('Private storage directory unavailable')
  }
  const json = JSON.stringify(value)
  const ok = await nativeWriteFileAtomic(filePath, json)
  if (!ok) {
    await writeFile(filePath, json, 'utf8')
  }
}

const tryReadJsonFile = async<T>(path: string): Promise<T | null> => {
  try {
    if (await existsFile(path)) {
      const content = await readFile(path, 'utf8')
      if (content) return JSON.parse(content) as T
    }
  } catch {}
  return null
}

const readJsonWithLegacyFallback = async<T>(filePath: string, legacyKey: string): Promise<T | null> => {
  if (privateStorageDirectoryPath) {
    const primary = await tryReadJsonFile<T>(filePath)
    if (primary != null) return primary
    const backup = await tryReadJsonFile<T>(`${filePath}.bak`)
    if (backup != null) return backup
  }
  try {
    return await getData<T>(legacyKey)
  } catch {
    return null
  }
}

const createLatestWriter = <T>(filePath: string, legacyKey: string) => {
  let inflightPromise: Promise<void> | null = null
  let hasPending = false
  let pendingValue: T | null = null

  const drainLoop = async() => {
    try {
      while (hasPending) {
        const current = pendingValue as T
        pendingValue = null
        hasPending = false
        try {
          await writeJsonAtomic(filePath, current)
        } catch {
          await saveData(legacyKey, current).catch(() => {})
        }
      }
    } finally {
      inflightPromise = null
    }
  }

  return async(value: T): Promise<void> => {
    pendingValue = value
    hasPending = true
    if (!inflightPromise) {
      inflightPromise = drainLoop()
    }
    await inflightPromise
  }
}

const writeQueueLatest = createLatestWriter<PlayQueueSnapshot>(FILES.QUEUE, STORAGE_KEYS.QUEUE)
const writeHistoryLatest = createLatestWriter<PlayHistoryEntry[]>(FILES.HISTORY, STORAGE_KEYS.HISTORY)
const writeStatsLatest = createLatestWriter<Record<string, PlayStatRecord>>(FILES.STATS, STORAGE_KEYS.STATS)

const isValidMusicItem = (m: any): boolean => {
  if (!m || typeof m !== 'object') return false
  if ('progress' in m) {
    return Boolean(m.id && m.metadata?.musicInfo?.id)
  }
  return Boolean(m.id && typeof m.name === 'string')
}

const isValidQueueItem = (item: any): item is QueueItem => {
  return Boolean(
    item &&
    typeof item === 'object' &&
    typeof item.uid === 'string' &&
    typeof item.listId === 'string' &&
    isValidMusicItem(item.musicInfo),
  )
}

export const loadQueueSnapshot = async(): Promise<PlayQueueSnapshot | null> => {
  try {
    const raw = await readJsonWithLegacyFallback<PlayQueueSnapshot>(FILES.QUEUE, STORAGE_KEYS.QUEUE)
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.queue)) return null
    const validQueue = raw.queue.filter(isValidQueueItem)
    if (!validQueue.length) return null
    const safeIdx = typeof raw.currentIndex === 'number' && Number.isFinite(raw.currentIndex)
      ? Math.min(Math.max(0, raw.currentIndex), validQueue.length - 1)
      : 0
    return {
      queue: validQueue,
      currentIndex: safeIdx,
      sourceListId: typeof raw.sourceListId === 'string' ? raw.sourceListId : null,
      sourceLabel: typeof raw.sourceLabel === 'string' ? raw.sourceLabel : '',
      isShuffled: Boolean(raw.isShuffled),
    }
  } catch {
    return null
  }
}

export const saveQueueSnapshot = async(snapshot: PlayQueueSnapshot): Promise<void> => {
  try {
    // 无上限完整保存全部已播 + 正在播放 + 待播队列，杜绝重启后被截断
    await writeQueueLatest(snapshot)
  } catch {}
}

export const loadPlayHistory = async(): Promise<PlayHistoryEntry[]> => {
  try {
    const raw = await readJsonWithLegacyFallback<PlayHistoryEntry[]>(FILES.HISTORY, STORAGE_KEYS.HISTORY)
    if (!Array.isArray(raw)) return []
    return raw.filter(
      (h): h is PlayHistoryEntry => Boolean(
        h && typeof h === 'object' && typeof h.id === 'string' && isValidMusicItem(h.musicInfo) && typeof h.playedAt === 'number',
      ),
    )
  } catch {
    return []
  }
}

export const savePlayHistory = async(history: PlayHistoryEntry[]): Promise<void> => {
  try {
    await writeHistoryLatest(history.slice(0, MAX_HISTORY_ITEMS))
  } catch {}
}

export const loadPlayStats = async(): Promise<Record<string, PlayStatRecord>> => {
  try {
    const raw = await readJsonWithLegacyFallback<Record<string, PlayStatRecord>>(FILES.STATS, STORAGE_KEYS.STATS)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const clean: Record<string, PlayStatRecord> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (v && typeof v === 'object' && typeof v.playCount === 'number' && isValidMusicItem(v.musicInfo)) {
        clean[k] = v
      }
    }
    return clean
  } catch {
    return {}
  }
}

export const savePlayStats = async(stats: Record<string, PlayStatRecord>): Promise<void> => {
  try {
    const entries = Object.entries(stats)
    if (entries.length > MAX_STATS_ITEMS) {
      entries.sort((a, b) => b[1].lastPlayedAt - a[1].lastPlayedAt)
      const trimmed: Record<string, PlayStatRecord> = {}
      for (const [k, v] of entries.slice(0, MAX_STATS_ITEMS)) {
        trimmed[k] = v
      }
      await writeStatsLatest(trimmed)
      return
    }
    await writeStatsLatest(stats)
  } catch {}
}

export const loadCustomSmartRules = async(): Promise<SmartPlaylistRule[]> => {
  try {
    const raw = await getData<SmartPlaylistRule[]>(STORAGE_KEYS.SMART_RULES)
    if (!Array.isArray(raw)) return []
    return raw.filter(
      (r): r is SmartPlaylistRule => Boolean(r && typeof r === 'object' && typeof r.id === 'string' && typeof r.name === 'string'),
    )
  } catch {
    return []
  }
}

export const saveCustomSmartRules = async(rules: SmartPlaylistRule[]): Promise<void> => {
  try {
    await saveData(STORAGE_KEYS.SMART_RULES, rules)
  } catch {}
}
