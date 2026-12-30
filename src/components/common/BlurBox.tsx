import { memo, type ReactNode } from 'react'
import { Platform, requireNativeComponent, type StyleProp, UIManager, View, type ViewProps, type ViewStyle } from 'react-native'

export interface BlurBoxProps extends ViewProps {
  blurRadius?: number
  style?: StyleProp<ViewStyle>
  children?: ReactNode
}

const HAS_NATIVE_BLUR_MANAGER =
  Platform.OS === 'android' &&
  Number(Platform.Version) >= 31 &&
  UIManager.getViewManagerConfig?.('BYDBlurBox') != null

const NativeBlurBox = HAS_NATIVE_BLUR_MANAGER
  ? requireNativeComponent<BlurBoxProps>('BYDBlurBox')
  : null

/**
 * Hardware-accelerated GPU blur container using Android 12+ RenderEffect (TileMode.DECAL).
 * Keeps the native view mounted across blurRadius=0 <-> blurRadius>0 transitions
 * to avoid child remount flicker; falls back cleanly to <View> on API <= 30 or missing manager.
 */
export const BlurBox = memo(({
  blurRadius = 0,
  style,
  children,
  ...rest
}: BlurBoxProps) => {
  if (NativeBlurBox) {
    const safeRadius = Number.isFinite(blurRadius) && blurRadius > 0.15 ? blurRadius : 0
    return (
      <NativeBlurBox blurRadius={safeRadius} style={style} {...rest}>
        {children}
      </NativeBlurBox>
    )
  }
  return (
    <View style={style} {...rest}>
      {children}
    </View>
  )
})

export const isHardwareBlurSupported = HAS_NATIVE_BLUR_MANAGER
