import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Image as RNImage, StyleSheet, View } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { ensurePicCacheDir, readPic } from '@/utils/localMediaMetadata'
import { getPicPath } from '@/core/music'
import {
  evictCachedLocalFilePic,
  evictCachedPicUri,
  getCachedLocalFilePic,
  getCachedPicSync,
  hasCachedLocalFilePic,
  normalizeArtworkUri,
  setCachedLocalFilePic,
  setCachedPic,
  subscribePicUpdate,
} from '@/core/music/preloadCache'

type AnyTrack = LX.Music.MusicInfo | LX.Download.ListItem

const MAX_NEGATIVE_CACHE = 800

const TILE_PALETTES = [
  ['#3B5B8A', '#E6EEF8'],
  ['#6B4C7A', '#F3EBF7'],
  ['#8A5A44', '#F9EFEA'],
  ['#3E6F64', '#E8F5F2'],
  ['#7B4A5E', '#F8EBF0'],
  ['#515C7C', '#ECEFF7'],
  ['#7A6340', '#F7F2E8'],
  ['#446B7A', '#E9F3F7'],
] as const

const pickTileColors = (seed: string): readonly [string, string] => {
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0
  }
  return TILE_PALETTES[Math.abs(hash) % TILE_PALETTES.length]
}

const getMonogram = (name: string): string => {
  const trimmed = (name || '').trim()
  if (!trimmed) return '♪'
  return trimmed.slice(0, 1).toUpperCase()
}

const addBounded = (set: Set<string>, value: string) => {
  if (!value) return
  if (set.size >= MAX_NEGATIVE_CACHE) set.clear()
  set.add(value)
}

// Session-wide broken remote/local URIs that failed Image decode so we never loop endlessly on 404/corrupt artwork
const brokenUris = new Set<string>()
const fallbackFailedIds = new Set<string>()

// --- Stage 1: LIFO concurrency-2 local embedded artwork extractor with strict in-flight deduplication ---
const pendingLocalListeners = new Map<string, Set<(uri: string, ok: boolean) => void>>()
const inFlightLocalPaths = new Set<string>()
const localLifoQueue: string[] = []
let activeLocalWorkers = 0

const drainLocalPicQueue = () => {
  while (activeLocalWorkers < 2 && localLifoQueue.length > 0) {
    const filePath = localLifoQueue.pop()!
    if (inFlightLocalPaths.has(filePath)) continue
    if (hasCachedLocalFilePic(filePath)) {
      const cached = getCachedLocalFilePic(filePath) ?? ''
      const listeners = pendingLocalListeners.get(filePath)
      pendingLocalListeners.delete(filePath)
      listeners?.forEach(cb => { cb(cached, true) })
      continue
    }

    inFlightLocalPaths.add(filePath)
    activeLocalWorkers += 1
    const runOne = async() => {
      let ok = false
      let uri = ''
      try {
        const raw = await readPic(filePath)
        ok = true
        uri = normalizeArtworkUri(raw)
        if (uri && !brokenUris.has(uri)) {
          setCachedLocalFilePic(filePath, uri)
        } else if (!uri) {
          // Confirmed empty (no embedded cover); only cache '' when readPic resolved cleanly
          setCachedLocalFilePic(filePath, '')
        } else {
          uri = ''
        }
      } catch {
        ok = false
        uri = ''
      } finally {
        inFlightLocalPaths.delete(filePath)
        const listeners = pendingLocalListeners.get(filePath)
        pendingLocalListeners.delete(filePath)
        listeners?.forEach(cb => { cb(uri, ok) })
        activeLocalWorkers -= 1
        drainLocalPicQueue()
      }
    }
    void runOne()
  }
}

