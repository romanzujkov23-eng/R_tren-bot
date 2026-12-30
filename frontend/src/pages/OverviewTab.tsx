import StrengthSummary from '../components/StrengthSummary'
import { useMemo, useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, type Overview, type SessionBrief } from '../services/api'
import { fmtSetLine, measureOf } from '../utils/measure'
import { PERIODS } from '../utils/periods'
import { Button, Card, ErrorBox, Feeling, Segmented, PageSkeleton, ShowMore, Spinner, fmtDate, fmtNum, useLoad } from '../components/ui'
import Icon from '../components/Icon'

const AXIS = { fontSize: 11, fill: 'var(--hint)' }
const TOOLTIP = { background: 'var(--card2)', border: '1px solid var(--line)', borderRadius: 12, color: 'var(--fg)', fontSize: 12 }
const GRID = <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />


const fmtTonnage = (kg: number) => (kg >= 10000 ? { value: (kg / 1000).toFixed(1).replace('.', ','), unit: 'т' } : { value: fmtNum(kg), unit: 'кг' })

function Kpi({ label, value, unit, diff }: { label: string; value: ReactNode; unit?: string; diff: string | null }) {
  return (
    <div className="min-w-0 rounded-3xl bg-card px-1 py-4 text-center">
      <div className="whitespace-nowrap text-[clamp(1.2rem,6.4vw,1.75rem)] font-extrabold leading-tight tabular-nums">
        {value}
        {unit && <span className="ml-0.5 text-sm font-medium text-hint">{unit}</span>}
      </div>
      <div className="text-xs text-hint">{label}</div>
      <div className={`mt-1 h-5 whitespace-nowrap text-sm font-bold ${diff?.startsWith('+') ? 'text-ok' : 'text-hint'}`}>{diff}</div>
    </div>
  )
}

function change({ value, prev }: { value: number; prev: number }, tonnes = false): string | null {
  const d = value - prev
  if (!prev || !d) return null
  const abs = Math.abs(d)
  const text = tonnes ? (abs / 1000).toFixed(1).replace('.', ',') + ' т' : fmtNum(abs)
  return (d > 0 ? '+' : '−') + text
}

function Kpis({ kpi }: { kpi: Overview['kpi'] }) {
  const tonnage = fmtTonnage(kpi.volume.value)
  return (
    <div className="grid grid-cols-3 gap-2">
      <Kpi label="тренировок" value={kpi.workouts.value} diff={change(kpi.workouts)} />
      <Kpi label="поднято" value={tonnage.value} unit={tonnage.unit} diff={change(kpi.volume, tonnage.unit === 'т')} />
      <Kpi label="подходов" value={kpi.sets.value} diff={change(kpi.sets)} />
    </div>
  )
}

function TrendChart({ data }: { data: Overview }) {
  const n = data.weekly.length
  return (
    <Card>
      <p className="mb-2 text-lg font-bold">{data.bucket === 'day' ? 'Нагрузка по дням' : 'Нагрузка по неделям'}</p>
      <div className="h-44">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.weekly}>
            <XAxis dataKey="week" tick={AXIS} tickLine={false} axisLine={false} interval={n > 14 ? 2 : n > 7 ? 1 : 0} />
            <Tooltip contentStyle={TOOLTIP} cursor={{ fill: 'var(--card2)' }} labelFormatter={(l) => (data.bucket === 'week' ? `Неделя с ${l}` : l)} />
            <Bar isAnimationActive={false} dataKey="volume" fill="var(--accent)" radius={[8, 8, 8, 8]} name="Тоннаж, кг" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="space-y-2">
      <button className="flex w-full items-center justify-between rounded-3xl bg-card px-4 py-4 text-left text-lg font-bold" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {title}
        <Icon name={open ? 'up' : 'down'} size={18} className="text-hint" />
      </button>
      {open && children}
    </div>
  )
}

function bestSet(e: Overview['exercises'][number]) {
  if (e.measure && e.measure !== 'reps') return fmtSetLine({ weight: e.best_weight, reps: e.best_reps }, e.measure)
  return e.best_weight > 0 ? `${fmtNum(e.best_weight)}×${e.best_reps}` : `${e.best_reps} повт.`
}

const LIST_LIMIT = 5

function ExercisesTable({ exercises }: { exercises: Overview['exercises'] }) {
  const [open, setOpen] = useState<number | null>(null)
  const [all, setAll] = useState(false)
  if (exercises.length === 0) return <Card className="text-center text-sm text-hint">За период нет упражнений.</Card>
  return (
    <>
      <Card className="!p-0">
        {(all ? exercises : exercises.slice(0, LIST_LIMIT)).map((e) => (
          <div key={e.exercise_id} className="border-b border-line last:border-0">
            <button
              className="flex w-full items-center gap-3 px-4 py-3 text-left"
              onClick={() => setOpen(open === e.exercise_id ? null : e.exercise_id)}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{e.name}</span>
                <span className="block text-xs text-hint">
                  {e.sessions} трен.
                  {e.delta_1rm !== null && e.delta_1rm !== 0 && (
                    <span className={e.delta_1rm > 0 ? 'text-ok' : 'text-danger'}>
                      {' · '}
                      {e.delta_1rm > 0 ? '+' : ''}
                      {fmtNum(e.delta_1rm)} {e.unit}
                    </span>
                  )}
                </span>
              </span>
              <span className="shrink-0 text-right font-bold tabular-nums">{bestSet(e)}</span>
            </button>
            {open === e.exercise_id && <ExerciseProgress id={e.exercise_id} />}
          </div>
        ))}
        <ShowMore total={exercises.length} limit={LIST_LIMIT} open={all} onToggle={() => setAll((v) => !v)} />
      </Card>
    </>
  )
}

