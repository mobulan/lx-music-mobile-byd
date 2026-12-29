import { useCallback, useEffect, useRef, useState } from 'react'
import { playQueueEngine } from './engine'
import { collectAllLibraryTracks } from './smartPlaylists'
import type {
  LibraryTrackEntry,
  PlayHistoryEntry,
  PlayQueueSnapshot,
  PlayStatRecord,
  SmartPlaylistRule,
} from './types'

export const usePlayQueue = (): PlayQueueSnapshot => {
  const [snapshot, setSnapshot] = useState<PlayQueueSnapshot>(() => playQueueEngine.getSnapshot())

  useEffect(() => {
    setSnapshot(playQueueEngine.getSnapshot())
    return playQueueEngine.subscribeQueue(() => {
      setSnapshot(playQueueEngine.getSnapshot())
    })
  }, [])

  return snapshot
}

export const usePlayHistory = (): { history: PlayHistoryEntry[], stats: Record<string, PlayStatRecord> } => {
  const [state, setState] = useState(() => ({
    history: playQueueEngine.getHistory(),
    stats: playQueueEngine.getStats(),
  }))

  useEffect(() => {
    const sync = () => {
      setState({
        history: playQueueEngine.getHistory(),
        stats: playQueueEngine.getStats(),
      })
    }
    sync()
    return playQueueEngine.subscribeHistory(sync)
  }, [])

  return state
}

export const useSmartPlaylistRules = (): SmartPlaylistRule[] => {
  const [rules, setRules] = useState<SmartPlaylistRule[]>(() => playQueueEngine.getAllSmartRules())

  useEffect(() => {
    const sync = () => { setRules(playQueueEngine.getAllSmartRules()) }
    sync()
    return playQueueEngine.subscribeSmart(sync)
  }, [])

  return rules
}

export const useAllLibraryTracks = (active: boolean) => {
  const [tracks, setTracks] = useState<LibraryTrackEntry[]>([])
  const [loading, setLoading] = useState(false)
  const { stats } = usePlayHistory()

  const reqSeqRef = useRef(0)

  const refresh = useCallback(async() => {
    const seq = ++reqSeqRef.current
    setLoading(true)
    try {
      const list = await collectAllLibraryTracks(playQueueEngine.getStats())
      if (reqSeqRef.current !== seq) return
      setTracks(list)
    } finally {
      if (reqSeqRef.current === seq) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    void refresh()
  }, [active, refresh, stats])

  useEffect(() => {
    if (!active) return
    const onListChanged = () => { void refresh() }
    global.app_event.on('myListMusicUpdate', onListChanged)
    return () => {
      global.app_event.off('myListMusicUpdate', onListChanged)
    }
  }, [active, refresh])

  return { tracks, loading, refresh }
}
