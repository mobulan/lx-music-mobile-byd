import { memo } from 'react'
import { View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import Button from '../../components/Button'
import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useUserApiList } from '@/store/userApi'
import {
  useAutoTestOnStartup,
  useIsTesting,
  useLastTestedAt,
  useMatrix,
  usePolicy,
  type SpeedtestSource,
} from '@/store/sourceSpeedtest'
import {
  SPEEDTEST_SOURCES,
  resolveApiIdForSource,
  runSpeedtest,
  setAutoTestOnStartup,
  setPolicyItem,
} from '@/core/sourceSpeedtest'

const SourceBlock = memo(({ source }: { source: SpeedtestSource }) => {
  const t = useI18n()
  const theme = useTheme()
  const matrix = useMatrix()
  const policy = usePolicy()
  const userApis = useUserApiList()
  const item = policy[source] ?? { mode: 'auto' }
  const resolvedId = resolveApiIdForSource(source)

  const sourceTitle = t(`setting_source_speedtest_source_${source}`)

  return (
    <View style={styles.sourceBlock}>
      <Text style={styles.sourceTitle} color={theme['c-primary-font']}>{sourceTitle}</Text>
      <CheckBox
        marginBottom={5}
        check={item.mode === 'auto'}
        onChange={() => { setPolicyItem(source, { mode: 'auto' }) }}
        need
      >
        <Text size={14}>{t('setting_source_speedtest_auto')}</Text>
      </CheckBox>
      {userApis.map(api => {
        const rec = matrix[api.id]?.[source]
        const isSelected = item.mode === 'manual' && item.apiId === api.id
        const isBestAuto = item.mode === 'auto' && resolvedId === api.id
        const latencyLabel = rec?.success && rec.latencyMs != null
          ? `${rec.latencyMs} ms`
          : rec == null
            ? '—'
            : t('setting_source_speedtest_failed')
        const errText = rec && !rec.success && rec.error
          ? (rec.error.length > 60 ? `${rec.error.substring(0, 60)}…` : rec.error)
          : null
        return (
          <CheckBox
            key={api.id}
            marginBottom={5}
            check={isSelected}
            onChange={() => { setPolicyItem(source, { mode: 'manual', apiId: api.id }) }}
            need
          >
            <View>
              <Text size={14}>
                {api.name}
                <Text size={13} color={theme['c-500']}>  {latencyLabel}</Text>
                {isBestAuto ? <Text size={13} color={theme['c-primary-font']}>  ●</Text> : null}
              </Text>
              {errText ? <Text size={12} color={theme['c-500']}>  {errText}</Text> : null}
            </View>
          </CheckBox>
        )
      })}
    </View>
  )
})

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const userApis = useUserApiList()
  const isTesting = useIsTesting()
  const autoOnStartup = useAutoTestOnStartup()
  const lastTestedAt = useLastTestedAt()

  if (!userApis.length) return null

  const lastTimeStr = lastTestedAt ? new Date(lastTestedAt).toLocaleTimeString() : '—'

  return (
    <SubTitle title={t('setting_source_speedtest')}>
      <View style={styles.headerRow}>
        <CheckBox
          check={autoOnStartup}
          onChange={setAutoTestOnStartup}
          label={t('setting_source_speedtest_auto_startup')}
        />
      </View>
      <View style={styles.btnRow}>
        <Button onPress={() => { void runSpeedtest() }} disabled={isTesting}>
          {isTesting ? t('setting_source_speedtest_running') : t('setting_source_speedtest_retest')}
        </Button>
        <Text size={12} color={theme['c-500']} style={styles.lastText}>
          {t('setting_source_speedtest_last')}{lastTimeStr}
        </Text>
      </View>
      <Text size={12} color={theme['c-500']} style={styles.matrixTip}>
        {t('setting_source_speedtest_matrix')}
      </Text>
      {SPEEDTEST_SOURCES.map(src => <SourceBlock key={src} source={src} />)}
    </SubTitle>
  )
})

const styles = createStyle({
  headerRow: {
    marginBottom: 8,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  lastText: {
    marginLeft: 12,
  },
  matrixTip: {
    marginBottom: 10,
  },
  sourceBlock: {
    marginBottom: 10,
  },
  sourceTitle: {
    fontWeight: 'bold',
    marginBottom: 4,
  },
})
