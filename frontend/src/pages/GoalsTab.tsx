import { useState } from 'react'
import clsx from 'clsx'
import { api, type Exercise, type Goal, type GoalKind } from '../services/api'
import { Button, Card, ErrorBox, Field, Modal, SectionTitle, PageSkeleton, Toast, fmtNum, inputCls, useLoad, useToast } from '../components/ui'
import { GoalCard, KIND_INFO } from '../components/GoalCard'
import { dateStr } from '../utils/dates'
import ExercisePicker from '../components/ExercisePicker'
import Icon from '../components/Icon'
import { cacheDrop } from '../utils/cache'
import { confirmAction, haptic } from '../utils/telegram'

const num = (s: string) => parseFloat(s.replace(',', '.'))

export default function GoalsTab() {
  const q = useLoad(() => api.goals(), [], 'goals')
  const toast = useToast()
  const [creating, setCreating] = useState(false)
  const [weighing, setWeighing] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  if (q.loading && !q.data) return <PageSkeleton title={false} />
  if (q.error && !q.data) return <ErrorBox message={q.error} onRetry={q.reload} />
  const goals = q.data ?? []
  const active = goals.filter((g) => !g.achieved)
  const done = goals.filter((g) => g.achieved)

  const remove = async (g: Goal) => {
    if (!(await confirmAction(`Удалить цель «${g.title}»?`))) return
    try {
      await api.deleteGoal(g.id)
      cacheDrop('goals')
      await q.reload()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Ошибка')
    }
  }

  return (
    <div className="space-y-4">
      <Toast message={toast.msg} />
      {err && <ErrorBox message={err} />}

      <Button full className="flex items-center justify-center gap-2" onClick={() => setCreating(true)}>
        <Icon name="plus" size={18} /> Новая цель
      </Button>

      {goals.length === 0 && (
        <Card className="space-y-2 text-center">
          <Icon name="target" size={34} className="mx-auto text-brand" />
          <div className="font-semibold">Поставьте первую цель</div>
          <p className="text-sm text-hint">
            Вес, жим, число тренировок: приложение считает остаток.
          </p>
        </Card>
      )}

      {active.length > 0 && (
        <section className="space-y-3">
          <SectionTitle>В работе</SectionTitle>
          {active.map((g) => (
            <GoalCard key={g.id} g={g} onDelete={() => remove(g)} onWeight={() => setWeighing(true)} />
          ))}
        </section>
      )}
      {done.length > 0 && (
        <section className="space-y-3">
          <SectionTitle>Достигнуто</SectionTitle>
          {done.map((g) => (
            <GoalCard key={g.id} g={g} onDelete={() => remove(g)} onWeight={() => setWeighing(true)} />
          ))}
        </section>
      )}

      {weighing && (
        <WeightSheet
          onClose={() => setWeighing(false)}
          onSaved={async () => {
            cacheDrop('goals', 'body')
            setWeighing(false)
            haptic.success()
            toast.show('Вес записан')
            await q.reload()
          }}
        />
      )}

      {creating && (
        <GoalSheet
          onClose={() => setCreating(false)}
          onCreated={async () => {
            cacheDrop('goals')
            setCreating(false)
            haptic.success()
            await q.reload()
          }}
        />
      )}
    </div>
  )
}

function WeightSheet({ onClose, onSaved }: { onClose: () => void; onSaved: () => void | Promise<void> }) {
  const [w, setW] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const save = async () => {
    const v = num(w)
    if (!(v >= 20 && v <= 400)) return setErr('Введите вес в килограммах')
    setBusy(true)
    try {
      await api.addBody({ weight: v, day: dateStr(new Date()) })
      await onSaved()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Ошибка')
      setBusy(false)
    }
  }
  return (
    <Modal onClose={onClose}>
      <h2 className="mb-3 text-xl font-bold">Записать вес</h2>
      {err && (
        <div className="mb-3">
          <ErrorBox message={err} />
        </div>
      )}
      <Field label="Вес сегодня, кг">
        <input className={inputCls} inputMode="decimal" autoFocus value={w} onChange={(e) => setW(e.target.value)} placeholder="Например, 82,5" />
      </Field>
      <Button full className="mt-4" disabled={busy} onClick={save}>
        {busy ? 'Сохраняю…' : 'Сохранить'}
      </Button>
    </Modal>
  )
}

