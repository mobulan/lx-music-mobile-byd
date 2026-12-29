import { memo } from 'react'
import { View } from 'react-native'
import CheckBoxItem from '../../components/CheckBoxItem'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { syncAudioGuardEnabled } from '@/core/init/audioGuard'

export default memo(() => {
  const t = useI18n()
  const isEnableAudioGuard = useSettingValue('player.isEnableAudioGuard')
  const onChange = (checked: boolean) => {
    updateSetting({ 'player.isEnableAudioGuard': checked })
    syncAudioGuardEnabled(checked)
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isEnableAudioGuard}
        onChange={onChange}
        label={t('setting_player_audio_guard')}
        helpDesc={t('setting_player_audio_guard_tip')}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
