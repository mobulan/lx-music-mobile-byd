import Content from './Content'
import PlayerBar from '@/components/player/PlayerBar'
import { QueueModal } from '@/plugins/playQueue'

export default () => {
  return (
    <>
      <Content />
      <PlayerBar isHome />
      <QueueModal />
    </>
  )
}
