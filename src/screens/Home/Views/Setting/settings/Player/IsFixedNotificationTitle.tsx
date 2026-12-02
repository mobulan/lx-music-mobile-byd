import { memo } from 'react'
import { View } from 'react-native'
import CheckBoxItem from '../../components/CheckBoxItem'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { showRemoteLyric } from '@/core/desktopLyric'
import { setLastLyric, setLastLyricNext } from '@/core/player/playInfo'
import { updateNowPlayingTitles } from '@/plugins/player/utils'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const isFixed = useSettingValue('player.isFixedNotificationTitle')

  const handleChange = (checked: boolean) => {
    updateSetting({ 'player.isFixedNotificationTitle': checked })
    if (checked) {
      void showRemoteLyric(false)
      setLastLyric()
      setLastLyricNext()
      if (playerState.musicInfo.id) {
        void updateNowPlayingTitles({
          title: playerState.musicInfo.name,
          artist: playerState.musicInfo.singer ?? '',
          album: playerState.musicInfo.album ?? '',
          lyric: '',
        })
      }
    } else {
      if (settingState.setting['player.isShowBluetoothLyric']) {
        void showRemoteLyric(true)
      }
      if (settingState.setting['player.isShowBluetoothFullLyric'] && playerState.musicInfo.lrc) {
        void updateNowPlayingTitles({
          lyric: playerState.musicInfo.lrc,
        })
      }
    }
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isFixed}
        onChange={handleChange}
        label={t('setting_play_fixed_notification_title')}
      />
      <Text size={12} color={theme['c-500']} style={styles.tip}>
        {t('setting_play_fixed_notification_title_tip')}
      </Text>
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
  tip: {
    paddingLeft: 48,
    paddingRight: 10,
    marginTop: 2,
    lineHeight: 17,
  },
})
