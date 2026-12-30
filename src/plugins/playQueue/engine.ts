import { AppState } from 'react-native'
import BackgroundTimer from 'react-native-background-timer'
import { LIST_IDS, SPLIT_CHAR } from '@/config/constant'
import { state as dislikeState } from '@/store/dislikeList'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'
import { getListMusics } from '@/utils/listManage'
import {
  BUILTIN_SMART_PLAYLISTS,
  getListDisplayName,
  toPlainMusicInfo,
} from './smartPlaylists'
import {
  loadCustomSmartRules,
  loadPlayHistory,
  loadPlayStats,
  loadQueueSnapshot,
  MAX_HISTORY_ITEMS,
  MAX_STATS_ITEMS,
  saveCustomSmartRules,
  savePlayHistory,
  savePlayStats,
  saveQueueSnapshot,
} from './storage'
import type {
  PlayHistoryEntry,
  PlayQueueSnapshot,
  PlayStatRecord,
  QueueItem,
  SmartPlaylistRule,
} from './types'

type Listener = () => void

let uidSeq = 1
const nextUid = () => `q_${Date.now().toString(36)}_${uidSeq++}`

const isDisliked = (item: LX.Music.MusicInfo | LX.Download.ListItem): boolean => {
  const info = toPlainMusicInfo(item)
  if (!info) return true
  const name = info.name?.replaceAll(SPLIT_CHAR.DISLIKE_NAME, SPLIT_CHAR.DISLIKE_NAME_ALIAS).toLocaleLowerCase().trim() ?? ''
  const singer = info.singer?.replaceAll(SPLIT_CHAR.DISLIKE_NAME, SPLIT_CHAR.DISLIKE_NAME_ALIAS).toLocaleLowerCase().trim() ?? ''
  const dislikeInfo = dislikeState.dislikeInfo
  return dislikeInfo.musicNames.has(name) ||
    dislikeInfo.singerNames.has(singer) ||
    dislikeInfo.names.has(`${name}${SPLIT_CHAR.DISLIKE_NAME}${singer}`)
}

const fisherYatesShuffle = <T>(items: T[]): T[] => {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
  return arr
}

class PlayQueueEngine {
  private queue: QueueItem[] = []
  private currentIndex = -1
  private sourceListId: string | null = null
  private sourceLabel = ''
  private isShuffled = false

  private history: PlayHistoryEntry[] = []
  private stats: Record<string, PlayStatRecord> = {}
  private customSmartRules: SmartPlaylistRule[] = []

  private readonly queueListeners = new Set<Listener>()
  private readonly historyListeners = new Set<Listener>()
  private readonly smartListeners = new Set<Listener>()

  private persistQueueTimer: number | null = null
  private persistHistoryTimer: number | null = null

  private initialized = false
  private appStateBound = false
  private playEntryHandler: ((item: QueueItem) => Promise<void>) | null = null

  registerPlayEntryHandler(handler: (item: QueueItem) => Promise<void>) {
    this.playEntryHandler = handler
  }

