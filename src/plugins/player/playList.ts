import TrackPlayer, { State } from 'react-native-track-player'
import BackgroundTimer from 'react-native-background-timer'
import { defaultUrl } from '@/config'
// import { action as playerAction } from '@/store/modules/player'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import { reportVoiceState } from '@/utils/nativeModules/voice'


const list: LX.Player.Track[] = []
const prestagedState = {
  trackId: null as string | null,
  musicId: null as string | null,
  url: null as string | null,
  inFlight: false,
}
let prestageSeq = 0
let trackEndDispatched = false

const resetPrestagedMeta = () => {
  prestagedState.trackId = null
  prestagedState.musicId = null
  prestagedState.url = null
}

const setPrestagedMeta = (trackId: string, musicId: string, url: string) => {
  prestagedState.trackId = trackId
  prestagedState.musicId = musicId
  prestagedState.url = url
}

const syncListFromQueue = (queue: LX.Player.Track[]) => {
  list.splice(0, list.length, ...queue)
}

export const isPrestagedTrackId = (trackId: string | undefined | null): boolean => {
  return Boolean(trackId && prestagedState.trackId && trackId === prestagedState.trackId)
}

export const getPrestagedMusicId = (): string | null => prestagedState.musicId

export const markTrackEndDispatched = (): boolean => {
  if (trackEndDispatched) return false
  trackEndDispatched = true
  return true
}

const defaultUserAgent = 'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36'
const httpRxp = /^(https?:\/\/.+|\/.+)/

export const state = {
  isPlaying: false,
  prevDuration: -1,
}

const formatMusicInfo = (musicInfo: LX.Player.PlayMusic) => {
  return 'progress' in musicInfo ? {
    id: musicInfo.id,
    pic: musicInfo.metadata.musicInfo.meta.picUrl,
    name: musicInfo.metadata.musicInfo.name,
    singer: musicInfo.metadata.musicInfo.singer,
    album: musicInfo.metadata.musicInfo.meta.albumName,
  } : {
    id: musicInfo.id,
    pic: musicInfo.meta.picUrl,
    name: musicInfo.name,
    singer: musicInfo.singer,
    album: musicInfo.meta.albumName,
  }
}

const getCurrentFullLyric = (targetId: string | null) => {
  if (settingState.setting['player.isFixedNotificationTitle']) return ''
  return (settingState.setting['player.isShowBluetoothFullLyric'] && targetId &&
      playerState.musicInfo.id == targetId && playerState.musicInfo.lrc)
    ? playerState.musicInfo.lrc
    : ''
}

const buildTracks = (musicInfo: LX.Player.PlayMusic, url?: LX.Player.Track['url'], duration?: LX.Player.Track['duration']): LX.Player.Track[] => {
  const mInfo = formatMusicInfo(musicInfo)
  const track = [] as LX.Player.Track[]
  const isShowNotificationImage = settingState.setting['player.isShowNotificationImage']
  const album = mInfo.album || undefined
  const artwork = isShowNotificationImage && mInfo.pic && httpRxp.test(mInfo.pic) ? mInfo.pic : undefined
  const lyric = getCurrentFullLyric(mInfo.id)
  if (url) {
    track.push({
      id: `${mInfo.id}__//${Math.random()}__//${url}`,
      url,
      title: mInfo.name || 'Unknow',
      artist: mInfo.singer || 'Unknow',
      album,
      artwork,
      userAgent: defaultUserAgent,
      musicId: mInfo.id,
      lyric,
      // original: { ...musicInfo },
      duration,
    })
  }
  track.push({
    id: `${mInfo.id}__//${Math.random()}__//default`,
    url: defaultUrl,
    title: mInfo.name || 'Unknow',
    artist: mInfo.singer || 'Unknow',
    album,
    artwork,
    musicId: mInfo.id,
    lyric,
    // original: { ...musicInfo },
    duration: 0,
  })
  return track
  // console.log('buildTrack', musicInfo.name, url)
}
// const buildTrack = (musicInfo: LX.Player.PlayMusic, url: LX.Player.Track['url'], duration?: LX.Player.Track['duration']): LX.Player.Track => {
//   const mInfo = formatMusicInfo(musicInfo)
//   const isShowNotificationImage = settingState.setting['player.isShowNotificationImage']
//   const album = mInfo.album || undefined
//   const artwork = isShowNotificationImage && mInfo.pic && httpRxp.test(mInfo.pic) ? mInfo.pic : undefined
//   return url
//     ? {
//         id: `${mInfo.id}__//${Math.random()}__//${url}`,
//         url,
//         title: mInfo.name || 'Unknow',
//         artist: mInfo.singer || 'Unknow',
//         album,
//         artwork,
//         userAgent: defaultUserAgent,
//         musicId: `${mInfo.id}`,
//         original: { ...musicInfo },
//         duration,
//       }
//     : {
//         id: `${mInfo.id}__//${Math.random()}__//default`,
//         url: defaultUrl,
//         title: mInfo.name || 'Unknow',
//         artist: mInfo.singer || 'Unknow',
//         album,
//         artwork,
//         musicId: `${mInfo.id}`,
//         original: { ...musicInfo },
//         duration: 0,
//       }
// }

