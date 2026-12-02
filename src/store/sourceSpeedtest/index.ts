import { useEffect, useState } from 'react'

export type SpeedtestSource = 'kw' | 'kg' | 'tx' | 'wy' | 'mg'

export interface SpeedtestRecord {
  latencyMs: number | null
  success: boolean
  error?: string
  lastTestedAt: number
}

export interface SourcePolicyItem {
  mode: 'auto' | 'manual'
  apiId?: string
}

export type SpeedtestMatrix = Record<string, Partial<Record<SpeedtestSource, SpeedtestRecord>>>
export type SourcePolicyMap = Record<SpeedtestSource, SourcePolicyItem>

export const DEFAULT_POLICY: SourcePolicyMap = {
  kw: { mode: 'auto' },
  kg: { mode: 'auto' },
  tx: { mode: 'auto' },
  wy: { mode: 'auto' },
  mg: { mode: 'auto' },
}

export const state: {
  matrix: SpeedtestMatrix
  policy: SourcePolicyMap
  autoTestOnStartup: boolean
  isTesting: boolean
  lastTestedAt: number | null
} = {
  matrix: {},
  policy: {
    kw: { mode: 'auto' },
    kg: { mode: 'auto' },
    tx: { mode: 'auto' },
    wy: { mode: 'auto' },
    mg: { mode: 'auto' },
  },
  autoTestOnStartup: false,
  isTesting: false,
  lastTestedAt: null,
}

type Listener = () => void
const listeners = new Set<Listener>()
const notify = () => {
  for (const fn of listeners) fn()
}

export const action = {
  hydrate(data: { matrix?: SpeedtestMatrix, policy?: Partial<SourcePolicyMap>, autoTestOnStartup?: boolean }) {
    if (data.matrix) state.matrix = data.matrix
    if (data.policy) {
      state.policy = {
        ...DEFAULT_POLICY,
        ...data.policy,
      }
    }
    if (typeof data.autoTestOnStartup === 'boolean') {
      state.autoTestOnStartup = data.autoTestOnStartup
    }
    let latest: number | null = null
    for (const row of Object.values(state.matrix)) {
      for (const rec of Object.values(row)) {
        if (rec?.lastTestedAt && (latest == null || rec.lastTestedAt > latest)) {
          latest = rec.lastTestedAt
        }
      }
    }
    state.lastTestedAt = latest
    notify()
  },
  setRecord(apiId: string, source: SpeedtestSource, record: SpeedtestRecord) {
    state.matrix = {
      ...state.matrix,
      [apiId]: {
        ...(state.matrix[apiId] ?? {}),
        [source]: record,
      },
    }
    state.lastTestedAt = record.lastTestedAt
    notify()
  },
  setPolicyItem(source: SpeedtestSource, item: SourcePolicyItem) {
    state.policy = {
      ...state.policy,
      [source]: item,
    }
    notify()
  },
  setAutoTestOnStartup(val: boolean) {
    state.autoTestOnStartup = val
    notify()
  },
  setIsTesting(val: boolean) {
    state.isTesting = val
    notify()
  },
  clearApi(apiId: string) {
    const nextMatrix = { ...state.matrix }
    delete nextMatrix[apiId]
    state.matrix = nextMatrix
    const nextPolicy = { ...state.policy }
    for (const src of Object.keys(nextPolicy) as SpeedtestSource[]) {
      if (nextPolicy[src].mode === 'manual' && nextPolicy[src].apiId === apiId) {
        nextPolicy[src] = { mode: 'auto' }
      }
    }
    state.policy = nextPolicy
    notify()
  },
}

const useSub = <T>(getter: () => T): T => {
  const [val, setVal] = useState<T>(getter)
  useEffect(() => {
    const fn = () => setVal(getter())
    listeners.add(fn)
    fn()
    return () => {
      listeners.delete(fn)
    }
  }, [getter])
  return val
}

const getMatrix = () => state.matrix
const getPolicy = () => state.policy
const getAutoTestOnStartup = () => state.autoTestOnStartup
const getIsTesting = () => state.isTesting
const getLastTestedAt = () => state.lastTestedAt

export const useMatrix = () => useSub(getMatrix)
export const usePolicy = () => useSub(getPolicy)
export const useAutoTestOnStartup = () => useSub(getAutoTestOnStartup)
export const useIsTesting = () => useSub(getIsTesting)
export const useLastTestedAt = () => useSub(getLastTestedAt)
