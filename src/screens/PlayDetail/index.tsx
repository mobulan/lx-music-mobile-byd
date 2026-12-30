import { useCallback, useEffect, useRef } from 'react'
import { useHorizontalMode } from '@/utils/hooks'

import Vertical from './Vertical'
import Horizontal from './Horizontal'
import PageContent from '@/components/PageContent'
import StatusBar from '@/components/common/StatusBar'
import type { PopupType } from '@/components/common/Popup'
import { AppleMoreMenu } from './AppleMusic/AppleControls'
import { removeComponentId, setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'

export default ({ componentId }: { componentId: string }) => {
  const isHorizontalMode = useHorizontalMode()
  const morePopupRef = useRef<PopupType>(null)

  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
    return () => {
      removeComponentId(COMPONENT_IDS.playDetail)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleOpenMore = useCallback(() => {
    morePopupRef.current?.setVisible(true)
  }, [])

  return (
    <PageContent>
      <StatusBar />
      {
        isHorizontalMode
          ? <Horizontal componentId={componentId} onOpenMore={handleOpenMore} />
          : <Vertical componentId={componentId} onOpenMore={handleOpenMore} />
      }
      <AppleMoreMenu
        direction={isHorizontalMode ? 'horizontal' : 'vertical'}
        popupRef={morePopupRef}
      />
    </PageContent>
  )
}
