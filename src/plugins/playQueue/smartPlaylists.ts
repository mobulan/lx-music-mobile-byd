import { LIST_IDS } from '@/config/constant'
import { getListMusics, userLists } from '@/utils/listManage'
import type {
  LibraryTrackEntry,
  PlayStatRecord,
  SmartPlaylistRule,
} from './types'

export const BUILTIN_SMART_PLAYLISTS: SmartPlaylistRule[] = [
  {
    id: 'smart_most_played',
    name: '最常播放',
    builtin: true,
    description: '按累计播放次数排序的热门常听曲目',
    scope: 'all',
    minPlayCount: 1,
    sortBy: 'mostPlayed',
    limit: 50,
    createdAt: 1,
  },
  {
    id: 'smart_recent_played',
    name: '最近常听',
    builtin: true,
    description: '最近播放过的歌曲去重列表',
    scope: 'history',
    sortBy: 'recentPlayed',
    limit: 50,
    createdAt: 2,
  },
  {
    id: 'smart_love_picks',
    name: '红心精选',
    builtin: true,
    description: '“我喜欢”列表中的全部收藏歌曲',
    scope: 'love',
    sortBy: 'default',
    limit: 0,
    createdAt: 3,
  },
  {
    id: 'smart_forgotten_gems',
    name: '久未重听',
    builtin: true,
    description: '曲库里尚未听过或最久没听的宝藏歌曲',
    scope: 'all',
    sortBy: 'leastRecent',
    limit: 50,
    createdAt: 4,
  },
  {
    id: 'smart_never_played',
    name: '未听新歌',
    builtin: true,
    description: '收藏与自建歌单中从未播放过的曲目',
    scope: 'all',
    neverPlayedOnly: true,
    sortBy: 'shuffle',
    limit: 50,
    createdAt: 5,
  },
]

export const toPlainMusicInfo = (item: LX.Music.MusicInfo | LX.Download.ListItem): LX.Music.MusicInfo => {
  return 'progress' in item ? item.metadata.musicInfo : item
}

export const getListDisplayName = (listId: string | null | undefined): string => {
  if (!listId) return '播放队列'
  if (listId === LIST_IDS.LOVE) return '我喜欢'
  if (listId === LIST_IDS.DEFAULT) return '试听列表'
  if (listId === LIST_IDS.TEMP) return '临时列表'
  if (listId === LIST_IDS.DOWNLOAD) return '下载列表'
  const found = userLists.find(l => l.id === listId)
  return found?.name ?? '播放列表'
}

/**
 * Aggregate deduplicated tracks across Love, Default, and all User Lists.
 */
export const collectAllLibraryTracks = async(
  stats: Record<string, PlayStatRecord>,
): Promise<LibraryTrackEntry[]> => {
  const targetLists: Array<{ id: string, name: string }> = [
    { id: LIST_IDS.LOVE, name: '我喜欢' },
    { id: LIST_IDS.DEFAULT, name: '试听列表' },
    ...userLists.map(l => ({ id: l.id, name: l.name })),
  ]

  const seen = new Set<string>()
  const result: LibraryTrackEntry[] = []

  const fetched = await Promise.all(
    targetLists.map(async info => ({
      ...info,
      musics: await getListMusics(info.id).catch(() => []),
    })),
  )

  for (const entry of fetched) {
    for (const m of entry.musics) {
      if (!m?.id || seen.has(m.id)) continue
      seen.add(m.id)
      const stat = stats[m.id]
      result.push({
        musicInfo: m,
        listId: entry.id,
        listName: entry.name,
        playCount: stat?.playCount ?? 0,
        lastPlayedAt: stat?.lastPlayedAt ?? 0,
      })
    }
  }

  return result
}

const shuffleCopy = <T>(arr: T[]): T[] => {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = copy[i]
    copy[i] = copy[j]
    copy[j] = tmp
  }
  return copy
}

export const evaluateSmartPlaylist = async(
  rule: SmartPlaylistRule,
  stats: Record<string, PlayStatRecord>,
): Promise<LibraryTrackEntry[]> => {
  let pool: LibraryTrackEntry[] = []

  if (rule.scope === 'love') {
    const loveList = await getListMusics(LIST_IDS.LOVE).catch(() => [])
    pool = loveList.map(m => {
      const stat = stats[m.id]
      return {
        musicInfo: m,
        listId: LIST_IDS.LOVE,
        listName: '我喜欢',
        playCount: stat?.playCount ?? 0,
        lastPlayedAt: stat?.lastPlayedAt ?? 0,
      }
    })
  } else if (rule.scope === 'history') {
    pool = Object.values(stats)
      .filter(s => s?.musicInfo?.id)
      .map(s => ({
        musicInfo: s.musicInfo,
        listId: s.listId || LIST_IDS.DEFAULT,
        listName: getListDisplayName(s.listId),
        playCount: s.playCount,
        lastPlayedAt: s.lastPlayedAt,
      }))
  } else {
    pool = await collectAllLibraryTracks(stats)
  }

  const kw = rule.keyword?.trim().toLowerCase() ?? ''
  const artistKw = rule.artistKeyword?.trim().toLowerCase() ?? ''
  const srcFilter = rule.sourceFilter?.trim().toLowerCase() ?? ''

  let filtered = pool.filter(item => {
    const m = item.musicInfo
    if (kw) {
      const hay = `${m.name ?? ''} ${m.singer ?? ''} ${m.meta?.albumName ?? ''}`.toLowerCase()
      if (!hay.includes(kw)) return false
    }
    if (artistKw) {
      if (!(m.singer ?? '').toLowerCase().includes(artistKw)) return false
    }
    if (srcFilter) {
      if ((m.source ?? '').toLowerCase() !== srcFilter) return false
    }
    if (rule.neverPlayedOnly && item.playCount > 0) return false
    if (rule.minPlayCount && item.playCount < rule.minPlayCount) return false
    return true
  })

  switch (rule.sortBy) {
    case 'mostPlayed':
      filtered.sort((a, b) => (b.playCount - a.playCount) || (b.lastPlayedAt - a.lastPlayedAt))
      break
    case 'recentPlayed':
      filtered.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
      break
    case 'leastRecent':
      filtered.sort((a, b) => (a.lastPlayedAt - b.lastPlayedAt) || (a.playCount - b.playCount))
      break
    case 'shuffle':
      filtered = shuffleCopy(filtered)
      break
    case 'default':
    default:
      break
  }

  if (rule.limit > 0 && filtered.length > rule.limit) {
    filtered = filtered.slice(0, rule.limit)
  }

  return filtered
}