  async init() {
    if (this.initialized) return
    this.initialized = true

    if (!this.appStateBound) {
      this.appStateBound = true
      AppState.addEventListener('change', (nextState) => {
        if (nextState !== 'active') {
          this.flushPendingPersist()
        }
      })
    }

    const [snapshot, history, stats, customRules] = await Promise.all([
      loadQueueSnapshot(),
      loadPlayHistory(),
      loadPlayStats(),
      loadCustomSmartRules(),
    ])

    if (snapshot && snapshot.queue.length > 0 && this.queue.length === 0) {
      this.queue = snapshot.queue
      this.currentIndex = Math.min(Math.max(-1, snapshot.currentIndex), snapshot.queue.length - 1)
      this.sourceListId = snapshot.sourceListId
      this.sourceLabel = snapshot.sourceLabel || getListDisplayName(snapshot.sourceListId)
      this.isShuffled = Boolean(snapshot.isShuffled)
    }
    this.history = history
    this.stats = stats
    this.customSmartRules = customRules

    // Auto-heal any legacy 1000-song truncated persisted queue from older app builds
    if (this.queue.length > 0) {
      try {
        if (this.sourceLabel === '全部歌曲' && this.queue.length === 1000) {
          const listIds = [LIST_IDS.DEFAULT, LIST_IDS.LOVE, ...listState.userList.map(l => l.id)]
          const combined: Array<{ listId: string, musicInfo: LX.Music.MusicInfo }> = []
          const seen = new Set<string>()
          for (const lid of listIds) {
            const tracks = await getListMusics(lid).catch(() => [])
            for (const m of tracks) {
              if (!m || seen.has(m.id)) continue
              seen.add(m.id)
              combined.push({ listId: lid, musicInfo: m })
            }
          }
          if (combined.length > this.queue.length) {
            this.appendMissingCustomEntries(combined)
          }
        } else if (
          this.sourceListId &&
          this.queue.length === 1000 &&
          this.sourceLabel === getListDisplayName(this.sourceListId)
        ) {
          const fullList = await getListMusics(this.sourceListId)
          if (fullList && fullList.length > this.queue.length) {
            this.appendMissingFromSourceList(this.sourceListId, fullList)
          }
        }
      } catch {}
    }

    this.notifyQueue(false)
    this.notifyHistory(false)
    this.notifySmart()
  }

