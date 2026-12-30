import {
  existsFile,
  privateStorageDirectoryPath,
  readFile,
  writeFile,
} from '@/utils/fs'
import { writeFileAtomic as nativeWriteFileAtomic } from '@/utils/nativeModules/utils'
import type { LoudnessCachePayload, TrackLoudnessRecord } from './types'

const CACHE_VERSION = 1
const MAX_CACHE_RECORDS = 20000
const CACHE_FILE = `${privateStorageDirectoryPath}/byd_loudness_cache_v1.json`

const tryReadJson = async(path: string): Promise<LoudnessCachePayload | null> => {
  try {
    if (await existsFile(path)) {
      const text = await readFile(path, 'utf8')
      if (text) {
        const parsed = JSON.parse(text) as LoudnessCachePayload
        if (parsed && typeof parsed.records === 'object' && parsed.records != null) {
          return parsed
        }
      }
    }
  } catch {}
  return null
}

export const loadLoudnessCache = async(): Promise<Record<string, TrackLoudnessRecord>> => {
  if (!privateStorageDirectoryPath) return {}
  const primary = await tryReadJson(CACHE_FILE)
  if (primary?.records) return sanitizeRecords(primary.records)
  const backup = await tryReadJson(`${CACHE_FILE}.bak`)
  if (backup?.records) return sanitizeRecords(backup.records)
  return {}
}

const sanitizeRecords = (
  raw: Record<string, TrackLoudnessRecord>,
): Record<string, TrackLoudnessRecord> => {
  const out: Record<string, TrackLoudnessRecord> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (
      v &&
      Number.isFinite(v.lufs) &&
      Number.isFinite(v.peak) &&
      v.peak > 0 &&
      v.lufs <= 0 &&
      v.lufs >= -70
    ) {
      out[k] = v
    }
  }
  return out
}

const trimIfNeeded = (
  records: Record<string, TrackLoudnessRecord>,
): Record<string, TrackLoudnessRecord> => {
  const entries = Object.entries(records)
  if (entries.length <= MAX_CACHE_RECORDS) return records
  entries.sort((a, b) => (b[1].analyzedAt ?? 0) - (a[1].analyzedAt ?? 0))
  const trimmed: Record<string, TrackLoudnessRecord> = {}
  for (let i = 0; i < MAX_CACHE_RECORDS; i++) {
    trimmed[entries[i][0]] = entries[i][1]
  }
  return trimmed
}

let inflightWrite: Promise<void> | null = null
let pendingPayload: Record<string, TrackLoudnessRecord> | null = null

const flushLoop = async() => {
  try {
    while (pendingPayload) {
      const current = pendingPayload
      pendingPayload = null
      if (!privateStorageDirectoryPath) continue
      const payload: LoudnessCachePayload = {
        version: CACHE_VERSION,
        records: trimIfNeeded(current),
      }
      const json = JSON.stringify(payload)
      try {
        const ok = await nativeWriteFileAtomic(CACHE_FILE, json)
        if (!ok) {
          await writeFile(CACHE_FILE, json, 'utf8')
        }
      } catch {}
    }
  } finally {
    inflightWrite = null
  }
}

export const saveLoudnessCache = async(
  records: Record<string, TrackLoudnessRecord>,
): Promise<void> => {
  pendingPayload = { ...records }
  if (!inflightWrite) {
    inflightWrite = flushLoop()
  }
  return inflightWrite
}
