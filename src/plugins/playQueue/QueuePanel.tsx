import { memo, useState } from 'react'
import { TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import QueueTabView from './QueueTabView'
import HistoryTabView from './HistoryTabView'
import AllSongsTabView from './AllSongsTabView'
import SmartListsTabView from './SmartListsTabView'
import type { QueuePanelTab } from './types'

const TABS: Array<{ id: QueuePanelTab, label: string, compactLabel: string }> = [
  { id: 'queue', label: '播放队列', compactLabel: '队列' },
  { id: 'history', label: '播放历史', compactLabel: '历史' },
  { id: 'all', label: '全部歌曲', compactLabel: '全部' },
  { id: 'smart', label: '智能列表', compactLabel: '智能' },
]

export interface QueuePanelProps {
  initialTab?: QueuePanelTab
  compact?: boolean
  onClose?: () => void
}

export default memo(({ initialTab = 'queue', compact = false, onClose }: QueuePanelProps) => {
  const theme = useTheme()
  const [tab, setTab] = useState<QueuePanelTab>(initialTab)

  return (
    <View style={{ ...styles.container, backgroundColor: theme['c-content-background'] }}>
      <View style={{ ...styles.tabBar, borderBottomColor: theme['c-border-background'] }}>
        {TABS.map(item => {
          const active = tab === item.id
          return (
            <TouchableOpacity
              key={item.id}
              style={{
                ...styles.tabBtn,
                borderBottomColor: active ? theme['c-primary'] : 'transparent',
              }}
              activeOpacity={0.65}
              onPress={() => { setTab(item.id) }}
            >
              <Text
                size={compact ? 13 : 14}
                color={active ? theme['c-primary'] : theme['c-font-label']}
                numberOfLines={1}
              >
                {compact ? item.compactLabel : item.label}
              </Text>
            </TouchableOpacity>
          )
        })}
        {onClose
          ? (
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.6}>
              <Icon name="close" size={14} color={theme['c-font-label']} />
            </TouchableOpacity>
            )
          : null}
      </View>

      <View style={styles.body}>
        {tab === 'queue' ? <QueueTabView compact={compact} /> : null}
        {tab === 'history' ? <HistoryTabView compact={compact} /> : null}
        {tab === 'all' ? <AllSongsTabView active={tab === 'all'} compact={compact} /> : null}
        {tab === 'smart' ? <SmartListsTabView active={tab === 'smart'} compact={compact} /> : null}
      </View>
    </View>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
    overflow: 'hidden',
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingHorizontal: 6,
    height: 44,
  },
  tabBtn: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    paddingHorizontal: 4,
  },
  closeBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
  },
})
