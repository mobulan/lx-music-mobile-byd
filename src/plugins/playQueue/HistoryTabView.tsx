import { memo, useCallback, useMemo, useState } from 'react'
import { FlatList, TextInput, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'
import { playQueueEngine } from './engine'
import { usePlayHistory } from './hooks'
import type { PlayHistoryEntry } from './types'

const formatRelativeTime = (ts: number): string => {
  const diff = Date.now() - ts
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`
  const d = new Date(ts)
  const now = new Date()
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  if (d.toDateString() === now.toDateString()) return `今天 ${hh}:${mm}`
  const yesterday = new Date(now.getTime() - 86_400_000)
  if (d.toDateString() === yesterday.toDateString()) return `昨天 ${hh}:${mm}`
  return `${d.getMonth() + 1}-${d.getDate()} ${hh}:${mm}`
}

export default memo(({ compact = false }: { compact?: boolean }) => {
  const theme = useTheme()
  const { history, stats } = usePlayHistory()
  const [keyword, setKeyword] = useState('')

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    if (!q) return history
    return history.filter(h =>
      `${h.musicInfo.name ?? ''} ${h.musicInfo.singer ?? ''}`.toLowerCase().includes(q),
    )
  }, [history, keyword])

  const deduplicatedTracks = useMemo(() => {
    const seen = new Set<string>()
    const list: Array<{ listId: string, musicInfo: LX.Music.MusicInfo }> = []
    for (const item of filtered) {
      if (seen.has(item.musicInfo.id)) continue
      seen.add(item.musicInfo.id)
      list.push({ listId: item.listId, musicInfo: item.musicInfo })
    }
    return list
  }, [filtered])

  const handlePlayAll = useCallback((shuffle: boolean) => {
    if (!deduplicatedTracks.length) return
    void playQueueEngine.playCustomTracks(deduplicatedTracks, shuffle ? -1 : 0, {
      sourceLabel: '全局播放历史',
      shuffle,
    })
    toast(shuffle ? '已随机播放历史记录' : '已按顺序播放历史记录')
  }, [deduplicatedTracks])

  const handlePlayEntry = useCallback((entry: PlayHistoryEntry) => {
    const idx = deduplicatedTracks.findIndex(t => t.musicInfo.id === entry.musicInfo.id)
    void playQueueEngine.playCustomTracks(deduplicatedTracks, Math.max(0, idx), {
      sourceLabel: '全局播放历史',
      shuffle: false,
    })
  }, [deduplicatedTracks])

  const renderItem = useCallback(({ item }: { item: PlayHistoryEntry }) => {
    const count = stats[item.musicInfo.id]?.playCount ?? 1
    return (
      <View style={{ ...styles.row, borderBottomColor: theme['c-border-background'] }}>
        <TouchableOpacity
          style={styles.rowMain}
          activeOpacity={0.6}
          onPress={() => { handlePlayEntry(item) }}
        >
          <View style={styles.infoBox}>
            <Text size={compact ? 13 : 14} numberOfLines={1}>{item.musicInfo.name}</Text>
            <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
              {item.musicInfo.singer || '未知歌手'} · {formatRelativeTime(item.playedAt)} · 播{count}次
            </Text>
          </View>
        </TouchableOpacity>

        <View style={styles.rowActions}>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => {
              playQueueEngine.enqueueUpNext([{ listId: item.listId, musicInfo: item.musicInfo }], 'next')
              toast(`已添加下一首：${item.musicInfo.name}`)
            }}
            activeOpacity={0.6}
          >
            <Icon name="add-music" size={14} color={theme['c-primary']} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => { playQueueEngine.removeHistoryEntry(item.id) }}
            activeOpacity={0.6}
          >
            <Icon name="close" size={12} color={theme['c-font-label']} />
          </TouchableOpacity>
        </View>
      </View>
    )
  }, [theme, compact, stats, handlePlayEntry])

  return (
    <View style={styles.container}>
      <View style={{ ...styles.toolbar, borderBottomColor: theme['c-border-background'] }}>
        <TouchableOpacity
          style={{ ...styles.chip, backgroundColor: theme['c-button-background'] }}
          onPress={() => { handlePlayAll(false) }}
          activeOpacity={0.65}
        >
          <Icon name="play" size={12} color={theme['c-button-font']} />
          <Text size={12} color={theme['c-button-font']} style={styles.chipText}>播全部</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={{ ...styles.chip, backgroundColor: theme['c-button-background'] }}
          onPress={() => { handlePlayAll(true) }}
          activeOpacity={0.65}
        >
          <Icon name="list-random" size={12} color={theme['c-button-font']} />
          <Text size={12} color={theme['c-button-font']} style={styles.chipText}>随机</Text>
        </TouchableOpacity>
        <View style={styles.spacer} />
        {history.length > 0
          ? (
            <TouchableOpacity
              style={styles.clearBtn}
              onPress={() => {
                playQueueEngine.clearHistory()
                toast('已清空全局播放历史')
              }}
              activeOpacity={0.6}
            >
              <Text size={11} color={theme['c-font-label']}>清空({history.length})</Text>
            </TouchableOpacity>
            )
          : null}
      </View>

      <View style={{ ...styles.searchWrap, borderBottomColor: theme['c-border-background'] }}>
        <Icon name="search-2" size={13} color={theme['c-font-label']} />
        <TextInput
          style={{ ...styles.searchInput, color: theme['c-font'] }}
          placeholder="搜索播放历史（歌名 / 歌手）"
          placeholderTextColor={theme['c-font-label']}
          value={keyword}
          onChangeText={setKeyword}
        />
        {keyword
          ? (
            <TouchableOpacity onPress={() => { setKeyword('') }} style={styles.clearSearchBtn}>
              <Icon name="close" size={12} color={theme['c-font-label']} />
            </TouchableOpacity>
            )
          : null}
      </View>

      {filtered.length === 0
        ? (
          <View style={styles.emptyBox}>
            <Text size={13} color={theme['c-font-label']}>
              {history.length === 0 ? '暂无全局播放历史' : '没有匹配的历史曲目'}
            </Text>
          </View>
          )
        : (
          <FlatList
            data={filtered}
            keyExtractor={item => item.id}
            renderItem={renderItem}
            initialNumToRender={20}
            maxToRenderPerBatch={20}
            windowSize={7}
            removeClippedSubviews
          />
          )}
    </View>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderBottomWidth: 0.5,
    gap: 8,
  },
  spacer: {
    flex: 1,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  chipText: {
    marginLeft: 5,
  },
  clearBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderBottomWidth: 0.5,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  clearSearchBtn: {
    padding: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 0.5,
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
  },
  infoBox: {
    flex: 1,
    minWidth: 0,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionBtn: {
    minWidth: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
})