const requestLocalPic = (filePath: string, onResolved: (uri: string, ok: boolean) => void): (() => void) => {
  if (hasCachedLocalFilePic(filePath)) {
    const cached = getCachedLocalFilePic(filePath) ?? ''
    onResolved(cached && !brokenUris.has(cached) ? cached : '', true)
    return () => {}
  }

  let set = pendingLocalListeners.get(filePath)
  const isNew = !set
  if (!set) {
    set = new Set()
    pendingLocalListeners.set(filePath, set)
  }
  // Attach listener BEFORE draining so synchronous paths never miss the callback
  set.add(onResolved)

  if (!inFlightLocalPaths.has(filePath)) {
    if (isNew) {
      localLifoQueue.push(filePath)
    } else {
      const idx = localLifoQueue.indexOf(filePath)
      if (idx >= 0) {
        localLifoQueue.splice(idx, 1)
        localLifoQueue.push(filePath)
      }
    }
    drainLocalPicQueue()
  }

  return () => {
    const s = pendingLocalListeners.get(filePath)
    if (!s) return
    s.delete(onResolved)
    // Only dequeue if not already in-flight; keep inFlightLocalPaths intact so late listeners still dedup
    if (s.size === 0 && !inFlightLocalPaths.has(filePath)) {
      pendingLocalListeners.delete(filePath)
      const idx = localLifoQueue.indexOf(filePath)
      if (idx >= 0) localLifoQueue.splice(idx, 1)
    }
  }
}

// --- Stage 2: LIFO concurrency-1 online cover fallback (passive RAM cache; omits listId to avoid disk write storms) ---
interface FallbackTask {
  musicInfo: AnyTrack
  isRefresh: boolean
}
const pendingFallbackListeners = new Map<string, Set<(uri: string) => void>>()
const fallbackTaskMap = new Map<string, FallbackTask>()
const inFlightFallbackIds = new Set<string>()
const fallbackLifoQueue: string[] = []
let activeFallbackWorkers = 0

const drainFallbackPicQueue = () => {
  while (activeFallbackWorkers < 1 && fallbackLifoQueue.length > 0) {
    const id = fallbackLifoQueue.pop()!
    const task = fallbackTaskMap.get(id)
    fallbackTaskMap.delete(id)
    if (!task || inFlightFallbackIds.has(id)) continue

    const existing = !task.isRefresh ? getCachedPicSync(task.musicInfo) : null
    if (existing && !brokenUris.has(existing)) {
      const listeners = pendingFallbackListeners.get(id)
      pendingFallbackListeners.delete(id)
      listeners?.forEach(cb => { cb(existing) })
      continue
    }

    inFlightFallbackIds.add(id)
    activeFallbackWorkers += 1
    const runOne = async() => {
      let uri = ''
      try {
        // Omit listId so passive list browsing caches in RAM without triggering per-row AsyncStorage playlist rewrites
        const raw = await getPicPath({
          musicInfo: task.musicInfo,
          isRefresh: task.isRefresh,
        })
        const normalized = normalizeArtworkUri(raw)
        if (normalized && !brokenUris.has(normalized)) {
          uri = normalized
          setCachedPic(task.musicInfo, uri)
          if (!task.isRefresh) fallbackFailedIds.delete(id)
        } else {
          addBounded(fallbackFailedIds, id)
        }
      } catch {
        addBounded(fallbackFailedIds, id)
      } finally {
        inFlightFallbackIds.delete(id)
        const listeners = pendingFallbackListeners.get(id)
        pendingFallbackListeners.delete(id)
        listeners?.forEach(cb => { cb(uri) })
        activeFallbackWorkers -= 1
        drainFallbackPicQueue()
      }
    }
    void runOne()
  }
}

const requestFallbackPic = (
  musicInfo: AnyTrack,
  isRefresh: boolean,
  onResolved: (uri: string) => void,
): (() => void) => {
  const id = musicInfo.id
  if (!id) return () => {}
  if (!isRefresh) {
    const cached = getCachedPicSync(musicInfo)
    if (cached && !brokenUris.has(cached)) {
      onResolved(cached)
      return () => {}
    }
    if (fallbackFailedIds.has(id)) return () => {}
  }

  let set = pendingFallbackListeners.get(id)
  const isNew = !set
  if (!set) {
    set = new Set()
    pendingFallbackListeners.set(id, set)
  }
  set.add(onResolved)

  if (!inFlightFallbackIds.has(id)) {
    fallbackTaskMap.set(id, { musicInfo, isRefresh })
    if (isNew) {
      fallbackLifoQueue.push(id)
    } else {
      const idx = fallbackLifoQueue.indexOf(id)
      if (idx >= 0) {
        fallbackLifoQueue.splice(idx, 1)
        fallbackLifoQueue.push(id)
      }
    }
    drainFallbackPicQueue()
  }

  return () => {
    const s = pendingFallbackListeners.get(id)
    if (!s) return
    s.delete(onResolved)
    if (s.size === 0 && !inFlightFallbackIds.has(id)) {
      pendingFallbackListeners.delete(id)
      fallbackTaskMap.delete(id)
      const idx = fallbackLifoQueue.indexOf(id)
      if (idx >= 0) fallbackLifoQueue.splice(idx, 1)
    }
  }
}

