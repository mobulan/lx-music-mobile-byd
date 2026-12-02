import { type InitParams, onScriptAction, sendActionTo, type ResponseParams, type UpdateInfoParams, type RequestParams } from '@/utils/nativeModules/userApi'
import { log, setUserApiList, setUserApiStatus } from '@/core/userApi'
import settingState from '@/store/setting/state'
import BackgroundTimer from 'react-native-background-timer'
import { fetchData } from './request'
import { getUserApiList } from '@/utils/data'
import { confirmDialog, openUrl, tipDialog } from '@/utils/tools'

const initWaiters = new Map<string, Array<(ok: boolean) => void>>()

export const waitApiInit = async(apiId: string, timeoutMs = 8000): Promise<boolean> => {
  if (global.lx.userApiMap?.[apiId]) return true
  return new Promise<boolean>((resolve) => {
    let settled = false
    const done = (ok: boolean) => {
      if (settled) return
      settled = true
      BackgroundTimer.clearTimeout(timer)
      resolve(ok)
    }
    const timer = BackgroundTimer.setTimeout(() => {
      done(false)
    }, timeoutMs)
    const list = initWaiters.get(apiId) ?? []
    list.push(done)
    initWaiters.set(apiId, list)
  })
}

const resolveApiWaiters = (apiId: string, ok: boolean) => {
  const list = initWaiters.get(apiId)
  if (!list) return
  initWaiters.delete(apiId)
  for (const fn of list) fn(ok)
}

