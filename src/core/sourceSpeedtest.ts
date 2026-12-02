import BackgroundTimer from 'react-native-background-timer'
import { storageDataPrefix } from '@/config/constant'
import { getData, saveData } from '@/plugins/storage'
import musicSdk from '@/utils/musicSdk'
import {
  action as speedtestAction,
  state as speedtestState,
  type SourcePolicyItem,
  type SourcePolicyMap,
  type SpeedtestMatrix,
  type SpeedtestSource,
} from '@/store/sourceSpeedtest'
import { state as userApiState } from '@/store/userApi'
import { prefetchAllUserApis } from '@/core/userApi'

export const SPEEDTEST_SOURCES: SpeedtestSource[] = ['kw', 'kg', 'tx', 'wy', 'mg']
const STORAGE_KEY = storageDataPrefix.sourceSpeedtest

const sampleCache: Partial<Record<SpeedtestSource, any>> = {}

const createFallbackSample = (source: SpeedtestSource) => ({
  name: '稻香',
  singer: '周杰伦',
  source,
  songmid: '',
  songId: '',
  hash: '',
  rid: '',
  strMediaMid: '',
  albumMid: '',
  albumId: '',
  interval: '03:43',
  albumName: '',
  img: '',
  typeUrl: {},
  types: ['128k'],
  _types: { '128k': true },
  copyrightId: '',
  lrcUrl: '',
  mrcUrl: '',
  trcUrl: '',
})

const hasSongIdentifier = (song: any): boolean => {
  return Boolean(song?.songmid || song?.hash || song?.songId || song?.id || song?.rid || song?.strMediaMid)
}

const normalizeSampleIds = (song: any, source: SpeedtestSource) => {
  const fill = (key: string, val: any) => {
    if (val != null && val !== '' && !song[key]) {
      song[key] = val
    }
  }
  switch (source) {
    case 'mg': {
      const id = song.songmid || song.songId || song.id
      fill('songmid', id)
      fill('songId', id)
      fill('id', id)
      break
    }
    case 'wy': {
      const id = song.songmid || song.id || song.hash
      fill('songmid', id)
      fill('id', id)
      fill('hash', id)
      break
    }
    case 'tx': {
      const id = song.songmid || song.songId
      fill('songmid', id)
      fill('songId', id)
      break
    }
    case 'kw': {
      const id = song.songmid || song.rid || song.hash || song.songId || song.id
      fill('songmid', id)
      fill('rid', id)
      fill('hash', id)
      fill('songId', id)
      fill('id', id)
      break
    }
    case 'kg': {
      const id = song.hash || song.FileHash || song.SQFileHash || song.HQFileHash || song.songmid
      fill('hash', id)
      fill('FileHash', id)
      fill('HQFileHash', id)
      fill('SQFileHash', id)
      fill('songmid', id)
      break
    }
  }
  return song
}

const getSampleSong = async(source: SpeedtestSource) => {
  if (sampleCache[source]) return sampleCache[source]
  try {
    const sdk = (musicSdk as any)[source]
    const res = await sdk?.musicSearch?.search?.('稻香 周杰伦', 1, 5)
    const list = res?.list
    if (Array.isArray(list) && list.length > 0) {
      const first = normalizeSampleIds({ ...list[0] }, source)
      if (hasSongIdentifier(first)) {
        sampleCache[source] = first
        return first
      }
    }
  } catch (err) {
    console.log('speedtest search sample failed:', source, err)
  }
  return createFallbackSample(source)
}

const findFastestApiId = (source: SpeedtestSource): string | undefined => {
  let bestId: string | undefined
  let bestLatency = Number.POSITIVE_INFINITY
  for (const [apiId, row] of Object.entries(speedtestState.matrix)) {
    if (!userApiState.list.some(a => a.id === apiId)) continue
    const rec = row?.[source]
    if (rec?.success && rec.latencyMs != null && rec.latencyMs < bestLatency) {
      bestLatency = rec.latencyMs
      bestId = apiId
    }
  }
  return bestId
}

