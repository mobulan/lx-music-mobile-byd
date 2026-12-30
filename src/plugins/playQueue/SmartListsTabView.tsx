import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { FlatList, ScrollView, TextInput, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'
import { playQueueEngine } from './engine'
import { usePlayHistory, useSmartPlaylistRules } from './hooks'
import { evaluateSmartPlaylist } from './smartPlaylists'
import type {
  LibraryTrackEntry,
  SmartPlaylistRule,
  SmartPlaylistScope,
  SmartPlaylistSort,
} from './types'

const SCOPE_OPTIONS: Array<{ value: SmartPlaylistScope, label: string }> = [
  { value: 'all', label: '全部曲库' },
  { value: 'love', label: '我喜欢' },
  { value: 'history', label: '播放历史' },
]

const SORT_OPTIONS: Array<{ value: SmartPlaylistSort, label: string }> = [
  { value: 'mostPlayed', label: '最常播放' },
  { value: 'recentPlayed', label: '最近播放' },
  { value: 'leastRecent', label: '久未重听' },
  { value: 'shuffle', label: '随机打乱' },
  { value: 'default', label: '默认顺序' },
]

export default memo(({ active, compact = false }: { active: boolean, compact?: boolean }) => {
  const theme = useTheme()
  const primaryFg = theme.isDark ? '#181818' : '#ffffff'
  const rules = useSmartPlaylistRules()
  const { stats } = usePlayHistory()

  const [selectedRule, setSelectedRule] = useState<SmartPlaylistRule | null>(null)
  const [tracks, setTracks] = useState<LibraryTrackEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)

  // New custom smart rule form state
  const [formName, setFormName] = useState('')
  const [formScope, setFormScope] = useState<SmartPlaylistScope>('all')
  const [formKeyword, setFormKeyword] = useState('')
  const [formArtist, setFormArtist] = useState('')
  const [formSort, setFormSort] = useState<SmartPlaylistSort>('mostPlayed')
  const [formNeverPlayed, setFormNeverPlayed] = useState(false)
  const [formLimit, setFormLimit] = useState('50')

  const reqSeqRef = useRef(0)
  const prevStatsRef = useRef(stats)

  const loadRuleTracks = useCallback(async(rule: SmartPlaylistRule) => {
    const seq = ++reqSeqRef.current
    setLoading(true)
    try {
      const list = await evaluateSmartPlaylist(rule, playQueueEngine.getStats())
      if (reqSeqRef.current !== seq) return
      setTracks(list)
    } finally {
      if (reqSeqRef.current === seq) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!active || !selectedRule) return
    void loadRuleTracks(selectedRule)
  }, [active, selectedRule, loadRuleTracks])

  useEffect(() => {
    if (prevStatsRef.current === stats) return
    prevStatsRef.current = stats
    if (!active || !selectedRule || selectedRule.sortBy === 'shuffle') return
    void loadRuleTracks(selectedRule)
  }, [active, selectedRule, stats, loadRuleTracks])

  const handleCreateRule = useCallback(() => {
    const name = formName.trim()
    if (!name) {
      toast('请输入智能列表名称')
      return
    }
    const parsedLimit = Math.max(0, parseInt(formLimit, 10) || 0)
    const created = playQueueEngine.addCustomSmartRule({
      name,
      description: `${formArtist.trim() ? `歌手:${formArtist.trim()} ` : ''}${formKeyword.trim() ? `关键词:${formKeyword.trim()} ` : ''}${formNeverPlayed ? '仅未听 ' : ''}`.trim() || '自定义智能规则',
      scope: formScope,
      keyword: formKeyword.trim() || undefined,
      artistKeyword: formArtist.trim() || undefined,
      neverPlayedOnly: formNeverPlayed,
      sortBy: formSort,
      limit: parsedLimit,
    })
    setFormName('')
    setFormKeyword('')
    setFormArtist('')
    setFormNeverPlayed(false)
    setCreating(false)
    setSelectedRule(created)
    toast(`已创建智能列表：${created.name}`)
  }, [formName, formScope, formKeyword, formArtist, formSort, formNeverPlayed, formLimit])

  const handleQuickPlayRule = useCallback(async(rule: SmartPlaylistRule, shuffle: boolean) => {
    const list = await evaluateSmartPlaylist(rule, playQueueEngine.getStats())
    if (!list.length) {
      toast(`「${rule.name}」暂无符合条件的歌曲`)
      return
    }
    await playQueueEngine.playCustomTracks(
      list.map(i => ({ listId: i.listId, musicInfo: i.musicInfo })),
      shuffle ? -1 : 0,
      { sourceLabel: `智能·${rule.name}`, shuffle },
    )
    toast(`已${shuffle ? '随机' : ''}播放「${rule.name}」(${list.length}首)`)
  }, [])

  // 1) Create custom smart playlist view
  if (creating) {
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.formContent}>
        <View style={styles.formHeader}>
          <TouchableOpacity onPress={() => { setCreating(false) }} style={styles.backBtn}>
            <Icon name="chevron-left" size={16} color={theme['c-font']} />
            <Text size={13} style={styles.backText}>返回智能列表</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{ ...styles.primaryBtn, backgroundColor: theme['c-primary'] }}
            onPress={handleCreateRule}
          >
            <Text size={12} color={primaryFg}>保存规则</Text>
          </TouchableOpacity>
        </View>

        <Text size={12} color={theme['c-font-label']} style={styles.fieldLabel}>列表名称</Text>
        <TextInput
          style={{ ...styles.input, color: theme['c-font'], borderColor: theme['c-border-background'] }}
          placeholder="例如：开车周杰伦 / 轻音乐精选"
          placeholderTextColor={theme['c-font-label']}
          value={formName}
          onChangeText={setFormName}
        />

        <Text size={12} color={theme['c-font-label']} style={styles.fieldLabel}>歌曲范围</Text>
        <View style={styles.optionRow}>
          {SCOPE_OPTIONS.map(opt => {
            const on = formScope === opt.value
            return (
              <TouchableOpacity
                key={opt.value}
                style={{ ...styles.optionChip, backgroundColor: on ? theme['c-primary'] : theme['c-button-background'] }}
                onPress={() => { setFormScope(opt.value) }}
              >
                <Text size={12} color={on ? primaryFg : theme['c-button-font']}>{opt.label}</Text>
              </TouchableOpacity>
            )
          })}
        </View>

        <Text size={12} color={theme['c-font-label']} style={styles.fieldLabel}>歌手包含（可选）</Text>
        <TextInput
          style={{ ...styles.input, color: theme['c-font'], borderColor: theme['c-border-background'] }}
          placeholder="例如：周杰伦"
          placeholderTextColor={theme['c-font-label']}
          value={formArtist}
          onChangeText={setFormArtist}
        />

        <Text size={12} color={theme['c-font-label']} style={styles.fieldLabel}>歌名/专辑关键词（可选）</Text>
        <TextInput
          style={{ ...styles.input, color: theme['c-font'], borderColor: theme['c-border-background'] }}
          placeholder="例如：Live / DJ / 钢琴"
          placeholderTextColor={theme['c-font-label']}
          value={formKeyword}
          onChangeText={setFormKeyword}
        />

        <Text size={12} color={theme['c-font-label']} style={styles.fieldLabel}>排序方式</Text>
        <View style={styles.optionRow}>
          {SORT_OPTIONS.map(opt => {
            const on = formSort === opt.value
            return (
              <TouchableOpacity
                key={opt.value}
                style={{ ...styles.optionChip, backgroundColor: on ? theme['c-primary'] : theme['c-button-background'] }}
                onPress={() => { setFormSort(opt.value) }}
              >
                <Text size={12} color={on ? primaryFg : theme['c-button-font']}>{opt.label}</Text>
              </TouchableOpacity>
            )
          })}
        </View>

        <View style={styles.inlineRow}>
          <TouchableOpacity
            style={{ ...styles.optionChip, backgroundColor: formNeverPlayed ? theme['c-primary'] : theme['c-button-background'] }}
            onPress={() => { setFormNeverPlayed(v => !v) }}
          >
            <Text size={12} color={formNeverPlayed ? primaryFg : theme['c-button-font']}>
              {formNeverPlayed ? '✓ 仅从未播放' : '仅从未播放'}
            </Text>
          </TouchableOpacity>
          <Text size={12} color={theme['c-font-label']} style={styles.limitLabel}>上限(0不限)</Text>
          <TextInput
            style={{ ...styles.limitInput, color: theme['c-font'], borderColor: theme['c-border-background'] }}
            keyboardType="numeric"
            value={formLimit}
            onChangeText={setFormLimit}
          />
        </View>
      </ScrollView>
    )
  }

  // 2) Smart playlist detail view
  if (selectedRule) {
    return (
      <View style={styles.container}>
        <View style={{ ...styles.toolbar, borderBottomColor: theme['c-border-background'] }}>
          <TouchableOpacity onPress={() => { setSelectedRule(null) }} style={styles.backBtn}>
            <Icon name="chevron-left" size={16} color={theme['c-font']} />
            <Text size={13} style={styles.backText} numberOfLines={1}>{selectedRule.name}</Text>
          </TouchableOpacity>
          <View style={styles.spacer} />
          <TouchableOpacity
            style={{ ...styles.chip, backgroundColor: theme['c-button-background'] }}
            onPress={() => {
              if (!tracks.length) return
              void playQueueEngine.playCustomTracks(
                tracks.map(i => ({ listId: i.listId, musicInfo: i.musicInfo })),
                0,
                { sourceLabel: `智能·${selectedRule.name}`, shuffle: false },
              )
            }}
          >
            <Icon name="play" size={12} color={theme['c-button-font']} />
            <Text size={12} color={theme['c-button-font']} style={styles.chipText}>播全部</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{ ...styles.chip, backgroundColor: theme['c-button-background'] }}
            onPress={() => {
              if (!tracks.length) return
              void playQueueEngine.playCustomTracks(
                tracks.map(i => ({ listId: i.listId, musicInfo: i.musicInfo })),
                -1,
                { sourceLabel: `智能·${selectedRule.name}`, shuffle: true },
              )
            }}
          >
            <Icon name="list-random" size={12} color={theme['c-button-font']} />
            <Text size={12} color={theme['c-button-font']} style={styles.chipText}>随机</Text>
          </TouchableOpacity>
        </View>

        {loading
          ? (
            <View style={styles.emptyBox}>
              <Text size={13} color={theme['c-font-label']}>正在生成智能列表...</Text>
            </View>
            )
          : tracks.length === 0
            ? (
              <View style={styles.emptyBox}>
                <Text size={13} color={theme['c-font-label']}>暂无符合条件的歌曲</Text>
              </View>
              )
            : (
              <FlatList
                data={tracks}
                keyExtractor={item => `${item.listId}_${item.musicInfo.id}`}
                initialNumToRender={20}
                renderItem={({ item, index }) => (
                  <View style={{ ...styles.row, borderBottomColor: theme['c-border-background'] }}>
                    <TouchableOpacity
                      style={styles.rowMain}
                      activeOpacity={0.6}
                      onPress={() => {
                        void playQueueEngine.playCustomTracks(
                          tracks.map(t => ({ listId: t.listId, musicInfo: t.musicInfo })),
                          index,
                          { sourceLabel: `智能·${selectedRule.name}`, shuffle: false },
                        )
                      }}
                    >
                      <View style={styles.indexBox}>
                        <Text size={11} color={theme['c-font-label']}>{index + 1}</Text>
                      </View>
                      <View style={styles.infoBox}>
                        <Text size={compact ? 13 : 14} numberOfLines={1}>{item.musicInfo.name}</Text>
                        <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
                          {item.musicInfo.singer || '未知歌手'} · 播{item.playCount}次 · {item.listName}
                        </Text>
                      </View>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.actionBtn}
                      onPress={() => {
                        playQueueEngine.enqueueUpNext([{ listId: item.listId, musicInfo: item.musicInfo }], 'next')
                        toast(`已添加下一首：${item.musicInfo.name}`)
                      }}
                    >
                      <Icon name="add-music" size={14} color={theme['c-primary']} />
                    </TouchableOpacity>
                  </View>
                )}
              />
              )}
      </View>
    )
  }

  // 3) Smart playlists overview list
  return (
    <View style={styles.container}>
      <View style={{ ...styles.toolbar, borderBottomColor: theme['c-border-background'] }}>
        <Text size={12} color={theme['c-font-label']}>动态自动更新 · 一键规划播放队列</Text>
        <View style={styles.spacer} />
        <TouchableOpacity
          style={{ ...styles.primaryBtn, backgroundColor: theme['c-primary'] }}
          onPress={() => { setCreating(true) }}
          activeOpacity={0.7}
        >
          <Text size={12} color={primaryFg}>+ 新建规则</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={rules}
        keyExtractor={item => item.id}
        renderItem={({ item }) => (
          <View style={{ ...styles.ruleCard, borderBottomColor: theme['c-border-background'] }}>
            <TouchableOpacity
              style={styles.ruleMain}
              activeOpacity={0.65}
              onPress={() => { setSelectedRule(item) }}
            >
              <View style={{ ...styles.ruleIcon, backgroundColor: theme['c-button-background'] }}>
                <Icon
                  name={item.id === 'smart_love_picks' ? 'love' : (item.id === 'smart_recent_played' ? 'music_time' : 'album')}
                  size={16}
                  color={theme['c-primary']}
                />
              </View>
              <View style={styles.infoBox}>
                <Text size={compact ? 13 : 14} numberOfLines={1}>{item.name}</Text>
                <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
                  {item.description ?? '动态智能列表'}
                </Text>
              </View>
            </TouchableOpacity>

            <View style={styles.rowActions}>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => { void handleQuickPlayRule(item, false) }}
              >
                <Icon name="play" size={14} color={theme['c-primary']} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => { void handleQuickPlayRule(item, true) }}
              >
                <Icon name="list-random" size={14} color={theme['c-font-label']} />
              </TouchableOpacity>
              {!item.builtin
                ? (
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => {
                      playQueueEngine.deleteCustomSmartRule(item.id)
                      toast(`已删除智能列表：${item.name}`)
                    }}
                  >
                    <Icon name="remove" size={14} color={theme['c-font-label']} />
                  </TouchableOpacity>
                  )
                : null}
            </View>
          </View>
        )}
      />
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
    marginLeft: 4,
  },
  primaryBtn: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 14,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    maxWidth: '50%',
  },
  backText: {
    marginLeft: 4,
  },
  ruleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 58,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 0.5,
  },
  ruleMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  ruleIcon: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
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
    width: 28,
    alignItems: 'center',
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
  formContent: {
    padding: 12,
  },
  formHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  fieldLabel: {
    marginTop: 10,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
  },
  optionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    gap: 8,
  },
  limitLabel: {
    marginLeft: 6,
  },
  limitInput: {
    width: 64,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 13,
    textAlign: 'center',
  },
})
