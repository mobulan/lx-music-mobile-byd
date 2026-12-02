import { action, state } from '@/store/userApi'
import settingState from '@/store/setting/state'
import { addUserApi, getUserApiScript, removeUserApi as removeUserApiFromStore, setUserApiAllowShowUpdateAlert as setUserApiAllowShowUpdateAlertFromStore } from '@/utils/data'
import { destroyAll, destroyApi, loadScriptTo } from '@/utils/nativeModules/userApi'
import { waitApiInit } from '@/core/init/userApi'
import { clearApiMatrix } from '@/core/sourceSpeedtest'
import { log as writeLog } from '@/utils/log'

const prefetchedIds = new Set<string>()

export const setUserApi = async(apiId: string) => {
  global.lx.qualityList = {}
  setUserApiStatus(false, 'initing')

  const target = state.list.find(api => api.id === apiId)
  if (!target) throw new Error('api not found')
  const script = await getUserApiScript(target.id)
  prefetchedIds.add(target.id)
  loadScriptTo(target.id, { ...target, script })
}

export const prefetchAllUserApis = async() => {
  const activeId = settingState.setting['common.apiSource']
  const waiters: Array<Promise<boolean>> = []
  for (const api of state.list) {
    if (api.id === activeId && global.lx.userApiMap?.[api.id]) continue
    if (prefetchedIds.has(api.id) && global.lx.userApiMap?.[api.id]) continue
    prefetchedIds.add(api.id)
    try {
      const script = await getUserApiScript(api.id)
      if (!script) continue
      loadScriptTo(api.id, { ...api, script })
      waiters.push(waitApiInit(api.id))
    } catch (err) {
      console.log('prefetch user api failed', api.id, err)
    }
  }
  await Promise.allSettled(waiters)
}

export const destroyUserApi = () => {
  prefetchedIds.clear()
  destroyAll()
  global.lx.userApiMap = {}
}

export const setUserApiStatus: typeof action['setStatus'] = (status, message) => {
  action.setStatus(status, message)
}

export const setUserApiList: typeof action['setUserApiList'] = (list) => {
  action.setUserApiList(list)
}

export const importUserApi = async(script: string) => {
  const info = await addUserApi(script)
  action.addUserApi(info)
  prefetchedIds.add(info.id)
  loadScriptTo(info.id, { ...info, script })
}

export const removeUserApi = async(ids: string[]) => {
  const list = await removeUserApiFromStore(ids)
  action.setUserApiList(list)
  for (const id of ids) {
    prefetchedIds.delete(id)
    destroyApi(id)
    if (global.lx.userApiMap) delete global.lx.userApiMap[id]
    clearApiMatrix(id)
  }
}

export const setUserApiAllowShowUpdateAlert = async(id: string, enable: boolean) => {
  await setUserApiAllowShowUpdateAlertFromStore(id, enable)
  action.setUserApiAllowShowUpdateAlert(id, enable)
}

export const log = {
  r_info(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    writeLog.info(...params)
  },
  r_warn(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    writeLog.warn(...params)
  },
  r_error(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    writeLog.error(...params)
  },
  log(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    if (global.lx.isEnableUserApiLog) writeLog.info(...params)
  },
  info(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    if (global.lx.isEnableUserApiLog) writeLog.info(...params)
  },
  warn(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    if (global.lx.isEnableUserApiLog) writeLog.warn(...params)
  },
  error(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    if (global.lx.isEnableUserApiLog) writeLog.error(...params)
  },
}