export const isTempTrack = (trackId: string) => /\/\/default$/.test(trackId)


export const clearTrackList = () => {
  list.splice(0, list.length)
  resetPrestagedMeta()
  prestagedState.inFlight = false
  trackEndDispatched = false
  prestageSeq += 1
}

export const getCurrentTrack = async(): Promise<LX.Player.Track | undefined> => {
  let idx = await TrackPlayer.getCurrentTrack()
  if (idx == null || idx < 0) return undefined
  for (let attempt = 0; attempt < 2; attempt++) {
    const nativeTrack = await TrackPlayer.getTrack(idx).catch(() => null) as LX.Player.Track | null
    const idxAfter = await TrackPlayer.getCurrentTrack()
    if (idxAfter === idx) {
      return nativeTrack ?? list[idx]
    }
    if (idxAfter == null || idxAfter < 0) return undefined
    idx = idxAfter
  }
  const finalTrack = await TrackPlayer.getTrack(idx).catch(() => null) as LX.Player.Track | null
  return finalTrack ?? list[idx]
}
export const getCurrentTrackId = async(): Promise<string | undefined> => {
  const track = await getCurrentTrack()
  return typeof track?.id === 'string' ? track.id : undefined
}

export const updateMetaData = async(musicInfo: LX.Player.MusicInfo, isPlay: boolean, force = false) => {
  if (!force && isPlay == state.isPlaying) {
    const duration = await TrackPlayer.getDuration()
    if (state.prevDuration != duration) {
      state.prevDuration = duration
      const trackInfo = await getCurrentTrack()
      if (trackInfo && musicInfo) {
        delayUpdateMusicInfo(musicInfo)
      }
    }
  } else {
    const [duration, trackInfo] = await Promise.all([TrackPlayer.getDuration(), getCurrentTrack()])
    state.prevDuration = duration
    if (trackInfo && musicInfo) {
      delayUpdateMusicInfo(musicInfo)
    }
  }
}

export const initTrackInfo = async(musicInfo: LX.Player.PlayMusic, mInfo: LX.Player.MusicInfo) => {
  prestageSeq += 1
  const run = async() => {
    resetPrestagedMeta()
    trackEndDispatched = false
    const tracks = buildTracks(musicInfo)
    await TrackPlayer.add(tracks)
    const queue = await TrackPlayer.getQueue() as LX.Player.Track[]
    syncListFromQueue(queue)
    const targetIdx = queue.findIndex(t => t.id == tracks[0].id)
    if (targetIdx >= 0) {
      await TrackPlayer.skip(targetIdx)
      global.lx.playerTrackId = tracks[0].id as string
    }
    delayUpdateMusicInfo(mInfo)
  }
  playPromise = playPromise.catch(() => {}).then(run)
  return playPromise
}

const handleClearPrestagedTail = async() => {
  if (!global.lx.playerStatus.isInitialized) {
    resetPrestagedMeta()
    return
  }
  const queue = await TrackPlayer.getQueue() as LX.Player.Track[]
  syncListFromQueue(queue)
  const curIdx = await TrackPlayer.getCurrentTrack()
  if (curIdx == null || curIdx < 0 || curIdx >= queue.length) {
    resetPrestagedMeta()
    return
  }
  // If currently on a sentinel track, trim everything right after curIdx; otherwise keep [curIdx, curIdx + 1]
  const curId = queue[curIdx].id as string
  const tailStart = isTempTrack(curId) ? curIdx + 1 : curIdx + 2
  if (tailStart < queue.length) {
    const removeIndices: number[] = []
    for (let i = tailStart; i < queue.length; i++) removeIndices.push(i)
    await TrackPlayer.remove(removeIndices).catch(() => {})
    const updated = await TrackPlayer.getQueue() as LX.Player.Track[]
    syncListFromQueue(updated)
  }
  resetPrestagedMeta()
}

