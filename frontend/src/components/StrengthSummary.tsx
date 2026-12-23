import type { Overview } from '../services/api'
import { Card, fmtNum } from './ui'

/** Новое оформление: сразу видно, где растёт сила, а где застой. */
export default function StrengthSummary({ exercises }: { exercises: Overview['exercises'] }) {
  const known = exercises.filter((e) => (!e.measure || e.measure === 'reps') && e.delta_1rm !== null && e.sessions >= 2)
  const up = known.filter((e) => e.delta_1rm! > 0).sort((a, b) => b.delta_1rm! - a.delta_1rm!).slice(0, 3)
  const flat = known.filter((e) => e.delta_1rm! <= 0 && e.sessions >= 3).slice(0, 3)
  if (!up.length && !flat.length) return null
  const block = (title: string, list: typeof up, color: string) =>
    list.length > 0 && (
      <Card className="space-y-1.5">
        <p className="text-sm font-semibold">{title}</p>
        {list.map((e) => (
          <div key={e.exercise_id} className="flex justify-between gap-3 text-sm">
            <span className="truncate">{e.name}</span>
            <span className={`shrink-0 font-semibold ${color}`}>
              {e.delta_1rm! > 0 ? '+' : ''}{fmtNum(e.delta_1rm!)} кг
            </span>
          </div>
        ))}
      </Card>
    )
  return (
    <>
      {block('Растёт', up, 'text-ok')}
      {block('Стоит на месте', flat, 'text-hint')}
    </>
  )
}
