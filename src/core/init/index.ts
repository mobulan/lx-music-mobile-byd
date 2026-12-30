import { initSetting, showPactModal } from '@/core/common'
import registerPlaybackService from '@/plugins/player/service'
import initTheme from './theme'
import initI18n from './i18n'
import initUserApi from './userApi'
import initPlayer from './player'
import dataInit from './dataInit'
import initSync from './sync'
import initCommonState from './common'
import { initDeeplink } from './deeplink'
import { initVoiceCommand } from './voice'
import { initAudioGuard } from './audioGuard'
import { initPlayQueuePlugin } from '@/plugins/playQueue'
import { initLoudnessPlugin } from '@/plugins/loudness'
import { initSourceSpeedtest, scheduleStartupSpeedtest } from '@/core/sourceSpeedtest'
import { applyEqualizerFromSetting } from '@/core/eq'
import { setApiSource } from '@/core/apiSource'
import commonActions from '@/store/common/action'
import settingState from '@/store/setting/state'
import { checkUpdate } from '@/core/version'
import { bootLog } from '@/utils/bootLog'
import { cheatTip } from '@/utils/tools'

let isFirstPush = true
let isVoiceInited = false
const handlePushedHomeScreen = async() => {
  if (!isVoiceInited) {
    isVoiceInited = true
    void initVoiceCommand()
  }
  await cheatTip()
  if (settingState.setting['common.isAgreePact']) {
    if (isFirstPush) {
      isFirstPush = false
      void checkUpdate()
      void initDeeplink()
    }
  } else {
    if (isFirstPush) isFirstPush = false
    showPactModal()
  }
}

let isInited = false
export default async() => {
  if (isInited) return handlePushedHomeScreen
  bootLog('Initing...')
  commonActions.setFontSize(global.lx.fontSize)
  bootLog('Font size changed.')
  const setting = await initSetting()
  bootLog('Setting inited.')
  // console.log(setting)

  await initTheme(setting)
  bootLog('Theme inited.')
  await initI18n(setting)
  bootLog('I18n inited.')

  await initUserApi(setting)
  bootLog('User Api inited.')
  await initSourceSpeedtest()
  bootLog('Source Speedtest inited.')

  setApiSource(setting['common.apiSource'])
  bootLog('Api inited.')

  await dataInit(setting)
  bootLog('Data inited.')
  registerPlaybackService()
  bootLog('Playback Service Registered.')
  await initPlayQueuePlugin()
  bootLog('Play Queue Plugin inited.')
  await initLoudnessPlugin()
  await initPlayer(setting)
  initAudioGuard()
  applyEqualizerFromSetting(setting['player.equalizerEnabled'], setting['player.equalizerBands'])
  bootLog('Player inited.')
  await initCommonState(setting)
  bootLog('Common State inited.')

  void initSync(setting)
  bootLog('Sync inited.')
  scheduleStartupSpeedtest()

  // syncSetting()

  isInited ||= true

  return handlePushedHomeScreen
}
