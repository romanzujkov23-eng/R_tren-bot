import { useState } from 'react'
import { inSeason } from '../utils/holiday'
import Icon from './Icon'
import YearRecap, { useRecap } from './YearRecap'

function hiddenKey(year: number) {
  return `recap-hidden-${year}`
}

function Banner({ year }: { year: number }) {
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(hiddenKey(year)) === '1'
    } catch {
      return false
    }
  })
  const hide = () => {
    setHidden(true)
    try {
      localStorage.setItem(hiddenKey(year), '1')
    } catch {
      /* скроется до перезапуска */
    }
  }
  if (hidden) return null
  return (
    <>
      <div className="flex items-center gap-2 rounded-3xl border border-accent/40 bg-gradient-to-br from-accent/20 to-card py-2 pl-4 pr-2">
        <button onClick={() => setOpen(true)} className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 text-left">
          <Icon name="medal" size={28} className="shrink-0 text-brand" />
          <span className="min-w-0">
            <span className="block font-bold">Ваши итоги {year}</span>
            <span className="block text-sm text-hint">С чего вы начинали</span>
          </span>
        </button>
        <button onClick={hide} aria-label="Скрыть с главной" className="flex h-11 w-11 shrink-0 items-center justify-center text-hint">
          <Icon name="x" size={20} />
        </button>
      </div>
      {open && <YearRecap onClose={() => setOpen(false)} />}
    </>
  )
}

function Loaded() {
  const q = useRecap()
  // без тренировок за год хвастаться нечем - кнопку не показываем
  return q.data && !q.data.empty ? <Banner year={q.data.year} /> : null
}

/** Кнопка на главной: с 1 декабря по 17 января. */
export default function RecapButton() {
  return inSeason() ? <Loaded /> : null
}
