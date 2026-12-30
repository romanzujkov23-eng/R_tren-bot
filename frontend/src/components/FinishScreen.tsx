import { useEffect, useState, type ReactNode } from 'react'
import { api, type Exercise, type Session } from '../services/api'
import { plural } from '../utils/plural'
import { fmtSetLine, measureOf } from '../utils/measure'
import { shareToChat } from '../utils/telegram'
import ExerciseThumb from './ExerciseThumb'
import { Button, Card, fmtNum } from './ui'

type Set = Session['sets'][number]
const better = (a: Set, b: Set) => a.weight - b.weight || a.reps - b.reps
const recordText = (s: Set, ex?: Exercise) =>
  measureOf(ex) === 'reps' && s.weight > 0 ? `${fmtNum(s.weight)} кг × ${s.reps}` : fmtSetLine(s, measureOf(ex))

/** Шкала выполнения плана: кольцо в цвете темы со свечением. */
function Ring({ percent, children }: { percent: number; children: ReactNode }) {
  const r = 84
  const length = 2 * Math.PI * r
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const t = window.setTimeout(() => setShown(percent), 150)
    return () => window.clearTimeout(t)
  }, [percent])
  return (
    <div className="relative mx-auto mt-6 h-52 w-52" role="img" aria-label={`Выполнено ${percent}% плана`}>
      <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90">
        <circle cx="100" cy="100" r={r} fill="none" strokeWidth="16" className="stroke-card2" />
        <circle cx="100" cy="100" r={r} fill="none" strokeWidth="16" strokeLinecap="round"
          className="stroke-accent transition-[stroke-dashoffset] duration-1000 ease-out"
          strokeDasharray={length} strokeDashoffset={length * (1 - shown / 100)}
          style={{ filter: 'drop-shadow(0 0 8px rgb(var(--accent-rgb) / 0.55))' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  )
}

function Title({ children }: { children: ReactNode }) {
  return <h2 className="mb-3 text-lg font-bold">{children}</h2>
}

export default function FinishScreen({ result, exercise, plan, onHome }: {
  result: Session
  exercise: (id: number) => Exercise | undefined
  plan: { id: number; target: number }[]
  onHome: () => void
}) {
  const [link, setLink] = useState(window.location.origin)
  useEffect(() => {
    api.botLink().then((r) => r.url && setLink(r.url)).catch(() => undefined)
  }, [])

  const items = [...new Set(result.sets.map((s) => s.exercise_id))].map((id) => {
    const sets = result.sets.filter((s) => s.exercise_id === id)
    const ex = exercise(id)
    const prs = sets.filter((s) => s.is_pr)
    return {
      id, name: ex?.name ?? 'Упражнение', 
      record: prs.length ? recordText(prs.reduce((a, b) => (better(b, a) > 0 ? b : a)), ex) : null,
    }
  })
  const records = items.filter((i) => i.record)
  const planned = plan.reduce((n, p) => n + p.target, 0)
  const doneByPlan = plan.reduce((n, p) => n + Math.min(p.target, result.sets.filter((s) => s.exercise_id === p.id).length), 0)
  // без плана (свободная тренировка) считать нечего — показываем полное кольцо с числом подходов
  const percent = planned ? Math.floor((doneByPlan / planned) * 100) : null
  const minutes = Math.max(1, Math.round(result.duration_seconds / 60))
  const volume = result.total_volume > 0
  const setsWord = plural(result.total_sets, 'подход', 'подхода', 'подходов')
  const stats = [
    { value: minutes, label: plural(minutes, 'минута', 'минуты', 'минут') },
    ...(volume ? [{ value: fmtNum(result.total_volume), label: 'кг' }] : []),
    { value: items.length, label: plural(items.length, 'упражнение', 'упражнения', 'упражнений') },
  ]
  const share = () =>
    shareToChat(link, [
      `💪 ${result.name}`,
      ...(percent === null ? [] : [`План выполнен на ${percent}%`]),
      `${minutes} мин · ${result.total_sets} ${setsWord}${volume ? ` · ${fmtNum(result.total_volume)} кг` : ''}`,
      ...records.map((r) => `🏅 ${r.name}: ${r.record}`),
    ].join('\n'))

  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 pb-44 pt-8">
      <div className="rounded-3xl bg-gradient-to-b from-accent/30 to-card px-3 py-7 text-center">
        <h1 className="text-3xl font-extrabold">{percent === 100 ? 'Всё выполнено!' : 'Хорошая работа!'}</h1>
        <p className="mt-1 text-base text-hint">{result.name}</p>
        <Ring percent={percent ?? 100}>
          <div className="text-5xl font-extrabold leading-none tabular-nums">{percent === null ? result.total_sets : `${percent}%`}</div>
          <div className="mt-2 text-sm text-hint">{percent === null ? setsWord : `${doneByPlan} из ${planned}`}</div>
        </Ring>
        <div className="mt-6 grid auto-cols-fr grid-flow-col gap-2">
          {stats.map((s) => (
            <div key={s.label} className="min-w-0 rounded-2xl bg-card2 px-1 py-3">
              <div className="whitespace-nowrap text-[clamp(1.1rem,6vw,1.5rem)] font-bold leading-8 tabular-nums">{s.value}</div>
              <div className="whitespace-nowrap text-[clamp(0.7rem,3.3vw,0.875rem)] text-hint">{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      {records.length > 0 && (
        <Card className="ring-2 ring-accent">
          <Title>🏅 {records.length === 1 ? 'Новый рекорд' : 'Новые рекорды'}</Title>
          <div className="space-y-3">
            {records.map((r) => (
              <div key={r.id} className="flex items-center gap-3">
                <ExerciseThumb name={r.name} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-hint">{r.name}</div>
                  <div className="text-2xl font-bold tabular-nums">{r.record}</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-card px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3">
        <div className="mx-auto max-w-xl space-y-2">
          <Button full onClick={onHome}>На главную</Button>
          <button className="w-full rounded-2xl bg-card2 py-3.5 font-semibold" onClick={share}>Поделиться</button>
        </div>
      </div>
    </div>
  )
}
