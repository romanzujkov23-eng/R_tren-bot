import { api } from '../services/api'
import { useLoad } from '../components/ui'
import { Card, fmtNum } from './ui'
import Icon from './Icon'

/** Последние 7 дней на главной: когда тренировался и сколько сделал. */
export default function HomeWeek() {
  const q = useLoad(() => api.overview(1), [], 'overview:1')
  if (!q.data) return null
  const { weekly, kpi } = q.data
  return (
    <Card className="space-y-3">
      <p className="text-sm font-semibold">Последние 7 дней</p>
      <div className="grid grid-cols-7 gap-1 text-center">
        {weekly.map((d) => (
          <div key={d.week}>
            <div className={`mx-auto flex h-9 w-9 items-center justify-center rounded-full ${d.workouts ? 'bg-accent text-accent-fg' : 'bg-card2'}`}>
              {d.workouts > 0 && <Icon name="check" size={18} strokeWidth={2.8} />}
            </div>
            <div className="mt-1 text-[11px] text-hint">{d.week.slice(0, 2)}</div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 text-center">
        {[['тренировок', kpi.workouts.value], ['подходов', kpi.sets.value], ['кг поднято', fmtNum(kpi.volume.value)]].map(([label, value]) => (
          <div key={label}><div className="text-xl font-bold tabular-nums">{value}</div><div className="text-xs text-hint">{label}</div></div>
        ))}
      </div>
    </Card>
  )
}
