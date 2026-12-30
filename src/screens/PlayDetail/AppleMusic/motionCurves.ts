import { Animated, Easing } from 'react-native'

export interface KnotCurve {
  durationMs: number
  inputRange: number[]
  outputRange: number[]
}

const buildKnotCurve = (durationMs: number, pairs: ReadonlyArray<readonly [number, number]>): KnotCurve => ({
  durationMs,
  inputRange: pairs.map(p => p[0]),
  outputRange: pairs.map(p => p[1]),
})

/**
 * Exact frame-measured Apple Music motion curves (60fps -> ms knots).
 * Designed to drive React Native Animated.timing(..., { easing: Easing.linear, useNativeDriver: true })
 * combined with .interpolate({ inputRange, outputRange, extrapolate: 'clamp' }) for 100% UI-thread physics.
 */

/** Cover pause: critically damped shrink 1.000 -> 0.7308 in 633ms, zero overshoot */
export const PAUSE_COVER_CURVE = buildKnotCurve(633, [
  [0, 1],
  [16.7, 0.9961],
  [33.3, 0.9901],
  [50, 0.9803],
  [66.7, 0.9665],
  [100, 0.931],
  [150, 0.8669],
  [166.7, 0.8471],
  [183.3, 0.8294],
  [200, 0.8136],
  [216.7, 0.7998],
  [233.3, 0.788],
  [250, 0.7781],
  [266.7, 0.7702],
  [283.3, 0.7643],
  [300, 0.7564],
  [333.3, 0.7485],
  [350, 0.7465],
  [366.7, 0.7426],
  [416.7, 0.7367],
  [433.3, 0.7367],
  [450, 0.7347],
  [483.3, 0.7347],
  [500, 0.7328],
  [600, 0.7328],
  [616.7, 0.7308],
  [633, 0.7308],
])

/** Cover resume: underdamped spring 0.7308 -> 1.0296 (@ 350ms) -> 0.9961 (@ 533ms) -> 1.000 in 633ms */
export const RESUME_COVER_CURVE = buildKnotCurve(633, [
  [0, 0.7308],
  [16.7, 0.7328],
  [33.3, 0.7328],
  [66.7, 0.7406],
  [83.3, 0.7465],
  [116.7, 0.7663],
  [150, 0.8018],
  [166.7, 0.8254],
  [183.3, 0.8471],
  [200, 0.8748],
  [216.7, 0.8994],
  [233.3, 0.929],
  [250, 0.9507],
  [266.7, 0.9743],
  [283.3, 0.9941],
  [300, 1.0099],
  [316.7, 1.0197],
  [333.3, 1.0276],
  [350, 1.0296],
  [366.7, 1.0296],
  [416.7, 1.0178],
  [433.3, 1.0118],
  [466.7, 1.0039],
  [483.3, 1],
  [500, 0.998],
  [516.7, 0.998],
  [533.3, 0.9961],
  [566.7, 0.9961],
  [583.3, 0.998],
  [616.7, 0.998],
  [633, 1],
])

/**
 * Progress bar seek engage (183ms): normalized to max drag height (12.5dp) where idle is 5.5/12.5 = 0.44
 * Exact measured ratio 7/16 = 0.4375 -> 16/16 = 1.000
 */
export const SEEK_ENGAGE_SCALE_Y = buildKnotCurve(183, [
  [0, 0.44],
  [33.3, 0.521],
  [83.3, 0.75],
  [116.7, 0.875],
  [166.7, 1],
  [183, 1],
])

/**
 * Progress bar seek release (433ms): 1.0 -> 0.44 -> 0.396 undershoot (@ 200..333ms) -> 0.44
 */
export const SEEK_RELEASE_SCALE_Y = buildKnotCurve(433, [
  [0, 1],
  [16.7, 0.979],
  [50, 0.875],
  [100, 0.646],
  [133.3, 0.521],
  [166.7, 0.44],
  [183.3, 0.44],
  [200, 0.396],
  [333.3, 0.396],
  [350, 0.44],
  [433, 0.44],
])

/** Favorite heart spring pop (650ms): 1.0 -> 1.2576 (@ 250ms) -> 0.9091 (@ 467ms) -> 1.0 */
export const FAVORITE_POP_CURVE = buildKnotCurve(650, [
  [0, 1],
  [83.3, 1.0151],
  [100, 1.0606],
  [133.3, 1.106],
  [166.7, 1.1818],
  [200, 1.2424],
  [250, 1.2576],
  [283.3, 1.2424],
  [300, 1.197],
  [333.3, 1.1364],
  [366.7, 1.0455],
  [400, 0.9697],
  [433.3, 0.9242],
  [466.7, 0.9091],
  [566.7, 0.9545],
  [600, 0.9849],
  [650, 1],
])

/** Play/Pause SF-Symbol collapse-swap-expand morph (540ms): 1.0 -> 0.32 (@ 125ms swap) -> 1.08 (@ 320ms) -> 1.0 */
export const PLAY_MORPH_SWAP_MS = 125
export const PLAY_MORPH_CURVE = buildKnotCurve(540, [
  [0, 1],
  [45, 0.88],
  [85, 0.56],
  [125, 0.32],
  [185, 0.72],
  [250, 0.98],
  [320, 1.08],
  [390, 1.04],
  [465, 1.01],
  [540, 1],
])

