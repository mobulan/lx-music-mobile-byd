import type { AppleIconName } from '@/components/common/AppleIcon'
import { MUSIC_TOGGLE_MODE } from '@/config/constant'

export type TrackSwitchDirection = 1 | -1

export type FourPlayMode =
  | typeof MUSIC_TOGGLE_MODE.listLoop
  | typeof MUSIC_TOGGLE_MODE.singleLoop
  | typeof MUSIC_TOGGLE_MODE.list
  | typeof MUSIC_TOGGLE_MODE.random

export const FOUR_PLAY_MODES: readonly FourPlayMode[] = [
  MUSIC_TOGGLE_MODE.listLoop,
  MUSIC_TOGGLE_MODE.singleLoop,
  MUSIC_TOGGLE_MODE.list,
  MUSIC_TOGGLE_MODE.random,
] as const

export const normalizePlayMode = (
  mode: LX.AppSetting['player.togglePlayMethod'] | string | undefined,
): FourPlayMode => {
  switch (mode) {
    case MUSIC_TOGGLE_MODE.singleLoop:
      return MUSIC_TOGGLE_MODE.singleLoop
    case MUSIC_TOGGLE_MODE.list:
      return MUSIC_TOGGLE_MODE.list
    case MUSIC_TOGGLE_MODE.random:
      return MUSIC_TOGGLE_MODE.random
    case MUSIC_TOGGLE_MODE.listLoop:
    default:
      return MUSIC_TOGGLE_MODE.listLoop
  }
}

export const getPlayModeMeta = (
  mode: LX.AppSetting['player.togglePlayMethod'] | string | undefined,
): { mode: FourPlayMode, icon: AppleIconName, label: string } => {
  const normalized = normalizePlayMode(mode)
  switch (normalized) {
    case MUSIC_TOGGLE_MODE.singleLoop:
      return { mode: normalized, icon: 'repeat-one', label: '单曲循环' }
    case MUSIC_TOGGLE_MODE.list:
      return { mode: normalized, icon: 'order', label: '顺序播放' }
    case MUSIC_TOGGLE_MODE.random:
      return { mode: normalized, icon: 'shuffle', label: '随机播放' }
    case MUSIC_TOGGLE_MODE.listLoop:
    default:
      return { mode: MUSIC_TOGGLE_MODE.listLoop, icon: 'repeat', label: '列表循环' }
  }
}

// --- Track-switch direction & false-pause suppression bus ---
const SWITCH_GUARD_MS = 1350

let lastDirection: TrackSwitchDirection = 1
let lastMarkedAt = 0
let switchGuardUntil = 0

type GuardListener = () => void
const guardListeners = new Set<GuardListener>()

const notifyGuardListeners = () => {
  guardListeners.forEach(fn => {
    try { fn() } catch {}
  })
}

/**
 * Mark an intentional track change (steering-wheel RemoteNext/RemotePrevious,
 * UI prev/next buttons, auto-advance, or queue track tap) so cover/play-pause
 * animations do not falsely animate a transient pause shrink during TrackPlayer handoff.
 */
export const markTrackSwitch = (dir: TrackSwitchDirection, preserveRecentDirection = false) => {
  const now = Date.now()
  if (!preserveRecentDirection || now - lastMarkedAt > 160) {
    lastDirection = dir
  }
  lastMarkedAt = now
  switchGuardUntil = now + SWITCH_GUARD_MS
  notifyGuardListeners()
}

/**
 * Clear track-switch guard immediately on explicit manual pause/stop so the
 * Apple Music pause cover-shrink responds in 0ms.
 */
export const clearTrackSwitchGuard = () => {
  if (switchGuardUntil === 0) return
  switchGuardUntil = 0
  notifyGuardListeners()
}

export const getTrackSwitchDirection = (): TrackSwitchDirection => lastDirection

export const isTrackSwitchGuardActive = (): boolean => Date.now() < switchGuardUntil

export const getRemainingTrackSwitchGuardMs = (): number => Math.max(0, switchGuardUntil - Date.now())

export const subscribeTrackSwitchGuard = (listener: GuardListener): (() => void) => {
  guardListeners.add(listener)
  return () => { guardListeners.delete(listener) }
}

// --- In-app Apple Liquid Glass Mode HUD Toast bus ---
export interface ModeHudPayload {
  id: number
  icon: AppleIconName
  label: string
}

type ModeHudListener = (payload: ModeHudPayload) => void
const hudListeners = new Set<ModeHudListener>()
let hudSeq = 0

export const emitModeHud = (icon: AppleIconName, label: string) => {
  const payload: ModeHudPayload = { id: ++hudSeq, icon, label }
  hudListeners.forEach(fn => {
    try { fn(payload) } catch {}
  })
}

export const subscribeModeHud = (listener: ModeHudListener): (() => void) => {
  hudListeners.add(listener)
  return () => { hudListeners.delete(listener) }
}

// --- Skip-button conveyor animation bus (syncs steering-wheel RemoteNext/RemotePrevious with on-screen << / >>) ---
type SkipPulseListener = (dir: TrackSwitchDirection) => void
const skipPulseListeners = new Set<SkipPulseListener>()

export const emitSkipButtonPulse = (dir: TrackSwitchDirection) => {
  skipPulseListeners.forEach(fn => {
    try { fn(dir) } catch {}
  })
}

export const subscribeSkipButtonPulse = (listener: SkipPulseListener): (() => void) => {
  skipPulseListeners.add(listener)
  return () => { skipPulseListeners.delete(listener) }
}
