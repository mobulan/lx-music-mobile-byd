import { memo, useCallback, useMemo, useState } from 'react'
import { FlatList, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { createStyle, toast } from '@/utils/tools'
import { playQueueEngine } from './engine'
import { usePlayQueue } from './hooks'
import { toPlainMusicInfo } from './smartPlaylists'
import type { QueueItem } from './types'

type FlatRow =
  | { kind: 'section', key: string, title: string, count: number, actionLabel?: string, onAction?: () => void }
  | { kind: 'item', key: string, item: QueueItem, queueIndex: number, section: 'played' | 'current' | 'upnext' | 'upcoming' }

const MODE_META: Record<string, { label: string, icon: string, next: LX.AppSetting['player.togglePlayMethod'] }> = {
  listLoop: { label: '列表循环', icon: 'list-loop', next: 'random' },
  random: { label: '随机播放', icon: 'list-random', next: 'singleLoop' },
  singleLoop: { label: '单曲循环', icon: 'single-loop', next: 'list' },
  list: { label: '顺序播放', icon: 'list-order', next: 'none' },
  none: { label: '播完停止', icon: 'single', next: 'listLoop' },
}

export default memo(({ compact = false }: { compact?: boolean }) => {
  const theme = useTheme()
  const { queue, currentIndex, sourceLabel } = usePlayQueue()
  const togglePlayMethod = useSettingValue('player.togglePlayMethod')
  const [showPlayed, setShowPlayed] = useState(false)

  const modeInfo = MODE_META[togglePlayMethod] ?? MODE_META.listLoop

  const handleToggleMode = useCallback(() => {
    updateSetting({ 'player.togglePlayMethod': modeInfo.next })
    toast(`已切换为${MODE_META[modeInfo.next].label}`)
  }, [modeInfo.next])

  const handleReshuffle = useCallback(() => {
    playQueueEngine.reshuffleUpcoming()
    toast('已重新规划后续随机顺序')
  }, [])

  const handleClearUpNext = useCallback(() => {
    playQueueEngine.clearUpNextOnly()
    toast('已清空插播待播曲目')
  }, [])

  const handleClearPlayed = useCallback(() => {
    playQueueEngine.clearPlayedInQueue()
    toast('已清除本次已播记录')
  }, [])

  const { rows, playedCount, upNextCount, upcomingCount } = useMemo(() => {
    const out: FlatRow[] = []
    if (!queue.length) {
      return { rows: out, playedCount: 0, upNextCount: 0, upcomingCount: 0 }
    }

    const playedItems: Array<{ item: QueueItem, idx: number }> = []
    const upNextItems: Array<{ item: QueueItem, idx: number }> = []
    const regularUpcoming: Array<{ item: QueueItem, idx: number }> = []

    for (let i = 0; i < queue.length; i++) {
      if (i < currentIndex) {
        playedItems.push({ item: queue[i], idx: i })
      } else if (i > currentIndex) {
        if (queue[i].isUpNext) upNextItems.push({ item: queue[i], idx: i })
        else regularUpcoming.push({ item: queue[i], idx: i })
      }
    }

    if (playedItems.length > 0) {
      out.push({
        kind: 'section',
        key: 'sec_played',
        title: showPlayed ? '本次已播清单（点击重播）' : '本次已播清单（已折叠）',
        count: playedItems.length,
        actionLabel: showPlayed ? '清空' : '展开',
        onAction: showPlayed ? handleClearPlayed : () => { setShowPlayed(true) },
      })
      if (showPlayed) {
        for (const p of playedItems) {
          out.push({ kind: 'item', key: `p_${p.item.uid}`, item: p.item, queueIndex: p.idx, section: 'played' })
        }
      }
    }

    if (currentIndex >= 0 && currentIndex < queue.length) {
      out.push({
        kind: 'section',
        key: 'sec_current',
        title: '正在播放',
        count: 1,
      })
      out.push({
        kind: 'item',
        key: `c_${queue[currentIndex].uid}`,
        item: queue[currentIndex],
        queueIndex: currentIndex,
        section: 'current',
      })
    }

    if (upNextItems.length > 0) {
      out.push({
        kind: 'section',
        key: 'sec_upnext',
        title: '插播 · 下一首播放',
        count: upNextItems.length,
        actionLabel: '清空插播',
        onAction: handleClearUpNext,
      })
      for (const u of upNextItems) {
        out.push({ kind: 'item', key: `u_${u.item.uid}`, item: u.item, queueIndex: u.idx, section: 'upnext' })
      }
    }

    if (regularUpcoming.length > 0) {
      out.push({
        kind: 'section',
        key: 'sec_upcoming',
        title: `继续播放 · ${sourceLabel || '当前队列'}`,
        count: regularUpcoming.length,
        actionLabel: '重洗后续',
        onAction: handleReshuffle,
      })
      for (const r of regularUpcoming) {
        out.push({ kind: 'item', key: `r_${r.item.uid}`, item: r.item, queueIndex: r.idx, section: 'upcoming' })
      }
    }

    return {
      rows: out,
      playedCount: playedItems.length,
      upNextCount: upNextItems.length,
      upcomingCount: regularUpcoming.length,
    }
  }, [queue, currentIndex, sourceLabel, showPlayed, handleClearPlayed, handleClearUpNext, handleReshuffle])

  const renderRow = useCallback(({ item: row }: { item: FlatRow }) => {
    if (row.kind === 'section') {
      return (
        <View style={{ ...styles.sectionHeader, borderBottomColor: theme['c-border-background'] }}>
          <Text size={12} color={theme['c-primary']} style={styles.sectionTitle} numberOfLines={1}>
            {row.title} ({row.count})
          </Text>
          {row.actionLabel && row.onAction
            ? (
              <TouchableOpacity style={styles.sectionActionBtn} onPress={row.onAction} activeOpacity={0.6}>
                <Text size={11} color={theme['c-font-label']}>{row.actionLabel}</Text>
              </TouchableOpacity>
              )
            : null}
        </View>
      )
    }

    const info = toPlainMusicInfo(row.item.musicInfo)
    const isCurrent = row.section === 'current'
    const isPlayed = row.section === 'played'
    const isUpcoming = row.section === 'upnext' || row.section === 'upcoming'
    const canMoveUp = isUpcoming && row.queueIndex > currentIndex + 1
    const canMoveDown = isUpcoming && row.queueIndex < queue.length - 1

    return (
      <View
        style={{
          ...styles.row,
          backgroundColor: isCurrent ? theme['c-button-background'] : 'transparent',
          borderBottomColor: theme['c-border-background'],
        }}
      >
        <TouchableOpacity
          style={styles.rowMain}
          activeOpacity={0.6}
          onPress={() => { void playQueueEngine.jumpToIndex(row.queueIndex) }}
        >
          <View style={styles.indexBox}>
            {isCurrent
              ? <Icon name="play" size={13} color={theme['c-primary']} />
              : (
                <Text size={11} color={theme['c-font-label']}>
                  {row.queueIndex + 1}
                </Text>
                )}
          </View>
          <View style={styles.infoBox}>
            <Text
              size={compact ? 13 : 14}
              color={isCurrent ? theme['c-primary'] : (isPlayed ? theme['c-font-label'] : theme['c-font'])}
              numberOfLines={1}
            >
              {info.name}
            </Text>
            <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
              {info.singer || '未知歌手'}{row.item.isUpNext ? ' · 插播' : ''}
            </Text>
          </View>
        </TouchableOpacity>

        {!isCurrent
          ? (
            <View style={styles.rowActions}>
              {isUpcoming && row.queueIndex > currentIndex + 1
                ? (
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => {
                      playQueueEngine.pinItemNext(row.queueIndex)
                      toast(`已置顶下一首：${info.name}`)
                    }}
                    activeOpacity={0.6}
                  >
                    <Text size={11} color={theme['c-primary']}>顶</Text>
                  </TouchableOpacity>
                  )
                : null}
              {!compact && canMoveUp
                ? (
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => { playQueueEngine.moveItem(row.queueIndex, row.queueIndex - 1) }}
                    activeOpacity={0.6}
                  >
                    <Text size={12} color={theme['c-font-label']}>↑</Text>
                  </TouchableOpacity>
                  )
                : null}
              {!compact && canMoveDown
                ? (
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => { playQueueEngine.moveItem(row.queueIndex, row.queueIndex + 1) }}
                    activeOpacity={0.6}
                  >
                    <Text size={12} color={theme['c-font-label']}>↓</Text>
                  </TouchableOpacity>
                  )
                : null}
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => { playQueueEngine.removeItem(row.queueIndex) }}
                activeOpacity={0.6}
              >
                <Icon name="close" size={12} color={theme['c-font-label']} />
              </TouchableOpacity>
            </View>
            )
          : null}
      </View>
    )
  }, [theme, compact, currentIndex, queue.length])

  return (
    <View style={styles.container}>
      <View style={{ ...styles.toolbar, borderBottomColor: theme['c-border-background'] }}>
        <TouchableOpacity
          style={{ ...styles.chip, backgroundColor: theme['c-button-background'] }}
          onPress={handleToggleMode}
          activeOpacity={0.65}
        >
          <Icon name={modeInfo.icon} size={13} color={theme['c-button-font']} />
          <Text size={12} color={theme['c-button-font']} style={styles.chipText}>{modeInfo.label}</Text>
        </TouchableOpacity>

        {playedCount > 0
          ? (
            <TouchableOpacity
              style={{ ...styles.chip, backgroundColor: theme['c-button-background'] }}
              onPress={() => { setShowPlayed(v => !v) }}
              activeOpacity={0.65}
            >
              <Text size={12} color={theme['c-button-font']}>
                {showPlayed ? `隐藏已播(${playedCount})` : `已播(${playedCount})`}
              </Text>
            </TouchableOpacity>
            )
          : null}

        <View style={styles.toolbarSpacer} />
        <Text size={11} color={theme['c-font-label']}>
          待播 {upNextCount + upcomingCount}
        </Text>
      </View>

      {rows.length === 0
        ? (
          <View style={styles.emptyBox}>
            <Text size={13} color={theme['c-font-label']}>当前播放队列为空</Text>
            <Text size={11} color={theme['c-font-label']} style={styles.emptySub}>
              从歌单、全部歌曲或智能列表点播后，这里会提前展示完整的已播与继续播放规划
            </Text>
          </View>
          )
        : (
          <FlatList
            data={rows}
            keyExtractor={item => item.key}
            renderItem={renderRow}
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
  toolbarSpacer: {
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
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderBottomWidth: 0.5,
  },
  sectionTitle: {
    flex: 1,
  },
  sectionActionBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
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
    justifyContent: 'center',
  },
  infoBox: {
    flex: 1,
    minWidth: 0,
    paddingRight: 6,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionBtn: {
    minWidth: 30,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptySub: {
    marginTop: 8,
    textAlign: 'center',
  },
})