function GoalSheet({ onClose, onCreated }: { onClose: () => void; onCreated: () => void | Promise<void> }) {
  const body = useLoad(() => api.body(), [], 'body')
  const [kind, setKind] = useState<GoalKind | null>(null)
  const [target, setTarget] = useState('')
  const [exercise, setExercise] = useState<Exercise | null>(null)
  const [reps, setReps] = useState('')
  const [deadline, setDeadline] = useState('')
  const [picking, setPicking] = useState(false)
  const [startWeight, setStartWeight] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const lastWeight = (body.data ?? []).find((e) => e.weight != null)?.weight ?? null

  const save = async () => {
    if (!kind) return
    // упражнение с весом: вес и повторы; без веса (подтягивания): только повторы
    const metric = kind === 'lift' && !target.trim() ? 'reps' : 'weight'
    const times = Number(reps)
    const t = metric === 'reps' ? times : num(target)
    if (!(t > 0)) return setErr(kind === 'lift' ? 'Укажите вес или повторы' : 'Введите число больше нуля')
    if (kind === 'lift' && times > 100) return setErr('Повторов не больше 100')
    if (kind === 'lift' && !exercise) return setErr('Выберите упражнение')
    setBusy(true)
    setErr(null)
    try {
      if (kind === 'body_weight' && lastWeight === null) {
        const sw = num(startWeight)
        if (!(sw >= 20 && sw <= 400)) throw new Error('Введите текущий вес в килограммах')
        await api.addBody({ weight: sw, day: dateStr(new Date()) })
        cacheDrop('body')
      }
      await api.createGoal({
        kind,
        target: t,
        ...(kind === 'lift' && exercise ? { exercise_id: exercise.id, metric, ...(metric === 'weight' && times > 1 ? { target_reps: times } : {}) } : {}),
        deadline: kind !== 'monthly' && deadline ? deadline : null,
      })
      await onCreated()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Ошибка')
      setBusy(false)
    }
  }

  return (
    <Modal onClose={onClose}>
      <h2 className="mb-3 text-xl font-bold">Новая цель</h2>
      {err && (
        <div className="mb-3">
          <ErrorBox message={err} />
        </div>
      )}

      {kind === null ? (
        <div className="space-y-2">
          {(Object.keys(KIND_INFO) as GoalKind[]).map((k) => (
            <button
              key={k}
              onClick={() => {
                haptic.select()
                setKind(k)
                setTarget(k === 'monthly' ? '12' : '')
              }}
              className="flex w-full items-center gap-3 rounded-2xl border border-line bg-card p-3.5 text-left transition active:scale-[0.99]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-card2 text-brand">
                <Icon name={KIND_INFO[k].icon} size={24} />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold">{KIND_INFO[k].name}</span>
                <span className="block text-xs text-hint">{KIND_INFO[k].hint}</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <button className="flex items-center gap-1 text-sm text-brand" onClick={() => setKind(null)}>
            <Icon name="left" size={16} /> {KIND_INFO[kind].name}
          </button>

          {kind === 'body_weight' && (
            <>
              {lastWeight === null ? (
                <Field label="Ваш вес сейчас, кг">
                  <input className={inputCls} inputMode="decimal" value={startWeight} onChange={(e) => setStartWeight(e.target.value)} placeholder="Например, 85" />
                </Field>
              ) : (
                <p className="text-sm text-hint">Сейчас у вас {fmtNum(lastWeight)} кг. Цель может быть и ниже, и выше.</p>
              )}
              <Field label="Целевой вес, кг">
                <input className={inputCls} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Например, 75" />
              </Field>
            </>
          )}

          {kind === 'lift' && (
            <>
              <Field label="Упражнение" group>
                <button className={clsx(inputCls, 'flex items-center justify-between text-left')} onClick={() => setPicking(true)}>
                  <span className={exercise ? '' : 'text-hint'}>{exercise?.name ?? 'Выбрать упражнение'}</span>
                  <Icon name="right" size={18} className="text-hint" />
                </button>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Вес, кг">
                  <input className={inputCls} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="100" />
                </Field>
                <Field label="Сколько раз">
                  <input className={inputCls} inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value.replace(/\D/g, ''))} placeholder="1" />
                </Field>
              </div>
              <p className="text-xs text-hint">Для подтягиваний и отжиманий без веса заполните только повторы.</p>
            </>
          )}

          {kind === 'monthly' && (
            <>
              <Field label="Дней с тренировкой в месяце" group>
                <div className="grid grid-cols-5 gap-1.5">
                  {[4, 8, 12, 16, 20].map((n) => (
                    <button
                      key={n}
                      onClick={() => setTarget(String(n))}
                      className={clsx('rounded-xl py-2.5 font-semibold', target === String(n) ? 'bg-accent text-accent-fg' : 'bg-card2')}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Или своё число (1-31)">
                <input className={inputCls} inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value.replace(/\D/g, ''))} />
              </Field>
              <p className="text-xs text-hint">Цель повторяется каждый месяц.</p>
            </>
          )}

          {kind !== 'monthly' && (
            <Field label="Срок (по желанию)">
              <input type="date" className={inputCls} value={deadline} min={dateStr(new Date())} onChange={(e) => setDeadline(e.target.value)} />
            </Field>
          )}

          <Button full disabled={busy || body.loading && !body.data} onClick={save}>
            {busy ? 'Сохраняю…' : 'Поставить цель'}
          </Button>
        </div>
      )}

      {picking && <ExercisePicker title="Упражнение для цели" onClose={() => setPicking(false)} onPick={(ex) => setExercise(ex)} />}
    </Modal>
  )
}
