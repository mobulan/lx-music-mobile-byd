import { memo, useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import Slider from '@react-native-community/slider'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import CheckBox from '@/components/common/CheckBox'
import SettingButton from '../../components/Button'
import SubTitle from '../../components/SubTitle'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import {
  EQ_CUSTOM_ID,
  EQ_FREQUENCIES,
  EQ_MAX_DB,
  EQ_MIN_DB,
  EQ_PRESETS,
  EQ_STEP,
  applyEqualizerFromSetting,
  normalizeBands,
} from '@/core/eq'

const formatFreq = (hz: number) => (hz >= 1000 ? `${hz / 1000}kHz` : `${hz}Hz`)

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const dialogRef = useRef<DialogType>(null)
  const [visible, setVisible] = useState(false)

  const enabled = useSettingValue('player.equalizerEnabled')
  const preset = useSettingValue('player.equalizerPreset')
  const bandsRaw = useSettingValue('player.equalizerBands')
  const bands = normalizeBands(bandsRaw)

  const handleOpen = () => {
    setVisible(true)
    requestAnimationFrame(() => {
      dialogRef.current?.setVisible(true)
    })
  }

  const handleClose = () => {
    dialogRef.current?.setVisible(false)
    setVisible(false)
  }

  const handleToggle = (nextEnabled: boolean) => {
    updateSetting({ 'player.equalizerEnabled': nextEnabled })
    applyEqualizerFromSetting(nextEnabled, bands)
  }

  const handlePreset = (id: string, nextBands: number[]) => {
    updateSetting({
      'player.equalizerPreset': id,
      'player.equalizerBands': [...nextBands],
    })
    applyEqualizerFromSetting(enabled, nextBands)
  }

  const handleBandChange = (index: number, value: number) => {
    const next = [...bands]
    next[index] = Math.round(value)
    updateSetting({
      'player.equalizerPreset': EQ_CUSTOM_ID,
      'player.equalizerBands': next,
    })
    applyEqualizerFromSetting(enabled, next)
  }

  const handleReset = () => {
    const flat = EQ_PRESETS[0].bands
    handlePreset('flat', flat)
  }

  return (
    <SubTitle title={t('eq_title')}>
      <View style={styles.row}>
        <SettingButton onPress={handleOpen}>
          {t('eq_title')}{enabled ? ' (ON)' : ''}
        </SettingButton>
      </View>
      {visible ? (
        <Dialog ref={dialogRef} bgHide={false} onHide={() => setVisible(false)}>
          <View style={styles.modalContent}>
            <Text size={16} style={styles.modalTitle}>{t('eq_title')}</Text>
            <View style={styles.enableRow}>
              <CheckBox check={enabled} onChange={handleToggle} label={t('eq_enable')} />
              <Button style={{ ...styles.smallBtn, backgroundColor: theme['c-button-background'] }} onPress={handleReset}>
                <Text size={13} color={theme['c-button-font']}>{t('eq_reset')}</Text>
              </Button>
            </View>
            <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
              <View style={styles.presets}>
                {EQ_PRESETS.map(p => {
                  const active = preset === p.id
                  return (
                    <Button
                      key={p.id}
                      style={{
                        ...styles.presetBtn,
                        backgroundColor: active ? theme['c-primary'] : theme['c-button-background'],
                      }}
                      onPress={() => handlePreset(p.id, p.bands)}
                    >
                      <Text size={12} color={active ? '#ffffff' : theme['c-button-font']}>
                        {/* @ts-expect-error dynamic preset i18n key */}
                        {t(`eq_preset_${p.id}`)}
                      </Text>
                    </Button>
                  )
                })}
              </View>
              {EQ_FREQUENCIES.map((freq, idx) => (
                <View key={freq} style={styles.bandRow}>
                  <Text size={12} style={styles.freqLabel}>{formatFreq(freq)}</Text>
                  <Slider
                    style={styles.slider}
                    minimumValue={EQ_MIN_DB}
                    maximumValue={EQ_MAX_DB}
                    step={EQ_STEP}
                    value={bands[idx]}
                    minimumTrackTintColor={theme['c-primary']}
                    maximumTrackTintColor={theme['c-border-background']}
                    thumbTintColor={theme['c-primary']}
                    onSlidingComplete={(val: number) => handleBandChange(idx, val)}
                  />
                  <Text size={12} style={styles.dbLabel}>
                    {bands[idx] > 0 ? `+${bands[idx]}` : `${bands[idx]}`} dB
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
          <View style={styles.footer}>
            <Button style={{ ...styles.closeBtn, backgroundColor: theme['c-button-background'] }} onPress={handleClose}>
              <Text size={14} color={theme['c-button-font']}>{t('close')}</Text>
            </Button>
          </View>
        </Dialog>
      ) : null}
    </SubTitle>
  )
})

const styles = createStyle({
  row: {
    flexDirection: 'row',
    marginTop: 5,
  },
  modalContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    maxHeight: 420,
  },
  modalTitle: {
    textAlign: 'center',
    marginBottom: 10,
  },
  enableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  smallBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 4,
  },
  scroll: {
    flexGrow: 0,
  },
  presets: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 10,
  },
  presetBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 4,
    marginRight: 6,
    marginBottom: 6,
  },
  bandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  freqLabel: {
    width: 48,
  },
  slider: {
    flex: 1,
    height: 32,
  },
  dbLabel: {
    width: 46,
    textAlign: 'right',
  },
  footer: {
    padding: 14,
  },
  closeBtn: {
    padding: 10,
    alignItems: 'center',
    borderRadius: 4,
  },
})
