import { memo } from 'react'

import Section from '../../components/Section'
import IsSavePlayTime from './IsSavePlayTime'
import PlayHighQuality from './PlayHighQuality'
import IsHandleAudioFocus from './IsHandleAudioFocus'
import IsEnableAudioGuard from './IsEnableAudioGuard'
import IsEnableAudioOffload from './IsEnableAudioOffload'
import IsAutoCleanPlayedList from './IsAutoCleanPlayedList'
import IsShowBluetoothLyric from './IsShowBluetoothLyric'
import IsShowBluetoothFullLyric from './IsShowBluetoothFullLyric'
import IsFixedNotificationTitle from './IsFixedNotificationTitle'
import IsShowVoiceTip from './IsShowVoiceTip'
import Equalizer from './Equalizer'
import VolumeLeveling from './VolumeLeveling'
import IsShowNotificationImage from './IsShowNotificationImage'
import IsShowLyricTranslation from './IsShowLyricTranslation'
import IsShowLyricRoma from './IsShowLyricRoma'
import IsS2T from './IsS2T'
import MaxCache from './MaxCache'
import { useI18n } from '@/lang'


export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_player')}>
      <IsSavePlayTime />
      <IsAutoCleanPlayedList />
      <IsHandleAudioFocus />
      <IsEnableAudioGuard />
      <IsEnableAudioOffload />
      <IsFixedNotificationTitle />
      <IsShowBluetoothLyric />
      <IsShowBluetoothFullLyric />
      <IsShowVoiceTip />
      <IsShowNotificationImage />
      <IsShowLyricTranslation />
      <IsShowLyricRoma />
      <IsS2T />
      <Equalizer />
      <VolumeLeveling />
      <MaxCache />
      <PlayHighQuality />
    </Section>
  )
})
