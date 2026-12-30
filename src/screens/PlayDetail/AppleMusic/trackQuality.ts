import { getPlayQuality } from '@/core/music/utils'

const LOSSLESS_EXTS = new Set(['flac', 'wav', 'ape', 'alac', 'aiff', 'aif', 'dsf', 'dff'])

const QUALITY_LABELS: Record<string, string> = {
  flac24bit: 'Hi-Res',
  flac: 'FLAC 无损',
  wav: 'WAV 无损',
  ape: 'APE 无损',
  '320k': '320k',
  '192k': '192k',
  '128k': '128k',
}

export interface TrackQualityInfo {
  label: string
  isLocal: boolean
  isLossless: boolean
}

const unwrapMusicInfo = (
  raw: LX.Player.PlayMusicInfo['musicInfo'] | null | undefined,
): { plain: LX.Music.MusicInfo | null, downloadQuality?: string, isDownloaded: boolean } => {
  if (!raw) return { plain: null, isDownloaded: false }
  if ('progress' in raw) {
    return {
      plain: raw.metadata?.musicInfo ?? null,
      downloadQuality: raw.metadata?.quality,
      isDownloaded: true,
    }
  }
  return { plain: raw, isDownloaded: false }
}

const inferLocalQuality = (info: LX.Music.MusicInfoLocal): { label: string, isLossless: boolean } => {
  const filePath = info.meta?.filePath ?? ''
  const extRaw = (info.meta?.ext || (filePath.split('.').pop() ?? '')).toLowerCase().replace(/^\./, '')

  if (LOSSLESS_EXTS.has(extRaw)) {
    const tag = extRaw === 'flac' ? 'FLAC' : extRaw.toUpperCase()
    return { label: `${tag} 无损`, isLossless: true }
  }

  // Detect explicit bitrate hints in filename if present (e.g. 320k / 192k / 128k)
  const brMatch = /\b(320|256|192|128)k(?:bps)?\b/i.exec(filePath)
  if (extRaw === 'mp3') {
    return { label: brMatch ? `${brMatch[1]}k MP3` : 'MP3', isLossless: false }
  }
  if (extRaw === 'm4a' || extRaw === 'aac') {
    return { label: brMatch ? `${brMatch[1]}k AAC` : 'AAC', isLossless: false }
  }
  if (extRaw === 'ogg' || extRaw === 'opus') {
    return { label: extRaw.toUpperCase(), isLossless: false }
  }
  if (extRaw && extRaw.length <= 5) {
    return { label: extRaw.toUpperCase(), isLossless: false }
  }
  return { label: '', isLossless: false }
}

/**
 * Computes the true audio quality badge and local-playback status for the active track.
 * Never fabricates a "Lossless" or fallback "128k" badge when metadata or API quality list is absent.
 */
export const resolveTrackQuality = (
  rawMusicInfo: LX.Player.PlayMusicInfo['musicInfo'] | null | undefined,
  preferredQuality: LX.Quality,
): TrackQualityInfo => {
  const { plain, downloadQuality, isDownloaded } = unwrapMusicInfo(rawMusicInfo)
  if (!plain) {
    return { label: '', isLocal: false, isLossless: false }
  }

  if (plain.source === 'local') {
    const localInfo = inferLocalQuality(plain)
    return {
      label: localInfo.label,
      isLocal: true,
      isLossless: localInfo.isLossless,
    }
  }

  if (downloadQuality) {
    return {
      label: QUALITY_LABELS[downloadQuality] || '',
      isLocal: true,
      isLossless: downloadQuality === 'flac' || downloadQuality === 'flac24bit' || downloadQuality === 'wav' || downloadQuality === 'ape',
    }
  }

  const qualityList = global.lx?.qualityList?.[plain.source]
  if (!plain.meta?._qualitys || !qualityList?.length) {
    return { label: '', isLocal: isDownloaded, isLossless: false }
  }

  const effectiveQuality = getPlayQuality(preferredQuality, plain)
  const label = QUALITY_LABELS[effectiveQuality] || ''
  return {
    label,
    isLocal: isDownloaded,
    isLossless: effectiveQuality === 'flac' || effectiveQuality === 'flac24bit',
  }
}