/** Codex lyricStep curve (700ms): 51% @ 150ms, 90.4% @ 333ms, 98.8% @ 500ms, 100% @ 700ms */
export const LYRIC_STEP_CURVE = buildKnotCurve(700, [
  [0, 0],
  [16.7, 0.0294],
  [33.3, 0.0739],
  [50, 0.1287],
  [66.7, 0.1892],
  [116.7, 0.3904],
  [133.3, 0.4524],
  [150, 0.5108],
  [183.3, 0.6176],
  [216.7, 0.7075],
  [233.3, 0.748],
  [266.7, 0.8131],
  [300, 0.8646],
  [333.3, 0.904],
  [366.7, 0.9335],
  [400, 0.9548],
  [450, 0.9762],
  [500, 0.9884],
  [550, 0.9952],
  [700, 1],
])

/**
 * Exact 60fps subpixel-measured Apple Music SF Symbols 3-triangle skip conveyor curves (417ms).
 * Positions are expressed in normalized units of icon `size` (where idle slots sit at ±0.201 * size).
 * Rest state at t=417ms (N at -0.201, L at +0.201, R invisible) is visually identical to t=0ms idle.
 */
export const SKIP_CONVEYOR_DURATION_MS = 417
export const SKIP_SLOT_HALF_RATIO = 0.201

export const SKIP_R_TX = buildKnotCurve(417, [
  [0, 0.201],
  [16.7, 0.228],
  [33.3, 0.260],
  [50, 0.295],
  [66.7, 0.335],
  [83.3, 0.375],
  [100, 0.415],
  [417, 0.415],
])

export const SKIP_R_SCALE = buildKnotCurve(417, [
  [0, 0.94],
  [16.7, 0.76],
  [33.3, 0.66],
  [50, 0.55],
  [66.7, 0.45],
  [83.3, 0.32],
  [100, 0.01],
  [417, 0.01],
])

export const SKIP_R_OPACITY = buildKnotCurve(417, [
  [0, 0.92],
  [16.7, 0.55],
  [33.3, 0.38],
  [50, 0.27],
  [66.7, 0.19],
  [83.3, 0.12],
  [100, 0.0],
  [417, 0.0],
])

export const SKIP_L_TX = buildKnotCurve(417, [
  [0, -0.201],
  [16.7, -0.184],
  [33.3, -0.150],
  [50, -0.108],
  [66.7, -0.064],
  [83.3, -0.028],
  [100, 0.008],
  [116.7, 0.044],
  [133.3, 0.080],
  [150, 0.114],
  [166.7, 0.146],
  [200, 0.185],
  [233.3, 0.199],
  [250, 0.201],
  [417, 0.201],
])

export const SKIP_L_SCALE = buildKnotCurve(417, [
  [0, 0.94],
  [16.7, 0.91],
  [33.3, 0.88],
  [66.7, 0.85],
  [133.3, 0.85],
  [166.7, 0.88],
  [200, 0.92],
  [233.3, 0.97],
  [250, 1.00],
  [283.3, 1.03],
  [316.7, 1.055],
  [350, 1.045],
  [383.3, 1.02],
  [417, 1.00],
])

export const SKIP_N_TX = buildKnotCurve(417, [
  [0, -0.490],
  [16.7, -0.468],
  [33.3, -0.434],
  [50, -0.398],
  [66.7, -0.364],
  [83.3, -0.336],
  [100, -0.312],
  [133.3, -0.278],
  [166.7, -0.246],
  [200, -0.218],
  [233.3, -0.204],
  [250, -0.201],
  [417, -0.201],
])

export const SKIP_N_SCALE = buildKnotCurve(417, [
  [0, 0.01],
  [16.7, 0.13],
  [33.3, 0.21],
  [50, 0.29],
  [66.7, 0.37],
  [83.3, 0.45],
  [100, 0.53],
  [133.3, 0.67],
  [166.7, 0.80],
  [200, 0.90],
  [233.3, 0.97],
  [250, 1.00],
  [283.3, 1.03],
  [316.7, 1.055],
  [350, 1.045],
  [383.3, 1.02],
  [417, 1.00],
])

export const SKIP_N_OPACITY = buildKnotCurve(417, [
  [0, 0.0],
  [16.7, 0.14],
  [33.3, 0.21],
  [50, 0.28],
  [66.7, 0.36],
  [83.3, 0.44],
  [100, 0.50],
  [133.3, 0.62],
  [166.7, 0.78],
  [200, 0.90],
  [233.3, 0.97],
  [250, 1.00],
  [417, 1.00],
])

export const SKIP_HALO_OPACITY = buildKnotCurve(417, [
  [0, 1.0],
  [33.3, 1.0],
  [66.7, 0.90],
  [100, 0.85],
  [133.3, 0.72],
  [166.7, 0.63],
  [200, 0.53],
  [250, 0.33],
  [300, 0.21],
  [333.3, 0.07],
  [366.7, 0.02],
  [383.3, 0.0],
  [417, 0.0],
])

export const runKnotClock = (
  clock: Animated.Value,
  durationMs: number,
  onFinished?: () => void,
): Animated.CompositeAnimation => {
  clock.stopAnimation()
  clock.setValue(0)
  const anim = Animated.timing(clock, {
    toValue: durationMs,
    duration: durationMs,
    easing: Easing.linear,
    useNativeDriver: true,
  })
  anim.start(({ finished }) => {
    if (finished) onFinished?.()
  })
  return anim
}

export const interpolateKnot = (clock: Animated.Value, curve: KnotCurve) =>
  clock.interpolate({
    inputRange: curve.inputRange,
    outputRange: curve.outputRange,
    extrapolate: 'clamp',
  })
