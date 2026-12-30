import { memo } from 'react'
import {
  Platform,
  requireNativeComponent,
  StyleSheet,
  UIManager,
  View,
  type ViewProps,
} from 'react-native'

interface NativeFeatherGradientProps extends ViewProps {
  color?: string
  maxAlpha?: number
  direction?: 'bottomToTop' | 'topToBottom'
  featherRatio?: number
}

const hasNativeGradient =
  Platform.OS === 'android' &&
  UIManager.getViewManagerConfig?.('BYDFeatherGradient') != null

const NativeFeatherGradient = hasNativeGradient
  ? requireNativeComponent<NativeFeatherGradientProps>('BYDFeatherGradient')
  : null

export interface FeatherGradientProps extends ViewProps {
  color: string
  maxAlpha?: number
  direction?: 'bottomToTop' | 'topToBottom'
  featherRatio?: number
}

export const FeatherGradient = memo(({
  color,
  maxAlpha = 0.86,
  direction = 'bottomToTop',
  featherRatio = 0.68,
  style,
  ...rest
}: FeatherGradientProps) => {
  if (!NativeFeatherGradient) {
    return (
      <View
        {...rest}
        pointerEvents="none"
        style={[style, { backgroundColor: color, opacity: maxAlpha * 0.85 }]}
      />
    )
  }

  return (
    <View {...rest} pointerEvents="none" style={style}>
      <NativeFeatherGradient
        pointerEvents="none"
        color={color}
        maxAlpha={maxAlpha}
        direction={direction}
        featherRatio={featherRatio}
        style={StyleSheet.absoluteFill}
      />
    </View>
  )
})
