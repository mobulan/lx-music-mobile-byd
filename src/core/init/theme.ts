import { AppState } from 'react-native'
import { getIsSupportedAutoTheme, onAppearanceChange } from '@/utils/tools'
import { getLowBeamState, getSystemColorScheme } from '@/utils/nativeModules/utils'
import { setShouldUseDarkColors, applyTheme } from '@/core/theme'
import { getTheme } from '@/theme/themes/index'
import settingState from '@/store/setting/state'
import StatusBar from '@/components/common/StatusBar'

const pickScheme = (
  system: string,
  activity: string,
  app: string,
  nightMode: number,
): 'dark' | 'light' | 'unknown' => {
  for (const val of [system, activity, app]) {
    if (val === 'dark' || val === 'light') return val
  }
  if (nightMode === 2) return 'dark'
  if (nightMode === 1) return 'light'
  return 'unknown'
}

const readSystemScheme = async(): Promise<'dark' | 'light' | 'unknown'> => {
  try {
    const info = await getSystemColorScheme()
    const resolved = pickScheme(info.system, info.activity, info.app, info.nightMode)
    console.log('[theme] scheme sys=', info.system, 'act=', info.activity, 'app=', info.app, 'nightMode=', info.nightMode, '=>', resolved)
    return resolved
  } catch {
    return 'unknown'
  }
}

const readLowBeamScheme = async(): Promise<'dark' | 'light' | null> => {
  try {
    const beam = await getLowBeamState()
    console.log('[theme] lowBeam=', beam.state, 'raw=', beam.raw, 'available=', beam.available)
    if (beam.state === 'on') return 'dark'
    if (beam.state === 'off') return 'light'
  } catch (err) {
    console.log('[theme] read low beam failed', err)
  }
  return null
}

export const refreshAutoTheme = async() => {
  const beamScheme = await readLowBeamScheme()
  let scheme: 'dark' | 'light'
  if (beamScheme) {
    scheme = beamScheme
  } else {
    const sysScheme = await readSystemScheme()
    if (sysScheme === 'dark' || sysScheme === 'light') {
      scheme = sysScheme
    } else {
      const hour = new Date().getHours()
      scheme = (hour >= 19 || hour < 6) ? 'dark' : 'light'
    }
    console.log('[theme] beam unavailable, fallback scheme=', scheme)
  }

  setShouldUseDarkColors(scheme === 'dark')
  if (settingState.setting['common.isAutoTheme']) {
    void getTheme().then(applyTheme)
  }
}

let pollTimer: ReturnType<typeof setInterval> | null = null

export default async(setting: LX.AppSetting) => {
  if (getIsSupportedAutoTheme()) {
    await refreshAutoTheme()

    onAppearanceChange(() => {
      if (settingState.setting['common.isAutoTheme']) {
        void refreshAutoTheme()
      }
    })

    AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && settingState.setting['common.isAutoTheme']) {
        void refreshAutoTheme()
      }
    })

    if (pollTimer) clearInterval(pollTimer)
    pollTimer = setInterval(() => {
      if (settingState.setting['common.isAutoTheme']) {
        void refreshAutoTheme()
      }
    }, 5000)
  }

  applyTheme(await getTheme())

  global.state_event.on('themeUpdated', (theme) => {
    StatusBar.setBarStyle(theme.isDark ? 'light-content' : 'dark-content')
  })
}
