import clsx from 'clsx'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, type CustomProgram } from '../services/api'
import { useAuth } from '../stores/authStore'
import { Button, ErrorBox, PageTitle, PageSkeleton, SectionTitle, useLoad } from '../components/ui'
import Icon from '../components/Icon'
import { plural } from '../utils/plural'
import { cacheDrop } from '../utils/cache'
import { confirmAction, haptic } from '../utils/telegram'

const days = (n: number) => plural(n, 'день', 'дня', 'дней')
// число дней уже крупно на карточке, в названии его не повторяем
const shortName = (name: string) => name.replace(/[,:]\s*\d+\s+(раза?|дня|дней|тренировк\S*)( в неделю)?$/i, '')

function Filter({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <label className="relative block min-w-0">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}
        className={clsx('w-full appearance-none rounded-2xl py-3 pl-3 pr-7 text-[clamp(0.85rem,4vw,1rem)] font-semibold outline-none focus:ring-2 focus:ring-accent',
          value === 'Все' ? 'bg-card2 text-fg' : 'bg-accent text-accent-fg')}>
        {options.map(([v, text]) => (
          <option key={v} value={v} className="bg-card text-fg">{text}</option>
        ))}
      </select>
      <span aria-hidden className={clsx('pointer-events-none absolute right-3 top-1/2 -translate-y-1/2', value !== 'Все' && 'text-accent-fg')}>▾</span>
    </label>
  )
}

function ProgramCard({ to, count, name, note, active, onPick, busy }: {
  to: string
  count: number
  name: string
  note: string
  active: boolean
  onPick?: () => void
  busy?: boolean
}) {
  return (
    <div className={clsx('flex items-center gap-3 rounded-3xl bg-card p-3', active && 'ring-2 ring-accent')}>
      <Link to={to} className="flex min-w-0 flex-1 items-center gap-3">
        <div className={clsx('flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl', active ? 'bg-accent text-accent-fg' : 'bg-card2')}>
          <span className="text-2xl font-extrabold leading-none">{count}</span>
          <span className="mt-0.5 text-[11px]">{days(count)}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-base font-bold leading-snug">{name}</div>
          <div className={clsx('truncate text-sm', active ? 'font-semibold text-brand' : 'text-hint')}>{active ? 'Ваша программа' : note}</div>
        </div>
      </Link>
      {onPick && !active && (
        <Button size="sm" disabled={busy} onClick={onPick}>
          Выбрать
        </Button>
      )}
    </div>
  )
}

export default function ProgramsPage() {
  const active = useAuth((s) => s.user?.active_program)
  const user = useAuth((s) => s.user)
  const setUser = useAuth((s) => s.setUser)
  const q = useLoad(() => api.programs(), [], 'programs')
  const mine = useLoad(() => api.myPrograms(), [], 'myPrograms')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const pick = async (p: CustomProgram) => {
    if (!user) return
    if (user.active_program && !(await confirmAction('Заменить текущую программу? История тренировок сохранится.'))) return
    setBusy(true)
    setErr(null)
    try {
      await api.activateMyProgram(p.id)
      haptic.success()
      setUser({ ...user, active_program: p.key })
      cacheDrop('plan', 'dashboard', 'myPrograms')
      mine.reload()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Ошибка')
    } finally {
      setBusy(false)
    }
  }
  const [perWeek, setPerWeek] = useState('Все')
  const [place, setPlace] = useState('Все')

  const all = useMemo(() => q.data ?? [], [q.data])
  const counts = useMemo(() => Array.from(new Set(all.map((p) => p.per_week))).sort(), [all])
  const places = useMemo(() => Array.from(new Set(all.map((p) => p.equipment))), [all])
  const list = all
    .filter((p) => (perWeek === 'Все' || String(p.per_week) === perWeek) && (place === 'Все' || p.equipment === place))
    .sort((x, y) => Number(y.id === active) - Number(x.id === active))

  if (q.loading && !q.data) return <PageSkeleton />
  if (q.error && !q.data) return <ErrorBox message={q.error} onRetry={q.reload} />

  return (
    <div className="space-y-4">
      <Link to="/plan" className="inline-flex items-center gap-1 text-sm text-brand">
        <Icon name="left" size={16} /> План
      </Link>
      <PageTitle>Программы</PageTitle>
      {err && <ErrorBox message={err} />}

      <section className="space-y-2">
        <SectionTitle>Мои программы</SectionTitle>
        {(mine.data ?? []).map((p) => (
          <ProgramCard key={p.id} to={`/plan/programs/edit/${p.id}`} count={p.days.length} name={p.name}
            note="Изменить" active={active === p.key} busy={busy} onPick={() => pick(p)} />
        ))}
        <Link to="/plan/programs/new" className="block">
          <Button full variant="ghost">
            <Icon name="plus" size={18} /> Создать свою
          </Button>
        </Link>
      </section>

      <SectionTitle>Готовые</SectionTitle>
      <div className="grid grid-cols-2 gap-2">
        <Filter label="Где заниматься" value={place} onChange={setPlace} options={[['Все', 'Везде'], ...places.map((p): [string, string] => [p, p])]} />
        <Filter label="Дней в неделю" value={perWeek} onChange={setPerWeek} options={[['Все', 'Все дни'], ...counts.map((n): [string, string] => [String(n), `${n} ${days(n)}`])]} />
      </div>

      {list.length === 0 && <p className="py-6 text-center text-sm text-hint">Таких программ нет.</p>}
      <div className="space-y-2">
        {list.map((p) => (
          <ProgramCard key={p.id} to={`/plan/programs/${p.id}`} count={p.per_week} name={shortName(p.name)}
            note={`${p.level} · ${p.equipment}`} active={active === p.id} />
        ))}
      </div>

    </div>
  )
}
