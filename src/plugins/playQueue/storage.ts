import { getData, saveData } from '@/plugins/storage'
import type {
  PlayHistoryEntry,
  PlayQueueSnapshot,
  PlayStatRecord,
  SmartPlaylistRule,
} from './types'

const STORAGE_KEYS = {
  QUEUE: '@byd_play_queue_v1',
  HISTORY: '@byd_play_history_v1',
  STATS: '@byd_play_stats_v1',
  SMART_RULES: '@byd_smart_playlists_v1',
} as const

export const MAX_HISTORY_ITEMS = 500
export const MAX_STATS_ITEMS = 2000
export const MAX_PERSISTED_QUEUE = 1000

export const loadQueueSnapshot = async(): Promise<PlayQueueSnapshot | null> => {
  try {
    const raw = await getData<PlayQueueSnapshot>(STORAGE_KEYS.QUEUE)
    if (!raw || !Array.isArray(raw.queue)) return null
    return raw
  } catch {
    return null
  }
}

export const saveQueueSnapshot = async(snapshot: PlayQueueSnapshot): Promise<void> => {
  try {
    const trimmed: PlayQueueSnapshot = snapshot.queue.length > MAX_PERSISTED_QUEUE
      ? {
          ...snapshot,
          queue: snapshot.queue.slice(
            Math.max(0, snapshot.currentIndex - 100),
            Math.max(0, snapshot.currentIndex - 100) + MAX_PERSISTED_QUEUE,
          ),
          currentIndex: Math.min(snapshot.currentIndex, 100),
        }
      : snapshot
    await saveData(STORAGE_KEYS.QUEUE, trimmed)
  } catch {}
}

export const loadPlayHistory = async(): Promise<PlayHistoryEntry[]> => {
  try {
    const raw = await getData<PlayHistoryEntry[]>(STORAGE_KEYS.HISTORY)
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export const savePlayHistory = async(history: PlayHistoryEntry[]): Promise<void> => {
  try {
    await saveData(STORAGE_KEYS.HISTORY, history.slice(0, MAX_HISTORY_ITEMS))
  } catch {}
}

export const loadPlayStats = async(): Promise<Record<string, PlayStatRecord>> => {
  try {
    const raw = await getData<Record<string, PlayStatRecord>>(STORAGE_KEYS.STATS)
    return raw && typeof raw === 'object' ? raw : {}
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
      await saveData(STORAGE_KEYS.STATS, trimmed)
      return
    }
    await saveData(STORAGE_KEYS.STATS, stats)
  } catch {}
}

export const loadCustomSmartRules = async(): Promise<SmartPlaylistRule[]> => {
  try {
    const raw = await getData<SmartPlaylistRule[]>(STORAGE_KEYS.SMART_RULES)
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export const saveCustomSmartRules = async(rules: SmartPlaylistRule[]): Promise<void> => {
  try {
    await saveData(STORAGE_KEYS.SMART_RULES, rules)
  } catch {}
}