const handlePrestageNextTrack = async(
  musicInfo: LX.Player.PlayMusic,
  url: string,
  expectedSeq: number,
  expectedActionId: number,
) => {
  if (!url || !global.lx.playerStatus.isInitialized) return
  prestagedState.inFlight = true
  try {
    const mInfo = formatMusicInfo(musicInfo)
    const queue = await TrackPlayer.getQueue() as LX.Player.Track[]
    syncListFromQueue(queue)
    if (expectedSeq !== prestageSeq || expectedActionId !== actionId) return

    const curIdx = await TrackPlayer.getCurrentTrack()
    if (curIdx == null || curIdx < 0 || curIdx + 1 >= queue.length) return
    const curId = queue[curIdx].id as string
    const nextSentinelId = queue[curIdx + 1].id as string
    // Require a valid [curTrack, curDefaultTrack] pair before staging next track behind the sentinel
    if (isTempTrack(curId) || !isTempTrack(nextSentinelId)) return

    if (prestagedState.trackId && prestagedState.musicId === mInfo.id && prestagedState.url === url) {
      const existingIdx = queue.findIndex((t, i) => i >= curIdx + 2 && t.id === prestagedState.trackId)
      if (existingIdx >= 0 && existingIdx + 1 < queue.length && isTempTrack(queue[existingIdx + 1].id as string)) {
        return
      }
    }

    // Remove any stale pre-staged entries after [curIdx, curIdx + 1]
    const tailStart = curIdx + 2
    if (tailStart < queue.length) {
      const removeIndices: number[] = []
      for (let i = tailStart; i < queue.length; i++) removeIndices.push(i)
      await TrackPlayer.remove(removeIndices).catch(() => {})
    }
    if (expectedSeq !== prestageSeq || expectedActionId !== actionId) return

    const preTracks = buildTracks(musicInfo, url)
    await TrackPlayer.add(preTracks)
    const updated = await TrackPlayer.getQueue() as LX.Player.Track[]
    syncListFromQueue(updated)
    if (expectedSeq !== prestageSeq || expectedActionId !== actionId) {
      await handleClearPrestagedTail().catch(() => {})
      return
    }
    setPrestagedMeta(preTracks[0].id as string, mInfo.id, url)
  } finally {
    prestagedState.inFlight = false
  }
}

export const prestageNextTrack = (musicInfo: LX.Player.PlayMusic, url: string) => {
  if (!url || !global.lx.playerStatus.isInitialized) return
  const mInfo = formatMusicInfo(musicInfo)
  if (prestagedState.trackId && prestagedState.musicId === mInfo.id && prestagedState.url === url) return
  const seq = ++prestageSeq
  const curAction = actionId
  playPromise = playPromise.catch(() => {}).then(async() => {
    if (seq !== prestageSeq || curAction !== actionId) return
    await handlePrestageNextTrack(musicInfo, url, seq, curAction).catch((err) => {
      console.log('prestageNextTrack error:', err)
    })
  })
}

export const clearPrestagedTrack = () => {
  const seq = ++prestageSeq
  const curAction = actionId
  if (!prestagedState.trackId && !prestagedState.inFlight && list.length <= 2) return
  playPromise = playPromise.catch(() => {}).then(async() => {
    if (seq !== prestageSeq || curAction !== actionId) return
    await handleClearPrestagedTail().catch(() => {})
  })
}

export const stopTrackPlayer = async() => {
  const id = actionId = Math.random()
  prestageSeq += 1
  const run = async() => {
    if (id !== actionId) return
    resetPrestagedMeta()
    trackEndDispatched = false
    await TrackPlayer.stop().catch(() => {})
    const curId = await getCurrentTrackId()
    if (curId && !isTempTrack(curId)) {
      await TrackPlayer.skipToNext().catch(() => {})
    }
    await handleClearPrestagedTail().catch(() => {})
  }
  playPromise = playPromise.catch(() => {}).then(run)
  return playPromise
}

const notifyActiveSkipPlayback = async(
  targetTrack: LX.Player.Track,
  expectedMusicId: string,
  expectedActionId: number,
) => {
  const trackId = targetTrack.id as string
  if (isTempTrack(trackId)) return
  if (expectedActionId !== actionId || playerState.musicInfo.id !== expectedMusicId) return
  const tpState = await TrackPlayer.getState().catch(() => State.None)
  if (expectedActionId !== actionId || playerState.musicInfo.id !== expectedMusicId) return
  if (tpState == State.Playing) {
    // Refresh notification/Bluetooth metadata & progress/lyric/history even when ExoPlayer stays continuously Playing
    void updateMetaData(playerState.musicInfo, true, true)
    global.app_event.playerPlaying()
    global.app_event.play()
    try {
      const title = playerState.musicInfo.name
      if (title) reportVoiceState(true, String(title), String(playerState.musicInfo.singer ?? ''))
    } catch {}
  }
}