export default function OverviewTab() {
  const [weeks, setWeeks] = useState(6)
  const q = useLoad(() => api.overview(weeks), [weeks], `overview:${weeks}`)

  const data = q.data
  const empty = !!data && data.kpi.workouts.value === 0 && data.kpi.workouts.prev === 0

  return (
    <div className="space-y-3">
      <Segmented value={weeks} options={PERIODS.map(({ value, label }) => ({ value, label }))} onChange={setWeeks} />

      {q.loading && !data && <PageSkeleton variant="stats" />}
      {q.error && !data && <ErrorBox message={q.error} onRetry={q.reload} />}

      {data && (
        <>
          <Kpis kpi={data.kpi} />
          <StrengthSummary exercises={data.exercises} />
          {empty ? (
            <Card className="text-center text-sm text-hint">За выбранный период тренировок нет.</Card>
          ) : (
            <TrendChart data={data} />
          )}
          <Fold title="Упражнения">
            <ExercisesTable exercises={data.exercises} />
          </Fold>
          <Fold title="История">
            <History />
          </Fold>
        </>
      )}
    </div>
  )
}

function ExerciseProgress({ id }: { id: number }) {
  const q = useLoad(() => api.progress(id), [id], `progress:${id}`)
  if (q.loading && !q.data) return <Spinner className="!py-4" />
  const pts = q.data?.points ?? []
  const timed = q.data?.exercise.measure === 'seconds' || q.data?.exercise.measure === 'minutes'
  const bodyweight = !timed && pts.some((p) => p.est_1rm === 0)
  if (pts.length < 2) return <p className="px-4 pb-3 text-xs text-hint">Для графика нужно две тренировки.</p>
  return (
    <div className="h-44 px-2 pb-3">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={pts}>
          {GRID}
          <XAxis dataKey="date" tick={AXIS} tickLine={false} axisLine={false} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} width={38} domain={['auto', 'auto']} />
          <Tooltip contentStyle={TOOLTIP} />
          {timed || bodyweight ? (
            <Line isAnimationActive={false} type="monotone" dataKey="max_reps" name={bodyweight ? 'Повторы' : q.data?.exercise.measure === 'seconds' ? 'Секунды' : 'Минуты'} stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 3 }} />
          ) : (
            <>
              <Line isAnimationActive={false} type="monotone" dataKey="est_1rm" name="1ПМ" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 3 }} />
              <Line isAnimationActive={false} type="monotone" dataKey="max_weight" name="Макс. вес" stroke="var(--chart2)" strokeWidth={2} dot={false} strokeDasharray="4 3" />
            </>
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

function History() {
  const q = useLoad(() => api.history(20), [], 'history')
  const [open, setOpen] = useState<number | null>(null)
  const [all, setAll] = useState(false)
  if (q.loading && !q.data) return <Spinner />
  const rows = q.data ?? []
  if (rows.length === 0) return <Card className="text-center text-sm text-hint">Завершённых тренировок пока нет.</Card>
  return (
    <div className="space-y-2">
      {(all ? rows : rows.slice(0, LIST_LIMIT)).map((h) => (
        <HistoryRow key={h.id} h={h} open={open === h.id} onToggle={() => setOpen(open === h.id ? null : h.id)} />
      ))}
      {rows.length > LIST_LIMIT && (
        <Button variant="ghost" full size="sm" onClick={() => setAll((v) => !v)}>
          {all ? 'Свернуть' : `Показать все (${rows.length})`}
          <Icon name={all ? 'up' : 'down'} size={16} />
        </Button>
      )}
    </div>
  )
}

function HistoryRow({ h, open, onToggle }: { h: SessionBrief; open: boolean; onToggle: () => void }) {
  const detail = useLoad(() => (open ? api.session(h.id) : Promise.resolve(null)), [open, h.id], open ? `session:${h.id}` : undefined)
  const grouped = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const s of detail.data?.sets ?? []) m.set(s.exercise.name, [...(m.get(s.exercise.name) ?? []), fmtSetLine(s, measureOf(s.exercise))])
    return [...m.entries()]
  }, [detail.data])
  return (
    <Card className="!p-3.5">
      <button className="flex w-full items-center gap-3 text-left" onClick={onToggle}>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{h.name}</span>
          <span className="block text-xs text-hint">
            {h.finished_at && fmtDate(h.finished_at)} · {h.total_sets} подх. · {fmtNum(h.total_volume)} кг · {Math.round(h.duration_seconds / 60)} мин
          </span>
        </span>
        {h.feeling && <Feeling n={h.feeling} size={22} />}
        <Icon name={open ? 'up' : 'down'} size={18} className="text-hint" />
      </button>
      {open && (
        <div className="mt-3 space-y-2 border-t border-line pt-3">
          {detail.loading && !detail.data && <p className="text-sm text-hint">Загрузка</p>}
          {grouped.map(([name, sets]) => (
            <div key={name} className="text-sm">
              <div className="font-medium">{name}</div>
              <div className="text-hint">{sets.join(' · ')}</div>
            </div>
          ))}
          {detail.data?.note && <p className="rounded-xl bg-card2 p-2.5 text-sm">{detail.data.note}</p>}
        </div>
      )}
    </Card>
  )
}
