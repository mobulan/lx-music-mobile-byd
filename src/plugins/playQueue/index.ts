import { playQueueEngine } from './engine'

export { playQueueEngine } from './engine'
export { default as QueuePanel } from './QueuePanel'
export { default as QueueModal, openPlayQueueModal } from './QueueModal'
export {
  usePlayQueue,
  usePlayHistory,
  useSmartPlaylistRules,
  useAllLibraryTracks,
} from './hooks'
export type {
  QueueItem,
  PlayQueueSnapshot,
  PlayHistoryEntry,
  PlayStatRecord,
  SmartPlaylistRule,
  LibraryTrackEntry,
  QueuePanelTab,
} from './types'

export const initPlayQueuePlugin = async() => {
  await playQueueEngine.init()
}
