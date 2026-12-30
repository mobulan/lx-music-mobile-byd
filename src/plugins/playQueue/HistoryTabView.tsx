import { memo, useCallback, useMemo, useState } from 'react'
import { FlatList, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { AppleIcon } from '@/components/common/AppleIcon'
import { toast } from '@/utils/tools'
import { useApplePalette } from '@/screens/PlayDetail/AppleMusic/AmbientBackdrop'
import { playQueueEngine } from './engine'
import { usePlayHistory } from './hooks'
import TrackThumb from './TrackThumb'
import type { PlayHistoryEntry } from './types'

const formatRelativeTime = (ts: number): string => {
  const diff = Date.now() - ts
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`
  const d = new Date(ts)
  const now = new Date()
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  if (d.toDateString() === now.toDateString()) return `${hh}:${mm}`
  const yesterday = new Date(now.getTime() - 86_400_000)
  if (d.toDateString() === yesterday.toDateString()) return `昨天 ${hh}:${mm}`
  return `${d.getMonth() + 1}-${d.getDate()}`
}

export default memo(({ compact = false }: { compact?: boolean }) => {
  const palette = useApplePalette()
  const { history } = usePlayHistory()
  const [keyword, setKeyword] = useState('')

  const rowHeight = compact ? 48 : 54
  const thumbSize = compact ? 38 : 42
  const thumbRadius = compact ? 6 : 7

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
      sourceLabel: '播放历史',
      shuffle,
    })
  }, [deduplicatedTracks])

  const handlePlayEntry = useCallback((entry: PlayHistoryEntry) => {
    const idx = deduplicatedTracks.findIndex(t => t.musicInfo.id === entry.musicInfo.id)
    void playQueueEngine.playCustomTracks(deduplicatedTracks, Math.max(0, idx), {
      sourceLabel: '播放历史',
      shuffle: false,
    })
  }, [deduplicatedTracks])

  const renderItem = useCallback(({ item }: { item: PlayHistoryEntry }) => {
    return (
      <View style={[styles.row, { height: rowHeight, paddingHorizontal: compact ? 16 : 20 }]}>
        <TouchableOpacity
          style={styles.rowMain}
          activeOpacity={0.62}
          onPress={() => { handlePlayEntry(item) }}
        >
          <TrackThumb
            picUrl={item.musicInfo.meta?.picUrl}
            name={item.musicInfo.name}
            size={thumbSize}
            radius={thumbRadius}
          />
          <View style={styles.infoBox}>
            <Text size={compact ? 13.5 : 14.5} color={palette.ink} style={styles.title} numberOfLines={1}>
              {item.musicInfo.name}
            </Text>
            <Text size={compact ? 11.5 : 12.5} color={palette.inkSub} style={styles.sub} numberOfLines={1}>
              {item.musicInfo.singer || '未知歌手'} · {formatRelativeTime(item.playedAt)}
            </Text>
          </View>
        </TouchableOpacity>

        <View style={styles.rowActions}>
          <TouchableOpacity
            style={styles.iconBtn}
            activeOpacity={0.6}
            onPress={() => {
              playQueueEngine.enqueueUpNext([{ listId: item.listId, musicInfo: item.musicInfo }], 'next')
              toast(`下一首：${item.musicInfo.name}`)
            }}
          >
            <AppleIcon name="play-next" size={15} color={palette.inkSub} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconBtn}
            activeOpacity={0.6}
            onPress={() => { playQueueEngine.removeHistoryEntry(item.id) }}
          >
            <AppleIcon name="close" size={13} color={palette.inkMuted} />
          </TouchableOpacity>
        </View>
      </View>
    )
  }, [rowHeight, compact, thumbSize, thumbRadius, palette.ink, palette.inkSub, palette.inkMuted, handlePlayEntry])

  return (
    <View style={styles.container}>
      <View style={[styles.headerRow, { paddingHorizontal: compact ? 16 : 20 }]}>
        <Text size={compact ? 14 : 15} color={palette.ink} style={styles.heading}>历史记录</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={[styles.circleBtn, { backgroundColor: palette.pillBg }]}
            activeOpacity={0.65}
            onPress={() => { handlePlayAll(false) }}
          >
            <AppleIcon name="play" size={12.5} color={palette.ink} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.circleBtn, { backgroundColor: palette.pillBg }]}
            activeOpacity={0.65}
            onPress={() => { handlePlayAll(true) }}
          >
            <AppleIcon name="shuffle" size={13.5} color={palette.ink} />
          </TouchableOpacity>
          {history.length > 0
            ? (
              <TouchableOpacity
                style={[styles.circleBtn, { backgroundColor: palette.pillBg }]}
                activeOpacity={0.65}
                onPress={() => { playQueueEngine.clearHistory() }}
              >
                <AppleIcon name="trash" size={13.5} color={palette.inkSub} />
              </TouchableOpacity>
              )
            : null}
        </View>
      </View>

      <View style={[styles.searchOuter, { paddingHorizontal: compact ? 16 : 20 }]}>
        <View style={[styles.searchBox, { backgroundColor: palette.pillBg }]}>
          <AppleIcon name="search" size={13.5} color={palette.inkMuted} />
          <TextInput
            style={[styles.searchInput, { color: palette.ink }]}
            placeholder="搜索"
            placeholderTextColor={palette.inkMuted}
            value={keyword}
            onChangeText={setKeyword}
            allowFontScaling={false}
          />
          {keyword
            ? (
              <TouchableOpacity onPress={() => { setKeyword('') }} style={styles.clearBtn}>
                <AppleIcon name="close" size={12} color={palette.inkMuted} />
              </TouchableOpacity>
              )
            : null}
        </View>
      </View>

      {filtered.length === 0
        ? (
          <View style={styles.emptyBox}>
            <Text size={13.5} color={palette.inkMuted}>暂无历史记录</Text>
          </View>
          )
        : (
          <FlatList
            data={filtered}
            keyExtractor={item => item.id}
            renderItem={renderItem}
            showsVerticalScrollIndicator={false}
            fadingEdgeLength={56}
            contentContainerStyle={styles.listContent}
            initialNumToRender={16}
            maxToRenderPerBatch={16}
            windowSize={7}
          />
          )}
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
    paddingBottom: 6,
  },
  heading: {
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  circleBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchOuter: {
    paddingBottom: 6,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 30,
    borderRadius: 10,
    paddingHorizontal: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 12.5,
    paddingVertical: 0,
    paddingHorizontal: 7,
  },
  clearBtn: {
    padding: 4,
  },
  listContent: {
    paddingBottom: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    height: '100%',
  },
  infoBox: {
    flex: 1,
    minWidth: 0,
    marginLeft: 10,
    paddingRight: 4,
  },
  title: {
    fontWeight: '600',
  },
  sub: {
    marginTop: 1.5,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBtn: {
    width: 30,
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
