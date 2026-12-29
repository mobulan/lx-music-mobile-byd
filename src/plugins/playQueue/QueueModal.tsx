import { memo, useEffect, useRef, useState } from 'react'
import { DeviceEventEmitter, StyleSheet, View } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import { useHorizontalMode, useWindowSize } from '@/utils/hooks'
import { useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import QueuePanel from './QueuePanel'
import type { QueuePanelTab } from './types'

const OPEN_EVENT = 'byd-play-queue-open'

export const openPlayQueueModal = (tab: QueuePanelTab = 'queue') => {
  DeviceEventEmitter.emit(OPEN_EVENT, { tab })
}

export default memo(() => {
  const modalRef = useRef<ModalType>(null)
  const theme = useTheme()
  const isHorizontal = useHorizontalMode()
  const windowSize = useWindowSize()
  const statusBarHeight = useStatusbarHeight()
  const [visible, setVisible] = useState(false)
  const [initialTab, setInitialTab] = useState<QueuePanelTab>('queue')
  const [openKey, setOpenKey] = useState(0)

  const compact = !isHorizontal || windowSize.width < 520
  const rightSheetWidth = Math.min(540, Math.max(300, Math.round(windowSize.width * 0.56)))

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(OPEN_EVENT, (payload?: { tab?: QueuePanelTab }) => {
      setInitialTab(payload?.tab ?? 'queue')
      setOpenKey(k => k + 1)
      setVisible(true)
    })
    return () => { sub.remove() }
  }, [])

  useEffect(() => {
    if (!visible) return
    modalRef.current?.setVisible(true)
  }, [visible, openKey])

  const handleClose = () => {
    modalRef.current?.setVisible(false)
  }

  if (!visible) return null

  return (
    <Modal
      ref={modalRef}
      bgHide
      keyHide
      bgColor="rgba(0,0,0,0.35)"
      onHide={() => { setVisible(false) }}
    >
      <View style={isHorizontal ? styles.overlayRight : styles.overlayBottom}>
        <View
          style={{
            ...(isHorizontal ? styles.sheetRight : styles.sheetBottom),
            ...(isHorizontal ? { width: rightSheetWidth } : null),
            backgroundColor: theme['c-content-background'],
            paddingTop: isHorizontal ? statusBarHeight : 0,
          }}
          onStartShouldSetResponder={() => true}
        >
          <QueuePanel
            key={openKey}
            initialTab={initialTab}
            compact={compact}
            onClose={handleClose}
          />
        </View>
      </View>
    </Modal>
  )
})

const styles = StyleSheet.create({
  overlayRight: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  sheetRight: {
    height: '100%',
    elevation: 10,
  },
  overlayBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'flex-end',
  },
  sheetBottom: {
    width: '100%',
    height: '82%',
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    overflow: 'hidden',
    elevation: 10,
  },
})
