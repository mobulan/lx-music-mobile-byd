import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { FlatList, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { AppleIcon, type AppleIconName } from '@/components/common/AppleIcon'
import { toast } from '@/utils/tools'
import { APPLE_ACCENT_RED, useApplePalette } from '@/screens/PlayDetail/AppleMusic/AmbientBackdrop'
import { playQueueEngine } from './engine'
import { usePlayHistory, useSmartPlaylistRules } from './hooks'
import { evaluateSmartPlaylist } from './smartPlaylists'
import TrackThumb from './TrackThumb'
import type {
  LibraryTrackEntry,
  SmartPlaylistRule,
  SmartPlaylistScope,
  SmartPlaylistSort,
} from './types'

export interface SmartListsTabViewRef {
  openCreateForm: () => void
}

const SCOPE_OPTIONS: Array<{ value: SmartPlaylistScope, label: string }> = [
  { value: 'all', label: '全部曲库' },
  { value: 'love', label: '我喜欢' },
  { value: 'history', label: '历史' },
]

const SORT_OPTIONS: Array<{ value: SmartPlaylistSort, label: string }> = [
  { value: 'mostPlayed', label: '常听' },
  { value: 'recentPlayed', label: '最近' },
  { value: 'leastRecent', label: '久未听' },
  { value: 'shuffle', label: '随机' },
  { value: 'default', label: '默认' },
]

const pickRuleIcon = (rule: SmartPlaylistRule): AppleIconName => {
  if (rule.id === 'smart_love_picks') return 'heart-fill'
  if (rule.id === 'smart_recent_played') return 'history'
  return 'sparkles'
}

export default memo(forwardRef<SmartListsTabViewRef, {
  active: boolean
  compact?: boolean
}>(({ active, compact = false }, ref) => {
  const palette = useApplePalette()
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

  const rowHeight = compact ? 54 : 62
  const thumbSize = compact ? 40 : 46
  const thumbRadius = compact ? 6 : 8

  useImperativeHandle(ref, () => ({
    openCreateForm: () => {
      setSelectedRule(null)
      setCreating(true)
    },
  }), [])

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
      toast('请输入名称')
      return
    }
    const parsedLimit = Math.max(0, parseInt(formLimit, 10) || 0)
    const created = playQueueEngine.addCustomSmartRule({
      name,
      description: `${formArtist.trim() ? `${formArtist.trim()} ` : ''}${formKeyword.trim() ? `${formKeyword.trim()} ` : ''}${formNeverPlayed ? '未听' : ''}`.trim() || undefined,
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
  }, [formName, formScope, formKeyword, formArtist, formSort, formNeverPlayed, formLimit])

  const handleQuickPlayRule = useCallback(async(rule: SmartPlaylistRule, shuffle: boolean) => {
    const list = await evaluateSmartPlaylist(rule, playQueueEngine.getStats())
    if (!list.length) {
      toast('暂无匹配歌曲')
      return
    }
    await playQueueEngine.playCustomTracks(
      list.map(i => ({ listId: i.listId, musicInfo: i.musicInfo })),
      shuffle ? -1 : 0,
      { sourceLabel: rule.name, shuffle },
    )
  }, [])

  // 1) Create custom smart playlist form
  if (creating) {
    return (
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.formContent, { paddingHorizontal: compact ? 16 : 20 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.formHeader}>
          <TouchableOpacity onPress={() => { setCreating(false) }} style={styles.backBtn}>
            <AppleIcon name="back" size={16} color={palette.ink} />
            <Text size={13.5} color={palette.ink} style={styles.backText}>新建规则</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.saveBtn, { backgroundColor: palette.pillActiveBg }]}
            onPress={handleCreateRule}
            activeOpacity={0.7}
          >
            <AppleIcon name="check" size={14} color={palette.pillActiveInk} />
          </TouchableOpacity>
        </View>

        <TextInput
          style={[styles.input, { color: palette.ink, backgroundColor: palette.pillBg }]}
          placeholder="列表名称"
          placeholderTextColor={palette.inkMuted}
          value={formName}
          onChangeText={setFormName}
          allowFontScaling={false}
        />

        <View style={styles.optionRow}>
          {SCOPE_OPTIONS.map(opt => {
            const on = formScope === opt.value
            return (
              <TouchableOpacity
                key={opt.value}
                style={[styles.optionChip, { backgroundColor: on ? palette.pillActiveBg : palette.pillBg }]}
                onPress={() => { setFormScope(opt.value) }}
              >
                <Text size={12} color={on ? palette.pillActiveInk : palette.inkSub}>{opt.label}</Text>
              </TouchableOpacity>
            )
          })}
        </View>

        <TextInput
          style={[styles.input, { color: palette.ink, backgroundColor: palette.pillBg }]}
          placeholder="歌手筛选"
          placeholderTextColor={palette.inkMuted}
          value={formArtist}
          onChangeText={setFormArtist}
          allowFontScaling={false}
        />

        <TextInput
          style={[styles.input, { color: palette.ink, backgroundColor: palette.pillBg }]}
          placeholder="关键词筛选"
          placeholderTextColor={palette.inkMuted}
          value={formKeyword}
          onChangeText={setFormKeyword}
          allowFontScaling={false}
        />

        <View style={styles.optionRow}>
          {SORT_OPTIONS.map(opt => {
            const on = formSort === opt.value
            return (
              <TouchableOpacity
                key={opt.value}
                style={[styles.optionChip, { backgroundColor: on ? palette.pillActiveBg : palette.pillBg }]}
                onPress={() => { setFormSort(opt.value) }}
              >
                <Text size={12} color={on ? palette.pillActiveInk : palette.inkSub}>{opt.label}</Text>
              </TouchableOpacity>
            )
          })}
        </View>

        <View style={styles.inlineRow}>
          <TouchableOpacity
            style={[styles.optionChip, { backgroundColor: formNeverPlayed ? palette.pillActiveBg : palette.pillBg }]}
            onPress={() => { setFormNeverPlayed(v => !v) }}
          >
            <Text size={12} color={formNeverPlayed ? palette.pillActiveInk : palette.inkSub}>
              仅未听
            </Text>
          </TouchableOpacity>
          <View style={styles.spacer} />
          <Text size={12} color={palette.inkMuted}>上限</Text>
          <TextInput
            style={[styles.limitInput, { color: palette.ink, backgroundColor: palette.pillBg }]}
            keyboardType="numeric"
            value={formLimit}
            onChangeText={setFormLimit}
            allowFontScaling={false}
          />
        </View>
      </ScrollView>
    )
  }

  // 2) Smart playlist detail view
  if (selectedRule) {
    return (
      <View style={styles.container}>
        <View style={[styles.detailHeader, { paddingHorizontal: compact ? 16 : 20 }]}>
          <TouchableOpacity onPress={() => { setSelectedRule(null) }} style={styles.backBtn}>
            <AppleIcon name="back" size={16} color={palette.ink} />
            <Text size={14} color={palette.ink} style={styles.backText} numberOfLines={1}>
              {selectedRule.name}
            </Text>
          </TouchableOpacity>
          <View style={styles.detailActions}>
            <TouchableOpacity
              style={[styles.circleBtn, { backgroundColor: palette.pillBg }]}
              activeOpacity={0.65}
              onPress={() => {
                if (!tracks.length) return
                void playQueueEngine.playCustomTracks(
                  tracks.map(i => ({ listId: i.listId, musicInfo: i.musicInfo })),
                  0,
                  { sourceLabel: selectedRule.name, shuffle: false },
                )
              }}
            >
              <AppleIcon name="play" size={12.5} color={palette.ink} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.circleBtn, { backgroundColor: palette.pillBg }]}
              activeOpacity={0.65}
              onPress={() => {
                if (!tracks.length) return
                void playQueueEngine.playCustomTracks(
                  tracks.map(i => ({ listId: i.listId, musicInfo: i.musicInfo })),
                  -1,
                  { sourceLabel: selectedRule.name, shuffle: true },
                )
              }}
            >
              <AppleIcon name="shuffle" size={13.5} color={palette.ink} />
            </TouchableOpacity>
          </View>
        </View>

        {loading
          ? (
            <View style={styles.emptyBox}>
              <Text size={13} color={palette.inkMuted}>加载中</Text>
            </View>
            )
          : tracks.length === 0
            ? (
              <View style={styles.emptyBox}>
                <Text size={13.5} color={palette.inkMuted}>暂无匹配歌曲</Text>
              </View>
              )
            : (
              <FlatList
                data={tracks}
                keyExtractor={item => `${item.listId}_${item.musicInfo.id}`}
                showsVerticalScrollIndicator={false}
                fadingEdgeLength={56}
                contentContainerStyle={styles.listContent}
                initialNumToRender={16}
                renderItem={({ item, index }) => (
                  <View style={[styles.row, { height: rowHeight, paddingHorizontal: compact ? 16 : 20 }]}>
                    <TouchableOpacity
                      style={styles.rowMain}
                      activeOpacity={0.62}
                      onPress={() => {
                        void playQueueEngine.playCustomTracks(
                          tracks.map(t => ({ listId: t.listId, musicInfo: t.musicInfo })),
                          index,
                          { sourceLabel: selectedRule.name, shuffle: false },
                        )
                      }}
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
                )}
              />
              )}
      </View>
    )
  }

  // 3) Smart playlists overview list (minimalist Apple rows, icon-only controls)
  return (
    <View style={styles.container}>
      <FlatList
        data={rules}
        keyExtractor={item => item.id}
        showsVerticalScrollIndicator={false}
        fadingEdgeLength={56}
        contentContainerStyle={[styles.ruleListContent, { paddingHorizontal: compact ? 14 : 18 }]}
        renderItem={({ item }) => {
          const iconName = pickRuleIcon(item)
          const iconTint = iconName === 'heart-fill' ? APPLE_ACCENT_RED : palette.ink
          return (
            <View style={[styles.ruleCard, { backgroundColor: palette.surfaceCard }]}>
              <TouchableOpacity
                style={styles.ruleMain}
                activeOpacity={0.65}
                onPress={() => { setSelectedRule(item) }}
              >
                <View style={[styles.ruleIcon, { backgroundColor: palette.pillBg }]}>
                  <AppleIcon name={iconName} size={19} color={iconTint} />
                </View>
                <View style={styles.ruleTextBox}>
                  <Text size={compact ? 11.5 : 12.5} color={palette.ink} style={styles.title} numberOfLines={1}>
                    {item.name}
                  </Text>
                </View>
              </TouchableOpacity>

              <View style={styles.rowActions}>
                <TouchableOpacity
                  style={styles.iconBtn}
                  activeOpacity={0.6}
                  onPress={() => { void handleQuickPlayRule(item, false) }}
                >
                  <AppleIcon name="play" size={16} color={palette.ink} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.iconBtn}
                  activeOpacity={0.6}
                  onPress={() => { void handleQuickPlayRule(item, true) }}
                >
                  <AppleIcon name="shuffle" size={17} color={palette.inkSub} />
                </TouchableOpacity>
                {!item.builtin
                  ? (
                    <TouchableOpacity
                      style={styles.iconBtn}
                      activeOpacity={0.6}
                      onPress={() => { playQueueEngine.deleteCustomSmartRule(item.id) }}
                    >
                      <AppleIcon name="trash" size={17} color={palette.accent} />
                    </TouchableOpacity>
                    )
                  : null}
              </View>
            </View>
          )
        }}
      />
    </View>
  )
}))

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  spacer: {
    flex: 1,
  },
  ruleListContent: {
    paddingTop: 2,
    paddingBottom: 14,
    gap: 7,
  },
  ruleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 58,
    borderRadius: 13,
    paddingLeft: 12,
    paddingRight: 8,
  },
  ruleMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    height: '100%',
  },
  ruleIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  ruleTextBox: {
    flex: 1,
    minWidth: 0,
    paddingRight: 4,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
    paddingBottom: 6,
  },
  detailActions: {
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
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    paddingVertical: 4,
    marginRight: 8,
  },
  backText: {
    marginLeft: 6,
    fontWeight: '700',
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
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBtn: {
    width: 36,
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
  formContent: {
    paddingTop: 2,
    paddingBottom: 20,
    gap: 10,
  },
  formHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  saveBtn: {
    width: 32,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 36,
    fontSize: 13,
  },
  optionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  optionChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 14,
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  limitInput: {
    width: 60,
    height: 32,
    borderRadius: 10,
    paddingHorizontal: 8,
    fontSize: 13,
    textAlign: 'center',
  },
})
