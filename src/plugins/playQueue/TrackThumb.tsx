import { memo, useEffect, useMemo, useState } from 'react'
import { Image as RNImage, StyleSheet, View } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { readPic } from '@/utils/localMediaMetadata'
import {
  getCachedLocalFilePic,
  hasCachedLocalFilePic,
  normalizeArtworkUri,
  setCachedLocalFilePic,
} from '@/core/music/preloadCache'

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

// LIFO concurrency-2 extractor sharing unified local artwork cache with preloadCache
const pendingListeners = new Map<string, Set<(uri: string) => void>>()
const lifoQueue: string[] = []
let activeWorkers = 0
let firstReadPromise: Promise<void> | null = null

const drainLocalPicQueue = () => {
  while (activeWorkers < 2 && lifoQueue.length > 0) {
    // LIFO: resolve currently visible rows first when scrolling fast
    const filePath = lifoQueue.pop()!
    if (hasCachedLocalFilePic(filePath)) {
      const cached = getCachedLocalFilePic(filePath) ?? ''
      const listeners = pendingListeners.get(filePath)
      pendingListeners.delete(filePath)
      listeners?.forEach(cb => { cb(cached) })
      continue
    }

    activeWorkers += 1
    const runOne = async() => {
      try {
        // Ensure first readPic call clears temp pic dir cleanly before parallel reads
        if (firstReadPromise) await firstReadPromise
        const p = readPic(filePath).catch(() => '')
        if (!firstReadPromise) {
          firstReadPromise = p.then(() => {}).catch(() => {})
        }
        const raw = await p
        const uri = normalizeArtworkUri(raw)
        setCachedLocalFilePic(filePath, uri)
        const listeners = pendingListeners.get(filePath)
        pendingListeners.delete(filePath)
        listeners?.forEach(cb => { cb(uri) })
      } finally {
        activeWorkers -= 1
        drainLocalPicQueue()
      }
    }
    void runOne()
  }
}

const requestLocalPic = (filePath: string, onResolved: (uri: string) => void): (() => void) => {
  if (hasCachedLocalFilePic(filePath)) {
    onResolved(getCachedLocalFilePic(filePath) ?? '')
    return () => {}
  }
  let set = pendingListeners.get(filePath)
  if (!set) {
    set = new Set()
    pendingListeners.set(filePath, set)
    lifoQueue.push(filePath)
    drainLocalPicQueue()
  } else {
    // Bump priority to top of LIFO stack
    const idx = lifoQueue.indexOf(filePath)
    if (idx >= 0) {
      lifoQueue.splice(idx, 1)
      lifoQueue.push(filePath)
    }
  }
  set.add(onResolved)
  return () => {
    const s = pendingListeners.get(filePath)
    if (!s) return
    s.delete(onResolved)
    if (s.size === 0) {
      pendingListeners.delete(filePath)
      const idx = lifoQueue.indexOf(filePath)
      if (idx >= 0) lifoQueue.splice(idx, 1)
    }
  }
}

export default memo(({
  picUrl,
  filePath,
  name,
  size = 42,
  radius = 7,
}: {
  picUrl?: string | null
  filePath?: string | null
  name: string
  size?: number
  radius?: number
}) => {
  const [bg, fg] = useMemo(() => pickTileColors(name || 'lx'), [name])
  const [localUri, setLocalUri] = useState<string>(() => (
    !picUrl && filePath && hasCachedLocalFilePic(filePath) ? (getCachedLocalFilePic(filePath) ?? '') : ''
  ))
  const [imgError, setImgError] = useState(false)

  useEffect(() => {
    setImgError(false)
    if (Boolean(picUrl) || !filePath) {
      setLocalUri('')
      return
    }
    if (hasCachedLocalFilePic(filePath)) {
      setLocalUri(getCachedLocalFilePic(filePath) ?? '')
      return
    }
    setLocalUri('')
    return requestLocalPic(filePath, (uri) => {
      setLocalUri(uri)
    })
  }, [picUrl, filePath])

  if (picUrl && !imgError) {
    return (
      <View style={[styles.wrap, { width: size, height: size, borderRadius: radius, backgroundColor: bg }]}>
        <Image
          url={picUrl}
          resizeMode="cover"
          onError={() => { setImgError(true) }}
          style={{ width: size, height: size, borderRadius: radius }}
        />
      </View>
    )
  }

  if (localUri && !imgError) {
    return (
      <View style={[styles.wrap, { width: size, height: size, borderRadius: radius, backgroundColor: bg }]}>
        <RNImage
          source={{ uri: localUri }}
          resizeMode="cover"
          resizeMethod="resize"
          fadeDuration={140}
          onError={() => { setImgError(true) }}
          style={{ width: size, height: size, borderRadius: radius }}
        />
      </View>
    )
  }

  return (
    <View style={[styles.wrap, { width: size, height: size, borderRadius: radius, backgroundColor: bg }]}>
      <Text size={Math.round(size * 0.34)} color={fg} style={styles.mono}>
        {getMonogram(name)}
      </Text>
    </View>
  )
})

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
