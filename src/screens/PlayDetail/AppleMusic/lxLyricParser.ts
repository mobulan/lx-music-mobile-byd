import { type Line } from '@/plugins/lyric'

export const WORD_SWEEP_TAIL_MS = 240

export interface LineWordTiming {
  /** Compact native payload: "charStart,charEnd,offsetMs,durMs;..." */
  encoded: string
  /** End time of the last syllable relative to line start (ms) */
  totalMs: number
}

interface ParsedWordToken {
  start: number
  end: number
  offsetMs: number
  durMs: number
}

interface ParsedLxLine {
  time: number
  text: string
  normText: string
  tokens: ParsedWordToken[]
  totalMs: number
}

const TIME_FIELD_RXP = /^(?:\[[\d:.]+\])+/
const TIME_ITEM_RXP = /\d{1,3}(?::\d{1,3}){0,2}(?:\.\d{1,3})?/g
const MS_TIME_RXP = /\[\d{1,3}(?::\d{1,3}){0,2}\.\d{3}]/
const WORD_TAG_RXP = /<(-?\d+),(-?\d+)(?:,-?\d+)?>/g

const normalizeLyricText = (s: string) => s.trim().replace(/\s+/g, ' ')

const parseTimeLabelMs = (label: string, isMsTime: boolean): number | null => {
  const parts = label.split(':')
  if (parts.length < 2 || parts.length > 3) return null
  let h = 0
  let m = 0
  let secPart = ''
  if (parts.length === 3) {
    h = parseInt(parts[0], 10)
    m = parseInt(parts[1], 10)
    secPart = parts[2]
  } else {
    m = parseInt(parts[0], 10)
    secPart = parts[1]
  }
  const dotIdx = secPart.indexOf('.')
  const s = parseInt(dotIdx >= 0 ? secPart.slice(0, dotIdx) : secPart, 10)
  let ms = 0
  if (dotIdx >= 0) {
    const frac = secPart.slice(dotIdx + 1)
    if (frac.length >= 3) {
      ms = parseInt(frac.slice(0, 3), 10)
    } else if (frac.length === 2) {
      ms = parseInt(frac, 10) * (isMsTime ? 1 : 10)
    } else if (frac.length === 1) {
      ms = parseInt(frac, 10) * (isMsTime ? 1 : 100)
    }
  }
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s) || !Number.isFinite(ms)) {
    return null
  }
  return h * 3600000 + m * 60000 + s * 1000 + ms
}

const parseWordBody = (body: string): { text: string, tokens: ParsedWordToken[], totalMs: number } | null => {
  WORD_TAG_RXP.lastIndex = 0
  const matches: Array<{ index: number, length: number, offsetMs: number, durMs: number }> = []
  let m: RegExpExecArray | null
  while ((m = WORD_TAG_RXP.exec(body)) !== null) {
    const offsetMs = parseInt(m[1], 10)
    const durMs = parseInt(m[2], 10)
    if (Number.isFinite(offsetMs) && Number.isFinite(durMs)) {
      matches.push({
        index: m.index,
        length: m[0].length,
        offsetMs,
        durMs,
      })
    }
  }
  if (!matches.length) return null

  const rawSegments: Array<{ text: string, offsetMs: number, durMs: number }> = []
  let rawFull = ''

  if (matches[0].index > 0) {
    const prefix = body.slice(0, matches[0].index)
    rawFull += prefix
  }

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i]
    const chunkStart = cur.index + cur.length
    const chunkEnd = i + 1 < matches.length ? matches[i + 1].index : body.length
    const chunkText = body.slice(chunkStart, chunkEnd)
    rawSegments.push({
      text: chunkText,
      offsetMs: cur.offsetMs,
      durMs: cur.durMs,
    })
    rawFull += chunkText
  }

  const trimStart = rawFull.length - rawFull.trimStart().length
  const trimEnd = rawFull.trimEnd().length
  if (trimEnd <= trimStart) return null
  const trimmedText = rawFull.slice(trimStart, trimEnd)

  // First collect non-empty trimmed segments so <offset,0> inference looks ahead to the next real token
  const nonEmptySegs: Array<{ start: number, end: number, rawOffset: number, rawDur: number }> = []
  let cursor = matches[0].index > 0 ? matches[0].index : 0
  for (let i = 0; i < rawSegments.length; i++) {
    const seg = rawSegments[i]
    const segRawStart = cursor
    const segRawEnd = cursor + seg.text.length
    cursor = segRawEnd

    const s = Math.max(0, segRawStart - trimStart)
    const e = Math.min(trimmedText.length, segRawEnd - trimStart)
    if (e <= s) continue
    nonEmptySegs.push({
      start: s,
      end: e,
      rawOffset: Math.max(0, Math.round(seg.offsetMs)),
      rawDur: Math.round(seg.durMs),
    })
  }

  if (!nonEmptySegs.length) return null

  const tokens: ParsedWordToken[] = []
  let prevOffset = 0

  for (let i = 0; i < nonEmptySegs.length; i++) {
    const seg = nonEmptySegs[i]
    const offsetMs = Math.max(prevOffset, seg.rawOffset)
    prevOffset = offsetMs

    let durMs = seg.rawDur
    if (durMs <= 0) {
      const nextOff = i + 1 < nonEmptySegs.length ? nonEmptySegs[i + 1].rawOffset : offsetMs + 140
      durMs = nextOff > offsetMs
        ? Math.max(30, Math.min(500, nextOff - offsetMs))
        : 120
    }

    tokens.push({ start: seg.start, end: seg.end, offsetMs, durMs })
  }

  // Enforce strict non-overlapping monotonicity so evalWordSweep never jumps forward on tied/overlapping tags
  let i = 0
  while (i < tokens.length - 1) {
    const cur = tokens[i]
    const nxt = tokens[i + 1]
    if (cur.offsetMs === nxt.offsetMs) {
      // Group of same-start tied tokens (e.g. kw overlapping <t,0>): subdivide span evenly
      let tieEnd = i + 1
      while (tieEnd + 1 < tokens.length && tokens[tieEnd + 1].offsetMs === cur.offsetMs) {
        tieEnd++
      }
      const groupCount = tieEnd - i + 1
      const groupNextStart = tieEnd + 1 < tokens.length ? tokens[tieEnd + 1].offsetMs : -1
      let groupEnd = cur.offsetMs
      for (let k = i; k <= tieEnd; k++) {
        groupEnd = Math.max(groupEnd, tokens[k].offsetMs + tokens[k].durMs)
      }
      if (groupNextStart > cur.offsetMs) {
        groupEnd = Math.min(groupEnd, groupNextStart)
      }
      const span = Math.max(groupCount * 25, groupEnd - cur.offsetMs)
      const step = span / groupCount
      for (let k = 0; k < groupCount; k++) {
        const sOff = Math.round(cur.offsetMs + k * step)
        const eOff = Math.round(cur.offsetMs + (k + 1) * step)
        tokens[i + k].offsetMs = sOff
        tokens[i + k].durMs = Math.max(15, eOff - sOff)
      }
      i = tieEnd
      continue
    }

    if (cur.offsetMs + cur.durMs > nxt.offsetMs) {
      const gap = nxt.offsetMs - cur.offsetMs
      if (gap >= 15) {
        cur.durMs = gap
      } else {
        cur.durMs = 15
        nxt.offsetMs = cur.offsetMs + 15
      }
    }
    i++
  }

  let totalMs = 0
  for (const tok of tokens) {
    const endMs = tok.offsetMs + tok.durMs
    if (endMs > totalMs) totalMs = endMs
  }
  if (totalMs <= 0) return null

  return { text: trimmedText, tokens, totalMs }
}

