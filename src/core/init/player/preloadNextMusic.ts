import { getLyricInfo, getMusicUrl, getPicPath } from '@/core/music'
import { type NeighborPreloadLoaders, type NeighborPreloadTarget, scheduleNeighborPreload } from '@/core/music/preloadCache'
import { getNextPlayMusicInfo, resetRandomNextMusicInfo } from '@/core/player/player'
import { playQueueEngine } from '@/plugins/playQueue'
import { checkUrl } from '@/utils/request'
import playerState from '@/store/player/state'
import { isCached } from '@/plugins/player/utils'


const preloadMusicInfo = {
  isLoading: false,
  preProgress: 0,
  info: null as LX.Player.PlayMusicInfo | null,
}
const resetPreloadInfo = () => {
  preloadMusicInfo.preProgress = 0
  preloadMusicInfo.info = null
  preloadMusicInfo.isLoading = false
}

const collectQueueNeighbors = (): NeighborPreloadTarget[] => {
  const { queue, currentIndex } = playQueueEngine.getSnapshot()
  const len = queue.length
  if (len <= 1 || currentIndex < 0 || currentIndex >= len) return []

  const offsets = [1, -1, 2, -2]
  const out: NeighborPreloadTarget[] = []
  const seenIdx = new Set<number>([currentIndex])

  for (const off of offsets) {
    const idx = ((currentIndex + off) % len + len) % len
    if (seenIdx.has(idx)) continue
    seenIdx.add(idx)
    const item = queue[idx]
    if (item?.musicInfo) {
      out.push({ musicInfo: item.musicInfo, listId: item.listId })
    }
  }
  return out
}

const neighborLoaders: NeighborPreloadLoaders = {
  loadPic: async(musicInfo, listId) => getPicPath({ musicInfo, listId }),
  loadLyric: async(musicInfo) => getLyricInfo({ musicInfo }),
}

const triggerNeighborPreload = (delayMs = 360) => {
  const targets = collectQueueNeighbors()
  if (targets.length > 0) {
    scheduleNeighborPreload(targets, neighborLoaders, delayMs)
  }
}

const preloadNextMusicUrl = async(curTime: number) => {
  if (preloadMusicInfo.isLoading || curTime - preloadMusicInfo.preProgress < 3) return
  preloadMusicInfo.isLoading = true
  console.log('preload next music url')
  const info = await getNextPlayMusicInfo()
  if (info) {
    preloadMusicInfo.info = info
    const url = await getMusicUrl({ musicInfo: info.musicInfo }).catch(() => '')
    if (url) {
      console.log('preload url', url)
      const [cached, available] = await Promise.all([isCached(url), checkUrl(url).then(() => true).catch(() => false)])
      if (!cached && !available) {
        const refreshed = await getMusicUrl({ musicInfo: info.musicInfo, isRefresh: true }).catch(() => '')
        console.log('preload url refresh', refreshed)
      }
    }
  }
  preloadMusicInfo.isLoading = false
}

export default () => {
  const setProgress = (time: number) => {
    if (!playerState.musicInfo.id) return
    preloadMusicInfo.preProgress = time
  }

  const handleSetPlayInfo = () => {
    resetPreloadInfo()
    triggerNeighborPreload(360)
  }

  const handleConfigUpdated: typeof global.state_event.configUpdated = (keys) => {
    if (!keys.includes('player.togglePlayMethod')) return
    if (preloadMusicInfo.info && !preloadMusicInfo.info.isTempPlay) {
      resetRandomNextMusicInfo()
      preloadMusicInfo.info = null
      preloadMusicInfo.preProgress = playerState.progress.nowPlayTime
    }
    triggerNeighborPreload(450)
  }

  const handlePlayProgressChanged: typeof global.state_event.playProgressChanged = (progress) => {
    const duration = progress.maxPlayTime
    if (duration > 10 && duration - progress.nowPlayTime < 10 && !preloadMusicInfo.info) {
      void preloadNextMusicUrl(progress.nowPlayTime)
    }
  }

  global.app_event.on('setProgress', setProgress)
  global.app_event.on('musicToggled', handleSetPlayInfo)
  global.state_event.on('configUpdated', handleConfigUpdated)
  global.state_event.on('playProgressChanged', handlePlayProgressChanged)
  playQueueEngine.subscribeQueue(() => {
    triggerNeighborPreload(500)
  })
  setTimeout(() => {
    triggerNeighborPreload(300)
  }, 1200)
}
