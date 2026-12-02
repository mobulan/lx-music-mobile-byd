import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import qrcode from 'qrcode-generator'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { onLanImport, startLanServer, stopLanServer } from '@/utils/nativeModules/lanImport'
import { handleImportScript } from './action'

export interface ScriptImportLanType {
  show: () => void
}

const QrMatrixView = ({ text, size = 180 }: { text: string, size?: number }) => {
  const matrix = useMemo(() => {
    if (!text) return null
    try {
      const qr = qrcode(0, 'M')
      qr.addData(text)
      qr.make()
      const count = qr.getModuleCount()
      const rows: boolean[][] = []
      for (let r = 0; r < count; r++) {
        const row: boolean[] = []
        for (let c = 0; c < count; c++) {
          row.push(qr.isDark(r, c))
        }
        rows.push(row)
      }
      return rows
    } catch {
      return null
    }
  }, [text])

  if (!matrix) return null
  const moduleSize = Math.max(2, Math.floor(size / matrix.length))
  const totalSize = moduleSize * matrix.length

  return (
    <View style={styles.qrFrame}>
      <View style={{ width: totalSize, height: totalSize }}>
        {matrix.map((row, r) => (
          <View key={r} style={{ flexDirection: 'row', height: moduleSize }}>
            {row.map((dark, c) => (
              <View
                key={c}
                style={{
                  width: moduleSize,
                  height: moduleSize,
                  backgroundColor: dark ? '#000000' : '#FFFFFF',
                }}
              />
            ))}
          </View>
        ))}
      </View>
    </View>
  )
}

export default forwardRef<ScriptImportLanType, {}>((props, ref) => {
  const dialogRef = useRef<DialogType>(null)
  const unsubRef = useRef<(() => void) | null>(null)
  const [visible, setVisible] = useState(false)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const t = useI18n()
  const theme = useTheme()

  const cleanup = () => {
    if (unsubRef.current) {
      unsubRef.current()
      unsubRef.current = null
    }
    stopLanServer()
  }

  useEffect(() => cleanup, [])

  const handleClose = () => {
    cleanup()
    dialogRef.current?.setVisible(false)
    setVisible(false)
  }

  useImperativeHandle(ref, () => ({
    show() {
      setUrl('')
      setError('')
      setVisible(true)
      requestAnimationFrame(() => {
        dialogRef.current?.setVisible(true)
        void (async() => {
          try {
            const serverUrl = await startLanServer()
            setUrl(serverUrl)
            setError('')
            if (unsubRef.current) unsubRef.current()
            unsubRef.current = onLanImport(({ script }) => {
              void handleImportScript(script)
            })
          } catch (err: any) {
            setError(err?.message ?? 'server error')
          }
        })()
      })
    },
  }))

  if (!visible) return null

  return (
    <Dialog ref={dialogRef} bgHide={false} onHide={cleanup}>
      <View style={styles.content}>
        <Text size={16} style={styles.title}>{t('user_api_btn_import_lan')}</Text>
        <Text size={13} color={theme['c-500']} style={styles.tip}>
          {t('user_api_import_lan_tip')}
        </Text>
        {
          error
            ? <Text size={13} color={theme['c-primary-font']} style={styles.status}>{error}</Text>
            : url
              ? (
                  <View style={styles.qrWrap}>
                    <QrMatrixView text={url} />
                    <Text size={12} color={theme['c-500']} style={styles.urlLabel}>
                      {t('user_api_import_lan_url_tip')}
                    </Text>
                    <Text size={14} selectable color={theme['c-primary-font']} style={styles.urlText}>
                      {url}
                    </Text>
                  </View>
                )
              : <Text size={13} color={theme['c-500']} style={styles.status}>{t('user_api_import_lan_starting')}</Text>
        }
      </View>
      <View style={styles.btns}>
        <Button style={{ ...styles.btn, backgroundColor: theme['c-button-background'] }} onPress={handleClose}>
          <Text size={14} color={theme['c-button-font']}>{t('close')}</Text>
        </Button>
      </View>
    </Dialog>
  )
})

const styles = createStyle({
  content: {
    paddingHorizontal: 15,
    paddingTop: 15,
    paddingBottom: 10,
    alignItems: 'center',
  },
  title: {
    marginBottom: 10,
    textAlign: 'center',
  },
  tip: {
    textAlign: 'center',
    marginBottom: 12,
    lineHeight: 19,
  },
  status: {
    marginVertical: 20,
    textAlign: 'center',
  },
  qrWrap: {
    alignItems: 'center',
  },
  qrFrame: {
    padding: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    marginBottom: 10,
  },
  urlLabel: {
    marginTop: 4,
  },
  urlText: {
    marginTop: 4,
  },
  btns: {
    flexDirection: 'row',
    justifyContent: 'center',
    paddingBottom: 15,
    paddingHorizontal: 15,
  },
  btn: {
    flex: 1,
    padding: 10,
    alignItems: 'center',
    borderRadius: 4,
  },
})
