import { useEffect, useState } from 'react'
import { api, type Session } from '../services/api'
import { Card, fmtNum } from './ui'

type Sets = { weight: number; reps: number }[]
export type Previous = Record<number, { name: string; sets: Sets }>

/** Прошлые подходы по упражнениям. Вызывать до завершения тренировки. */
export async function loadPrevious(items: { id: number; name: string }[]): Promise<Previous> {
  const out: Previous = {}
  await Promise.all(items.map(async ({ id, name }) => {
    const r = await api.suggestion(id).catch(() => null)
    if (r?.last) out[id] = { name, sets: r.last.sets }
  }))
  return out
}

const top = (s: Sets) => Math.max(...s.map((x) => x.weight))
const total = (s: Sets) => s.reduce((n, x) => n + x.reps, 0)

export default function SessionCompare({ result, previous }: { result: Session; previous: Previous }) {
  const [next, setNext] = useState<string | null>(null)
  const rows = Object.entries(previous).flatMap(([id, p]) => {
    const now = result.sets.filter((s) => s.exercise_id === Number(id))
    if (!now.length) return []
    const kg = Math.round((top(now) - top(p.sets)) * 100) / 100
    const reps = total(now) - total(p.sets)
    const diff = kg || reps
    const text = !diff ? 'без изменений' : `${diff > 0 ? '+' : '−'}${fmtNum(Math.abs(diff))} ${kg ? 'кг' : 'повт.'}`
    return [{ id: Number(id), name: p.name, diff, text }]
  })
  const first = rows[0]
  useEffect(() => {
    if (!first) return
    api.suggestion(first.id)
      .then((r) => r.suggested && setNext(`${first.name}: ${r.suggested.weight ? `${fmtNum(r.suggested.weight)} кг × ` : ''}${r.suggested.reps}`))
      .catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first?.id])
  if (!first) return null
  return (
    <Card className="mt-4 space-y-2 text-left">
      <p className="text-sm font-semibold">По сравнению с прошлым разом</p>
      {rows.map((r) => (
        <div key={r.id} className="flex justify-between gap-3 text-sm">
          <span className="truncate">{r.name}</span>
          <span className={`shrink-0 font-semibold ${r.diff > 0 ? 'text-ok' : r.diff < 0 ? 'text-danger' : 'text-hint'}`}>{r.text}</span>
        </div>
      ))}
      {next && <p className="border-t border-line pt-2 text-sm text-hint">В следующий раз: {next}</p>}
    </Card>
  )
}
