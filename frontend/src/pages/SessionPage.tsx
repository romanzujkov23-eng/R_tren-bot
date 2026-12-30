import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import { api, isNetworkError, type Exercise, type Session } from '../services/api'
import {
  Button, Card, ErrorBox, FEELING_VALUES, Feeling, Modal, PageSkeleton, Toast, fmtDuration, inputCls,
  parseUtc, useToast } from '../components/ui'
import ExerciseInfo from '../components/ExerciseInfo'
import ExercisePicker from '../components/ExercisePicker'
import ExerciseThumb from '../components/ExerciseThumb'
import ReplaceModal from '../components/ReplaceModal'
import FinishScreen from '../components/FinishScreen'
import Icon from '../components/Icon'
import { cacheDrop } from '../utils/cache'
import { confirmAction, haptic } from '../utils/telegram'
import { useKeyboardOpen } from '../utils/keyboard'
import { amountDefault, amountStep, fmtSetLine, measureOf, showsWeight } from '../utils/measure'
import { loadPending, newClientId, savePending, type PendingSet } from '../utils/pending'

const num = (s: string) => parseFloat(s.replace(',', '.'))

import SetPanel from '../components/SetPanel'
interface Row {
  key: string
  id?: number
  client_id: string | null
  set_number: number
  weight: number
  reps: number
  distance: number | null
  is_pr: boolean
  pending: boolean
}

