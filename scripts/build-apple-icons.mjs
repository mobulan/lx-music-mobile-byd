#!/usr/bin/env node
/**
 * Zero-dependency SF-Symbol-inspired TrueType (.ttf) icon font compiler for BYD Apple Music UI.
 * Generates:
 *   - android/app/src/main/assets/fonts/apple_music.ttf
 *   - src/resources/fonts/apple_music.json (IcoMoon selection schema for react-native-vector-icons)
 *
 * Vertical metrics match existing icomoon.ttf:
 *   unitsPerEm = 1024, ascent = 960, descent = -64
 * Non-zero winding rule:
 *   Outer solid contours = CW (signed area < 0 in y-up font space)
 *   Inner hole cutouts   = CCW (signed area > 0 in y-up font space)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const TTF_OUT = path.join(ROOT, 'android/app/src/main/assets/fonts/apple_music.ttf')
const JSON_OUT = path.join(ROOT, 'src/resources/fonts/apple_music.json')

const UPM = 1024
const ASCENT = 960
const DESCENT = -64
const GRID = 24
const SCALE = UPM / GRID

const toFontPt = (x, y) => ({
  x: Math.round(x * SCALE),
  y: Math.round(ASCENT - y * SCALE),
  on: true,
})

function signedArea(pts) {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p.x * q.y - q.x * p.y
  }
  return a / 2
}

function dedupeContour(pts) {
  const out = []
  for (const p of pts) {
    const prev = out[out.length - 1]
    if (!prev || prev.x !== p.x || prev.y !== p.y) out.push(p)
  }
  while (out.length > 1 && out[0].x === out[out.length - 1].x && out[0].y === out[out.length - 1].y) {
    out.pop()
  }
  return out
}

function ensureWinding(rawPts, wantHole = false) {
  const pts = dedupeContour(rawPts.map(p => (p.on !== undefined ? p : toFontPt(p[0], p[1]))))
  if (pts.length < 3) return null
  const area = signedArea(pts)
  if (Math.abs(area) < 1) return null
  const isCCW = area > 0
  if ((wantHole && !isCCW) || (!wantHole && isCCW)) {
    pts.reverse()
  }
  return pts
}

// ---------- Geometric Primitives (24x24 SVG space, y-down) ----------

function circlePts(cx, cy, r, segs = 28) {
  const pts = []
  for (let i = 0; i < segs; i++) {
    const ang = (i / segs) * Math.PI * 2
    pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r])
  }
  return pts
}

function roundedRectPts(x, y, w, h, r, arcSegs = 6) {
  const rad = Math.min(r, w / 2, h / 2)
  const pts = []
  const corners = [
    [x + w - rad, y + rad, -Math.PI / 2, 0],
    [x + w - rad, y + h - rad, 0, Math.PI / 2],
    [x + rad, y + h - rad, Math.PI / 2, Math.PI],
    [x + rad, y + rad, Math.PI, Math.PI * 1.5],
  ]
  for (const [cx, cy, a0, a1] of corners) {
    for (let i = 0; i <= arcSegs; i++) {
      const a = a0 + ((a1 - a0) * i) / arcSegs
      pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad])
    }
  }
  return pts
}

function roundedPolyPts(vertices, radius, arcSegs = 6) {
  const n = vertices.length
  const pts = []
  for (let i = 0; i < n; i++) {
    const prev = vertices[(i - 1 + n) % n]
    const curr = vertices[i]
    const next = vertices[(i + 1) % n]
    const v1x = prev[0] - curr[0]
    const v1y = prev[1] - curr[1]
    const v2x = next[0] - curr[0]
    const v2y = next[1] - curr[1]
    const l1 = Math.hypot(v1x, v1y)
    const l2 = Math.hypot(v2x, v2y)
    if (l1 < 1e-4 || l2 < 1e-4) continue
    const u1x = v1x / l1
    const u1y = v1y / l1
    const u2x = v2x / l2
    const u2y = v2y / l2
    const cosA = Math.max(-0.999, Math.min(0.999, u1x * u2x + u1y * u2y))
    const halfAngle = Math.acos(cosA) / 2
    const r = Math.min(radius, l1 * 0.42 * Math.tan(halfAngle), l2 * 0.42 * Math.tan(halfAngle))
    const dist = r / Math.tan(halfAngle)
    const p1 = [curr[0] + u1x * dist, curr[1] + u1y * dist]
    const p2 = [curr[0] + u2x * dist, curr[1] + u2y * dist]
    // Quadratic corner curve from p1 -> curr -> p2
    for (let s = 0; s <= arcSegs; s++) {
      const t = s / arcSegs
      const mt = 1 - t
      pts.push([
        mt * mt * p1[0] + 2 * mt * t * curr[0] + t * t * p2[0],
        mt * mt * p1[1] + 2 * mt * t * curr[1] + t * t * p2[1],
      ])
    }
  }
  return pts
}

function capsulePts(x1, y1, x2, y2, halfW, capSegs = 8) {
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy)
  if (len < 1e-4) return circlePts(x1, y1, halfW, capSegs * 2)
  const ang = Math.atan2(dy, dx)
  const pts = []
  for (let i = 0; i <= capSegs; i++) {
    const a = ang - Math.PI / 2 + (Math.PI * i) / capSegs
    pts.push([x2 + Math.cos(a) * halfW, y2 + Math.sin(a) * halfW])
  }
  for (let i = 0; i <= capSegs; i++) {
    const a = ang + Math.PI / 2 + (Math.PI * i) / capSegs
    pts.push([x1 + Math.cos(a) * halfW, y1 + Math.sin(a) * halfW])
  }
  return pts
}

function strokePolyline(points, strokeWidth) {
  const hw = strokeWidth / 2
  const contours = []
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, y1] = points[i]
    const [x2, y2] = points[i + 1]
    contours.push(ensureWinding(capsulePts(x1, y1, x2, y2, hw, 8), false))
  }
  return contours.filter(Boolean)
}

function sampleCubic(p0, p1, p2, p3, steps = 20) {
  const pts = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const mt = 1 - t
    const x = mt ** 3 * p0[0] + 3 * mt ** 2 * t * p1[0] + 3 * mt * t ** 2 * p2[0] + t ** 3 * p3[0]
    const y = mt ** 3 * p0[1] + 3 * mt ** 2 * t * p1[1] + 3 * mt * t ** 2 * p2[1] + t ** 3 * p3[1]
    pts.push([x, y])
  }
  return pts
}

function strokeRibbon(points, strokeWidth, capSegs = 8) {
  if (points.length < 2) return []
  const hw = strokeWidth / 2
  const left = []
  const right = []
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)]
    const next = points[Math.min(points.length - 1, i + 1)]
    const dx = next[0] - prev[0]
    const dy = next[1] - prev[1]
    const len = Math.hypot(dx, dy) || 1
    const nx = -dy / len
    const ny = dx / len
    left.push([points[i][0] + nx * hw, points[i][1] + ny * hw])
    right.push([points[i][0] - nx * hw, points[i][1] - ny * hw])
  }
  const end = points[points.length - 1]
  const endPrev = points[points.length - 2]
  const endAng = Math.atan2(end[1] - endPrev[1], end[0] - endPrev[0])
  const start = points[0]
  const startNext = points[1]
  const startAng = Math.atan2(startNext[1] - start[1], startNext[0] - start[0])

  const pts = [...left]
  for (let i = 1; i < capSegs; i++) {
    const a = endAng + Math.PI / 2 - (Math.PI * i) / capSegs
    pts.push([end[0] + Math.cos(a) * hw, end[1] + Math.sin(a) * hw])
  }
  for (let i = right.length - 1; i >= 0; i--) pts.push(right[i])
  for (let i = 1; i < capSegs; i++) {
    const a = startAng - Math.PI / 2 - (Math.PI * i) / capSegs
    pts.push([start[0] + Math.cos(a) * hw, start[1] + Math.sin(a) * hw])
  }
  return [ensureWinding(pts, false)].filter(Boolean)
}

function sampleArc(cx, cy, r, a0, a1, steps = 28) {
  const pts = []
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
  return pts
}

function offsetClosedLoop(loop, offset) {
  const n = loop.length
  const out = []
  for (let i = 0; i < n; i++) {
    const prev = loop[(i - 1 + n) % n]
    const curr = loop[i]
    const next = loop[(i + 1) % n]
    const d1x = curr[0] - prev[0]
    const d1y = curr[1] - prev[1]
    const l1 = Math.hypot(d1x, d1y) || 1
    const d2x = next[0] - curr[0]
    const d2y = next[1] - curr[1]
    const l2 = Math.hypot(d2x, d2y) || 1
    const n1x = -d1y / l1
    const n1y = d1x / l1
    const n2x = -d2y / l2
    const n2y = d2x / l2
    let nx = n1x + n2x
    let ny = n1y + n2y
    const nl = Math.hypot(nx, ny) || 1
    nx /= nl
    ny /= nl
    const dot = Math.max(0.55, nx * n1x + ny * n1y)
    const scale = offset / dot
    out.push([curr[0] + nx * scale, curr[1] + ny * scale])
  }
  return out
}

function heartLoop(scale = 1, cyOffset = 0) {
  const cx = 12
  const cy = 12 + cyOffset
  const xf = (x, y) => [cx + (x - 12) * scale, cy + (y - 12) * scale]
  const c1 = sampleCubic(xf(12, 20.6), xf(12, 20.6), xf(3.1, 15.0), xf(3.1, 9.0), 16)
  const c2 = sampleCubic(xf(3.1, 9.0), xf(3.1, 5.7), xf(5.6, 3.6), xf(8.4, 3.6), 12)
  const c3 = sampleCubic(xf(8.4, 3.6), xf(10.2, 3.6), xf(11.4, 4.7), xf(12, 6.0), 10)
  const c4 = sampleCubic(xf(12, 6.0), xf(12.6, 4.7), xf(13.8, 3.6), xf(15.6, 3.6), 10)
  const c5 = sampleCubic(xf(15.6, 3.6), xf(18.4, 3.6), xf(20.9, 5.7), xf(20.9, 9.0), 12)
  const c6 = sampleCubic(xf(20.9, 9.0), xf(20.9, 15.0), xf(12, 20.6), xf(12, 20.6), 16)
  return [...c1, ...c2.slice(1), ...c3.slice(1), ...c4.slice(1), ...c5.slice(1), ...c6.slice(1, -1)]
}

function heartOutlineContours(strokeWidth = 2.3) {
  // Sample smooth symmetric heart centerline (y-down 24x24) and expand with uniform-width capsules
  // Non-zero TrueType winding unions overlapping CW capsules into a mathematically uniform stroke everywhere.
  const c1 = sampleCubic([12, 19.6], [12, 19.6], [3.6, 14.3], [3.6, 8.9], 16)
  const c2 = sampleCubic([3.6, 8.9], [3.6, 5.9], [5.9, 4.0], [8.5, 4.0], 12)
  const c3 = sampleCubic([8.5, 4.0], [10.3, 4.0], [11.4, 5.1], [12, 6.4], 10)
  const c4 = sampleCubic([12, 6.4], [12.6, 5.1], [13.7, 4.0], [15.5, 4.0], 10)
  const c5 = sampleCubic([15.5, 4.0], [18.1, 4.0], [20.4, 5.9], [20.4, 8.9], 12)
  const c6 = sampleCubic([20.4, 8.9], [20.4, 14.3], [12, 19.6], [12, 19.6], 16)
  const loop = [...c1, ...c2.slice(1), ...c3.slice(1), ...c4.slice(1), ...c5.slice(1), ...c6.slice(1)]
  const hw = strokeWidth / 2
  const contours = []
  for (let i = 0; i < loop.length - 1; i++) {
    const [x1, y1] = loop[i]
    const [x2, y2] = loop[i + 1]
    const c = ensureWinding(capsulePts(x1, y1, x2, y2, hw, 6), false)
    if (c) contours.push(c)
  }
  return contours
}

function speechBubbleOuter() {
  // Rounded bubble x: 2.8..21.2, y: 2.8..17.6, r=4.1, with smooth bottom-left tail to (5.6, 21.4)
  const x0 = 2.8
  const x1 = 21.2
  const y0 = 2.8
  const y1 = 17.6
  const r = 4.0
  const pts = []
  const arc = (cx, cy, rad, a0, a1, n = 7) => {
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n
      pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad])
    }
  }
  arc(x1 - r, y0 + r, r, -Math.PI / 2, 0)
  arc(x1 - r, y1 - r, r, 0, Math.PI / 2)
  // Bottom edge to tail right junction
  pts.push([10.5, y1])
  // Smooth curve down to tail tip & back to bottom-left corner
  const t1 = sampleCubic([10.5, y1], [8.6, y1 + 1.8], [6.6, 21.1], [5.8, 21.3], 8)
  const t2 = sampleCubic([5.8, 21.3], [5.1, 21.4], [5.0, 20.6], [5.4, 19.6], 5)
  const t3 = sampleCubic([5.4, 19.6], [5.8, 18.6], [6.1, 17.9], [6.1, y1], 5)
  pts.push(...t1.slice(1), ...t2.slice(1), ...t3.slice(1))
  arc(x0 + r, y1 - r, r, Math.PI / 2 + 0.12, Math.PI)
  arc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5)
  return pts
}

function quoteCommaPts(cx, cy) {
  // Apple Music stylized bold quotation mark (round top head + curved lower tail)
  const top = sampleArc(cx, cy - 1.1, 1.55, -Math.PI * 0.95, Math.PI * 0.15, 12)
  const tailOut = sampleCubic(
    [cx + 1.5, cy - 0.5],
    [cx + 1.75, cy + 1.6],
    [cx + 0.65, cy + 2.9],
    [cx - 0.85, cy + 3.25],
    10,
  )
  const tailTip = sampleCubic(
    [cx - 0.85, cy + 3.25],
    [cx - 1.45, cy + 3.35],
    [cx - 1.5, cy + 2.45],
    [cx - 0.85, cy + 2.25],
    6,
  )
  const tailIn = sampleCubic(
    [cx - 0.85, cy + 2.25],
    [cx - 0.05, cy + 1.95],
    [cx + 0.25, cy + 1.25],
    [cx + 0.15, cy + 0.45],
    8,
  )
  const neck = sampleCubic(
    [cx + 0.15, cy + 0.45],
    [cx - 0.95, cy + 0.4],
    [cx - 1.55, cy - 0.2],
    top[0],
    6,
  )
  return [...top, ...tailOut.slice(1), ...tailTip.slice(1), ...tailIn.slice(1), ...neck.slice(1, -1)]
}

function sparkle4Pts(cx, cy, outerR, innerR) {
  const pts = []
  for (let i = 0; i < 4; i++) {
    const aTip = (i * Math.PI) / 2 - Math.PI / 2
    const aNext = ((i + 1) * Math.PI) / 2 - Math.PI / 2
    const aMid = aTip + Math.PI / 4
    const p0 = [cx + Math.cos(aTip) * outerR, cy + Math.sin(aTip) * outerR]
    const pMid = [cx + Math.cos(aMid) * innerR, cy + Math.sin(aMid) * innerR]
    const p1 = [cx + Math.cos(aNext) * outerR, cy + Math.sin(aNext) * outerR]
    const curve = sampleCubic(
      p0,
      [p0[0] + (pMid[0] - p0[0]) * 0.72, p0[1] + (pMid[1] - p0[1]) * 0.72],
      [pMid[0] + (pMid[0] - p1[0]) * 0.0, pMid[1] + (pMid[1] - p1[1]) * 0.0],
      pMid,
      7,
    )
    const curve2 = sampleCubic(
      pMid,
      pMid,
      [p1[0] + (pMid[0] - p1[0]) * 0.72, p1[1] + (pMid[1] - p1[1]) * 0.72],
      p1,
      7,
    )
    pts.push(...curve.slice(0, -1), ...curve2.slice(0, -1))
  }
  return pts
}

function arrowHead(tipX, tipY, dirAngle, armLen = 3.2, spread = 0.68, strokeWidth = 1.9) {
  const a1 = dirAngle + Math.PI - spread
  const a2 = dirAngle + Math.PI + spread
  return [
    ...strokePolyline([[tipX + Math.cos(a1) * armLen, tipY + Math.sin(a1) * armLen], [tipX, tipY]], strokeWidth),
    ...strokePolyline([[tipX + Math.cos(a2) * armLen, tipY + Math.sin(a2) * armLen], [tipX, tipY]], strokeWidth),
  ]
}

// ---------- Glyph Definitions ----------

const GLYPHS = [
  {
    name: 'back',
    contours: () => strokePolyline([[15.6, 4.4], [7.8, 12.0], [15.6, 19.6]], 2.65),
  },
  {
    name: 'prev',
    contours: () => [
      ensureWinding(roundedPolyPts([[1.6, 12.0], [12.5, 5.2], [12.5, 18.8]], 1.65), false),
      ensureWinding(roundedPolyPts([[11.2, 12.0], [22.2, 5.2], [22.2, 18.8]], 1.65), false),
    ],
  },
  {
    name: 'next',
    contours: () => [
      ensureWinding(roundedPolyPts([[22.4, 12.0], [11.5, 5.2], [11.5, 18.8]], 1.65), false),
      ensureWinding(roundedPolyPts([[12.8, 12.0], [1.8, 5.2], [1.8, 18.8]], 1.65), false),
    ],
  },
  {
    name: 'tri-left',
    contours: () => [
      ensureWinding(roundedPolyPts([[6.55, 12.0], [17.45, 5.2], [17.45, 18.8]], 1.65), false),
    ],
  },
  {
    name: 'tri-right',
    contours: () => [
      ensureWinding(roundedPolyPts([[17.45, 12.0], [6.55, 5.2], [6.55, 18.8]], 1.65), false),
    ],
  },
  {
    name: 'play',
    contours: () => [
      ensureWinding(roundedPolyPts([[5.8, 3.8], [20.4, 12.0], [5.8, 20.2]], 2.2), false),
    ],
  },
  {
    name: 'pause',
    contours: () => [
      ensureWinding(roundedRectPts(5.1, 3.0, 4.9, 18.0, 1.65), false),
      ensureWinding(roundedRectPts(14.0, 3.0, 4.9, 18.0, 1.65), false),
    ],
  },
  {
    name: 'heart-fill',
    contours: () => [
      ensureWinding(heartLoop(1.0, 0), false),
    ],
  },
  {
    name: 'heart',
    contours: () => heartOutlineContours(1.80),
  },
  {
    name: 'more',
    contours: () => [
      ensureWinding(circlePts(5.2, 12.0, 2.0, 24), false),
      ensureWinding(circlePts(12.0, 12.0, 2.0, 24), false),
      ensureWinding(circlePts(18.8, 12.0, 2.0, 24), false),
    ],
  },
  {
    name: 'lyrics',
    contours: () => {
      const outer = speechBubbleOuter()
      const inner = roundedRectPts(4.65, 4.65, 14.7, 11.1, 2.4)
      return [
        ensureWinding(outer, false),
        ensureWinding(inner, true),
        ensureWinding(quoteCommaPts(9.2, 10.1), false),
        ensureWinding(quoteCommaPts(14.5, 10.1), false),
      ]
    },
  },
  {
    name: 'lyrics-fill',
    contours: () => [
      ensureWinding(speechBubbleOuter(), false),
      ensureWinding(quoteCommaPts(9.2, 10.1), true),
      ensureWinding(quoteCommaPts(14.5, 10.1), true),
    ],
  },
  {
    name: 'queue',
    contours: () => [
      ensureWinding(roundedPolyPts([[2.5, 4.2], [7.9, 7.1], [2.5, 10.0]], 0.75), false),
      ensureWinding(roundedRectPts(10.0, 6.05, 11.5, 2.1, 1.05), false),
      ensureWinding(roundedRectPts(2.5, 11.95, 19.0, 2.1, 1.05), false),
      ensureWinding(roundedRectPts(2.5, 17.55, 19.0, 2.1, 1.05), false),
    ],
  },
  {
    name: 'shuffle',
    contours: () => {
      const w = 1.95
      // Bottom-left -> Top-right continuous S curve
      const rise = sampleCubic([2.8, 16.8], [9.4, 16.8], [11.6, 7.2], [19.8, 7.2], 24)
      // Top-left -> Bottom-right smooth S curve (split with a clean tiny over-bridge gap at center for SF clarity)
      const fallA = sampleCubic([2.8, 7.2], [7.2, 7.2], [8.5, 8.6], [9.8, 10.2], 12)
      const fallB = sampleCubic([12.4, 13.8], [13.9, 15.6], [15.4, 16.8], [19.8, 16.8], 12)
      return [
        ...strokeRibbon(rise, w),
        ...strokeRibbon(fallA, w),
        ...strokeRibbon(fallB, w),
        ...arrowHead(20.6, 7.2, 0, 3.3, 0.74, w),
        ...arrowHead(20.6, 16.8, 0, 3.3, 0.74, w),
      ]
    },
  },
  {
    name: 'repeat',
    contours: () => {
      const w = 1.9
      const top = [
        [3.6, 11.4],
        ...sampleArc(6.6, 10.0, 3.0, Math.PI, Math.PI * 1.5, 10),
        [19.8, 7.0],
      ]
      const bot = [
        [20.4, 12.6],
        ...sampleArc(17.4, 14.0, 3.0, 0, Math.PI * 0.5, 10),
        [4.2, 17.0],
      ]
      return [
        ...strokeRibbon(top, w),
        ...strokeRibbon(bot, w),
        ...arrowHead(20.4, 7.0, 0, 3.2, 0.75, w),
        ...arrowHead(3.6, 17.0, Math.PI, 3.2, 0.75, w),
      ]
    },
  },
  {
    name: 'repeat-one',
    contours: () => {
      const w = 1.8
      const top = [
        [3.6, 11.4],
        ...sampleArc(6.6, 10.0, 3.0, Math.PI, Math.PI * 1.5, 10),
        [19.8, 7.0],
      ]
      const bot = [
        [20.4, 12.6],
        ...sampleArc(17.4, 14.0, 3.0, 0, Math.PI * 0.5, 10),
        [4.2, 17.0],
      ]
      // Crisp '1' badge in the center
      const oneStem = ensureWinding(roundedRectPts(11.3, 9.2, 1.55, 5.6, 0.75), false)
      const oneSerif = strokePolyline([[10.2, 10.5], [12.0, 9.4]], 1.4)
      return [
        ...strokeRibbon(top, w),
        ...strokeRibbon(bot, w),
        ...arrowHead(20.4, 7.0, 0, 3.1, 0.75, w),
        ...arrowHead(3.6, 17.0, Math.PI, 3.1, 0.75, w),
        oneStem,
        ...oneSerif,
      ]
    },
  },
  {
    name: 'order',
    contours: () => {
      const w = 1.9
      return [
        ensureWinding(roundedRectPts(3.0, 5.6, 11.5, 2.0, 1.0), false),
        ensureWinding(roundedRectPts(3.0, 11.0, 11.5, 2.0, 1.0), false),
        ensureWinding(roundedRectPts(3.0, 16.4, 9.2, 2.0, 1.0), false),
        ...strokePolyline([[18.2, 6.2], [18.2, 17.6]], w),
        ...arrowHead(18.2, 18.2, Math.PI / 2, 3.1, 0.74, w),
      ]
    },
  },
  {
    name: 'single-stop',
    contours: () => [
      ensureWinding(circlePts(12.0, 12.0, 8.6, 32), false),
      ensureWinding(circlePts(12.0, 12.0, 6.7, 32), true),
      ensureWinding(roundedRectPts(8.9, 8.9, 6.2, 6.2, 1.3), false),
    ],
  },
  {
    name: 'history',
    contours: () => {
      const w = 1.85
      // Counter-clockwise arc from ~205deg around to ~515deg (leaving gap at top-left where arrowhead sits)
      const arc = sampleArc(12.3, 12.0, 7.7, -Math.PI * 0.76, Math.PI * 0.88, 30)
      return [
        ...strokeRibbon(arc, w),
        // Arrowhead pointing down-left at start of arc (~4.6, 7.8)
        ...strokePolyline([[3.4, 5.2], [4.9, 8.3], [8.1, 7.4]], w),
        // Clock hands
        ...strokePolyline([[12.3, 7.7], [12.3, 12.3], [15.8, 14.1]], w),
      ]
    },
  },
  {
    name: 'sparkles',
    contours: () => [
      ensureWinding(sparkle4Pts(10.0, 12.6, 7.4, 2.15), false),
      ensureWinding(sparkle4Pts(18.4, 6.2, 3.7, 1.1), false),
    ],
  },
  {
    name: 'drag',
    contours: () => [
      ensureWinding(roundedRectPts(3.2, 5.8, 17.6, 2.15, 1.05), false),
      ensureWinding(roundedRectPts(3.2, 10.9, 17.6, 2.15, 1.05), false),
      ensureWinding(roundedRectPts(3.2, 16.0, 17.6, 2.15, 1.05), false),
    ],
  },
  {
    name: 'plus',
    contours: () => [
      ensureWinding(roundedRectPts(4.2, 10.95, 15.6, 2.1, 1.05), false),
      ensureWinding(roundedRectPts(10.95, 4.2, 2.1, 15.6, 1.05), false),
    ],
  },
  {
    name: 'settings',
    contours: () => {
      // Clean Apple 3-slider icon (matches settings & playback adjustment cleanly at small sizes!)
      const w = 1.75
      return [
        ensureWinding(roundedRectPts(3.0, 5.4, 18.0, w, w / 2), false),
        ensureWinding(roundedRectPts(3.0, 11.1, 18.0, w, w / 2), false),
        ensureWinding(roundedRectPts(3.0, 16.8, 18.0, w, w / 2), false),
        ensureWinding(circlePts(8.2, 6.25, 2.65, 22), false),
        ensureWinding(circlePts(15.8, 12.0, 2.65, 22), false),
        ensureWinding(circlePts(9.6, 17.7, 2.65, 22), false),
      ]
    },
  },
  {
    name: 'trash',
    contours: () => {
      const w = 1.8
      return [
        ...strokePolyline([[4.2, 6.4], [19.8, 6.4]], w),
        ...strokePolyline([[9.2, 6.4], [9.2, 4.4], [14.8, 4.4], [14.8, 6.4]], w),
        ...strokePolyline([[6.4, 6.8], [7.2, 19.6], [16.8, 19.6], [17.6, 6.8]], w),
        ...strokePolyline([[10.2, 10.2], [10.4, 16.2]], 1.55),
        ...strokePolyline([[13.8, 10.2], [13.6, 16.2]], 1.55),
      ]
    },
  },
  {
    name: 'reshuffle',
    contours: () => {
      const w = 1.9
      const arc = sampleArc(12.0, 12.0, 7.2, -Math.PI * 0.25, Math.PI * 1.48, 28)
      return [
        ...strokeRibbon(arc, w),
        ...strokePolyline([[14.6, 3.6], [17.6, 6.8], [13.6, 8.6]], w),
      ]
    },
  },
  {
    name: 'play-next',
    contours: () => {
      const w = 1.85
      return [
        ensureWinding(roundedRectPts(3.0, 5.4, 12.5, 2.0, 1.0), false),
        ensureWinding(roundedRectPts(3.0, 10.8, 10.5, 2.0, 1.0), false),
        ensureWinding(roundedRectPts(3.0, 16.2, 8.5, 2.0, 1.0), false),
        // Plus at bottom-right
        ...strokePolyline([[14.2, 16.6], [20.8, 16.6]], w),
        ...strokePolyline([[17.5, 13.3], [17.5, 19.9]], w),
      ]
    },
  },
  {
    name: 'pin-top',
    contours: () => {
      const w = 1.95
      return [
        ensureWinding(roundedRectPts(4.6, 4.4, 14.8, 2.0, 1.0), false),
        ...strokePolyline([[12.0, 19.4], [12.0, 9.2]], w),
        ...arrowHead(12.0, 8.6, -Math.PI / 2, 4.2, 0.74, w),
      ]
    },
  },
  {
    name: 'arrow-up',
    contours: () => {
      const w = 2.0
      return [
        ...strokePolyline([[12.0, 19.2], [12.0, 5.6]], w),
        ...arrowHead(12.0, 5.0, -Math.PI / 2, 4.8, 0.76, w),
      ]
    },
  },
  {
    name: 'arrow-down',
    contours: () => {
      const w = 2.0
      return [
        ...strokePolyline([[12.0, 4.8], [12.0, 18.4]], w),
        ...arrowHead(12.0, 19.0, Math.PI / 2, 4.8, 0.76, w),
      ]
    },
  },
  {
    name: 'chevron-down',
    contours: () => strokePolyline([[5.2, 8.8], [12.0, 15.6], [18.8, 8.8]], 2.2),
  },
  {
    name: 'chevron-up',
    contours: () => strokePolyline([[5.2, 15.2], [12.0, 8.4], [18.8, 15.2]], 2.2),
  },
  {
    name: 'chevron-right',
    contours: () => strokePolyline([[8.8, 5.2], [15.6, 12.0], [8.8, 18.8]], 2.2),
  },
  {
    name: 'close',
    contours: () => [
      ...strokePolyline([[6.0, 6.0], [18.0, 18.0]], 2.2),
      ...strokePolyline([[18.0, 6.0], [6.0, 18.0]], 2.2),
    ],
  },
  {
    name: 'search',
    contours: () => [
      ensureWinding(circlePts(10.6, 10.6, 6.6, 28), false),
      ensureWinding(circlePts(10.6, 10.6, 4.75, 28), true),
      ...strokePolyline([[15.4, 15.4], [20.4, 20.4]], 2.15),
    ],
  },
  {
    name: 'speed',
    contours: () => {
      const w = 1.85
      const arc = sampleArc(12.0, 13.8, 7.8, Math.PI * 0.92, Math.PI * 2.08, 24)
      return [
        ...strokeRibbon(arc, w),
        ...strokePolyline([[12.0, 14.0], [16.4, 9.6]], w),
        ensureWinding(circlePts(12.0, 14.0, 1.8, 18), false),
      ]
    },
  },
  {
    name: 'text-size',
    contours: () => {
      const w = 2.05
      return [
        // Left smaller 'A'
        ...strokePolyline([[2.8, 18.4], [6.6, 9.0], [10.4, 18.4]], w),
        ...strokePolyline([[4.2, 15.2], [9.0, 15.2]], 1.7),
        // Right larger 'A'
        ...strokePolyline([[11.2, 18.4], [16.2, 5.4], [21.2, 18.4]], w),
        ...strokePolyline([[13.1, 14.3], [19.3, 14.3]], 1.85),
      ]
    },
  },
  {
    name: 'timer',
    contours: () => {
      const w = 1.85
      return [
        ensureWinding(circlePts(12.0, 13.2, 7.4, 30), false),
        ensureWinding(circlePts(12.0, 13.2, 5.55, 30), true),
        ...strokePolyline([[9.4, 3.6], [14.6, 3.6]], w),
        ...strokePolyline([[12.0, 3.6], [12.0, 5.8]], w),
        ...strokePolyline([[12.0, 13.2], [15.4, 10.6]], w),
      ]
    },
  },
  {
    name: 'comment',
    contours: () => {
      const outer = speechBubbleOuter()
      const inner = roundedRectPts(4.65, 4.65, 14.7, 11.1, 2.4)
      return [
        ensureWinding(outer, false),
        ensureWinding(inner, true),
        ensureWinding(roundedRectPts(7.4, 8.2, 9.2, 1.65, 0.8), false),
        ensureWinding(roundedRectPts(7.4, 11.4, 6.4, 1.65, 0.8), false),
      ]
    },
  },
  {
    name: 'check',
    contours: () => strokePolyline([[4.8, 12.6], [9.8, 17.6], [19.4, 7.0]], 2.3),
  },
]

// ---------- TrueType Binary Writer ----------

class BufWriter {
  constructor() {
    this.chunks = []
    this.len = 0
  }
  push(buf) {
    this.chunks.push(buf)
    this.len += buf.length
  }
  u8(v) { const b = Buffer.alloc(1); b.writeUInt8(v & 0xff, 0); this.push(b) }
  u16(v) { const b = Buffer.alloc(2); b.writeUInt16BE(v & 0xffff, 0); this.push(b) }
  i16(v) { const b = Buffer.alloc(2); b.writeInt16BE(v, 0); this.push(b) }
  u32(v) { const b = Buffer.alloc(4); b.writeUInt32BE(v >>> 0, 0); this.push(b) }
  str(s) { this.push(Buffer.from(s, 'ascii')) }
  pad4() {
    const rem = this.len % 4
    if (rem) this.push(Buffer.alloc(4 - rem))
  }
  toBuffer() { return Buffer.concat(this.chunks, this.len) }
}

function calcChecksum(buf) {
  const padded = buf.length % 4 === 0 ? buf : Buffer.concat([buf, Buffer.alloc(4 - (buf.length % 4))])
  let sum = 0
  for (let i = 0; i < padded.length; i += 4) {
    sum = (sum + padded.readUInt32BE(i)) >>> 0
  }
  return sum
}

function encodeGlyph(contours) {
  if (!contours || contours.length === 0) {
    return { buf: Buffer.alloc(0), bbox: [0, 0, 0, 0], numPoints: 0, numContours: 0 }
  }
  let xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity
  const allPts = []
  const endPts = []
  for (const c of contours) {
    for (const p of c) {
      if (p.x < xMin) xMin = p.x
      if (p.x > xMax) xMax = p.x
      if (p.y < yMin) yMin = p.y
      if (p.y > yMax) yMax = p.y
      allPts.push(p)
    }
    endPts.push(allPts.length - 1)
  }

  const w = new BufWriter()
  w.i16(contours.length)
  w.i16(xMin)
  w.i16(yMin)
  w.i16(xMax)
  w.i16(yMax)
  for (const e of endPts) w.u16(e)
  w.u16(0) // instructionLength = 0
  for (const p of allPts) w.u8(p.on ? 0x01 : 0x00)
  let prevX = 0
  for (const p of allPts) {
    w.i16(p.x - prevX)
    prevX = p.x
  }
  let prevY = 0
  for (const p of allPts) {
    w.i16(p.y - prevY)
    prevY = p.y
  }
  w.pad4()
  return {
    buf: w.toBuffer(),
    bbox: [xMin, yMin, xMax, yMax],
    numPoints: allPts.length,
    numContours: contours.length,
  }
}

function buildFont() {
  const START_CODE = 0xe900
  const glyphEntries = [
    // Glyph 0: .notdef
    { name: '.notdef', code: null, advance: 512, ...encodeGlyph([]) },
  ]

  for (let i = 0; i < GLYPHS.length; i++) {
    const g = GLYPHS[i]
    const contours = g.contours().filter(Boolean)
    if (contours.length === 0) throw new Error(`Empty glyph contours for ${g.name}`)
    const enc = encodeGlyph(contours)
    glyphEntries.push({
      name: g.name,
      code: START_CODE + i,
      advance: UPM,
      ...enc,
    })
  }

  const numGlyphs = glyphEntries.length
  const endCode = START_CODE + GLYPHS.length - 1

  let gXMin = Infinity, gYMin = Infinity, gXMax = -Infinity, gYMax = -Infinity
  let maxPoints = 0, maxContours = 0
  let minLSB = Infinity, minRSB = Infinity, xMaxExtent = -Infinity

  for (const g of glyphEntries) {
    if (g.numPoints > 0) {
      gXMin = Math.min(gXMin, g.bbox[0])
      gYMin = Math.min(gYMin, g.bbox[1])
      gXMax = Math.max(gXMax, g.bbox[2])
      gYMax = Math.max(gYMax, g.bbox[3])
      maxPoints = Math.max(maxPoints, g.numPoints)
      maxContours = Math.max(maxContours, g.numContours)
      minLSB = Math.min(minLSB, g.bbox[0])
      minRSB = Math.min(minRSB, g.advance - g.bbox[2])
      xMaxExtent = Math.max(xMaxExtent, g.bbox[2])
    }
  }

  // glyf & loca (format 1: uint32 offsets)
  const glyfW = new BufWriter()
  const locaW = new BufWriter()
  for (const g of glyphEntries) {
    locaW.u32(glyfW.len)
    glyfW.push(g.buf)
  }
  locaW.u32(glyfW.len)
  const glyfBuf = glyfW.toBuffer()
  const locaBuf = locaW.toBuffer()

  // hmtx
  const hmtxW = new BufWriter()
  for (const g of glyphEntries) {
    hmtxW.u16(g.advance)
    hmtxW.i16(g.numPoints > 0 ? g.bbox[0] : 0)
  }
  const hmtxBuf = hmtxW.toBuffer()

  // cmap (Format 4 covering START_CODE..endCode)
  const f4 = new BufWriter()
  const segCount = 2
  const segCountX2 = segCount * 2
  const searchRange = 4
  const entrySelector = 1
  const rangeShift = 0
  const subtableLen = 14 + segCount * 8 + 2
  f4.u16(4) // format
  f4.u16(subtableLen)
  f4.u16(0) // language
  f4.u16(segCountX2)
  f4.u16(searchRange)
  f4.u16(entrySelector)
  f4.u16(rangeShift)
  // endCodes
  f4.u16(endCode)
  f4.u16(0xffff)
  f4.u16(0) // reservedPad
  // startCodes
  f4.u16(START_CODE)
  f4.u16(0xffff)
  // idDeltas: glyphIndex = (code + idDelta) % 65536 => START_CODE + idDelta === 1
  f4.i16(((1 - START_CODE) << 16) >> 16)
  f4.i16(1)
  // idRangeOffsets
  f4.u16(0)
  f4.u16(0)
  const f4Buf = f4.toBuffer()

  const cmapW = new BufWriter()
  cmapW.u16(0) // version
  cmapW.u16(2) // numTables (Unicode BMP + Windows Unicode BMP)
  const subOffset = 4 + 2 * 8
  cmapW.u16(0); cmapW.u16(3); cmapW.u32(subOffset)
  cmapW.u16(3); cmapW.u16(1); cmapW.u32(subOffset)
  cmapW.push(f4Buf)
  const cmapBuf = cmapW.toBuffer()

  // head (54 bytes)
  const headW = new BufWriter()
  headW.u32(0x00010000) // version
  headW.u32(0x00010000) // fontRevision
  headW.u32(0) // checkSumAdjustment (patched later)
  headW.u32(0x5f0f3cf5) // magicNumber
  headW.u16(0x000b) // flags
  headW.u16(UPM)
  headW.u32(0); headW.u32(0) // created
  headW.u32(0); headW.u32(0) // modified
  headW.i16(gXMin); headW.i16(gYMin); headW.i16(gXMax); headW.i16(gYMax)
  headW.u16(0) // macStyle
  headW.u16(8) // lowestRecPPEM
  headW.i16(2) // fontDirectionHint
  headW.i16(1) // indexToLocFormat = long (32-bit)
  headW.i16(0) // glyphDataFormat
  const headBuf = headW.toBuffer()

  // hhea (36 bytes)
  const hheaW = new BufWriter()
  hheaW.u32(0x00010000)
  hheaW.i16(ASCENT)
  hheaW.i16(DESCENT)
  hheaW.i16(0) // lineGap
  hheaW.u16(UPM) // advanceWidthMax
  hheaW.i16(minLSB)
  hheaW.i16(minRSB)
  hheaW.i16(xMaxExtent)
  hheaW.i16(1) // caretSlopeRise
  hheaW.i16(0) // caretSlopeRun
  hheaW.i16(0) // caretOffset
  hheaW.i16(0); hheaW.i16(0); hheaW.i16(0); hheaW.i16(0)
  hheaW.i16(0) // metricDataFormat
  hheaW.u16(numGlyphs)
  const hheaBuf = hheaW.toBuffer()

  // maxp (32 bytes)
  const maxpW = new BufWriter()
  maxpW.u32(0x00010000)
  maxpW.u16(numGlyphs)
  maxpW.u16(maxPoints)
  maxpW.u16(maxContours)
  for (let i = 0; i < 11; i++) maxpW.u16(0)
  const maxpBuf = maxpW.toBuffer()

  // OS/2 (version 4, 96 bytes)
  const os2W = new BufWriter()
  os2W.u16(4) // version
  os2W.i16(UPM) // xAvgCharWidth
  os2W.u16(400) // usWeightClass
  os2W.u16(5) // usWidthClass
  os2W.u16(0) // fsType
  os2W.i16(650); os2W.i16(699); os2W.i16(0); os2W.i16(140)
  os2W.i16(650); os2W.i16(699); os2W.i16(0); os2W.i16(479)
  os2W.i16(50); os2W.i16(258)
  os2W.i16(0) // sFamilyClass
  for (let i = 0; i < 10; i++) os2W.u8(0) // panose
  os2W.u32(0); os2W.u32(1 << 28); os2W.u32(0); os2W.u32(0) // Private Use Area bit 60 (32 + 28)
  os2W.str('BYDM')
  os2W.u16(0x00c0) // REGULAR | USE_TYPO_METRICS
  os2W.u16(START_CODE)
  os2W.u16(endCode)
  os2W.i16(ASCENT)
  os2W.i16(DESCENT)
  os2W.i16(64) // sTypoLineGap
  os2W.u16(ASCENT)
  os2W.u16(-DESCENT)
  os2W.u32(1); os2W.u32(0)
  os2W.i16(512) // sxHeight
  os2W.i16(768) // sCapHeight
  os2W.u16(0); os2W.u16(32); os2W.u16(0)
  const os2Buf = os2W.toBuffer()

  // name table (Platform 1 Mac + Platform 3 Windows UTF-16BE)
  const namePairs = [
    [1, 'apple_music'],
    [2, 'Regular'],
    [3, 'apple_music 1.0'],
    [4, 'apple_music'],
    [5, 'Version 1.0'],
    [6, 'apple_music'],
  ]
  const records = []
  const strChunks = []
  let strOff = 0
  // Platform 1 (Mac Roman)
  for (const [id, text] of namePairs) {
    const b = Buffer.from(text, 'ascii')
    records.push({ pid: 1, eid: 0, lid: 0, nid: id, len: b.length, off: strOff })
    strChunks.push(b)
    strOff += b.length
  }
  // Platform 3 (Windows Unicode BMP UTF-16BE)
  for (const [id, text] of namePairs) {
    const b = Buffer.alloc(text.length * 2)
    for (let i = 0; i < text.length; i++) b.writeUInt16BE(text.charCodeAt(i), i * 2)
    records.push({ pid: 3, eid: 1, lid: 0x0409, nid: id, len: b.length, off: strOff })
    strChunks.push(b)
    strOff += b.length
  }
  const nameW = new BufWriter()
  nameW.u16(0) // format
  nameW.u16(records.length)
  nameW.u16(6 + records.length * 12) // stringOffset
  for (const r of records) {
    nameW.u16(r.pid); nameW.u16(r.eid); nameW.u16(r.lid); nameW.u16(r.nid); nameW.u16(r.len); nameW.u16(r.off)
  }
  for (const c of strChunks) nameW.push(c)
  const nameBuf = nameW.toBuffer()

  // post (Format 3.0)
  const postW = new BufWriter()
  postW.u32(0x00030000)
  postW.u32(0) // italicAngle
  postW.i16(-100); postW.i16(50) // underlinePosition, Thickness
  postW.u32(0) // isFixedPitch
  postW.u32(0); postW.u32(0); postW.u32(0); postW.u32(0)
  const postBuf = postW.toBuffer()

  // Assemble all 10 tables in sorted tag order
  const tableMap = [
    ['OS/2', os2Buf],
    ['cmap', cmapBuf],
    ['glyf', glyfBuf],
    ['head', headBuf],
    ['hhea', hheaBuf],
    ['hmtx', hmtxBuf],
    ['loca', locaBuf],
    ['maxp', maxpBuf],
    ['name', nameBuf],
    ['post', postBuf],
  ].sort((a, b) => (a[0] < b[0] ? -1 : 1))

  const numTables = tableMap.length
  const entrySelectorT = Math.floor(Math.log2(numTables))
  const searchRangeT = Math.pow(2, entrySelectorT) * 16
  const rangeShiftT = numTables * 16 - searchRangeT

  const headerSize = 12 + numTables * 16
  let offset = headerSize
  const dirEntries = []
  let headTableOffset = 0

  for (const [tag, buf] of tableMap) {
    if (tag === 'head') headTableOffset = offset
    const paddedLen = (buf.length + 3) & ~3
    dirEntries.push({ tag, buf, checkSum: calcChecksum(buf), offset, length: buf.length, paddedLen })
    offset += paddedLen
  }

  const out = new BufWriter()
  out.u32(0x00010000)
  out.u16(numTables)
  out.u16(searchRangeT)
  out.u16(entrySelectorT)
  out.u16(rangeShiftT)
  for (const d of dirEntries) {
    out.str(d.tag)
    out.u32(d.checkSum)
    out.u32(d.offset)
    out.u32(d.length)
  }
  for (const d of dirEntries) {
    out.push(d.buf)
    const pad = d.paddedLen - d.length
    if (pad > 0) out.push(Buffer.alloc(pad))
  }

  const finalBuf = out.toBuffer()
  const totalCheck = calcChecksum(finalBuf)
  const adjust = (0xb1b0afba - totalCheck) >>> 0
  finalBuf.writeUInt32BE(adjust, headTableOffset + 8)

  fs.mkdirSync(path.dirname(TTF_OUT), { recursive: true })
  fs.writeFileSync(TTF_OUT, finalBuf)

  // IcoMoon selection.json compatible with react-native-vector-icons createIconSetFromIcoMoon
  const selection = {
    IcoMoonType: 'selection',
    icons: GLYPHS.map((g, idx) => ({
      icon: {
        paths: [],
        attrs: [],
        isMulticolor: false,
        isMulticolor2: false,
        grid: 24,
        tags: [g.name],
      },
      attrs: [],
      properties: {
        order: idx + 1,
        id: idx + 1,
        name: g.name,
        prevSize: 24,
        code: START_CODE + idx,
      },
      setIdx: 0,
      setId: 1,
      iconIdx: idx,
    })),
    height: UPM,
    metadata: {
      name: 'apple_music',
    },
    preferences: {
      fontPref: {
        prefix: 'am-',
        metadata: {
          fontFamily: 'apple_music',
          majorVersion: 1,
          minorVersion: 0,
        },
        metrics: {
          emSize: UPM,
          baseline: 6.25,
          whitespace: 50,
        },
      },
    },
  }
  fs.mkdirSync(path.dirname(JSON_OUT), { recursive: true })
  fs.writeFileSync(JSON_OUT, JSON.stringify(selection, null, 2) + '\n')

  console.log(`Built ${TTF_OUT} (${finalBuf.length} bytes, ${GLYPHS.length} glyphs)`)
  console.log(`Built ${JSON_OUT}`)
}

buildFont()