export const resolveApiIdForSource = (source: SpeedtestSource): string | undefined => {
  const item = speedtestState.policy[source]
  if (item?.mode === 'manual' && item.apiId && userApiState.list.some(a => a.id === item.apiId)) {
    const rec = speedtestState.matrix[item.apiId]?.[source]
    if (rec == null || rec.success) {
      return item.apiId
    }
  }
  return findFastestApiId(source)
}

const persistState = async() => {
  try {
    await saveData(STORAGE_KEY, {
      matrix: speedtestState.matrix,
      policy: speedtestState.policy,
      autoTestOnStartup: speedtestState.autoTestOnStartup,
    })
  } catch (err) {
    console.log('save source speedtest data failed', err)
  }
}

export const initSourceSpeedtest = async() => {
  try {
    const saved = await getData<{
      matrix?: SpeedtestMatrix
      policy?: Partial<SourcePolicyMap>
      autoTestOnStartup?: boolean
    }>(STORAGE_KEY)
    if (saved) {
      speedtestAction.hydrate(saved)
    }
  } catch (err) {
    console.log('load source speedtest data failed', err)
  }
}

const probeApiSource = async(apiId: string, source: SpeedtestSource, apiSourceObj: any) => {
  let timer: number | null = null
  try {
    const sample = await getSampleSong(source)
    if (!hasSongIdentifier(sample)) {
      throw new Error('no song identifier (sample search unavailable)')
    }
    const start = Date.now()
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = BackgroundTimer.setTimeout(() => {
        reject(new Error('probe timeout'))
      }, 8000)
    })
    const res = await Promise.race([
      apiSourceObj.getMusicUrl(sample, '128k').promise,
      timeoutPromise,
    ])
    if (!res?.url) throw new Error('empty url')
    speedtestAction.setRecord(apiId, source, {
      latencyMs: Date.now() - start,
      success: true,
      lastTestedAt: Date.now(),
    })
  } catch (err: any) {
    speedtestAction.setRecord(apiId, source, {
      latencyMs: null,
      success: false,
      error: err?.message ?? 'failed',
      lastTestedAt: Date.now(),
    })
  } finally {
    if (timer != null) BackgroundTimer.clearTimeout(timer)
  }
}

export const runSpeedtest = async() => {
  if (speedtestState.isTesting) return
  speedtestAction.setIsTesting(true)
  try {
    await prefetchAllUserApis()
    const apiMap = global.lx.userApiMap ?? {}
    const tasks: Array<Promise<void>> = []
    for (const api of userApiState.list) {
      const loaded = apiMap[api.id]
      if (!loaded) continue
      for (const source of SPEEDTEST_SOURCES) {
        const srcApi = (loaded as any)[source]
        if (srcApi?.getMusicUrl) {
          tasks.push(probeApiSource(api.id, source, srcApi))
        }
      }
    }
    await Promise.allSettled(tasks)
    await persistState()
  } finally {
    speedtestAction.setIsTesting(false)
  }
}

export const setPolicyItem = (source: SpeedtestSource, item: SourcePolicyItem) => {
  speedtestAction.setPolicyItem(source, item)
  void persistState()
}

export const clearApiMatrix = (apiId: string) => {
  speedtestAction.clearApi(apiId)
  void persistState()
}

export const setAutoTestOnStartup = (enable: boolean) => {
  speedtestAction.setAutoTestOnStartup(enable)
  void persistState()
}

let startupTimer: number | null = null
export const scheduleStartupSpeedtest = () => {
  if (!speedtestState.autoTestOnStartup) return
  if (!userApiState.list.length) return
  if (startupTimer != null) BackgroundTimer.clearTimeout(startupTimer)
  startupTimer = BackgroundTimer.setTimeout(() => {
    startupTimer = null
    void runSpeedtest()
  }, 3000)
}
