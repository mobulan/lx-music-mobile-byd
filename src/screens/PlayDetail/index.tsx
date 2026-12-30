import { useCallback, useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useHorizontalMode } from '@/utils/hooks'

import Vertical from './Vertical'
import Horizontal from './Horizontal'
import SizeView from '@/components/SizeView'
import StatusBar from '@/components/common/StatusBar'
import AmbientBackdrop from './AppleMusic/AmbientBackdrop'
import { AppleModeToast, AppleMoreMenu, type AppleMoreMenuType, type MoreMenuAnchor } from './AppleMusic/AppleControls'
import { removeComponentId, setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'

export default ({ componentId }: { componentId: string }) => {
  const isHorizontalMode = useHorizontalMode()
  const moreMenuRef = useRef<AppleMoreMenuType>(null)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)

  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
    return () => {
      removeComponentId(COMPONENT_IDS.playDetail)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleOpenMore = useCallback((anchor: MoreMenuAnchor = 'bottom') => {
    moreMenuRef.current?.show(anchor)
  }, [])

  return (
    <View style={styles.root}>
      <SizeView />
      <AmbientBackdrop />
      <StatusBar />
      {
        isHorizontalMode
          ? <Horizontal componentId={componentId} onOpenMore={handleOpenMore} />
          : <Vertical componentId={componentId} onOpenMore={handleOpenMore} moreMenuOpen={moreMenuOpen} />
      }
      <AppleModeToast />
      <AppleMoreMenu
        ref={moreMenuRef}
        direction={isHorizontalMode ? 'horizontal' : 'vertical'}
        onVisibilityChange={setMoreMenuOpen}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
})
