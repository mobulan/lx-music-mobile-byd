import { getPlayInfo } from '@/utils/data'
import { getListMusics } from '@/core/list'
import { playList, play, restoreFromQueueItem } from '@/core/player/player'
import { playQueueEngine } from '@/plugins/playQueue'


export default async(setting: LX.AppSetting) => {
  const info = await getPlayInfo()
  global.lx.restorePlayInfo = null

  // 优先恢复无上限持久化队列的当前曲目，防止旧 playInfo 劫持或覆写 3000+ 首预规划队列
  const restoredItem = playQueueEngine.getCurrentItem()
  if (restoredItem) {
    await restoreFromQueueItem(restoredItem, info)
    if (setting['player.startupAutoPlay']) setTimeout(play)
    return
  }

  if (!info?.listId || info.index < 0) return

  const list = await getListMusics(info.listId)
  if (!list[info.index]) return
  global.lx.restorePlayInfo = info

  await playList(info.listId, info.index)

  if (setting['player.startupAutoPlay']) setTimeout(play)


  // if (!info.list || !info.list[info.index]) {
  //   const info2 = { ...info }
  //   if (info2.list) {
  //     info2.music = info2.list[info2.index]?.name
  //     info2.list = info2.list.length
  //   }
  //   toast('恢复播放数据失败，请去错误日志查看', 'long')
  //   log.warn('Restore Play Info failed: ', JSON.stringify(info2, null, 2))

  //   return
  // }

  // let setting = store.getState().common.setting
  // global.restorePlayInfo = {
  //   info,
  //   startupAutoPlay: setting.startupAutoPlay,
  // }

  // store.dispatch(playerAction.setList({
  //   list: {
  //     list: info.list,
  //     id: info.listId,
  //   },
  //   index: info.index,
  // }))
}