const handlePlayMusic = async(
  musicInfo: LX.Player.PlayMusic,
  url: string,
  time: number,
  expectedActionId: number,
) => {
  if (expectedActionId !== actionId) return
  const mInfo = formatMusicInfo(musicInfo)
  const [currentTrackIndex, initialQueue] = await Promise.all([
    TrackPlayer.getCurrentTrack(),
    TrackPlayer.getQueue() as Promise<LX.Player.Track[]>,
  ])
  syncListFromQueue(initialQueue)
  if (expectedActionId !== actionId) return

  // Fast-path: hit pre-staged local MediaItem already instantiated inside ExoPlayer's queue
  let targetTrack: LX.Player.Track | null = null
  let targetIdx = -1
  if (prestagedState.trackId && prestagedState.musicId === mInfo.id && prestagedState.url === url) {
    const minIdx = currentTrackIndex != null ? currentTrackIndex + 1 : 0
    const hitIdx = initialQueue.findIndex(
      (t, i) => i >= minIdx && t.id === prestagedState.trackId && t.url === url,
    )
    if (hitIdx >= 0 && hitIdx + 1 < initialQueue.length && isTempTrack(initialQueue[hitIdx + 1].id as string)) {
      targetIdx = hitIdx
      targetTrack = initialQueue[hitIdx]
    }
  }

  // Clear prestage flag & end-dispatched guard BEFORE skip so PlaybackTrackChanged treats this transition as intentional
  resetPrestagedMeta()
  trackEndDispatched = false

  if (targetTrack && targetIdx >= 0) {
    await TrackPlayer.skip(targetIdx)
    global.lx.playerTrackId = targetTrack.id as string
  } else {
    const tracks = buildTracks(musicInfo, url)
    targetTrack = tracks[0]
    await TrackPlayer.add(tracks)
    const queue = await TrackPlayer.getQueue() as LX.Player.Track[]
    syncListFromQueue(queue)
    if (expectedActionId !== actionId) return
    targetIdx = queue.findIndex(t => t.id == targetTrack!.id)
    if (targetIdx < 0) return
    await TrackPlayer.skip(targetIdx)
    global.lx.playerTrackId = targetTrack.id as string
  }

  if (expectedActionId !== actionId) return

  const targetId = targetTrack.id as string
  let shouldNotifyPlaying = false
  if (isTempTrack(targetId)) {
    await TrackPlayer.pause()
  } else {
    if (time > 0) await TrackPlayer.seekTo(time)
    if (global.lx.restorePlayInfo) {
      await TrackPlayer.pause()
      global.lx.restorePlayInfo = null
    } else {
      await TrackPlayer.play()
      shouldNotifyPlaying = true
    }
  }

  // Trim old tracks before targetIdx so queue returns to a clean [targetTrack, targetDefaultTrack]
  if (targetIdx > 0) {
    const removeIndices = Array(targetIdx).fill(null).map((_, i) => i)
    await TrackPlayer.remove(removeIndices).catch(() => {})
    const trimmedQueue = await TrackPlayer.getQueue() as LX.Player.Track[]
    syncListFromQueue(trimmedQueue)
  }

  if (shouldNotifyPlaying && expectedActionId === actionId) {
    await notifyActiveSkipPlayback(targetTrack, mInfo.id, expectedActionId)
  }
}
let playPromise = Promise.resolve()
let actionId = Math.random()
export const cancelPendingPlayMusic = () => {
  actionId = Math.random()
  prestageSeq += 1
}
export const playMusic = (musicInfo: LX.Player.PlayMusic, url: string, time: number) => {
  const id = actionId = Math.random()
  prestageSeq += 1
  playPromise = playPromise.catch(() => {}).then(async() => {
    if (id != actionId) return
    await handlePlayMusic(musicInfo, url, time, id).catch((err) => {
      console.log('handlePlayMusic error:', err)
    })
  })
}