export default async(setting: LX.AppSetting) => {
  if (!global.lx.userApiMap) global.lx.userApiMap = {}
  const userApiRequestMap = new Map<string, { resolve: (value: ResponseParams['result']) => void, reject: (error: Error) => void, timeout: number }>()
  const scriptRequestMap = new Map<string, { request: Promise<any>, abort: () => void }>()

  const cancelRequest = (requestKey: string) => {
    const target = scriptRequestMap.get(requestKey)
    if (!target) return
    scriptRequestMap.delete(requestKey)
    target.abort()
  }

  const sendScriptRequest = (apiId: string, requestKey: string, url: string, options: RequestParams['options']) => {
    const req = fetchData(url, options)
    req.request.then(response => {
      sendActionTo(apiId, 'response', {
        error: null,
        requestKey,
        response,
      })
    }).catch(err => {
      sendActionTo(apiId, 'response', {
        error: err.message,
        requestKey,
        response: null,
      })
    }).finally(() => {
      scriptRequestMap.delete(requestKey)
    })
    scriptRequestMap.set(requestKey, req)
  }

  const sendUserApiRequest = async(apiId: string, data: LX.UserApi.UserApiRequestParams) => {
    return new Promise<ResponseParams['result']>((resolve, reject) => {
      userApiRequestMap.set(data.requestKey, {
        resolve,
        reject,
        timeout: BackgroundTimer.setTimeout(() => {
          const target = userApiRequestMap.get(data.requestKey)
          if (!target) return
          userApiRequestMap.delete(data.requestKey)
          target.reject(new Error('request timeout'))
        }, 20_000),
      })
      sendActionTo(apiId, 'request', data)
    })
  }

  const handleUserApiResponse = ({ status, result, requestKey, errorMessage }: ResponseParams) => {
    const target = userApiRequestMap.get(requestKey)
    if (!target) return
    userApiRequestMap.delete(requestKey)
    BackgroundTimer.clearTimeout(target.timeout)
    if (status) target.resolve(result)
    else target.reject(new Error(errorMessage ?? 'failed'))
  }

  const handleStateChange = (apiId: string, { status, errorMessage, info }: InitParams) => {
    const targetApiId = info?.id || apiId
    const isActiveApi = targetApiId === settingState.setting['common.apiSource']
    if (isActiveApi) {
      setUserApiStatus(status, errorMessage)
    }

    if (status && info?.sources) {
      const apis: any = {}
      const qualitys: LX.QualityList = {}
      for (const [source, { actions, type, qualitys: sourceQualitys }] of Object.entries(info.sources)) {
        if (type != 'music') continue
        apis[source as LX.Source] = {}
        for (const action of actions) {
          switch (action) {
            case 'musicUrl':
              apis[source].getMusicUrl = (songInfo: LX.Music.MusicInfo, quality: LX.Quality) => {
                const requestKey = `request__${Math.random().toString().substring(2)}`
                return {
                  canceleFn() {},
                  promise: sendUserApiRequest(targetApiId, {
                    requestKey,
                    data: {
                      source,
                      action: 'musicUrl',
                      info: {
                        type: quality,
                        musicInfo: songInfo,
                      },
                    },
                  }).then(res => {
                    return { type: quality, url: res.data.url }
                  }).catch(err => {
                    console.log(err.message)
                    throw err
                  }),
                }
              }
              break
            case 'lyric':
              apis[source].getLyric = (songInfo: LX.Music.MusicInfo) => {
                const requestKey = `request__${Math.random().toString().substring(2)}`
                return {
                  canceleFn() {},
                  promise: sendUserApiRequest(targetApiId, {
                    requestKey,
                    data: {
                      source,
                      action: 'lyric',
                      info: {
                        type,
                        musicInfo: songInfo,
                      },
                    },
                  }).then(res => res.data).catch(async err => {
                    console.log(err.message)
                    return Promise.reject(err)
                  }),
                }
              }
              break
            case 'pic':
              apis[source].getPic = (songInfo: LX.Music.MusicInfo) => {
                const requestKey = `request__${Math.random().toString().substring(2)}`
                return {
                  canceleFn() {},
                  promise: sendUserApiRequest(targetApiId, {
                    requestKey,
                    data: {
                      source,
                      action: 'pic',
                      info: {
                        type,
                        musicInfo: songInfo,
                      },
                    },
                  }).then(res => res.data).catch(async err => {
                    console.log(err.message)
                    return Promise.reject(err)
                  }),
                }
              }
              break
            default:
              break
          }
        }
        qualitys[source as LX.Source] = sourceQualitys
      }
      if (!global.lx.userApiMap) global.lx.userApiMap = {}
      global.lx.userApiMap[targetApiId] = apis
      if (isActiveApi) {
        global.lx.qualityList = qualitys
        global.lx.apis = apis
        global.state_event.apiSourceUpdated(settingState.setting['common.apiSource'])
      }
      resolveApiWaiters(targetApiId, true)
    } else {
      resolveApiWaiters(targetApiId, false)
      if (isActiveApi && errorMessage) {
        void tipDialog({
          message: `${global.i18n.t('user_api__init_failed_alert', { name: info?.name ?? targetApiId })}\n${errorMessage}`,
          btnText: global.i18n.t('ok'),
        })
      }
    }
    if (isActiveApi && !global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](status)
  }

  const showUpdateAlert = ({ name, log: updateLog, updateUrl }: UpdateInfoParams) => {
    if (updateUrl) {
      void confirmDialog({
        message: `${global.i18n.t('user_api_update_alert', { name })}\n${updateLog}`,
        confirmButtonText: global.i18n.t('user_api_update_alert_open_url'),
        cancelButtonText: global.i18n.t('close'),
      }).then(confirm => {
        if (!confirm) return
        setTimeout(() => {
          void openUrl(updateUrl)
        }, 300)
      })
    } else {
      void tipDialog({
        message: `${global.i18n.t('user_api_update_alert', { name })}\n${updateLog}`,
        btnText: global.i18n.t('ok'),
      })
    }
  }

  onScriptAction((event) => {
    const apiId = event.apiId || 'default'
    switch (event.action) {
      case 'init':
        if ((event as unknown as { errorMessage?: string }).errorMessage) {
          event.data.errorMessage = (event as unknown as { errorMessage: string }).errorMessage
        }
        handleStateChange(apiId, event.data)
        break
      case 'response':
        handleUserApiResponse(event.data)
        break
      case 'request':
        sendScriptRequest(apiId, event.data.requestKey, event.data.url, event.data.options)
        break
      case 'cancelRequest':
        cancelRequest(event.data)
        break
      case 'showUpdateAlert':
        showUpdateAlert(event.data)
        break
      case 'log':
        switch ((event as unknown as { type: keyof typeof log }).type) {
          case 'log':
          case 'info':
            log.info((event as unknown as { log: string }).log)
            break
          case 'error':
            log.error((event as unknown as { log: string }).log)
            break
          case 'warn':
            log.warn((event as unknown as { log: string }).log)
            break
          default:
            break
        }
        break
      default:
        break
    }
  })

  const list = await getUserApiList()
  setUserApiList(list)
}