  private appendMissingCustomEntries(
    entries: Array<{ listId: string, musicInfo: LX.Music.MusicInfo }>,
  ): boolean {
    const existingIds = new Set<string>()
    for (let i = 0; i < this.queue.length; i++) {
      existingIds.add(this.queue[i].musicInfo.id)
    }
    const label = this.sourceLabel || '全部歌曲'
    const missing: QueueItem[] = []
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]
      if (!e.musicInfo || existingIds.has(e.musicInfo.id) || isDisliked(e.musicInfo)) continue
      existingIds.add(e.musicInfo.id)
      missing.push({
        uid: nextUid(),
        listId: e.listId,
        musicInfo: e.musicInfo,
        isUpNext: false,
        originOrder: i,
        sourceLabel: label,
      })
    }
    if (missing.length === 0) return false
    const toAppend = this.isShuffled ? fisherYatesShuffle(missing) : missing
    this.queue = [...this.queue, ...toAppend]
    this.notifyQueue('immediate')
    return true
  }

  private appendMissingFromSourceList(
    listId: string,
    rawList: Array<LX.Music.MusicInfo | LX.Download.ListItem>,
  ): boolean {
    if (!rawList || rawList.length <= this.queue.length) return false
    const existingIds = new Set<string>()
    for (let i = 0; i < this.queue.length; i++) {
      existingIds.add(this.queue[i].musicInfo.id)
    }
    const label = this.sourceLabel || getListDisplayName(listId)
    const missing: QueueItem[] = []
    for (let i = 0; i < rawList.length; i++) {
      const m = rawList[i]
      if (!m || existingIds.has(m.id) || isDisliked(m)) continue
      existingIds.add(m.id)
      missing.push({
        uid: nextUid(),
        listId,
        musicInfo: m,
        isUpNext: false,
        originOrder: i,
        sourceLabel: label,
      })
    }
    if (missing.length === 0) return false
    const toAppend = this.isShuffled ? fisherYatesShuffle(missing) : missing
    this.queue = [...this.queue, ...toAppend]
    this.notifyQueue('immediate')
    return true
  }

  flushPendingPersist() {
    void this.flushPendingPersistAsync()
  }

  async flushPendingPersistAsync(): Promise<void> {
    const tasks: Array<Promise<void>> = []
    if (this.persistQueueTimer != null) {
      BackgroundTimer.clearTimeout(this.persistQueueTimer)
      this.persistQueueTimer = null
      tasks.push(saveQueueSnapshot(this.getSnapshot()))
    }
    if (this.persistHistoryTimer != null) {
      BackgroundTimer.clearTimeout(this.persistHistoryTimer)
      this.persistHistoryTimer = null
      tasks.push(savePlayHistory([...this.history]))
      tasks.push(savePlayStats({ ...this.stats }))
    }
    if (tasks.length) {
      await Promise.all(tasks)
    }
  }

  // --- Subscriptions ---
  subscribeQueue(listener: Listener): () => void {
    this.queueListeners.add(listener)
    return () => { this.queueListeners.delete(listener) }
  }

  subscribeHistory(listener: Listener): () => void {
    this.historyListeners.add(listener)
    return () => { this.historyListeners.delete(listener) }
  }

  subscribeSmart(listener: Listener): () => void {
    this.smartListeners.add(listener)
    return () => { this.smartListeners.delete(listener) }
  }

  private notifyQueue(persist: boolean | 'immediate' = true) {
    this.queueListeners.forEach(fn => { try { fn() } catch {} })
    if (persist === 'immediate') {
      if (this.persistQueueTimer != null) {
        BackgroundTimer.clearTimeout(this.persistQueueTimer)
        this.persistQueueTimer = null
      }
      void saveQueueSnapshot(this.getSnapshot())
    } else if (persist) {
      this.schedulePersistQueue()
    }
  }

  private notifyHistory(persist = true) {
    this.historyListeners.forEach(fn => { try { fn() } catch {} })
    if (persist) this.schedulePersistHistory()
  }

  private notifySmart() {
    this.smartListeners.forEach(fn => { try { fn() } catch {} })
  }

  private schedulePersistQueue() {
    if (this.persistQueueTimer != null) BackgroundTimer.clearTimeout(this.persistQueueTimer)
    this.persistQueueTimer = BackgroundTimer.setTimeout(() => {
      this.persistQueueTimer = null
      void saveQueueSnapshot(this.getSnapshot())
    }, 500)
  }

  private schedulePersistHistory() {
    if (this.persistHistoryTimer != null) BackgroundTimer.clearTimeout(this.persistHistoryTimer)
    this.persistHistoryTimer = BackgroundTimer.setTimeout(() => {
      this.persistHistoryTimer = null
      void Promise.all([
        savePlayHistory([...this.history]),
        savePlayStats({ ...this.stats }),
      ])
    }, 2500)
  }

  // --- Read state ---
  getSnapshot(): PlayQueueSnapshot {
    return {
      queue: [...this.queue],
      currentIndex: this.currentIndex,
      sourceListId: this.sourceListId,
      sourceLabel: this.sourceLabel,
      isShuffled: this.isShuffled,
    }
  }

  getCurrentItem(): QueueItem | null {
    if (this.currentIndex < 0 || this.currentIndex >= this.queue.length) return null
    return this.queue[this.currentIndex]
  }

  getHistory(): PlayHistoryEntry[] {
    return this.history
  }

  getStats(): Record<string, PlayStatRecord> {
    return this.stats
  }

  getAllSmartRules(): SmartPlaylistRule[] {
    return [...BUILTIN_SMART_PLAYLISTS, ...this.customSmartRules]
  }

  // --- Core Apple Music style pre-planned queue builder ---
  /**
   * Plan the full queue upfront when starting playback from a list at `startIndex`.
   * - Clicked track is placed at currentIndex = 0 (Now Playing)
   * - No fake "played" items before currentIndex; everything played afterwards accumulates at 0..currentIndex-1
   * - Sequential/Loop mode: remaining tracks after startIndex, followed by wrapped tracks 0..startIndex-1
   * - Random mode: Fisher-Yates pre-shuffled sequence of all remaining tracks so users can preview & edit Up Next!
   */
  planFromList(
    listId: string,
    rawList: Array<LX.Music.MusicInfo | LX.Download.ListItem>,
    startIndex: number,
    options?: {
      sourceLabel?: string
      forceShuffle?: boolean
      itemListIdResolver?: (item: LX.Music.MusicInfo | LX.Download.ListItem, idx: number) => string
    },
  ): QueueItem | null {
    if (!rawList || rawList.length === 0) return null
    const safeIdx = Math.max(0, Math.min(startIndex, rawList.length - 1))
    const chosen = rawList[safeIdx]
    if (!chosen) return null

    const playMode = settingState.setting['player.togglePlayMethod']
    const shuffle = options?.forceShuffle ?? (playMode === 'random')
    const label = options?.sourceLabel ?? getListDisplayName(listId)

    const resolveListId = (item: LX.Music.MusicInfo | LX.Download.ListItem, i: number) =>
      options?.itemListIdResolver ? options.itemListIdResolver(item, i) : listId

    const currentItem: QueueItem = {
      uid: nextUid(),
      listId: resolveListId(chosen, safeIdx),
      musicInfo: chosen,
      isUpNext: false,
      originOrder: safeIdx,
      sourceLabel: label,
    }

    const tail: QueueItem[] = []
    const headWrap: QueueItem[] = []

    for (let i = 0; i < rawList.length; i++) {
      if (i === safeIdx) continue
      const m = rawList[i]
      if (!m || isDisliked(m)) continue
      const entry: QueueItem = {
        uid: nextUid(),
        listId: resolveListId(m, i),
        musicInfo: m,
        isUpNext: false,
        originOrder: i,
        sourceLabel: label,
      }
      if (i > safeIdx) tail.push(entry)
      else headWrap.push(entry)
    }

    const upcoming = shuffle
      ? fisherYatesShuffle([...tail, ...headWrap])
      : [...tail, ...headWrap]

    this.queue = [currentItem, ...upcoming]
    this.currentIndex = 0
    this.sourceListId = listId
    this.sourceLabel = label
    this.isShuffled = shuffle
    this.notifyQueue('immediate')
    return currentItem
  }

  /**
   * Ensure the queue mirrors restored playback on startup without wiping a persisted pre-planned queue
   * if the restored song already matches or exists in the persisted queue.
   */
  syncRestoredTrack(
    listId: string,
    rawList: Array<LX.Music.MusicInfo | LX.Download.ListItem>,
    index: number,
  ) {
    const target = rawList[index]
    if (!target) return
    const cur = this.getCurrentItem()
    const isLegacyTruncated = (id: string) =>
      this.sourceListId === id &&
      this.queue.length === 1000 &&
      this.sourceLabel === getListDisplayName(id)

    if (cur && cur.musicInfo.id === target.id && this.queue.length > 0) {
      if (isLegacyTruncated(listId) && rawList.length > this.queue.length) {
        this.appendMissingFromSourceList(listId, rawList)
      }
      return
    }
    if (this.queue.length > 0) {
      const exactIdx = this.queue.findIndex(item => item.musicInfo.id === target.id && item.listId === listId)
      const fallbackIdx = exactIdx >= 0 ? exactIdx : this.queue.findIndex(item => item.musicInfo.id === target.id)
      if (fallbackIdx >= 0) {
        this.currentIndex = fallbackIdx
        if (isLegacyTruncated(listId) && rawList.length > this.queue.length) {
          this.appendMissingFromSourceList(listId, rawList)
        } else {
          this.notifyQueue(true)
        }
        return
      }
    }
    this.planFromList(listId, rawList, index)
  }

  /**
   * Re-plan upcoming non-UpNext items when user switches play mode (e.g. Sequential <-> Shuffle).
   * Preserves already-played items (0..currentIndex) and manually queued Up Next items!
   */
  onPlayModeChanged(newMode: LX.AppSetting['player.togglePlayMethod']) {
    if (this.queue.length <= 1 || this.currentIndex < 0) return

    const playedAndCurrent = this.queue.slice(0, this.currentIndex + 1)
    const remaining = this.queue.slice(this.currentIndex + 1)
    const upNextItems = remaining.filter(i => i.isUpNext)
    let regularItems = remaining.filter(i => !i.isUpNext)

    if (newMode === 'random') {
      regularItems = fisherYatesShuffle(regularItems)
      this.isShuffled = true
    } else {
      if (!this.isShuffled) return
      let curOrigin = -1
      for (let i = this.currentIndex; i >= 0; i--) {
        const ord = this.queue[i].originOrder
        if (typeof ord === 'number' && Number.isFinite(ord) && ord >= 0) {
          curOrigin = ord
          break
        }
      }
      const indexed = regularItems.map((item, idx) => ({
        item,
        ord: typeof item.originOrder === 'number' && Number.isFinite(item.originOrder) && item.originOrder >= 0
          ? item.originOrder
          : idx,
        idx,
      }))
      indexed.sort((a, b) => {
        const aAfter = a.ord > curOrigin ? 0 : 1
        const bAfter = b.ord > curOrigin ? 0 : 1
        if (aAfter !== bAfter) return aAfter - bAfter
        if (a.ord !== b.ord) return a.ord - b.ord
        return a.idx - b.idx
      })
      regularItems = indexed.map(x => x.item)
      this.isShuffled = false
    }

    this.queue = [...playedAndCurrent, ...upNextItems, ...regularItems]
    this.notifyQueue()
  }

  /**
   * Shuffle only the upcoming regular tracks (leaving played history & Up Next untouched).
   */
  reshuffleUpcoming() {
    if (this.queue.length <= 1 || this.currentIndex < 0) return
    const playedAndCurrent = this.queue.slice(0, this.currentIndex + 1)
    const remaining = this.queue.slice(this.currentIndex + 1)
    const upNextItems = remaining.filter(i => i.isUpNext)
    const regularItems = fisherYatesShuffle(remaining.filter(i => !i.isUpNext))
    this.queue = [...playedAndCurrent, ...upNextItems, ...regularItems]
    this.isShuffled = true
    this.notifyQueue()
  }

  /**
   * Insert tracks into the "Up Next" priority segment right after currentIndex.
   * position = 'next' -> plays immediately next
   * position = 'afterUpNext' -> appends to the end of the Up Next segment (before regular playlist)
   */
  enqueueUpNext(
    items: Array<{ listId: string, musicInfo: LX.Music.MusicInfo | LX.Download.ListItem }>,
    position: 'next' | 'afterUpNext' = 'afterUpNext',
  ) {
    if (!items.length) return
    const newEntries: QueueItem[] = items.map((item) => ({
      uid: nextUid(),
      listId: item.listId,
      musicInfo: item.musicInfo,
      isUpNext: true,
      originOrder: -1,
      sourceLabel: getListDisplayName(item.listId),
    }))

    if (this.queue.length === 0 || this.currentIndex < 0) {
      this.queue = newEntries
      this.currentIndex = -1
      this.notifyQueue()
      return
    }

    // Deduplicate only within the upcoming Up Next section
    const newIds = new Set(newEntries.map(e => e.musicInfo.id))
    const before = this.queue.slice(0, this.currentIndex + 1)
    const after = this.queue.slice(this.currentIndex + 1).filter(
      item => !(item.isUpNext && newIds.has(item.musicInfo.id)),
    )

    let relInsert = 0
    if (position === 'afterUpNext') {
      while (relInsert < after.length && after[relInsert].isUpNext) {
        relInsert++
      }
    }

    after.splice(relInsert, 0, ...newEntries)
    this.queue = [...before, ...after]
    this.notifyQueue()
  }

  /**
   * Peek the next track without mutating currentIndex (for preloading URL).
   */
  peekNext(togglePlayMethod: LX.AppSetting['player.togglePlayMethod']): QueueItem | null {
    if (this.queue.length === 0) return null
    if (togglePlayMethod === 'none') return null
    if (this.currentIndex < 0) return this.queue[0]
    if (togglePlayMethod === 'singleLoop') return this.queue[this.currentIndex]
    if (this.currentIndex + 1 < this.queue.length) {
      const cur = this.queue[this.currentIndex]
      const nxt = this.queue[this.currentIndex + 1]
      if (
        togglePlayMethod === 'list' &&
        !nxt.isUpNext &&
        !cur.isUpNext &&
        cur.originOrder >= 0 &&
        nxt.originOrder >= 0 &&
        nxt.originOrder < cur.originOrder
      ) {
        return null
      }
      return nxt
    }
    if (togglePlayMethod === 'listLoop' || togglePlayMethod === 'random') {
      return this.queue[0]
    }
    return null
  }

  /**
   * Advance to the next track in the pre-planned queue.
   */
  advanceNext(togglePlayMethod: LX.AppSetting['player.togglePlayMethod'], isAutoToggle: boolean): QueueItem | null {
    if (this.queue.length === 0) return null

    if (isAutoToggle && togglePlayMethod === 'none') {
      return null
    }

    const persistMode: boolean | 'immediate' = AppState.currentState !== 'active' ? 'immediate' : true

    if (this.currentIndex < 0) {
      this.currentIndex = 0
      if (this.queue[0].isUpNext) {
        const nextQueue = [...this.queue]
        nextQueue[0] = { ...nextQueue[0], isUpNext: false }
        this.queue = nextQueue
      }
      this.notifyQueue(persistMode)
      return this.queue[0]
    }

    if (isAutoToggle && togglePlayMethod === 'singleLoop') {
      return this.queue[this.currentIndex]
    }

    if (this.currentIndex + 1 < this.queue.length) {
      const cur = this.queue[this.currentIndex]
      const nxt = this.queue[this.currentIndex + 1]
      if (
        isAutoToggle &&
        togglePlayMethod === 'list' &&
        !nxt.isUpNext &&
        !cur.isUpNext &&
        cur.originOrder >= 0 &&
        nxt.originOrder >= 0 &&
        nxt.originOrder < cur.originOrder
      ) {
        return null
      }
      this.currentIndex += 1
      // Mark consumed Up Next item as played (immutably)
      if (this.queue[this.currentIndex].isUpNext) {
        const nextQueue = [...this.queue]
        nextQueue[this.currentIndex] = { ...nextQueue[this.currentIndex], isUpNext: false }
        this.queue = nextQueue
      }
      this.notifyQueue(persistMode)
      return this.queue[this.currentIndex]
    }

    // Reached end of planned queue
    if (isAutoToggle && togglePlayMethod === 'list') {
      return null
    }

    // Cycle around: re-plan a fresh shuffled round in random mode, or wrap to index 0
    if (togglePlayMethod === 'random' && this.queue.length > 1) {
      const lastId = this.queue[this.currentIndex]?.musicInfo.id
      let fresh = fisherYatesShuffle(this.queue.map(i => ({ ...i, uid: nextUid(), isUpNext: false })))
      if (fresh.length > 1 && fresh[0].musicInfo.id === lastId) {
        const swap = fresh[1]
        fresh[1] = fresh[0]
        fresh[0] = swap
      }
      this.queue = fresh
      this.currentIndex = 0
      this.isShuffled = true
      this.notifyQueue(persistMode)
      return this.queue[0]
    }

    this.currentIndex = 0
    this.notifyQueue(persistMode)
    return this.queue[0]
  }

  /**
   * Go back to the previous track in played history inside the current queue.
   */
  stepPrev(togglePlayMethod: LX.AppSetting['player.togglePlayMethod'], isAutoToggle: boolean): QueueItem | null {
    if (this.queue.length === 0) return null
    if (this.currentIndex > 0) {
      this.currentIndex -= 1
      this.notifyQueue()
      return this.queue[this.currentIndex]
    }
    if (isAutoToggle && (togglePlayMethod === 'list' || togglePlayMethod === 'none')) {
      return null
    }
    this.currentIndex = this.queue.length - 1
    this.notifyQueue()
    return this.queue[this.currentIndex]
  }

  /**
   * Jump directly to any index in the queue (either replay from Played or skip ahead in Up Next).
   */
  async jumpToIndex(index: number) {
    if (index < 0 || index >= this.queue.length) return
    this.currentIndex = index
    if (this.queue[index].isUpNext) {
      const nextQueue = [...this.queue]
      nextQueue[index] = { ...nextQueue[index], isUpNext: false }
      this.queue = nextQueue
    }
    this.notifyQueue()
    if (this.playEntryHandler) {
      await this.playEntryHandler(this.queue[index])
    }
  }

  /**
   * Play a custom collection (e.g. Global History, All Songs, Smart Playlist).
   */
  async playCustomTracks(
    tracks: Array<{ listId: string, musicInfo: LX.Music.MusicInfo }>,
    startIndex: number,
    options: { sourceLabel: string, shuffle?: boolean },
  ) {
    if (!tracks.length) return
    const safeStart = options.shuffle
      ? (startIndex >= 0 && startIndex < tracks.length ? startIndex : Math.floor(Math.random() * tracks.length))
      : Math.max(0, Math.min(startIndex, tracks.length - 1))

    const first = this.planFromList(
      tracks[safeStart].listId,
      tracks.map(t => t.musicInfo),
      safeStart,
      {
        sourceLabel: options.sourceLabel,
        forceShuffle: options.shuffle,
        itemListIdResolver: (_, i) => tracks[i].listId,
      },
    )
    if (first && this.playEntryHandler) {
      await this.playEntryHandler(first)
    }
  }

  // --- Queue Editing ---
  moveItem(fromIndex: number, toIndex: number) {
    if (
      fromIndex < 0 || fromIndex >= this.queue.length ||
      toIndex < 0 || toIndex >= this.queue.length ||
      fromIndex === toIndex ||
      fromIndex === this.currentIndex
    ) return

    const next = [...this.queue]
    const targetFlag = next[toIndex].isUpNext
    const [moved] = next.splice(fromIndex, 1)
    const adjusted = fromIndex > this.currentIndex && toIndex > this.currentIndex
      ? { ...moved, isUpNext: targetFlag }
      : moved
    next.splice(toIndex, 0, adjusted)

    // Keep currentIndex tracking the exact same playing track
    if (fromIndex < this.currentIndex && toIndex >= this.currentIndex) {
      this.currentIndex -= 1
    } else if (fromIndex > this.currentIndex && toIndex <= this.currentIndex) {
      this.currentIndex += 1
    }
    this.queue = next
    this.notifyQueue()
  }

  /**
   * Purge a track by music ID (e.g., when disliked or deleted from active list).
   * Returns true if the removed track included the currently playing entry.
   */
  purgeMusicById(musicId: string, onlyListId?: string): boolean {
    if (!musicId || this.queue.length === 0) return false
    let removedCurrent = false
    const next: QueueItem[] = []
    let newCurrent = this.currentIndex
    for (let i = 0; i < this.queue.length; i++) {
      const item = this.queue[i]
      const matches = item.musicInfo.id === musicId && (!onlyListId || item.listId === onlyListId)
      if (matches) {
        if (i === this.currentIndex) removedCurrent = true
        if (i < this.currentIndex) newCurrent -= 1
      } else {
        next.push(item)
      }
    }
    if (next.length === this.queue.length) return false
    this.queue = next
    if (next.length === 0) {
      this.currentIndex = -1
    } else if (removedCurrent) {
      // Position currentIndex just before the next item so advanceNext moves to it cleanly
      this.currentIndex = Math.min(newCurrent - 1, next.length - 1)
    } else {
      this.currentIndex = Math.max(-1, Math.min(newCurrent, next.length - 1))
    }
    this.notifyQueue()
    return removedCurrent
  }

  pinItemNext(index: number) {
    if (index <= this.currentIndex + 1 || index >= this.queue.length) return
    const next = [...this.queue]
    const [item] = next.splice(index, 1)
    next.splice(this.currentIndex + 1, 0, { ...item, isUpNext: true })
    this.queue = next
    this.notifyQueue()
  }

  removeItem(index: number) {
    if (index < 0 || index >= this.queue.length) return
    if (index === this.currentIndex) return // keep currently playing track safe
    const next = [...this.queue]
    next.splice(index, 1)
    if (index < this.currentIndex) {
      this.currentIndex -= 1
    }
    this.queue = next
    this.notifyQueue()
  }

  clearUpNextOnly() {
    if (this.currentIndex < 0) return
    const before = this.queue.slice(0, this.currentIndex + 1)
    const after = this.queue.slice(this.currentIndex + 1).filter(i => !i.isUpNext)
    this.queue = [...before, ...after]
    this.notifyQueue()
  }

  clearUpcomingAll() {
    if (this.currentIndex < 0) {
      this.queue = []
    } else {
      this.queue = this.queue.slice(0, this.currentIndex + 1)
    }
    this.notifyQueue()
  }

  clearPlayedInQueue() {
    if (this.currentIndex <= 0) return
    this.queue = this.queue.slice(this.currentIndex)
    this.currentIndex = 0
    this.notifyQueue()
  }

  // --- Global Play History & Play Stats ---
  recordPlayed(musicItem: LX.Music.MusicInfo | LX.Download.ListItem, listId: string | null) {
    const info = toPlainMusicInfo(musicItem)
    if (!info?.id) return
    const now = Date.now()
    const resolvedListId = listId ?? LIST_IDS.DEFAULT

    // Avoid duplicate burst if the exact same track is logged within 3 seconds
    const latest = this.history[0]
    if (latest && latest.musicInfo.id === info.id && now - latest.playedAt < 3000) {
      return
    }

    const entry: PlayHistoryEntry = {
      id: `h_${now.toString(36)}_${uidSeq++}`,
      musicInfo: info,
      listId: resolvedListId,
      playedAt: now,
    }
    this.history = [entry, ...this.history].slice(0, MAX_HISTORY_ITEMS)

    const prevStat = this.stats[info.id]
    this.stats[info.id] = {
      musicId: info.id,
      musicInfo: info,
      listId: resolvedListId,
      playCount: (prevStat?.playCount ?? 0) + 1,
      lastPlayedAt: now,
      firstPlayedAt: prevStat?.firstPlayedAt ?? now,
    }
    const statKeys = Object.keys(this.stats)
    if (statKeys.length > MAX_STATS_ITEMS) {
      const statEntries = Object.entries(this.stats)
      statEntries.sort((a, b) => b[1].lastPlayedAt - a[1].lastPlayedAt)
      const trimmed: Record<string, PlayStatRecord> = {}
      for (const [k, v] of statEntries.slice(0, MAX_STATS_ITEMS)) {
        trimmed[k] = v
      }
      this.stats = trimmed
    } else {
      this.stats = { ...this.stats }
    }
    this.notifyHistory()
  }

  removeHistoryEntry(entryId: string) {
    this.history = this.history.filter(h => h.id !== entryId)
    this.notifyHistory()
  }

  clearHistory() {
    this.history = []
    this.notifyHistory()
  }

  // --- Custom Smart Playlists CRUD ---
  addCustomSmartRule(input: Omit<SmartPlaylistRule, 'id' | 'createdAt' | 'builtin'>): SmartPlaylistRule {
    const rule: SmartPlaylistRule = {
      ...input,
      id: `smart_custom_${Date.now().toString(36)}_${uidSeq++}`,
      builtin: false,
      createdAt: Date.now(),
    }
    this.customSmartRules = [...this.customSmartRules, rule]
    void saveCustomSmartRules(this.customSmartRules)
    this.notifySmart()
    return rule
  }

  deleteCustomSmartRule(ruleId: string) {
    this.customSmartRules = this.customSmartRules.filter(r => r.id !== ruleId)
    void saveCustomSmartRules(this.customSmartRules)
    this.notifySmart()
  }
}

export const playQueueEngine = new PlayQueueEngine()
