import { NativeEventEmitter, NativeModules } from 'react-native'

const { LanImportModule } = NativeModules

export const startLanServer = async(): Promise<string> => {
  return LanImportModule.startServer()
}

export const stopLanServer = () => {
  try {
    LanImportModule.stopServer()
  } catch {}
}

export const onLanImport = (handler: (event: { name: string, script: string }) => void): () => void => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  const emitter = new NativeEventEmitter(LanImportModule)
  const sub = emitter.addListener('lan-import', (event: { name: string, script: string }) => {
    handler(event)
  })
  return () => {
    sub.remove()
  }
}
