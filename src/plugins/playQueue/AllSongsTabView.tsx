import { forwardRef, memo, useCallback, useImperativeHandle, useMemo, useState } from 'react'
import { FlatList, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { AppleIcon } from '@/components/common/AppleIcon'
import { toast } from '@/utils/tools'
import { useApplePalette } from '@/screens/PlayDetail/AppleMusic/AmbientBackdrop'
import { playQueueEngine } from './engine'
import { useAllLibraryTracks } from './hooks'
import TrackThumb from './TrackThumb'
import type { LibraryTrackEntry } from './types'

export interface AllSongsTabViewRef {
  playRandomAll: () => void
}

export default memo(forwardRef<AllSongsTabViewRef, {
  active: boolean
  compact?: boolean
}>(({ active, compact = false }, ref) => {
  const palette = useApplePalette()
  const { tracks, loading } = useAllLibraryTracks(active)
  const [keyword, setKeyword] = useState('')

  const rowHeight = compact ? 54 : 62
  const thumbSize = compact ? 40 : 46
  const thumbRadius = compact ? 6 : 8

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
  }, [filtered, keyword])

  useImperativeHandle(ref, () => ({
    playRandomAll: () => { handlePlayAll(true) },
  }), [handlePlayAll])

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
      <View style={[styles.row, { height: rowHeight, paddingHorizontal: compact ? 16 : 22 }]}>
        <TouchableOpacity
          style={styles.rowMain}
          activeOpacity={0.62}
          onPress={() => { handlePlayAt(index) }}
        >
          <TrackThumb
            picUrl={item.musicInfo.meta?.picUrl}
            filePath={item.musicInfo.source === 'local' ? item.musicInfo.meta?.filePath : undefined}
            musicInfo={item.musicInfo}
            listId={item.listId}
            name={item.musicInfo.name}
            size={thumbSize}
            radius={thumbRadius}
          />
          <View style={styles.infoBox}>
            <Text size={compact ? 11 : 12} color={palette.ink} style={styles.title} numberOfLines={1}>
              {item.musicInfo.name}
            </Text>
            <Text size={compact ? 9 : 10} color={palette.inkSub} style={styles.sub} numberOfLines={1}>
              {item.musicInfo.singer || '未知歌手'}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.iconBtn}
          activeOpacity={0.6}
          onPress={() => {
            playQueueEngine.enqueueUpNext([{ listId: item.listId, musicInfo: item.musicInfo }], 'next')
            toast(`下一首：${item.musicInfo.name}`)
          }}
        >
          <AppleIcon name="play-next" size={18.5} color={palette.inkSub} />
        </TouchableOpacity>
      </View>
    )
  }, [rowHeight, compact, thumbSize, thumbRadius, palette.ink, palette.inkSub, handlePlayAt])

  return (
    <View style={styles.container}>
      <View style={[styles.searchOuter, { paddingHorizontal: compact ? 16 : 22 }]}>
        <View style={[styles.searchBox, { backgroundColor: palette.pillBg }]}>
          <AppleIcon name="search" size={15.5} color={palette.inkMuted} />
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
                <AppleIcon name="close" size={14} color={palette.inkMuted} />
              </TouchableOpacity>
              )
            : (
              <Text size={10} color={palette.inkMuted} style={styles.countText}>
                {filtered.length}
              </Text>
              )}
        </View>
      </View>

      {loading && tracks.length === 0
        ? (
          <View style={styles.emptyBox}>
            <Text size={13} color={palette.inkMuted}>加载中</Text>
          </View>
          )
        : filtered.length === 0
          ? (
            <View style={styles.emptyBox}>
              <Text size={13.5} color={palette.inkMuted}>暂无歌曲</Text>
            </View>
            )
          : (
            <FlatList
              data={filtered}
              keyExtractor={item => `${item.listId}_${item.musicInfo.id}`}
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
}))

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  searchOuter: {
    paddingBottom: 8,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 34,
    borderRadius: 11,
    paddingHorizontal: 11,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    paddingVertical: 0,
    paddingHorizontal: 8,
  },
  clearBtn: {
    padding: 4,
  },
  countText: {
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
  listContent: {
    paddingBottom: 16,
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
    marginLeft: 12,
    paddingRight: 6,
    justifyContent: 'center',
  },
  title: {
    fontWeight: '600',
  },
  sub: {
    marginTop: 2,
  },
  iconBtn: {
    width: 38,
    height: 38,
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
