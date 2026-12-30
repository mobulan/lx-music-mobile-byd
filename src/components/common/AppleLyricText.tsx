import { memo } from 'react'
import {
  Platform,
  requireNativeComponent,
  UIManager,
  type ViewProps,
} from 'react-native'
import Text from '@/components/common/Text'

interface NativeAppleLyricTextProps extends ViewProps {
  text: string
  fontSize: number
  lineHeight: number
  fontBold?: boolean
  textAlign?: 'left' | 'center' | 'right'
  liftDp?: number
  activeColor?: string
  inactiveColor?: string
  glowColor?: string
  isActive?: boolean
  isPlaying?: boolean
  lineDurationMs?: number
  playbackRate?: number
  progressSync?: string
  wordTimings?: string
}

export const isNativeLyricSweepSupported =
  Platform.OS === 'android' &&
  UIManager.getViewManagerConfig?.('BYDLyricText') != null

const NativeAppleLyricText = isNativeLyricSweepSupported
  ? requireNativeComponent<NativeAppleLyricTextProps>('BYDLyricText')
  : null

export interface AppleLyricTextProps {
  text: string
  /** Scaled dp font size (pass setSpText(size) so it matches Text exactly) */
  fontSizeDp: number
  /** Original unscaled Text size prop for fallback rendering */
  fallbackTextSize: number
  lineHeightDp: number
  fontBold?: boolean
  textAlign?: 'left' | 'center' | 'right'
  liftDp?: number
  activeColor: string
  inactiveColor: string
  glowColor: string
  isActive: boolean
  isPlaying: boolean
  lineDurationMs: number
  playbackRate: number
  progressSync: string
  wordTimings?: string
}

export const AppleLyricText = memo(({
  text,
  fontSizeDp,
  fallbackTextSize,
  lineHeightDp,
  fontBold = true,
  textAlign = 'left',
  liftDp = 2.0,
  activeColor,
  inactiveColor,
  glowColor,
  isActive,
  isPlaying,
  lineDurationMs,
  playbackRate,
  progressSync,
  wordTimings = '',
}: AppleLyricTextProps) => {
  if (!NativeAppleLyricText) {
    return (
      <Text
        size={fallbackTextSize}
        color={isActive ? activeColor : inactiveColor}
        style={{
          fontWeight: fontBold ? '700' : '600',
          lineHeight: lineHeightDp,
          textAlign,
        }}
        textBreakStrategy="simple"
      >
        {text}
      </Text>
    )
  }

  return (
    <NativeAppleLyricText
      text={text}
      fontSize={fontSizeDp}
      lineHeight={lineHeightDp}
      fontBold={fontBold}
      textAlign={textAlign}
      liftDp={liftDp}
      activeColor={activeColor}
      inactiveColor={inactiveColor}
      glowColor={glowColor}
      isActive={isActive}
      isPlaying={isPlaying}
      lineDurationMs={lineDurationMs}
      playbackRate={playbackRate}
      progressSync={progressSync}
      wordTimings={wordTimings}
      style={{ width: '100%' }}
    />
  )
})
