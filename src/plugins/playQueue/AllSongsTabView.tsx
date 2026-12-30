import { memo, useCallback, useMemo, useState } from 'react'
import { FlatList, TextInput, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'
import { playQueueEngine } from './engine'
import { useAllLibraryTracks } from './hooks'
import type { LibraryTrackEntry } from './types'

export default memo(({ active, compact = false }: { active: boolean, compact?: boolean }) => {
  const theme = useTheme()
  const { tracks, loading } = useAllLibraryTracks(active)
  const [keyword, setKeyword] = useState('')

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    if (!q) return tracks
    return tracks.filter(t =>
      `${t.musicInfo.name ?? ''} ${t.musicInfo.singer ?? ''} ${t.listName}`.toLowerCase().includes(q),
    )
  }, [tracks, keyword])

  const handlePlayAll = useCallback((shuffle: boolean) => {
    if (!filtered.length) return
    void playQueueEngine.playCustomTracks(
      filtered.map(f => ({ listId: f.listId, musicInfo: f.musicInfo })),
      shuffle ? -1 : 0,
      { sourceLabel: keyword.trim() ? `全部歌曲·${keyword.trim()}` : '全部歌曲', shuffle },
    )
    toast(shuffle ? `已随机规划 ${filtered.length} 首歌曲` : `已顺序规划 ${filtered.length} 首歌曲`)
  }, [filtered, keyword])

  const handlePlayAt = useCallback((index: number) => {
    if (!filtered.length) return
    void playQueueEngine.playCustomTracks(
      filtered.map(f => ({ listId: f.listId, musicInfo: f.musicInfo })),
      index,
      { sourceLabel: '全部歌曲', shuffle: false },
    )
  }, [filtered])

  const renderItem = useCallback(({ item, index }: { item: LibraryTrackEntry, index: number }) => {
    return (
      <View style={{ ...styles.row, borderBottomColor: theme['c-border-background'] }}>
        <TouchableOpacity
          style={styles.rowMain}
          activeOpacity={0.6}
          onPress={() => { handlePlayAt(index) }}
        >
          <View style={styles.indexBox}>
            <Text size={11} color={theme['c-font-label']} numberOfLines={1}>{index + 1}</Text>
          </View>
          <View style={styles.infoBox}>
            <Text size={compact ? 13 : 14} numberOfLines={1}>{item.musicInfo.name}</Text>
            <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
              {item.musicInfo.singer || '未知歌手'} · {item.listName}{item.playCount > 0 ? ` · 播${item.playCount}次` : ''}
            </Text>
          </View>
        </TouchableOpacity>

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
      </View>
    )
  }, [theme, compact, handlePlayAt])

  return (
    <View style={styles.container}>
      <View style={{ ...styles.toolbar, borderBottomColor: theme['c-border-background'] }}>
        <TouchableOpacity
          style={{ ...styles.chip, backgroundColor: theme['c-button-background'] }}
          onPress={() => { handlePlayAll(false) }}
          activeOpacity={0.65}
        >
          <Icon name="play" size={12} color={theme['c-button-font']} />
          <Text size={12} color={theme['c-button-font']} style={styles.chipText}>顺序播</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={{ ...styles.chip, backgroundColor: theme['c-button-background'] }}
          onPress={() => { handlePlayAll(true) }}
          activeOpacity={0.65}
        >
          <Icon name="list-random" size={12} color={theme['c-button-font']} />
          <Text size={12} color={theme['c-button-font']} style={styles.chipText}>随机全部</Text>
        </TouchableOpacity>
        <View style={styles.spacer} />
        <Text size={11} color={theme['c-font-label']}>共 {filtered.length} 首</Text>
      </View>

      <View style={{ ...styles.searchWrap, borderBottomColor: theme['c-border-background'] }}>
        <Icon name="search-2" size={13} color={theme['c-font-label']} />
        <TextInput
          style={{ ...styles.searchInput, color: theme['c-font'] }}
          placeholder="筛选全部曲库（歌名 / 歌手 / 歌单）"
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

      {loading && tracks.length === 0
        ? (
          <View style={styles.emptyBox}>
            <Text size={13} color={theme['c-font-label']}>正在汇总全部曲库...</Text>
          </View>
          )
        : filtered.length === 0
          ? (
            <View style={styles.emptyBox}>
              <Text size={13} color={theme['c-font-label']}>
                {tracks.length === 0 ? '曲库暂无歌曲，请先收藏或添加歌曲到歌单' : '没有匹配的歌曲'}
              </Text>
            </View>
            )
          : (
            <FlatList
              data={filtered}
              keyExtractor={item => `${item.listId}_${item.musicInfo.id}`}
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
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderBottomWidth: 0.5,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  indexBox: {
    minWidth: 38,
    paddingRight: 4,
    alignItems: 'center',
  },
  infoBox: {
    flex: 1,
    minWidth: 0,
  },
  actionBtn: {
    minWidth: 34,
    height: 34,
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
