import { temporaryDirectoryPath, readDir, unlink, mkdir, extname } from '@/utils/fs'
import { readPic as _readPic } from 'react-native-local-media-metadata'
export {
  type MusicMetadata,
  type MusicMetadataFull,
  readMetadata,
  writeMetadata,
  writePic,
  readLyric,
  writeLyric,
} from 'react-native-local-media-metadata'

let clearPromise: Promise<void> | null = null
let ensureDirPromise: Promise<void> | null = null
const picCachePath = temporaryDirectoryPath + '/local-media-metadata'
const READ_PIC_TIMEOUT_MS = 6500

export const scanAudioFiles = async(dirPath: string) => {
  const files = await readDir(dirPath)
  return files.filter(file => {
    if (file.mimeType?.startsWith('audio/')) return true
    if (extname(file?.name ?? '') === 'ogg') return true
    return false
  }).map(file => file)
}

export const ensurePicCacheDir = async() => {
  if (!ensureDirPromise) {
    ensureDirPromise = mkdir(picCachePath)
      .then(() => {}, () => {})
      .finally(() => { ensureDirPromise = null })
  }
  await ensureDirPromise
}

const clearPicCache = async() => {
  if (!clearPromise) {
    clearPromise = unlink(picCachePath)
      .then(() => {}, () => {})
      // Pre-create picCachePath once so concurrent MetadataMedia3.writePic() calls never race on dir.mkdirs()
      .then(async() => {
        await ensurePicCacheDir()
      })
  }
  await clearPromise
}

export const readPic = async(dirPath: string): Promise<string> => {
  await clearPicCache()
  // Bounded timeout guards against native MetadataMedia3.readPic() hanging when a file has zero Metadata entries
  return await new Promise<string>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      reject(new Error('readPic timeout'))
    }, READ_PIC_TIMEOUT_MS)
    _readPic(dirPath, picCachePath).then((res) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(res)
    }).catch((err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(err)
    })
  })
}

// export interface MusicMetadata {
//   type: 'mp3' | 'flac' | 'ogg' | 'wav'
//   bitrate: string
//   interval: number
//   size: number
//   ext: 'mp3' | 'flac' | 'ogg' | 'wav'
//   albumName: string
//   singer: string
//   name: string
// }
// export const readMetadata = async(filePath: string): Promise<MusicMetadata | null> => {
//   return LocalMediaModule.readMetadata(filePath)
// }

// export const readPic = async(filePath: string): Promise<string> => {
//   return LocalMediaModule.readPic(filePath)
// }

// export const readLyric = async(filePath: string): Promise<string> => {
//   return LocalMediaModule.readLyric(filePath)
// }


