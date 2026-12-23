import { useEffect, useState } from 'react'
import { api, type CatalogItem, type Exercise } from '../services/api'
import { Button, ErrorBox, Modal, Spinner } from './ui'

const norm = (s: string) => s.trim().toLowerCase()

/** Замена упражнения на эту тренировку: до четырёх вариантов на те же мышцы. */
export default function ReplaceModal({ current, mine, used, onPick, onOther, onClose }: {
  current: Exercise
  mine: Exercise[]
  used: string[]
  onPick: (e: Exercise) => void
  onOther: () => void
  onClose: () => void
}) {
  const [list, setList] = useState<CatalogItem[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.catalog()
      .then((all) => {
        const own = all.find((c) => norm(c.name) === norm(current.name))
        const main = own?.primary ?? current.primary ?? []
        const score = (c: CatalogItem) => c.primary.filter((m) => main.includes(m)).length
        const skip = used.map(norm)
        setList(
          all.filter((c) => c.group === current.muscle_group && !skip.includes(norm(c.name)))
            .sort((a, b) => score(b) - score(a))
            .slice(0, 4),
        )
      })
      .catch((e) => setErr(e.message))
    // список подбирается один раз при открытии
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const choose = async (c: CatalogItem) => {
    setBusy(true)
    try {
      onPick(mine.find((e) => norm(e.name) === norm(c.name))
        ?? (await api.createExercise({ name: c.name, muscle_group: c.group, primary: c.primary, secondary: c.secondary })))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Ошибка')
      setBusy(false)
    }
  }

  return (
    <Modal onClose={onClose}>
      <h2 className="mb-1 text-lg font-bold">Заменить «{current.name}»</h2>
      <p className="mb-3 text-sm text-hint">Только на сегодня, программа не меняется.</p>
      {err && <ErrorBox message={err} />}
      {!list && !err && <Spinner className="!py-4" />}
      <div className="space-y-2">
        {list?.map((c) => (
          <button key={c.name} disabled={busy} onClick={() => choose(c)} className="block w-full rounded-2xl bg-card2 px-3 py-2.5 text-left">
            <span className="block text-sm font-semibold">{c.name}</span>
            <span className="block text-xs text-hint">{c.muscles}</span>
          </button>
        ))}
        <Button full variant="ghost" onClick={onOther}>Другое упражнение</Button>
      </div>
    </Modal>
  )
}