// let musicId = null
// let duration = 0
let prevArtwork: string | undefined
const updateMetaInfo = async(mInfo: LX.Player.MusicInfo) => {
  const isShowNotificationImage = settingState.setting['player.isShowNotificationImage']
  // const mInfo = formatMusicInfo(musicInfo)
  // console.log('+++++updateMusicPic+++++', track.artwork, track.duration)

  // if (track.musicId == musicId) {
  //   if (global.playInfo.musicInfo.img != null) artwork = global.playInfo.musicInfo.img
  //   if (track.duration != null) duration = global.playInfo.duration
  // } else {
  //   musicId = track.musicId
  //   artwork = global.playInfo.musicInfo.img
  //   duration = global.playInfo.duration || 0
  // }
  // console.log('+++++updateMetaInfo+++++', mInfo.name)
  state.isPlaying = await TrackPlayer.getState() == State.Playing
  let artwork = isShowNotificationImage ? mInfo.pic ?? prevArtwork : undefined
  if (mInfo.pic) prevArtwork = mInfo.pic
  let title: string
  let artist: string
  let album: string | undefined
  const isFixed = settingState.setting['player.isFixedNotificationTitle']
  if (isFixed || !settingState.setting['player.isShowBluetoothLyric'] || playerState.lastLyric == null) {
    title = mInfo.name ?? 'Unknow'
    artist = mInfo.singer ?? 'Unknow'
    album = mInfo.album ?? undefined
  } else {
    const lrc = (playerState.lastLyric ?? '').trim()
    title = lrc.length > 12 ? lrc.slice(0, 12) : lrc
    const next = (playerState.lastLyricNext ?? '').trim()
    artist = next
      ? (next.length > 12 ? next.slice(0, 12) : next)
      : `${mInfo.name}${mInfo.singer ? ` - ${mInfo.singer}` : ''}`
    album = ''
  }
  await TrackPlayer.updateNowPlayingMetadata({
    title,
    artist,
    album,
    artwork,
    duration: state.prevDuration || 0,
    lyric: getCurrentFullLyric(mInfo.id),
  }, state.isPlaying)
}


// 解决快速切歌导致的通知栏歌曲信息与当前播放歌曲对不上的问题
const debounceUpdateMetaInfoTools = {
  updateMetaPromise: Promise.resolve(),
  musicInfo: null as LX.Player.MusicInfo | null,
  debounce(fn: (musicInfo: LX.Player.MusicInfo) => void | Promise<void>) {
    // let delayTimer = null
    let isDelayRun = false
    let timer: number | null = null
    let _musicInfo: LX.Player.MusicInfo | null = null
    return (musicInfo: LX.Player.MusicInfo) => {
      // console.log('debounceUpdateMetaInfoTools', musicInfo)
      if (timer) {
        BackgroundTimer.clearTimeout(timer)
        timer = null
      }
      // if (delayTimer) {
      //   BackgroundTimer.clearTimeout(delayTimer)
      //   delayTimer = null
      // }
      if (isDelayRun) {
        _musicInfo = musicInfo
        timer = BackgroundTimer.setTimeout(() => {
          timer = null
          let musicInfo = _musicInfo
          _musicInfo = null
          if (!musicInfo) return
          // isDelayRun = false
          void fn(musicInfo)
        }, 500)
      } else {
        isDelayRun = true
        void fn(musicInfo)
        BackgroundTimer.setTimeout(() => {
          // delayTimer = null
          isDelayRun = false
        }, 500)
      }
    }
  },
  init() {
    return this.debounce(async(musicInfo: LX.Player.MusicInfo) => {
      this.musicInfo = musicInfo
      return this.updateMetaPromise.then(() => {
        // console.log('run')
        if (this.musicInfo?.id === musicInfo.id) {
          this.updateMetaPromise = updateMetaInfo(musicInfo)
        }
      })
    })
  },
}

export const delayUpdateMusicInfo = debounceUpdateMetaInfoTools.init()

// export const delayUpdateMusicInfo = ((fn, delay = 800) => {
//   let delayTimer = null
//   let isDelayRun = false
//   let timer = null
//   let _track = null
//   return track => {
//     _track = track
//     if (timer) {
//       BackgroundTimer.clearTimeout(timer)
//       timer = null
//     }
//     if (isDelayRun) {
//       if (delayTimer) {
//         BackgroundTimer.clearTimeout(delayTimer)
//         delayTimer = null
//       }
//       timer = BackgroundTimer.setTimeout(() => {
//         timer = null
//         let track = _track
//         _track = null
//         isDelayRun = false
//         fn(track)
//       }, delay)
//     } else {
//       isDelayRun = true
//       fn(track)
//       delayTimer = BackgroundTimer.setTimeout(() => {
//         delayTimer = null
//         isDelayRun = false
//       }, 500)
//     }
//   }
// })(track => {
//   console.log('+++++delayUpdateMusicPic+++++', track.artwork)
//   updateMetaInfo(track)
// })
