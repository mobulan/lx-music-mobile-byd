/**
 * Created by qianxin on 17/6/1.
 * 屏幕工具类
 * ui设计基准,iphone 6
 * width:375
 * height:667
 *
 * BYD 车机修复：
 * 1. 始终基于物理全屏分辨率（DisplayMetrics）动态计算 dp 缩放，避免车机重启时在三分屏/未布局小窗口启动导致字号与 UI 永久塌缩；
 * 2. 统一在 dp 空间内按上限 1.3x 缩放（配合 Text/Icon 默认 allowFontScaling=false），
 *    杜绝低密度车机（1.5x）物理像素放大至 1.92x 溢出三分屏或高密度手机缩水。
 */
import { Dimensions } from 'react-native'
import { windowSizeTools } from './windowSizeTools'

// 高保真的宽度和高度
const designWidth = 375.0
const designHeight = 667.0
const MAX_DP_SCALE = 1.3

const getDisplayScaleMetrics = () => {
  const dm = windowSizeTools.getDisplayMetrics()
  const rnScreen = Dimensions.get('screen')

  const dmShortDp = dm.width > 0 && dm.height > 0 ? Math.min(dm.width, dm.height) : 0
  const dmLongDp = dm.width > 0 && dm.height > 0 ? Math.max(dm.width, dm.height) : 0
  const rnW = Math.round(rnScreen.width || 0)
  const rnH = Math.round(rnScreen.height || 0)
  const rnShortDp = rnW > 0 && rnH > 0 ? Math.min(rnW, rnH) : 0
  const rnLongDp = rnW > 0 && rnH > 0 ? Math.max(rnW, rnH) : 0

  const shortDp = Math.max(designWidth, dmShortDp, rnShortDp)
  const longDp = Math.max(designHeight, dmLongDp, rnLongDp)
  const dpScale = Math.min(shortDp / designWidth, longDp / designHeight, MAX_DP_SCALE)

  const rawUserFont = global.lx?.fontSize
  const userFontSize = typeof rawUserFont === 'number' && Number.isFinite(rawUserFont) && rawUserFont >= 0.7 && rawUserFont <= 1.6
    ? rawUserFont
    : 1

  return {
    dpScale,
    userFontSize,
  }
}

/**
 * 设置text
 * @param size  px
 * @returns dp
 */
export function getTextSize(size: number) {
  const { dpScale } = getDisplayScaleMetrics()
  return Math.floor(size * dpScale)
}

export function setSpText(size: number) {
  const { userFontSize } = getDisplayScaleMetrics()
  return getTextSize(size) * userFontSize
}

/**
 * 设置高度
 * @param size  px
 * @returns dp
 */
export function scaleSizeH(size: number) {
  const { dpScale, userFontSize } = getDisplayScaleMetrics()
  return Math.floor(size * dpScale) * userFontSize
}

/**
 * 设置宽度
 * @param size  px
 * @returns dp
 */
export function scaleSizeW(size: number) {
  const { dpScale, userFontSize } = getDisplayScaleMetrics()
  return Math.floor(size * dpScale) * userFontSize
}

export const scaleSizeWR = (size: number) => {
  return size * 2 - scaleSizeW(size)
}

export const scaleSizeHR = (size: number) => {
  return size * 2 - scaleSizeH(size)
}

export const scaleSizeAbsHR = (size: number) => {
  const { dpScale } = getDisplayScaleMetrics()
  return size * 2 - Math.floor(size * dpScale)
}
