import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'

const TILE_PALETTES = [
  ['#3B5B8A', '#E6EEF8'],
  ['#6B4C7A', '#F3EBF7'],
  ['#8A5A44', '#F9EFEA'],
  ['#3E6F64', '#E8F5F2'],
  ['#7B4A5E', '#F8EBF0'],
  ['#515C7C', '#ECEFF7'],
  ['#7A6340', '#F7F2E8'],
  ['#446B7A', '#E9F3F7'],
] as const

const pickTileColors = (seed: string): readonly [string, string] => {
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0
  }
  return TILE_PALETTES[Math.abs(hash) % TILE_PALETTES.length]
}

const getMonogram = (name: string): string => {
  const trimmed = (name || '').trim()
  if (!trimmed) return '♪'
  return trimmed.slice(0, 1).toUpperCase()
}

export default memo(({
  picUrl,
  name,
  size = 38,
  radius = 6,
}: {
  picUrl?: string | null
  name: string
  size?: number
  radius?: number
}) => {
  const [bg, fg] = useMemo(() => pickTileColors(name || 'lx'), [name])

  if (picUrl) {
    return (
      <View style={[styles.wrap, { width: size, height: size, borderRadius: radius, backgroundColor: bg }]}>
        <Image
          url={picUrl}
          resizeMode="cover"
          style={{ width: size, height: size, borderRadius: radius }}
        />
      </View>
    )
  }

  return (
    <View style={[styles.wrap, { width: size, height: size, borderRadius: radius, backgroundColor: bg }]}>
      <Text size={Math.round(size * 0.4)} color={fg} style={styles.mono}>
        {getMonogram(name)}
      </Text>
    </View>
  )
})

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  mono: {
    fontWeight: '700',
  },
})
