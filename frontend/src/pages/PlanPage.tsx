import { Fragment, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import { ConflictError, api, type Exercise, type PlanDay, type WorkoutInput } from '../services/api'
import { Button, Card, ErrorBox, PageTitle, SectionTitle, PageSkeleton, fmtDate, useLoad } from '../components/ui'
import Icon from '../components/Icon'
import AddDayModal from '../components/AddDayModal'
import BenchDayCard from '../components/BenchDayCard'
import ExerciseInfo from '../components/ExerciseInfo'
import ExerciseThumb from '../components/ExerciseThumb'
import ExercisePicker from '../components/ExercisePicker'
import { cacheDrop } from '../utils/cache'
import { fmtTarget, measureOf } from '../utils/measure'
import { confirmAction, haptic } from '../utils/telegram'

function lastDoneLabel(iso: string | null): string {
  if (!iso) return ''
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (days <= 0) return 'сегодня'
  if (days === 1) return 'вчера'
  if (days < 7) return `${days} дн. назад`
  return fmtDate(iso)
}

export default function PlanPage() {
  const nav = useNavigate()
  const q = useLoad(() => api.plan(), [], 'plan')
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const [open, setOpen] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [pickFor, setPickFor] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)

  if (q.loading && !q.data) return <PageSkeleton />
  if (q.error && !q.data) return <ErrorBox message={q.error} onRetry={q.reload} />
  if (!q.data) return null
  const { program, own } = q.data
  // дни круга в выбранном порядке: дни программы и дополнительные вместе
  const byKey = new Map([...(program?.days ?? []), ...(program?.extras ?? [])].map((d) => [d.key, d]))
  const sequence = (program?.order ?? []).map((k) => byKey.get(k)).filter((d): d is PlanDay => !!d)
  const defaultOrder = [...(program?.days ?? []), ...(program?.extras ?? [])].map((d) => d.key)
  const customOrder = !!program && program.order.join() !== defaultOrder.join()

  const start = async (body: { workout_id?: number }) => {
    haptic.tap()
    setStarting(true)
    setErr(null)
    try {
      await api.startSession(body)
      cacheDrop('dashboard')
      nav('/session')
    } catch (e) {
      if (e instanceof ConflictError && (await confirmAction(`${e.message} Открыть текущую тренировку?`))) return nav('/session')
      setErr(e instanceof Error ? e.message : 'Ошибка')
      setStarting(false)
    }
  }

  const startBench = async () => {
    haptic.tap()
    setStarting(true)
    setErr(null)
    try {
      await api.benchStart()
      cacheDrop('dashboard', 'bench', 'plan')
      nav('/session')
    } catch (e) {
      if (e instanceof ConflictError && (await confirmAction(`${e.message} Открыть текущую тренировку?`))) return nav('/session')
      setErr(e instanceof Error ? e.message : 'Ошибка')
      setStarting(false)
    }
  }

  const removeFromProgram = async (extraId: number, bench: boolean) => {
    const text = bench
      ? 'Убрать день жима из программы? Цикл жима сохранится, вернуть день можно кнопкой «Добавить день».'
      : 'Убрать день из программы? Сама тренировка сохранится в «Свои тренировки».'
    if (!(await confirmAction(text))) return
    try {
      await api.removeExtra(extraId)
      cacheDrop('plan', 'dashboard', 'bench', 'overview', 'extras')
      await q.reload()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Ошибка')
    }
  }

  const moveDay = async (key: string, direction: 'up' | 'down') => {
    const order = [...(q.data?.program?.order ?? [])]
    const i = order.indexOf(key)
    const j = direction === 'up' ? i - 1 : i + 1
    if (i < 0 || j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j], order[i]]
    haptic.select()
    try {
      await api.setOrder(order)
      cacheDrop('plan', 'dashboard', 'overview')
      await q.reload()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Ошибка')
    }
  }

  const resetOrder = async () => {
    try {
      await api.resetOrder()
      cacheDrop('plan', 'dashboard', 'overview')
      await q.reload()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Ошибка')
    }
  }

  const remove = async (id: number, name: string) => {
    if (!(await confirmAction(`Удалить тренировку «${name}»? История сохранится.`))) return
    try {
      await api.deleteWorkout(id)
      cacheDrop('dashboard', 'myPrograms')
      await q.reload()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Ошибка')
    }
  }

  const mutateItems = (workoutId: number, change: (items: WorkoutInput['items']) => WorkoutInput['items']) => {
    const run = queue.current.then(async () => {
      const w = await api.workout(workoutId)
      await api.updateWorkout(workoutId, {
        name: w.name,
        description: w.description,
        items: change(
          w.items.map((i) => ({
            exercise_id: i.exercise_id,
            target_sets: i.target_sets,
            target_reps: i.target_reps,
            target_weight: i.target_weight,
          })),
        ),
      })
      cacheDrop('plan', 'dashboard', 'myPrograms')
    })
    queue.current = run.catch(() => undefined)
    return run.then(() => q.reload())
  }

  const addExercise = (workoutId: number, ex: Exercise) =>
    mutateItems(workoutId, (items) => [...items, { exercise_id: ex.id, target_sets: 3, target_reps: 10, target_weight: null }])

  const removeExercise = (workoutId: number, ex: Exercise) =>
    mutateItems(workoutId, (items) => {
      const at = items.map((i) => i.exercise_id).lastIndexOf(ex.id)
      return at < 0 ? items : items.filter((_, k) => k !== at)
    })

  const renderDay = ({ d, next, own: isOwn, pos }: { d: PlanDay; next?: boolean; own?: boolean; pos?: { i: number; n: number } }) => {
    const isBench = !!d.bench
    const sub = isBench
      ? d.bench!.complete
        ? 'Цикл жима завершён'
        : `Неделя ${d.bench!.week} из 9`
      : `${d.exercises.length} упр.${d.last_done ? ` · ${lastDoneLabel(d.last_done)}` : ''}`
    return (
    <div className={clsx('rounded-3xl bg-card', next ? 'bg-gradient-to-b from-accent/25 to-card p-5 ring-2 ring-accent' : 'p-3')}>
      <div className="flex items-center gap-3">
        <button className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={open === d.key}
          onClick={() => setOpen(open === d.key ? null : d.key)}>
          {!next && (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-card2 text-brand">
              <Icon name="dumbbell" size={24} />
            </div>
          )}
          <div className="min-w-0 flex-1">
            {next && <div className="text-sm font-semibold text-brand">Следующая</div>}
            <div className={clsx('line-clamp-2 font-bold leading-snug', next ? 'text-2xl' : 'text-base')}>{d.name}</div>
            <div className="truncate text-sm text-hint">{sub} {open === d.key ? '▴' : '▾'}</div>
          </div>
        </button>
        {!next && !(isBench && d.bench!.complete) && (
          <button aria-label={`Начать: ${d.name}`} disabled={starting}
            onClick={() => (isBench ? startBench() : start({ workout_id: d.workout_id }))}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-card2 text-brand disabled:opacity-45">
            <Icon name="play" size={20} fill="currentColor" />
          </button>
        )}
      </div>
      {next && d.exercises.length > 0 && open !== d.key && (
        <div className="mt-4 flex gap-2">
          {d.exercises.slice(0, 4).map((e, i) => (
            <ExerciseThumb key={i} name={e.name} />
          ))}
        </div>
      )}

      {open === d.key && (
        <div className="mt-3 rounded-2xl bg-card2 px-3 py-2.5">
          {d.exercises.length === 0 ? (
            <p className="text-sm text-hint">В этой тренировке пока нет упражнений.</p>
          ) : (
            <ul className="divide-y divide-line">
              {d.exercises.map((e, idx) => (
                <li key={`${e.exercise_id}-${idx}`} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <button className="min-w-0 flex-1 text-left" onClick={() => setInfo(e.name)}>
                    <div className="text-sm font-medium">{e.name}</div>
                    <div className="truncate text-xs text-hint">{e.muscles}</div>
                  </button>
                  <span className="shrink-0 text-sm text-hint">
                    {fmtTarget(e.sets, e.reps, measureOf(e))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {(next || (isBench && d.bench!.complete)) && (
      <div className="mt-4">
        {isBench && d.bench!.complete ? (
          <Link to="/plan/bench" className="flex-1">
            <Button size={next ? 'md' : 'sm'} className="w-full">
              Начать новый цикл
            </Button>
          </Link>
        ) : (
          <Button full disabled={starting} onClick={() => (isBench ? startBench() : start({ workout_id: d.workout_id }))}>
            <Icon name="play" size={18} fill="currentColor" /> Начать
          </Button>
        )}
      </div>
      )}
      {open === d.key && (
        <div className="mt-2 flex gap-2">
          {!isBench && (
            <Button variant="ghost" size="sm" className="flex-1" onClick={() => setPickFor(d.workout_id)}>
              <Icon name="plus" size={16} /> Упражнение
            </Button>
          )}
          <Link to={isBench ? '/plan/bench' : `/plan/workout/${d.workout_id}`} className={clsx(isBench && 'flex-1')}>
            <Button variant="ghost" size="sm" className={clsx(isBench ? 'w-full' : '!px-3')} aria-label="Изменить">
              <Icon name="edit" size={18} /> {isBench && 'Настроить жим'}
            </Button>
          </Link>
          {isOwn && (
            <Button variant="danger" size="sm" className="!px-3" onClick={() => remove(d.workout_id, d.name)} aria-label="Удалить">
              <Icon name="trash" size={18} />
            </Button>
          )}
        </div>
      )}
      {open === d.key && (d.extra || (pos && pos.n > 1)) && (
        <div className="mt-2 flex gap-2">
          {pos && pos.n > 1 && (
            <>
              <Button variant="ghost" size="sm" className="flex-1" disabled={pos.i === 0} onClick={() => moveDay(d.key, 'up')} aria-label="Поднять день выше">
                <Icon name="up" size={18} /> Выше
              </Button>
              <Button variant="ghost" size="sm" className="flex-1" disabled={pos.i === pos.n - 1} onClick={() => moveDay(d.key, 'down')} aria-label="Опустить день ниже">
                <Icon name="down" size={18} /> Ниже
              </Button>
            </>
          )}
          {d.extra && (
            <Button variant="ghost" size="sm" className="flex-1" onClick={() => removeFromProgram(d.extra!.id, isBench)}>
              Убрать
            </Button>
          )}
        </div>
      )}
    </div>
    )
  }

  return (
    <div className="space-y-5">
      <PageTitle>План</PageTitle>
      {err && <ErrorBox message={err} />}

      {program ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate text-lg font-bold">{program.name}</div>
              {program.custom && (
                <Link className="text-sm font-semibold text-brand" to={`/plan/programs/edit/${program.id.slice(1)}`}>Изменить</Link>
              )}
            </div>
            <Link to="/plan/programs" className="shrink-0 rounded-2xl bg-card2 px-4 py-2.5 text-sm font-semibold">Сменить</Link>
          </div>
          {sequence.map((d, i) => (
            <Fragment key={d.key}>
              {renderDay({ d, next: d.key === program.next_key, pos: { i, n: sequence.length } })}
            </Fragment>
          ))}
          <Button variant="ghost" full onClick={() => setAdding(true)}>
            <Icon name="plus" size={18} /> Добавить день в программу
          </Button>
          {customOrder && (
            <button className="block w-full py-1 text-center text-xs text-hint underline" onClick={resetOrder}>
              Вернуть порядок по умолчанию
            </button>
          )}
        </section>
      ) : (
        <Card className="space-y-3">
          <div className="text-lg font-semibold">Программа не выбрана</div>
          <p className="text-sm text-hint">
            Выберите программу в каталоге: приложение подскажет следующую тренировку.
          </p>
          <Link to="/plan/programs" className="block">
            <Button full>Каталог программ</Button>
          </Link>
          <Link to="/plan/programs/new" className="block">
            <Button full variant="ghost">
              Собрать из своих тренировок
            </Button>
          </Link>
        </Card>
      )}

      <BenchDayCard variant="plan" hasProgram={!!program} onChanged={() => q.reload()} />

      <section className="space-y-3">
        {own.length > 0 && <SectionTitle>Свои тренировки</SectionTitle>}
        {own.map((d) => (
          <Fragment key={d.workout_id}>{renderDay({ d, own: true })}</Fragment>
        ))}
        <Link to="/plan/workout/new" className="block">
          <Button full variant="ghost">
            <Icon name="plus" size={18} /> Создать тренировку
          </Button>
        </Link>
      </section>

      <section className="grid grid-cols-3 gap-2">
        {[
          { to: '/plan/catalog', icon: 'dumbbell', label: 'Из каталога' },
          { to: '/plan/exercises', icon: 'book', label: 'Справочник' },
        ].map((t) => (
          <Link
            key={t.to}
            to={t.to}
            className="flex flex-col items-center gap-1.5 rounded-3xl bg-card px-1 py-4 text-sm font-semibold"
          >
            <Icon name={t.icon} size={26} className="text-brand" />
            {t.label}
          </Link>
        ))}
        <button
          disabled={starting}
          onClick={() => start({})}
          className="flex flex-col items-center gap-1.5 rounded-3xl bg-card px-1 py-4 text-sm font-semibold disabled:opacity-45"
        >
          <Icon name="play" size={26} className="text-brand" />
          Свободная
        </button>
      </section>

      {adding && <AddDayModal own={own} onClose={() => setAdding(false)} onAdded={() => q.reload()} />}
      {info && <ExerciseInfo name={info} onClose={() => setInfo(null)} />}
      {pickFor !== null && (
        <ExercisePicker
          multi
          title="Добавить в тренировку"
          onClose={() => setPickFor(null)}
          onPick={(ex) => addExercise(pickFor, ex)}
          onUnpick={(ex) => removeExercise(pickFor, ex)}
        />
      )}
    </div>
  )
}