export default function SessionPage() {
  const nav = useNavigate()
  const toast = useToast()
  const showToast = toast.show

  const [session, setSession] = useState<Session | null>(null)
  const [all, setAll] = useState<Exercise[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  const [exId, setExId] = useState<number | null>(null)
  const [weight, setWeight] = useState('')
  const [reps, setReps] = useState('')
  const [distance, setDistance] = useState('')
  const [busy, setBusy] = useState(false)
  const [rir, setRir] = useState<number | null>(null)

  const [pending, setPending] = useState<PendingSet[]>([])
  const [offline, setOffline] = useState(false)
  const pendingRef = useRef<PendingSet[]>([])
  const flushRef = useRef<Promise<void> | null>(null)
  const addLock = useRef(false)
  const allRef = useRef<Exercise[]>([])
  allRef.current = all

  // подходы прошлой тренировки по каждому упражнению
  const [last, setLast] = useState<Record<number, { weight: number; reps: number; distance: number | null }[]>>({})
  const [advice, setAdvice] = useState<Record<number, { weight: number; reps: number; reason: string }>>({})
  // план на момент завершения: по нему считается процент на финише
  const [donePlan, setDonePlan] = useState<{ id: number; target: number }[]>([])
  const [more, setMore] = useState(false)
  const [infoFor, setInfoFor] = useState<string | null>(null)
  const exRef = useRef<number | null>(null)
  const touched = useRef(false)

  const [now, setNow] = useState(Date.now())
  const [picking, setPicking] = useState(false)
  const keyboard = useKeyboardOpen()

  const [finishOpen, setFinishOpen] = useState(false)
  const [feeling, setFeeling] = useState<number | undefined>()
  const [note, setNote] = useState('')
  const [result, setResult] = useState<Session | null>(null)
  const [replacing, setReplacing] = useState(false)
  // выбор из полного списка заменяет текущее упражнение, а не добавляет новое
  const [swapPick, setSwapPick] = useState(false)
  // убранные из сегодняшней тренировки
  const [hidden, setHidden] = useState<number[]>([])
  const openCard = useCallback((el: HTMLDivElement | null) => {
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [])
  // замены на эту тренировку: id упражнения из плана -> чем заменили
  const [swaps, setSwaps] = useState<Record<number, number>>({})
  const swapsRef = useRef<Record<number, number>>({})
  swapsRef.current = { ...swapsRef.current, ...swaps }

  useEffect(() => {
    Promise.all([api.activeSession(), api.exercises()])
      .then(([s, ex]) => {
        setSession(s)
        setAll(ex)
      })
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(t)
  }, [])

  const byId = useMemo(() => new Map(all.map((e) => [e.id, e])), [all])

  const setPendingList = useCallback((next: PendingSet[], sessionId: number) => {
    pendingRef.current = next
    setPending(next)
    savePending(sessionId, next)
  }, [])

  const flush = useCallback(
    (sessionId: number): Promise<void> => {
      if (flushRef.current) return flushRef.current
      const run = async () => {
        while (pendingRef.current.length > 0) {
          const item = pendingRef.current[0]
          try {
            const updated = await api.addSet(sessionId, {
              exercise_id: item.exercise_id,
              reps: item.reps,
              weight: item.weight,
              distance: item.distance,
              client_id: item.client_id,
              rpe: item.rpe,
            })
            setSession(updated)
            setOffline(false)
            if (updated.sets.find((x) => x.client_id === item.client_id)?.is_pr) {
              haptic.success()
              showToast('Новый рекорд')
            }
          } catch (e) {
            if (isNetworkError(e)) {
              setOffline(true)
              return
            }
            setErr(e instanceof Error ? e.message : 'Ошибка')
            haptic.error()
          }
          setPendingList(
            pendingRef.current.filter((x) => x.client_id !== item.client_id),
            sessionId,
          )
        }
      }
      const p = run().finally(() => {
        flushRef.current = null
      })
      flushRef.current = p
      return p
    },
    [setPendingList, showToast],
  )

  const sessionId = session?.id

  useEffect(() => {
    if (sessionId === undefined) return
    const list = loadPending(sessionId)
    pendingRef.current = list
    setPending(list)
    if (list.length) void flush(sessionId)
  }, [sessionId, flush])

  useEffect(() => {
    if (sessionId === undefined) return
    const kick = () => {
      if (pendingRef.current.length) void flush(sessionId)
    }
    window.addEventListener('online', kick)
    document.addEventListener('visibilitychange', kick)
    const t = window.setInterval(kick, 10000)
    return () => {
      window.removeEventListener('online', kick)
      document.removeEventListener('visibilitychange', kick)
      window.clearInterval(t)
    }
  }, [sessionId, flush])

  const prefill = useCallback((id: number, sess: Session) => {
    exRef.current = id
    touched.current = false
    const ex = allRef.current.find((e) => e.id === id) ?? sess.plan.find((p) => p.exercise_id === id)?.exercise
    const measure = measureOf(ex)
    const lastQueued = [...pendingRef.current].reverse().find((x) => x.exercise_id === id)
    const lastSaved = [...sess.sets].reverse().find((x) => x.exercise_id === id)
    const last = lastQueued ?? lastSaved
    const plan = sess.plan.find((p) => p.exercise_id === id)
    setRir(null)
    // у заменённого упражнения берём плановые повторы того, вместо которого оно стоит
    const target = plan?.target_reps ?? sess.plan.find((p) => swapsRef.current[p.exercise_id] === id)?.target_reps
    const planned = plan?.sets_plan
    if (planned && planned.length) {
      const doneN =
        sess.sets.filter((x) => x.exercise_id === id).length + pendingRef.current.filter((x) => x.exercise_id === id).length
      const nxt = planned[Math.min(doneN, planned.length - 1)]
      setWeight(String(nxt.weight))
      setReps(String(nxt.reps))
      setDistance('')
      return
    }
    if (last) {
      setWeight(String(last.weight))
      setReps(String(last.reps))
      setDistance(last.distance ? String(last.distance) : '')
      return
    }
    setWeight(plan?.target_weight != null ? String(plan.target_weight) : '')
    setReps(String(target ?? amountDefault(measure)))
    setDistance('')
    api
      .suggestion(id, target ?? undefined)
      .then((r) => {
        if (exRef.current !== id || !r.suggested || !r.last) return
        if (!touched.current) {
          setWeight(String(r.suggested.weight))
          setReps(String(r.suggested.reps))
          const lastDistance = r.last.sets[r.last.sets.length - 1]?.distance
          if (lastDistance) setDistance(String(lastDistance))
        }
      })
      .catch(() => undefined)
  }, [])

  const select = (id: number) => {
    setMore(false)
    setExId(id)
    if (session) prefill(id, session)
    haptic.select()
  }

  useEffect(() => {
    if (session && exId === null) {
      let saved: Record<number, number> = {}
      try {
        saved = JSON.parse(localStorage.getItem(`swaps:${session.id}`) ?? '{}')
      } catch {
        /* без сохранённых замен */
      }
      setSwaps(saved)
      swapsRef.current = saved
      try {
        setHidden(JSON.parse(localStorage.getItem(`hidden:${session.id}`) ?? '[]'))
      } catch {
        /* ничего не убрано */
      }
      const planned = session.plan[0]?.exercise_id
      const first = planned !== undefined ? saved[planned] ?? planned : session.sets[session.sets.length - 1]?.exercise_id
      if (first) {
        setExId(first)
        prefill(first, session)
      }
    }
  }, [session, exId, prefill])

  const planned = session?.plan.find((p) => p.exercise_id === exId)?.target_reps
  useEffect(() => {
    if (exId === null) return
    api
      .suggestion(exId, planned ?? undefined)
      .then((r) => {
        setLast((m) => ({ ...m, [exId]: r.last?.sets ?? [] }))
        const s = r.suggested
        if (s && r.last) setAdvice((m) => ({ ...m, [exId]: s }))
      })
      .catch(() => undefined)
  }, [exId, planned])

  if (loading) return <PageSkeleton variant="session" />
  if (err && !session) return <div className="p-4"><ErrorBox message={err} /></div>

  if (result) {
    return <FinishScreen result={result} exercise={(id) => byId.get(id)} plan={donePlan} onHome={() => nav('/')} />
  }

  if (!session) {
    return (
      <div className="mx-auto max-w-xl px-6 pt-24 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-card2 text-brand"><Icon name="dumbbell" size={30} /></div>
        <p className="mt-3 text-hint">Активной тренировки нет.</p>
        <Button className="mt-6" onClick={() => nav('/')}>На главную</Button>
      </div>
    )
  }

  const elapsed = (now - parseUtc(session.started_at).getTime()) / 1000

  const savedClientIds = new Set(session.sets.map((s) => s.client_id).filter(Boolean))
  const queued = pending.filter((p) => !savedClientIds.has(p.client_id))

  const rowsFor = (id: number): Row[] => {
    const saved: Row[] = session.sets
      .filter((s) => s.exercise_id === id)
      .map((s) => ({
        key: `s${s.id}`,
        id: s.id,
        client_id: s.client_id,
        set_number: s.set_number,
        weight: s.weight,
        reps: s.reps,
        distance: s.distance,
        is_pr: s.is_pr,
        pending: false,
      }))
    const waiting: Row[] = queued
      .filter((p) => p.exercise_id === id)
      .map((p, i) => ({
        key: `p${p.client_id}`,
        client_id: p.client_id,
        set_number: saved.length + i + 1,
        weight: p.weight,
        reps: p.reps,
        distance: p.distance,
        is_pr: false,
        pending: true,
      }))
    return [...saved, ...waiting]
  }

  const doneFor = (id: number) => rowsFor(id).length
  const chips = session.plan.map((p) => {
    const id = swaps[p.exercise_id] ?? p.exercise_id
    return { id, name: byId.get(id)?.name ?? p.exercise.name, target: p.target_sets, reps: p.target_reps as number | null }
  })
  const extra = [...session.sets.map((s) => s.exercise_id), ...queued.map((p) => p.exercise_id)]
    .filter((id, i, a) => a.indexOf(id) === i && !chips.some((c) => c.id === id))
    .map((id) => ({ id, name: byId.get(id)?.name ?? 'Упражнение', target: 0, reps: null as number | null }))
  const allChips = [...chips, ...extra]
  if (exId !== null && !allChips.some((c) => c.id === exId)) {
    allChips.push({ id: exId, name: byId.get(exId)?.name ?? 'Упражнение', target: 0, reps: null })
  }

  const cur = exId !== null ? byId.get(exId) : undefined
  const planItem = exId !== null ? session.plan.find((p) => p.exercise_id === exId) : undefined
  const setsPlan = planItem?.sets_plan && planItem.sets_plan.length ? planItem.sets_plan : null
  const measure = measureOf(cur)
  const weightOn = showsWeight(cur)

  const totalSets = session.total_sets + queued.length
  const setWeightU = (v: string) => {
    touched.current = true
    setWeight(v)
  }
  const setRepsU = (v: string) => {
    touched.current = true
    setReps(v)
  }
  const setDistanceU = (v: string) => {
    touched.current = true
    setDistance(v)
  }

  const step = (setter: (v: string) => void, cur: string, d: number, min = 0) => {
    haptic.tap()
    const v = Math.max(min, Math.round(((num(cur) || 0) + d) * 100) / 100)
    setter(String(v))
  }

  const addSet = () => {
    const w = weightOn && weight.trim() !== '' ? num(weight) : 0
    const r = parseInt(reps)
    if (exId === null) return setErr('Выберите упражнение')
    if (!(r >= 1) || !(w >= 0)) {
      return setErr(measure === 'reps' ? 'Введите повторы (≥1) и вес (≥0)' : 'Введите время (≥1)')
    }
    const dist = measure === 'minutes' && distance.trim() !== '' ? num(distance) : null
    if (dist !== null && !(dist >= 0)) return setErr('Некорректная дистанция')
    if (addLock.current) return
    addLock.current = true
    window.setTimeout(() => {
      addLock.current = false
    }, 500)
    setErr(null)
    const item: PendingSet = {
      client_id: newClientId(), exercise_id: exId, reps: r, weight: w, distance: dist,
      rpe: setsPlan && rir !== null ? 10 - rir : null,
    }
    setPendingList([...pendingRef.current, item], session.id)
    if (setsPlan) {
      const nxt = setsPlan[Math.min(doneFor(exId) + 1, setsPlan.length - 1)]
      touched.current = false
      setWeight(String(nxt.weight))
      setReps(String(nxt.reps))
      setRir(null)
    }
    haptic.tap()
    void flush(session.id)
    // новое оформление: план по упражнению выполнен - открываем следующее
    const current = allChips.find((c) => c.id === exId)
    if (current?.target && doneFor(exId) + 1 === current.target) {
      const at = allChips.indexOf(current)
      const nxt = [...allChips.slice(at + 1), ...allChips.slice(0, at)].find((c) => c.target && doneFor(c.id) < c.target)
      if (nxt) {
        select(nxt.id)
        showToast(`Дальше: ${nxt.name}`)
      }
    }
  }

  const replace = (ex: Exercise) => {
    const item = session.plan.find((p) => (swaps[p.exercise_id] ?? p.exercise_id) === exId)
    if (!item) return
    const next = { ...swaps, [item.exercise_id]: ex.id }
    if (ex.id === item.exercise_id) delete next[item.exercise_id]
    setSwaps(next)
    swapsRef.current = next
    try {
      localStorage.setItem(`swaps:${session.id}`, JSON.stringify(next))
    } catch {
      /* замена проживёт до перезапуска */
    }
    if (!allRef.current.some((e) => e.id === ex.id)) allRef.current = [...allRef.current, ex]
    setAll((list) => (list.some((e) => e.id === ex.id) ? list : [...list, ex]))
    setReplacing(false)
    select(ex.id)
  }

  const store = (key: string, value: unknown) => {
    try {
      localStorage.setItem(`${key}:${session.id}`, JSON.stringify(value))
    } catch {
      /* проживёт до перезапуска */
    }
  }

  // из плана стоит другое упражнение: id того, что было по плану
  const swappedFrom = session.plan.find((p) => swaps[p.exercise_id] !== undefined && swaps[p.exercise_id] === exId)?.exercise_id

  const revert = () => {
    if (swappedFrom === undefined) return
    const next = { ...swaps }
    delete next[swappedFrom]
    swapsRef.current = next
    setSwaps(next)
    store('swaps', next)
    select(swappedFrom)
  }

  const hide = () => {
    if (exId === null) return
    const list = [...hidden, exId]
    setHidden(list)
    store('hidden', list)
    const nxt = allChips.find((c) => !list.includes(c.id))
    if (nxt) select(nxt.id)
    else setExId(null)
  }

  const restore = (id: number) => {
    const list = hidden.filter((x) => x !== id)
    setHidden(list)
    store('hidden', list)
    select(id)
  }

  const removeSet = async (row: Row) => {
    if (row.pending) {
      setPendingList(pendingRef.current.filter((x) => x.client_id !== row.client_id), session.id)
      return
    }
    try {
      setSession(await api.deleteSet(session.id, row.id as number))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Ошибка')
    }
  }

  const finish = async () => {
    setBusy(true)
    setErr(null)
    try {
      await flush(session.id)
      if (pendingRef.current.length > 0) {
        setErr(`Нет связи: подходов не отправлено: ${pendingRef.current.length}. Дождитесь интернета и повторите.`)
        setBusy(false)
        return
      }
      setDonePlan(allChips.filter((c) => c.target > 0).map((c) => ({ id: c.id, target: c.target })))
      const res = await api.finishSession(session.id, { feeling, note: note.trim() || undefined })
      haptic.success()
      cacheDrop('dashboard', 'plan', 'diary', 'overview', 'history', 'progress', 'goals', 'bench')
      setFinishOpen(false)
      setResult(res)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Ошибка')
      setBusy(false)
    }
  }

  const discard = async () => {
    if (!(await confirmAction('Удалить эту тренировку без сохранения?'))) return
    try {
      await api.discardSession(session.id)
      setPendingList([], session.id)
      cacheDrop('dashboard', 'plan', 'diary', 'bench')
      nav('/')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Ошибка')
    }
  }

  const iconBtn = 'flex h-11 w-10 shrink-0 items-center justify-center rounded-xl text-hint active:bg-card2'
  const menuRow = 'flex w-full items-center gap-3 border-t border-line px-4 py-3.5 text-left text-base font-medium first:border-t-0 active:bg-card'
  const editor = exId !== null && (
        <Card className="mb-4 space-y-3.5">
          <div className="flex items-center gap-0.5">
            <div className="min-w-0 flex-1 text-lg font-bold leading-tight">{cur?.name}</div>
            <button className={iconBtn} aria-label="Действия с упражнением" aria-expanded={more} onClick={() => setMore((v) => !v)}>
              <span className="text-2xl leading-none">⋯</span>
            </button>
          </div>
          {more && (
            <div className="relative !mt-0">
              <button className="fixed inset-0 z-40 cursor-default" aria-label="Закрыть меню" onClick={() => setMore(false)} />
              <div role="menu" className="absolute right-0 top-1 z-50 w-64 overflow-hidden rounded-2xl border border-fg/10 bg-card2 shadow-2xl ring-1 ring-black/10">
                <button className={menuRow} onClick={() => { setMore(false); setInfoFor(cur?.name ?? '') }}>
                  <Icon name="info" size={20} className="text-brand" /> Техника
                </button>
                {session.plan.some((p) => (swaps[p.exercise_id] ?? p.exercise_id) === exId && !p.sets_plan?.length) && doneFor(exId) === 0 && cur && (
                  <button className={menuRow} onClick={() => { setMore(false); setReplacing(true) }}>
                    <Icon name="repeat" size={20} className="text-brand" /> Заменить на похожее
                  </button>
                )}
                {cur && swappedFrom !== undefined && (
                  <button className={menuRow} onClick={() => { setMore(false); revert() }}>
                    <Icon name="undo" size={20} className="text-brand" /> Вернуть прежнее
                  </button>
                )}
                {cur && doneFor(exId) === 0 && allChips.length > 1 && !session.plan.some((p) => p.exercise_id === exId && p.sets_plan?.length) && (
                  <button className={`${menuRow} text-red-500`} onClick={() => { setMore(false); hide() }}>
                    <Icon name="trash" size={20} /> Убрать на сегодня
                  </button>
                )}
                {planItem?.note && <p className="whitespace-pre-line border-t border-line px-4 py-3 text-xs text-hint">{planItem.note}</p>}
              </div>
            </div>
          )}
          {setsPlan && doneFor(exId) < setsPlan.length && (
            <p className="text-center text-sm text-hint">{setsPlan[doneFor(exId)].label}</p>
          )}
          <SetPanel
            advice={!setsPlan && advice[exId] ? fmtSetLine({ ...advice[exId], distance: null }, measure) : undefined}
            onAdvice={() => {
              setWeightU(String(advice[exId].weight))
              setRepsU(String(advice[exId].reps))
            }}
            done={rowsFor(exId).map((r) => ({ key: r.key, text: fmtSetLine(r, measure), is_pr: r.is_pr, pending: r.pending }))}
            target={setsPlan?.length ?? allChips.find((c) => c.id === exId)?.target ?? 0}
            last={last[exId]?.map((x) => fmtSetLine(x, measure))}
            amountTitle={measure === 'seconds' ? 'секунды' : measure === 'minutes' ? 'минуты' : 'повторы'}
            amountStep={amountStep(measure)}
            weightOn={weightOn}
            weight={weight}
            reps={reps}
            onWeight={setWeightU}
            onReps={setRepsU}
            onStep={(field, d) => (field === 'weight' ? step(setWeightU, weight, d) : step(setRepsU, reps, d, 1))}
            onAdd={addSet}
            onRemove={(key) => {
              const row = rowsFor(exId).find((r) => r.key === key)
              if (row) void confirmAction('Удалить этот подход?').then((ok) => { if (ok) void removeSet(row) })
            }}
          />
          {measure === 'minutes' && (
            <Stepper label="Дистанция, км (необязательно)" value={distance} onChange={setDistanceU} mode="decimal"
              onMinus={() => step(setDistanceU, distance, -0.5)} onPlus={() => step(setDistanceU, distance, 0.5)} />
          )}
          {setsPlan && (
            <div className="flex items-center gap-3">
              <span className="text-xs text-hint">Запас</span>
              <div className="grid flex-1 grid-cols-5 gap-1.5">
                {[0, 1, 2, 3, 4].map((n) => (
                  <button
                    key={n}
                    onClick={() => {
                      haptic.select()
                      setRir((cur) => (cur === n ? null : n))
                    }}
                    aria-pressed={rir === n}
                    className={`rounded-xl py-2 text-sm font-semibold ${rir === n ? 'bg-accent text-accent-fg' : 'bg-card2 text-hint'}`}
                  >
                    {n === 4 ? '4+' : n}
                  </button>
                ))}
              </div>
            </div>
          )}
        </Card>
  )

  return (
    <div className="mx-auto max-w-xl px-4 pb-32 pt-4">
      <Toast message={toast.msg} />

      <div className="mb-4 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-1 text-sm text-brand"><Icon name="left" size={16} /> Назад</Link>
        <div className="text-center">
          <div className="font-bold">{session.name}</div>
          <div className="text-sm tabular-nums text-hint">{fmtDuration(elapsed)}</div>
        </div>
        <button className="text-sm text-hint" onClick={discard}>Отменить</button>
      </div>

      {err && !finishOpen && <div className="mb-3"><ErrorBox message={err} /></div>}

      {queued.length > 0 && (
        <p className="mb-3 flex items-start gap-2 rounded-2xl bg-card2 px-3 py-2 text-xs text-hint">
          <Icon name="clock" size={14} className="mt-px shrink-0" />
          <span>
            {offline
              ? `Нет связи. Подходов на телефоне: ${queued.length}. Они отправятся сами, как только появится интернет.`
              : `Отправляю подходы: ${queued.length}`}
          </span>
        </p>
      )}

        <div className="mb-4 space-y-2">
          {allChips.filter((c) => !hidden.includes(c.id) || doneFor(c.id) > 0).map((c) =>
            c.id === exId ? (
              <div key={c.id} ref={openCard} className="scroll-mb-24 scroll-mt-4">{editor}</div>
            ) : (
              <button key={c.id} onClick={() => select(c.id)} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-left">
                <ExerciseThumb name={c.name} />
                <span className="min-w-0 flex-1 truncate font-semibold">{c.name}</span>
                {!(c.target > 0 && doneFor(c.id) >= c.target) && (
                  <span className="shrink-0 text-sm tabular-nums text-hint">{c.target ? `${doneFor(c.id)}/${c.target}` : doneFor(c.id) || ''}</span>
                )}
                {c.target > 0 && doneFor(c.id) >= c.target && <Icon name="check" size={20} className="shrink-0 text-brand" />}
              </button>
            ),
          )}
          {allChips.filter((c) => hidden.includes(c.id) && doneFor(c.id) === 0).map((c) => (
            <button key={c.id} onClick={() => restore(c.id)} className="w-full rounded-2xl border border-dashed border-line py-2.5 text-sm text-hint">
              <Icon name="undo" size={16} className="mr-1.5 inline align-[-3px]" />Вернуть «{c.name}»
            </button>
          ))}
          <button onClick={() => setPicking(true)} className="w-full rounded-2xl bg-card2 py-3 text-sm font-semibold">+ Другое упражнение</button>
        </div>
      <div
        className={clsx(
          'fixed inset-x-0 bottom-0 z-40 border-t border-line bg-card px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2.5 transition-transform duration-150',
          keyboard && 'pointer-events-none translate-y-full',
        )}
      >
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <Button full onClick={() => (totalSets === 0 ? discard() : setFinishOpen(true))}>
            Завершить тренировку
          </Button>
        </div>
      </div>

      {picking && (
        <ExercisePicker
          title="Выбрать упражнение"
          onClose={() => {
            setPicking(false)
            setSwapPick(false)
          }}
          onPick={(ex) => {
            if (swapPick) {
              setSwapPick(false)
              setPicking(false)
              replace(ex)
              return
            }
            if (hidden.includes(ex.id)) {
              const list = hidden.filter((x) => x !== ex.id)
              setHidden(list)
              store('hidden', list)
            }
            setAll((list) => (list.some((e) => e.id === ex.id) ? list : [...list, ex]))
            allRef.current = allRef.current.some((e) => e.id === ex.id) ? allRef.current : [...allRef.current, ex]
            select(ex.id)
          }}
        />
      )}

      {replacing && cur && (
        <ReplaceModal
          current={cur}
          mine={all}
          used={allChips.map((c) => c.name)}
          onPick={replace}
          onOther={() => { setReplacing(false); setSwapPick(true); setPicking(true) }}
          onClose={() => setReplacing(false)}
        />
      )}

      {infoFor && <ExerciseInfo name={infoFor} onClose={() => setInfoFor(null)} />}

      {finishOpen && (
        <Modal onClose={() => setFinishOpen(false)}>
          <h2 className="mb-1 text-xl font-bold">Как прошла тренировка?</h2>
          <div className="my-4 flex justify-between">
            {FEELING_VALUES.map((f) => (
              <button
                key={f}
                onClick={() => { setFeeling(f); haptic.select() }}
                aria-label={`Оценка ${f} из 5`}
                className={clsx('rounded-2xl p-3', feeling === f ? 'bg-accent/30 ring-2 ring-accent' : 'bg-card')}
              >
                <Feeling n={f} size={32} />
              </button>
            ))}
          </div>
          <input className={clsx(inputCls, 'mb-4')} placeholder="Заметка (необязательно)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          {err && <div className="mb-3"><ErrorBox message={err} /></div>}
          <Button full disabled={busy} onClick={finish}>{busy ? 'Сохраняю…' : 'Сохранить'}</Button>
        </Modal>
      )}
    </div>
  )
}

function Stepper(props: {
  label: string
  value: string
  onChange: (v: string) => void
  onMinus: () => void
  onPlus: () => void
  mode: 'decimal' | 'numeric'
}) {
  return (
    <div>
      <div className="mb-1 text-center text-sm text-hint">{props.label}</div>
      <div className="flex items-center gap-3">
        <button onClick={props.onMinus} className="h-12 w-14 rounded-2xl bg-card2 text-3xl font-light active:opacity-60" aria-label="Меньше">
          <span className="mx-auto block h-[2px] w-4 rounded-full bg-current" />
        </button>
        <input
          className="min-w-0 flex-1 rounded-2xl border border-line bg-card2 py-2.5 text-center text-3xl font-bold tabular-nums outline-none focus:border-accent"
          inputMode={props.mode}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          placeholder="0"
        />
        <button onClick={props.onPlus} className="h-12 w-14 rounded-2xl bg-card2 text-3xl font-light active:opacity-60" aria-label="Больше">
          +
        </button>
      </div>
    </div>
  )
}
