import { useEffect, useState } from 'react'
import { loudnessEngine } from './engine'
import type { LoudnessStatusSnapshot } from './types'

export const useLoudnessStatus = (): LoudnessStatusSnapshot => {
  const [snap, setSnap] = useState<LoudnessStatusSnapshot>(() => loudnessEngine.getSnapshot())

  useEffect(() => {
    setSnap(loudnessEngine.getSnapshot())
    return loudnessEngine.subscribe(() => {
      setSnap(loudnessEngine.getSnapshot())
    })
  }, [])

  return snap
}
