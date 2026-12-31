import { Image } from 'react-native'

type AnyTrack = LX.Music.MusicInfo | LX.Download.ListItem

const MAX_PIC_ID_CACHE = 800
const MAX_LOCAL_PATH_CACHE = 1200
const MAX_LOCAL_AUDIO_CACHE = 400
const MAX_LYRIC_CACHE = 150
const MAX_PREFETCHED_URIS = 240

const picById = new Map<string, string>()
const localPathPicCache = new Map<string, string>() // filePath -> 'file://...' / 'https://...' or '' (confirmed no embedded art)
const localAudioPathById = new Map<string, string>() // musicId -> verified local audio path
const lyricById = new Map<string, LX.Player.LyricInfo>()
const prefetchedUris = new Set<string>()

type PicUpdateListener = (musicId: string | null, filePath: string | null, uri: string) => void
const picUpdateListeners = new Set<PicUpdateListener>()

export const subscribePicUpdate = (listener: PicUpdateListener): (() => void) => {
  picUpdateListeners.add(listener)
  return () => {
    picUpdateListeners.delete(listener)
  }
}

const notifyPicUpdate = (musicId: string | null, filePath: string | null, uri: string) => {
  if (!uri) return
  picUpdateListeners.forEach((cb) => {
    try { cb(musicId, filePath, uri) } catch {}
  })
}

const lruSet = <K, V>(map: Map<K, V>, key: K, value: V, limit: number) => {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  if (map.size > limit) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
}

export const normalizeArtworkUri = (raw: string | null | undefined): string => {
  if (!raw) return ''
  return raw.startsWith('/') ? `file://${raw}` : raw
}

const getLocalFilePath = (musicInfo: AnyTrack | null | undefined): string | null => {
  if (!musicInfo) return null
  const plain = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  if (plain.source === 'local') {
    return plain.meta?.filePath ?? null
  }
  return null
}

const getMetaPicUrl = (musicInfo: AnyTrack | null | undefined): string | null => {
  if (!musicInfo) return null
  const plain = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  return plain.meta?.picUrl ?? null
}

/**
 * Warm Android Fresco bitmap memory cache so sliding covers & ambient blur render on frame 0.
 */
export const prefetchImageUri = (uri: string | null | undefined) => {
  const norm = normalizeArtworkUri(uri)
  if (!norm || prefetchedUris.has(norm)) return
  if (prefetchedUris.size >= MAX_PREFETCHED_URIS) {
    const oldest = prefetchedUris.values().next().value
    if (oldest !== undefined) prefetchedUris.delete(oldest)
  }
  prefetchedUris.add(norm)
  void Image.prefetch(norm).catch(() => {
    prefetchedUris.delete(norm)
  })
}

export const hasCachedLocalFilePic = (filePath: string): boolean => localPathPicCache.has(filePath)

export const getCachedLocalFilePic = (filePath: string): string | undefined => localPathPicCache.get(filePath)

export const setCachedLocalFilePic = (filePath: string, rawUri: string) => {
  if (!filePath) return
  const norm = normalizeArtworkUri(rawUri)
  // Never overwrite an already-resolved valid artwork URI with empty string
  if (!norm && localPathPicCache.get(filePath)) return
  lruSet(localPathPicCache, filePath, norm, MAX_LOCAL_PATH_CACHE)
  if (norm) notifyPicUpdate(null, filePath, norm)
}

export const evictCachedLocalFilePic = (filePath: string | null | undefined, musicId?: string | null) => {
  if (filePath) localPathPicCache.delete(filePath)
  if (musicId) picById.delete(musicId)
}

export const evictCachedPicUri = (badUri: string | null | undefined, musicId?: string | null, filePath?: string | null) => {
  const norm = normalizeArtworkUri(badUri)
  if (!norm) return
  if (musicId && picById.get(musicId) === norm) {
    picById.delete(musicId)
  }
  if (filePath && localPathPicCache.get(filePath) === norm) {
    localPathPicCache.delete(filePath)
  }
}

/**
 * Synchronous 0ms cover lookup used by setPlayMusicInfo so track switching NEVER flashes a gray placeholder.
 */
export const getCachedPicSync = (musicInfo: AnyTrack | null | undefined): string | null => {
  if (!musicInfo) return null
  const byId = picById.get(musicInfo.id)
  if (byId) return byId

  const filePath = getLocalFilePath(musicInfo)
  if (filePath) {
    const byPath = localPathPicCache.get(filePath)
    if (byPath) return byPath
  }

  const metaPic = getMetaPicUrl(musicInfo)
  return metaPic ? normalizeArtworkUri(metaPic) : null
}

