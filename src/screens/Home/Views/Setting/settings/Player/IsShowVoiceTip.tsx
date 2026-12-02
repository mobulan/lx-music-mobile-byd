import { memo } from 'react'
import { View } from 'react-native'
import CheckBoxItem from '../../components/CheckBoxItem'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { setVoiceTipEnabled } from '@/utils/nativeModules/voice'

export default memo(() => {
  const t = useI18n()
  const isShowVoiceTip = useSettingValue('player.isShowVoiceTip')
  const onChange = (checked: boolean) => {
    updateSetting({ 'player.isShowVoiceTip': checked })
    setVoiceTipEnabled(checked)
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={isShowVoiceTip} onChange={onChange} label={t('setting_player_show_voice_tip')} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
