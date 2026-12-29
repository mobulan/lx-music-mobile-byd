export interface QueueItem {
  uid: string
  listId: string
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  /**
   * True when explicitly inserted by "Play Next" / "Play Later"
   */
  isUpNext: boolean
  /**
   * Original order index inside the source list for un-shuffling back to sequential order
   */
  originOrder: number
  /**
   * Display label of the list/smart playlist this item came from
   */
  sourceLabel?: string
}

export interface PlayQueueSnapshot {
  queue: QueueItem[]
  currentIndex: number
  sourceListId: string | null
  sourceLabel: string
  isShuffled: boolean
}

export interface PlayHistoryEntry {
  id: string
  musicInfo: LX.Music.MusicInfo
  listId: string
  playedAt: number
}

export interface PlayStatRecord {
  musicId: string
  musicInfo: LX.Music.MusicInfo
  listId: string
  playCount: number
  lastPlayedAt: number
  firstPlayedAt: number
}

export type SmartPlaylistScope = 'all' | 'love' | 'history'
export type SmartPlaylistSort = 'mostPlayed' | 'recentPlayed' | 'leastRecent' | 'shuffle' | 'default'

export interface SmartPlaylistRule {
  id: string
  name: string
  builtin?: boolean
  description?: string
  scope: SmartPlaylistScope
  keyword?: string
  artistKeyword?: string
  sourceFilter?: string // '' | 'local' | 'kw' | 'kg' | 'tx' | 'wy' | 'mg'
  minPlayCount?: number
  neverPlayedOnly?: boolean
  sortBy: SmartPlaylistSort
  limit: number // 0 means unlimited
  createdAt: number
}

export interface LibraryTrackEntry {
  musicInfo: LX.Music.MusicInfo
  listId: string
  listName: string
  playCount: number
  lastPlayedAt: number
}

export type QueuePanelTab = 'queue' | 'history' | 'all' | 'smart'
