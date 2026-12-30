import { useState } from 'react'
import { api } from '../services/api'
import { PERIODS } from '../utils/periods'
import { MuscleFillPro, MusclePeriodPro } from './MusclePro'
import { ErrorBox, Segmented, Spinner, useLoad } from './ui'

type View = 'week' | 'cycle' | 'period'

export default function MuscleSection() {
  const [view, setView] = useState<View>('week')
  return (
    <div className="space-y-3">
      <Segmented
        value={view}
        options={[
          { value: 'week', label: 'Неделя' },
          { value: 'cycle', label: 'Круг' },
          { value: 'period', label: 'За период' },
        ]}
        onChange={setView}
      />
      {view === 'period' ? <PeriodMuscles /> : <MuscleFillPro scope={view} />}
    </div>
  )
}

function PeriodMuscles() {
  const [weeks, setWeeks] = useState(3)
  const q = useLoad(() => api.overview(weeks), [weeks], `overview:${weeks}`)
  const data = q.data
  return (
    <div className="space-y-3">
      <Segmented value={weeks} options={PERIODS.map(({ value, label }) => ({ value, label }))} onChange={setWeeks} />
      {q.loading && !data && <Spinner />}
      {q.error && !data && <ErrorBox message={q.error} onRetry={q.reload} />}
      {data && <MusclePeriodPro muscles={data.muscles} regions={data.regions} weeks={weeks} />}
    </div>
  )
}
