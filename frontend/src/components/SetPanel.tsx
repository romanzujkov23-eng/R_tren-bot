import clsx from 'clsx'
import Icon from './Icon'

interface Props {
  /** подписи уже записанных подходов */
  done: { key: string; text: string; is_pr: boolean; pending: boolean }[]
  target: number
  last?: string[]
  advice?: string
  onAdvice: () => void
  amountTitle: string
  amountStep: number
  weightOn: boolean
  weight: string
  reps: string
  onWeight: (v: string) => void
  onReps: (v: string) => void
  onStep: (field: 'weight' | 'reps', delta: number) => void
  onAdd: () => void
  onRemove: (key: string) => void
}

function Value(p: { title: string; value: string; mode: 'decimal' | 'numeric'; onChange: (v: string) => void; onStep: (dir: number) => void }) {
  const btn = 'h-11 flex-1 rounded-xl bg-card2 text-2xl leading-none active:opacity-60'
  return (
    <div className="min-w-0 flex-1 text-center">
      <input aria-label={p.title} inputMode={p.mode} value={p.value} onFocus={(e) => e.target.select()}
        onChange={(e) => p.onChange(e.target.value)}
        className="w-full bg-transparent text-center text-5xl font-bold tabular-nums outline-none" />
      <div className="mb-2 text-xs text-hint">{p.title}</div>
      <div className="flex gap-1.5">
        <button className={btn} aria-label={`Меньше: ${p.title}`} onClick={() => p.onStep(-1)}>−</button>
        <button className={btn} aria-label={`Больше: ${p.title}`} onClick={() => p.onStep(1)}>+</button>
      </div>
    </div>
  )
}

export default function SetPanel(p: Props) {
  const total = Math.max(p.target, p.done.length + 1)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-center gap-1.5">
        {Array.from({ length: total }, (_, i) => {
          const set = p.done[i]
          return set ? (
            <button key={set.key} aria-label={`Удалить подход ${i + 1}`} onClick={() => p.onRemove(set.key)}
              className="flex h-9 items-center gap-1 rounded-full bg-accent/20 px-3 text-sm font-semibold tabular-nums">
              {(set.is_pr || set.pending) && <Icon name={set.pending ? 'clock' : 'medal'} size={14} className="text-brand" />}
              {set.text}
            </button>
          ) : (
            <span key={i} className={clsx('flex h-9 w-9 items-center justify-center rounded-full text-sm',
              i === p.done.length ? 'ring-2 ring-accent font-bold' : 'bg-card2 text-hint')}>
              {i + 1}
            </span>
          )
        })}
      </div>
      <div className="flex gap-4">
        {p.weightOn && <Value title="кг" mode="decimal" value={p.weight} onChange={p.onWeight} onStep={(d) => p.onStep('weight', d * 2.5)} />}
        <Value title={p.amountTitle} mode="numeric" value={p.reps} onChange={p.onReps} onStep={(d) => p.onStep('reps', d * p.amountStep)} />
      </div>
      {p.last && p.last.length > 0 && (
        <p className="text-center text-sm text-hint">
          прошлый раз:{' '}
          {p.last.map((line, i) => (
            <span key={i}>
              {i > 0 && ' · '}
              <span className="whitespace-nowrap font-semibold text-fg">{line}</span>
            </span>
          ))}
        </p>
      )}
      {p.advice && (
        <button className="block w-full text-center text-sm font-semibold text-brand" onClick={p.onAdvice}>совет {p.advice}</button>
      )}
      <button aria-label={`Записать подход ${p.done.length + 1}`} onClick={p.onAdd}
        className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-accent text-lg font-bold text-accent-fg active:scale-[0.98]">
        <Icon name="check" size={22} strokeWidth={3} /> Записать
      </button>
    </div>
  )
}
