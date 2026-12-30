import { Dimensions, PixelRatio, StatusBar } from 'react-native'
import {
  getDisplaySize as getDisplaySizeRaw,
  getWindowSize as getWindowSizeRaw,
} from './nativeModules/utils'
// import { log } from './log'

export type SizeHandler = (size: { width: number, height: number }) => void

export interface DisplayMetricsInfo {
  width: number
  height: number
  widthPx: number
  heightPx: number
  density: number
}

const getFallbackScreenMetrics = (): DisplayMetricsInfo => {
  const screen = Dimensions.get('screen')
  const density = (screen.scale > 0 ? screen.scale : PixelRatio.get()) || 1
  const width = Math.round(screen.width || 0)
  const height = Math.round(screen.height || 0)
  return {
    width,
    height,
    widthPx: Math.round(width * density),
    heightPx: Math.round(height * density),
    density,
  }
}

export const getWindowSize = async() => {
  return getWindowSizeRaw().then((size) => {
    const scale = Dimensions.get('window').scale || PixelRatio.get() || 1
    size.width = size.width / scale
    size.height = size.height / scale
    return size
  })
}

export const getDisplayMetricsNative = async(): Promise<DisplayMetricsInfo> => {
  const fallback = getFallbackScreenMetrics()
  try {
    const raw = await getDisplaySizeRaw()
    const density = (raw.density > 0 ? raw.density : fallback.density) || 1
    const rawArea = (raw.widthPx || 0) * (raw.heightPx || 0)
    const fallbackArea = fallback.widthPx * fallback.heightPx
    const useRaw = rawArea >= fallbackArea && raw.widthPx > 0 && raw.heightPx > 0
    const widthPx = useRaw ? raw.widthPx : fallback.widthPx
    const heightPx = useRaw ? raw.heightPx : fallback.heightPx
    if (widthPx > 0 && heightPx > 0) {
      return {
        width: Math.round(widthPx / density),
        height: Math.round(heightPx / density),
        widthPx,
        heightPx,
        density,
      }
    }
  } catch {}
  return fallback
}

let dimensionsSubRegistered = false

const initialDisplayMetrics: DisplayMetricsInfo = {
  width: 0,
  height: 0,
  widthPx: 0,
  heightPx: 0,
  density: 0,
}

export const windowSizeTools = {
  size: {
    width: 0,
    height: 0,
  },
  displayMetrics: initialDisplayMetrics,
  listeners: [] as SizeHandler[],
  getSize() {
    return this.size
  },
  getDisplayMetrics(): DisplayMetricsInfo {
    const fallback = getFallbackScreenMetrics()
    if (this.displayMetrics.widthPx > 0 && this.displayMetrics.heightPx > 0) {
      const curDensity = this.displayMetrics.density > 0 ? this.displayMetrics.density : (PixelRatio.get() || 1)
      const dmArea = this.displayMetrics.widthPx * this.displayMetrics.heightPx
      const fbArea = fallback.widthPx * fallback.heightPx
      const useStored = dmArea >= fbArea
      const widthPx = useStored ? this.displayMetrics.widthPx : fallback.widthPx
      const heightPx = useStored ? this.displayMetrics.heightPx : fallback.heightPx
      return {
        width: Math.round(widthPx / curDensity),
        height: Math.round(heightPx / curDensity),
        widthPx,
        heightPx,
        density: curDensity,
      }
    }
    return fallback
  },
  onSizeChanged(handler: SizeHandler) {
    this.listeners.push(handler)

    return () => {
      const idx = this.listeners.indexOf(handler)
      if (idx >= 0) this.listeners.splice(idx, 1)
    }
  },
  async init() {
    const [size, displayMetrics] = await Promise.all([
      getWindowSize().catch(() => ({ width: 0, height: 0 })),
      getDisplayMetricsNative(),
    ])
    this.displayMetrics = displayMetrics

    if (size.width > 100 && size.height > 100) {
      this.size = {
        width: Math.round(size.width),
        height: Math.round(size.height),
      }
    } else {
      const window = Dimensions.get('window')
      if (window.width > 100 && window.height > 100) {
        this.size = {
          width: Math.round(window.width),
          height: Math.round(window.height) + (StatusBar.currentHeight ?? 0),
        }
      } else {
        this.size = {
          width: displayMetrics.width,
          height: displayMetrics.height,
        }
      }
    }

    if (!dimensionsSubRegistered) {
      dimensionsSubRegistered = true
      Dimensions.addEventListener('change', () => {
        void getDisplayMetricsNative().then((dm) => {
          if (dm.widthPx > 0 && dm.heightPx > 0) {
            this.displayMetrics = dm
          }
        })
      })
    }

    return this.size
  },
  setWindowSize(width: number, height: number) {
    this.size = {
      width: Math.round(width),
      height: Math.round(height),
    }
    for (const handler of this.listeners) handler(this.size)
  },
}