export const setCachedPic = (musicInfo: AnyTrack | null | undefined, rawUri: string | null | undefined) => {
  if (!musicInfo) return
  const norm = normalizeArtworkUri(rawUri)
  if (!norm) return
  lruSet(picById, musicInfo.id, norm, MAX_PIC_ID_CACHE)
  const filePath = getLocalFilePath(musicInfo)
  if (filePath) {
    lruSet(localPathPicCache, filePath, norm, MAX_LOCAL_PATH_CACHE)
  }
  prefetchImageUri(norm)
  notifyPicUpdate(musicInfo.id, filePath, norm)
}

export const getCachedLyricSync = (musicId: string | null | undefined): LX.Player.LyricInfo | null => {
  if (!musicId) return null
  return lyricById.get(musicId) ?? null
}

export const setCachedLyric = (musicId: string | null | undefined, info: LX.Player.LyricInfo | null | undefined) => {
  if (!musicId || !info?.lyric) return
  lruSet(lyricById, musicId, info, MAX_LYRIC_CACHE)
}

export const getCachedLocalAudioPath = (musicId: string | null | undefined): string | null => {
  if (!musicId) return null
  return localAudioPathById.get(musicId) ?? null
}

export const setCachedLocalAudioPath = (musicId: string | null | undefined, path: string | null | undefined) => {
  if (!musicId || !path) return
  lruSet(localAudioPathById, musicId, path, MAX_LOCAL_AUDIO_CACHE)
}

export const evictCachedLocalAudioPath = (musicId: string | null | undefined) => {
  if (!musicId) return
  localAudioPathById.delete(musicId)
}

// --- Serialized low-priority ±2 neighbor preloader ---
let preloadGen = 0
let preloadDelayTimer: ReturnType<typeof setTimeout> | null = null

export interface NeighborPreloadTarget {
  musicInfo: AnyTrack
  listId: string | null
}

export interface NeighborPreloadLoaders {
  loadPic: (musicInfo: AnyTrack, listId: string | null) => Promise<string>
  loadLyric: (musicInfo: AnyTrack) => Promise<LX.Player.LyricInfo | null>
  loadLocalPath?: (musicInfo: AnyTrack) => Promise<string>
}

/**
 * Preload cover art (file extraction + Fresco bitmap decode) and lyrics for surrounding ±2 tracks
 * in priority order (+1, -1, +2, -2) after a brief settle delay so the active track gets 100% priority.
 */
export const scheduleNeighborPreload = (
  targets: NeighborPreloadTarget[],
  loaders: NeighborPreloadLoaders,
  delayMs = 360,
) => {
  const gen = ++preloadGen
  if (preloadDelayTimer != null) {
    clearTimeout(preloadDelayTimer)
    preloadDelayTimer = null
  }
  if (!targets.length) return

  preloadDelayTimer = setTimeout(() => {
    preloadDelayTimer = null
    if (gen !== preloadGen) return

    void (async() => {
      const seen = new Set<string>()
      for (const target of targets) {
        if (gen !== preloadGen) return
        const { musicInfo, listId } = target
        if (!musicInfo?.id || seen.has(musicInfo.id)) continue
        seen.add(musicInfo.id)

        // 1. Cover artwork + Fresco bitmap memory decode
        const existingPic = getCachedPicSync(musicInfo)
        if (existingPic) {
          prefetchImageUri(existingPic)
        } else {
          const url = await loaders.loadPic(musicInfo, listId).catch(() => '')
          if (gen !== preloadGen) return
          if (url) setCachedPic(musicInfo, url)
        }

        if (gen !== preloadGen) return

        // 2. Lyrics (cached in memory for instant 0ms switch)
        if (!getCachedLyricSync(musicInfo.id)) {
          const lyric = await loaders.loadLyric(musicInfo).catch(() => null)
          if (gen !== preloadGen) return
          if (lyric?.lyric) setCachedLyric(musicInfo.id, lyric)
        }

        if (gen !== preloadGen) return

        // 3. Verified local audio path cache (eliminates existsFile JNI round-trip on ±2 skips)
        if (loaders.loadLocalPath && !getCachedLocalAudioPath(musicInfo.id)) {
          const localPath = await loaders.loadLocalPath(musicInfo).catch(() => '')
          if (gen !== preloadGen) return
          if (localPath) setCachedLocalAudioPath(musicInfo.id, localPath)
        }
      }
    })()
  }, delayMs)
}
