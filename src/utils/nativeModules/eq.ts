import { NativeModules } from 'react-native'

const { EqModule } = NativeModules

export const applyNativeEqualizer = (enabled: boolean, bands: number[], frequencies: readonly number[]) => {
  try {
    EqModule?.applyEqualizer?.(enabled, bands, [...frequencies])
  } catch {}
}

export const destroyNativeEqualizer = () => {
  try {
    EqModule?.destroy?.()
  } catch {}
}