const parseLxLyric = (lxlrc: string): ParsedLxLine[] => {
  const isMsTime = MS_TIME_RXP.test(lxlrc)
  const rawLines = lxlrc.split(/\r\n|\n|\r/)
  const parsed: ParsedLxLine[] = []

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim()
    if (!line || !line.includes('<')) continue
    const tfMatch = TIME_FIELD_RXP.exec(line)
    if (!tfMatch) continue

    const timeField = tfMatch[0]
    const body = line.slice(timeField.length)
    const parsedBody = parseWordBody(body)
    if (!parsedBody) continue

    const times = timeField.match(TIME_ITEM_RXP)
    if (!times) continue

    const normText = normalizeLyricText(parsedBody.text)
    for (const label of times) {
      const time = parseTimeLabelMs(label, isMsTime)
      if (time == null) continue
      parsed.push({
        time,
        text: parsedBody.text,
        normText,
        tokens: parsedBody.tokens,
        totalMs: parsedBody.totalMs,
      })
    }
  }

  parsed.sort((a, b) => a.time - b.time)
  return parsed
}

/**
 * Align LX Music online word-by-word lyric (`lxlyric`: `[mm:ss.xxx]<offset,dur>word...`)
 * onto `lrc-file-parser` lines with strict character-index safety.
 * Lines without valid word timestamps return `null` so the renderer seamlessly uses uniform sweep.
 */
export const mapLxLyricWordTimings = (
  lxlrc: string | null | undefined,
  lines: Line[],
): Array<LineWordTiming | null> => {
  const result = new Array<LineWordTiming | null>(lines.length).fill(null)
  if (!lxlrc || !lines.length || !lxlrc.includes('<')) return result

  const lxLines = parseLxLyric(lxlrc)
  if (!lxLines.length) return result

  const used = new Uint8Array(lxLines.length)

  for (let i = 0; i < lines.length; i++) {
    const target = lines[i]
    const targetText = target.text
    if (!targetText) continue
    const targetNorm = normalizeLyricText(targetText)

    let bestIdx = -1
    let bestScore = Number.MAX_SAFE_INTEGER

    for (let j = 0; j < lxLines.length; j++) {
      if (used[j]) continue
      const cand = lxLines[j]
      const dt = Math.abs(cand.time - target.time)
      if (dt > 450) {
        if (cand.time - target.time > 450) break
        continue
      }

      // Guarantee exact UTF-16 index alignment so native StaticLayout offsets never drift
      const exactText = cand.text === targetText
      const sameLenNorm = !exactText && cand.text.length === targetText.length && cand.normText === targetNorm
      if (!exactText && !sameLenNorm) continue

      const score = dt + (exactText ? 0 : 20)
      if (score < bestScore) {
        bestScore = score
        bestIdx = j
      }
    }

    if (bestIdx >= 0) {
      used[bestIdx] = 1
      const matched = lxLines[bestIdx]
      const maxLen = targetText.length
      const parts: string[] = []
      for (const tok of matched.tokens) {
        const s = Math.max(0, Math.min(maxLen, tok.start))
        const e = Math.max(s, Math.min(maxLen, tok.end))
        if (e > s) {
          parts.push(`${s},${e},${tok.offsetMs},${tok.durMs}`)
        }
      }
      if (parts.length > 0) {
        result[i] = {
          encoded: parts.join(';'),
          totalMs: matched.totalMs,
        }
      }
    }
  }

  return result
}
