import { createIconSetFromIcoMoon } from 'react-native-vector-icons'
import appleMusicConfig from '@/resources/fonts/apple_music.json'
import { memo, type ComponentProps } from 'react'
import { type StyleProp, type TextStyle } from 'react-native'

const AppleMusicIconSet = createIconSetFromIcoMoon(
  appleMusicConfig,
  'apple_music',
  'apple_music.ttf',
)

export type AppleIconName =
  | 'back'
  | 'prev'
  | 'next'
  | 'tri-left'
  | 'tri-right'
  | 'play'
  | 'pause'
  | 'heart'
  | 'heart-fill'
  | 'more'
  | 'lyrics'
  | 'lyrics-fill'
  | 'queue'
  | 'shuffle'
  | 'repeat'
  | 'repeat-one'
  | 'order'
  | 'single-stop'
  | 'history'
  | 'sparkles'
  | 'drag'
  | 'plus'
  | 'settings'
  | 'trash'
  | 'reshuffle'
  | 'play-next'
  | 'pin-top'
  | 'arrow-up'
  | 'arrow-down'
  | 'chevron-down'
  | 'chevron-up'
  | 'chevron-right'
  | 'close'
  | 'search'
  | 'speed'
  | 'text-size'
  | 'timer'
  | 'comment'
  | 'check'

type BaseIconProps = Omit<ComponentProps<typeof AppleMusicIconSet>, 'name' | 'style'>

export interface AppleIconProps extends BaseIconProps {
  name: AppleIconName
  size?: number
  color?: string
  style?: StyleProp<TextStyle>
}

export const AppleIcon = memo(({
  name,
  size = 18,
  color = '#ffffff',
  style,
  allowFontScaling = false,
  ...props
}: AppleIconProps) => {
  return (
    <AppleMusicIconSet
      name={name}
      size={size}
      color={color}
      allowFontScaling={allowFontScaling}
      // @ts-expect-error react-native-vector-icons style typing
      style={style}
      {...props}
    />
  )
})
