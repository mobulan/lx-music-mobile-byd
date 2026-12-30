import { memo, useCallback } from 'react'
import { TouchableOpacity, View } from 'react-native'
import CheckBoxItem from '../../components/CheckBoxItem'
import Text from '@/components/common/Text'
import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { loudnessEngine, useLoudnessStatus, type LoudnessMode } from '@/plugins/loudness'

const MODES: Array<{ id: LoudnessMode, label: string }> = [
  { id: 'playlist', label: '列表完整曲目自适应' },
  { id: 'standard', label: 'Apple 标准 (-16 LUFS)' },
]

export default memo(() => {
  const theme = useTheme()
  const enabled = useSettingValue('player.isEnableVolumeLeveling')
  const mode = useSettingValue('player.volumeLevelingMode')
  const isAudioOffload = useSettingValue('player.isEnableAudioOffload')
  const status = useLoudnessStatus()

  const handleToggle = useCallback((checked: boolean) => {
    updateSetting({ 'player.isEnableVolumeLeveling': checked })
    if (checked && isAudioOffload) {
      toast('已开启音量平衡，建议关闭硬件音频卸载以生效')
    }
  }, [isAudioOffload])

  const handleSelectMode = useCallback((nextMode: LoudnessMode) => {
    if (nextMode === mode) return
    updateSetting({ 'player.volumeLevelingMode': nextMode })
  }, [mode])

  const handleRescan = useCallback(() => {
    void loudnessEngine.clearCacheAndRescan()
    toast('已重置响度缓存，正在后台重新分析完整曲目')
  }, [])

  const gainLabel = status.currentTrackLufs != null
    ? `${status.appliedGainDb >= 0 ? '+' : ''}${status.appliedGainDb.toFixed(1)} dB`
    : (status.isScanning ? '分析中…' : '0.0 dB')

  const primaryFg = theme.isDark ? '#181818' : '#ffffff'

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={enabled}
        onChange={handleToggle}
        label="无损音量平衡 (EBU R128)"
        helpDesc="基于完整曲目响度与峰值余量 (-0.5 dBFS) 进行 64-bit 纯线性增益均衡，不使用动态压缩或限幅，保留原始音质动态范围；默认按当前播放列表完整歌曲中位数自动对齐音量。"
      />

      {enabled
        ? (
          <View style={styles.detailBox}>
            <View style={styles.modeRow}>
              {MODES.map(item => {
                const active = mode === item.id
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[
                      styles.modeChip,
                      { backgroundColor: active ? theme['c-primary'] : theme['c-button-background'] },
                    ]}
                    activeOpacity={0.7}
                    onPress={() => { handleSelectMode(item.id) }}
                  >
                    <Text size={12} color={active ? primaryFg : theme['c-button-font']}>
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                )
              })}
            </View>

            <View style={styles.statusRow}>
              <Text size={12} color={theme['c-font-label']} style={styles.statusText}>
                {`基准 ${status.targetLufs.toFixed(1)} LUFS · 本曲 ${gainLabel} · 已分析 ${status.analyzedCount}/${status.totalLocalCount} 首`}
              </Text>
              <TouchableOpacity
                style={[styles.rescanBtn, { backgroundColor: theme['c-button-background'] }]}
                activeOpacity={0.65}
                onPress={handleRescan}
              >
                <Text size={11.5} color={theme['c-button-font']}>重新分析</Text>
              </TouchableOpacity>
            </View>
          </View>
          )
        : null}
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
  detailBox: {
    paddingLeft: 28,
    paddingRight: 15,
    paddingTop: 4,
    paddingBottom: 8,
    gap: 8,
  },
  modeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  modeChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 14,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusText: {
    flex: 1,
  },
  rescanBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
})
