import { AppState, NativeEventEmitter, NativeModules } from 'react-native'

const { UtilsModule } = NativeModules

export const exitApp = UtilsModule.exitApp

export const getSupportedAbis = UtilsModule.getSupportedAbis

export interface LowBeamState {
  state: 'on' | 'off' | 'unknown'
  raw: number
  available: boolean
}

export interface SystemColorSchemeInfo {
  system: 'dark' | 'light' | 'unknown'
  app: 'dark' | 'light' | 'unknown'
  activity: 'dark' | 'light' | 'unknown'
  systemMask: number
  appMask: number
  activityMask: number
  nightMode: number
}

export const getLowBeamState = async(): Promise<LowBeamState> => {
  if (!UtilsModule?.getLowBeamState) {
    return { state: 'unknown', raw: -2147483648, available: false }
  }
  return UtilsModule.getLowBeamState()
}

export const getSystemColorScheme = async(): Promise<SystemColorSchemeInfo> => {
  if (!UtilsModule?.getSystemColorScheme) {
    return { system: 'unknown', app: 'unknown', activity: 'unknown', systemMask: 0, appMask: 0, activityMask: 0, nightMode: -1 }
  }
  return UtilsModule.getSystemColorScheme()
}

export const installApk = (filePath: string, fileProviderAuthority: string) => UtilsModule.installApk(filePath, fileProviderAuthority)


export const screenkeepAwake = () => {
  if (global.lx.isScreenKeepAwake) return
  global.lx.isScreenKeepAwake = true
  UtilsModule.screenkeepAwake()
}
export const screenUnkeepAwake = () => {
  // console.log('screenUnkeepAwake')
  if (!global.lx.isScreenKeepAwake) return
  global.lx.isScreenKeepAwake = false
  UtilsModule.screenUnkeepAwake()
}

export const getWIFIIPV4Address = UtilsModule.getWIFIIPV4Address as () => Promise<string>

export const getDeviceName = async(): Promise<string> => {
  return UtilsModule.getDeviceName().then((deviceName: string) => deviceName || 'Unknown')
}

export const isNotificationsEnabled = UtilsModule.isNotificationsEnabled as () => Promise<boolean>

export const requestNotificationPermission = async() => new Promise<boolean>((resolve) => {
  let subscription = AppState.addEventListener('change', (state) => {
    if (state != 'active') return
    subscription.remove()
    setTimeout(() => {
      void isNotificationsEnabled().then(resolve)
    }, 1000)
  })
  UtilsModule.openNotificationPermissionActivity().then((result: boolean) => {
    if (result) return
    subscription.remove()
    resolve(false)
  })
})

export const shareText = async(shareTitle: string, title: string, text: string): Promise<void> => {
  UtilsModule.shareText(shareTitle, title, text)
}

export const getSystemLocales = async(): Promise<string> => {
  return UtilsModule.getSystemLocales()
}

export const onScreenStateChange = (handler: (state: 'ON' | 'OFF') => void): () => void => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  const eventEmitter = new NativeEventEmitter(UtilsModule)
  const eventListener = eventEmitter.addListener('screen-state', event => {
    handler(event.state as 'ON' | 'OFF')
  })

  return () => {
    eventListener.remove()
  }
}

export const getWindowSize = async(): Promise<{ width: number, height: number }> => {
  return UtilsModule.getWindowSize()
}

export const getDisplaySize = async(): Promise<{
  widthPx: number
  heightPx: number
  density: number
  fontScale: number
}> => {
  if (typeof UtilsModule.getDisplaySize === 'function') {
    return UtilsModule.getDisplaySize()
  }
  return { widthPx: 0, heightPx: 0, density: 0, fontScale: 1 }
}

export const writeFileAtomic = async(path: string, content: string): Promise<boolean> => {
  if (typeof UtilsModule.writeFileAtomic === 'function') {
    return UtilsModule.writeFileAtomic(path, content)
  }
  return false
}

export const onWindowSizeChange = (handler: (size: { width: number, height: number }) => void): () => void => {
  UtilsModule.listenWindowSizeChanged()
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  const eventEmitter = new NativeEventEmitter(UtilsModule)
  const eventListener = eventEmitter.addListener('screen-size-changed', event => {
    handler(event as { width: number, height: number })
  })

  return () => {
    eventListener.remove()
  }
}

export const cascadeScrollLyric = (
  scrollViewTag: number,
  linesBoxTag: number,
  targetIndex: number,
  anchorRatio = 0.22,
  animate = true,
): boolean => {
  if (typeof UtilsModule?.cascadeScrollLyric === 'function') {
    UtilsModule.cascadeScrollLyric(scrollViewTag, linesBoxTag, targetIndex, anchorRatio, animate)
    return true
  }
  return false
}

export const cancelCascadeScrollLyric = (linesBoxTag: number, immediate = false): void => {
  if (typeof UtilsModule?.cancelCascadeScrollLyric === 'function') {
    UtilsModule.cancelCascadeScrollLyric(linesBoxTag, immediate)
  }
}

export const isIgnoringBatteryOptimization = async(): Promise<boolean> => {
  return UtilsModule.isIgnoringBatteryOptimization()
}

export const requestIgnoreBatteryOptimization = async() => new Promise<boolean>((resolve) => {
  let subscription = AppState.addEventListener('change', (state) => {
    if (state != 'active') return
    subscription.remove()
    setTimeout(() => {
      void isIgnoringBatteryOptimization().then(resolve)
    }, 1000)
  })
  UtilsModule.requestIgnoreBatteryOptimization().then((result: boolean) => {
    if (result) return
    subscription.remove()
    resolve(false)
  })
})
