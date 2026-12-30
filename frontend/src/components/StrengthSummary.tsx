import type { Overview } from '../services/api'
import { Card, fmtNum } from './ui'

/** Сила одним блоком: три самых заметных изменения за период. */
export default function StrengthSummary({ exercises }: { exercises: Overview['exercises'] }) {
  const top = exercises
    .filter((e) => (!e.measure || e.measure === 'reps') && e.delta_1rm !== null && e.delta_1rm !== 0 && e.sessions >= 2)
    .sort((a, b) => Math.abs(b.delta_1rm!) - Math.abs(a.delta_1rm!))
    .slice(0, 3)
  if (!top.length) return null
  return (
    <Card className="space-y-3">
      <p className="text-lg font-bold">Изменения в силе</p>
      {top.map((e) => (
        <div key={e.exercise_id} className="flex items-center justify-between gap-3">
          <span className="min-w-0 truncate">{e.name}</span>
          <span className={`shrink-0 whitespace-nowrap font-bold ${e.delta_1rm! > 0 ? 'text-ok' : 'text-danger'}`}>
            {e.delta_1rm! > 0 ? '+' : '−'}{fmtNum(Math.abs(e.delta_1rm!))} {e.unit}
          </span>
        </div>
      ))}
    </Card>
  )
}
