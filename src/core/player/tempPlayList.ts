import playerActions from '@/store/player/action'
import playerState from '@/store/player/state'
import { LIST_IDS } from '@/config/constant'
import { playQueueEngine } from '@/plugins/playQueue'
import { playNext } from './player'


/**
 * 添加歌曲到稍后播放列表（统一交由 Apple Music 风格播放队列插件管理）
 * @param list 歌曲列表
 */
export const addTempPlayList = (list: LX.Player.TempPlayListItem[]) => {
  if (!list.length) return
  const insertNext = list.some(item => item.isTop)
  playQueueEngine.enqueueUpNext(
    list.map(item => ({
      listId: item.listId ?? LIST_IDS.DEFAULT,
      musicInfo: item.musicInfo,
    })),
    insertNext ? 'next' : 'afterUpNext',
  )
  if (!playerState.playMusicInfo.musicInfo) void playNext()
}
/**
 * 从稍后播放列表移除歌曲
 * @param index 歌曲位置
 */
export const removeTempPlayList = (index: number) => {
  playerActions.removeTempPlayList(index)
}
/**
 * 清空稍后播放列表
 */
export const clearTempPlayeList = () => {
  playerActions.clearTempPlayeList()
}