const resolveInitialUri = (
  musicInfo: AnyTrack | undefined,
  picUrl: string | null | undefined,
  filePath: string | null | undefined,
): string => {
  const hot = getCachedPicSync(musicInfo)
  if (hot && !brokenUris.has(hot)) return hot
  const direct = normalizeArtworkUri(picUrl)
  if (direct && !brokenUris.has(direct)) return direct
  if (filePath) {
    const local = getCachedLocalFilePic(filePath)
    if (local && !brokenUris.has(local)) return local
  }
  return ''
}

export interface TrackThumbProps {
  picUrl?: string | null
  filePath?: string | null
  musicInfo?: AnyTrack
  listId?: string | null
  name: string
  size?: number
  radius?: number
}

export default memo(({
  picUrl,
  filePath,
  musicInfo,
  name,
  size = 42,
  radius = 7,
}: TrackThumbProps) => {
  const musicId = musicInfo?.id ?? null
  const musicInfoRef = useRef(musicInfo)
  musicInfoRef.current = musicInfo

  const [bg, fg] = useMemo(() => pickTileColors(name || 'lx'), [name])
  const [resolvedUri, setResolvedUri] = useState<string>(() => resolveInitialUri(musicInfo, picUrl, filePath))
  const [failedUri, setFailedUri] = useState<string>('')
  const failedUriRef = useRef('')
  const mountedRef = useRef(true)
  const retriedLocalRef = useRef(false)
  const retriedOnlineRef = useRef(false)
  const retryGenRef = useRef(0)
  const retryCancelRef = useRef<(() => void) | null>(null)

  const imgStyle = useMemo(
    () => ({ width: size, height: size, borderRadius: radius }),
    [size, radius],
  )
  const wrapStyle = useMemo(
    () => [styles.wrap, { width: size, height: size, borderRadius: radius, backgroundColor: bg }],
    [size, radius, bg],
  )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      retryCancelRef.current?.()
      retryCancelRef.current = null
    }
  }, [])

  // Keyed purely on primitive identifiers so cloned musicInfo references never tear down subscriptions or reset retry guards
  useEffect(() => {
    let active = true
    let cancelLocal: (() => void) | null = null
    let cancelFallback: (() => void) | null = null
    retryGenRef.current += 1
    retriedLocalRef.current = false
    retriedOnlineRef.current = false
    failedUriRef.current = ''
    retryCancelRef.current?.()
    retryCancelRef.current = null

    const info = musicInfoRef.current
    const initial = resolveInitialUri(info, picUrl, filePath)
    setResolvedUri(initial)
    setFailedUri('')

    const unsub = subscribePicUpdate((updatedId, updatedPath, uri) => {
      if (!active || !uri || brokenUris.has(uri) || uri === failedUriRef.current) return
      const idMatch = Boolean(musicId && updatedId && updatedId === musicId)
      const pathMatch = Boolean(filePath && updatedPath && updatedPath === filePath)
      if (idMatch || pathMatch) {
        setResolvedUri(uri)
        setFailedUri('')
        failedUriRef.current = ''
      }
    })

    if (!initial) {
      const startOnlineFallback = () => {
        const curInfo = musicInfoRef.current
        if (!active || !curInfo) return
        cancelFallback = requestFallbackPic(curInfo, false, (uri) => {
          if (active && uri && !brokenUris.has(uri)) {
            setResolvedUri(uri)
            setFailedUri('')
            failedUriRef.current = ''
          }
        })
      }

      if (filePath && !hasCachedLocalFilePic(filePath)) {
        cancelLocal = requestLocalPic(filePath, (uri) => {
          if (!active) return
          if (uri && !brokenUris.has(uri)) {
            setResolvedUri(uri)
            setFailedUri('')
            failedUriRef.current = ''
          } else {
            // No embedded cover (or transient read error): fall back to online cover resolution just like playback
            startOnlineFallback()
          }
        })
      } else {
        startOnlineFallback()
      }
    }

    return () => {
      active = false
      unsub()
      cancelLocal?.()
      cancelFallback?.()
    }
  }, [musicId, picUrl, filePath])

  const handleImageError = useCallback(() => {
    const bad = resolvedUri
    if (!bad) return
    failedUriRef.current = bad
    setFailedUri(bad)
    retryCancelRef.current?.()
    retryCancelRef.current = null

    const info = musicInfoRef.current

    const tryOnlineRefreshOnce = () => {
      if (!info || retriedOnlineRef.current) return
      retriedOnlineRef.current = true
      addBounded(fallbackFailedIds, info.id)
      retryCancelRef.current = requestFallbackPic(info, true, (uri) => {
        if (!mountedRef.current) return
        if (uri && uri !== bad && !brokenUris.has(uri)) {
          failedUriRef.current = ''
          setResolvedUri(uri)
          setFailedUri('')
        }
      })
    }

    // Case 1: Local temp artwork file failed (e.g. Android OS cleaned /cache mid-session) -> re-create dir & re-extract once
    if (bad.startsWith('file://') && filePath && !retriedLocalRef.current) {
      retriedLocalRef.current = true
      const gen = retryGenRef.current
      evictCachedLocalFilePic(filePath, musicId)
      void ensurePicCacheDir().then(() => {
        if (!mountedRef.current || retryGenRef.current !== gen) return
        retryCancelRef.current = requestLocalPic(filePath, (uri) => {
          if (!mountedRef.current || retryGenRef.current !== gen) return
          if (uri && !brokenUris.has(uri)) {
            failedUriRef.current = ''
            setResolvedUri(uri)
            setFailedUri('')
          } else {
            addBounded(brokenUris, bad)
            tryOnlineRefreshOnce()
          }
        })
      })
      return
    }

    // Mark dead URI permanently broken for this session & evict from preloadCache so recycled rows never retry it
    addBounded(brokenUris, bad)
    evictCachedPicUri(bad, musicId, filePath)

    // Case 2: Remote URL failed on a local track -> try embedded cover first, then online refresh once
    if (!bad.startsWith('file://') && filePath && !hasCachedLocalFilePic(filePath) && !retriedLocalRef.current) {
      retriedLocalRef.current = true
      retryCancelRef.current = requestLocalPic(filePath, (uri) => {
        if (!mountedRef.current) return
        if (uri && !brokenUris.has(uri)) {
          failedUriRef.current = ''
          setResolvedUri(uri)
          setFailedUri('')
        } else {
          tryOnlineRefreshOnce()
        }
      })
      return
    }

    tryOnlineRefreshOnce()
  }, [resolvedUri, filePath, musicId])

  const canRenderUri = Boolean(resolvedUri) && resolvedUri !== failedUri && !brokenUris.has(resolvedUri)

  if (canRenderUri) {
    const isLocalFile = resolvedUri.startsWith('file://')
    return (
      <View style={wrapStyle}>
        {isLocalFile
          ? (
            <RNImage
              source={{ uri: resolvedUri }}
              resizeMode="cover"
              resizeMethod="resize"
              fadeDuration={140}
              onError={handleImageError}
              style={imgStyle}
            />
            )
          : (
            <Image
              url={resolvedUri}
              resizeMode="cover"
              onError={handleImageError}
              style={imgStyle}
            />
            )}
      </View>
    )
  }

  return (
    <View style={wrapStyle}>
      <Text size={Math.round(size * 0.34)} color={fg} style={styles.mono}>
        {getMonogram(name)}
      </Text>
    </View>
  )
}, (prev, next) => (
  prev.musicInfo?.id === next.musicInfo?.id &&
  prev.picUrl === next.picUrl &&
  prev.filePath === next.filePath &&
  prev.listId === next.listId &&
  prev.name === next.name &&
  prev.size === next.size &&
  prev.radius === next.radius
))

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  mono: {
    fontWeight: '700',
  },
})
