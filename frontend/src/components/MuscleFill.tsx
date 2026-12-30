import type { MuscleMap } from '../services/api'

const day = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}

const plural = (n: number, one: string, few: string, many: string) => {
  const a = n % 100
  const b = n % 10
  if (a >= 11 && a <= 14) return many
  return b === 1 ? one : b >= 2 && b <= 4 ? few : many
}

export function Ring({ percent }: { percent: number }) {
  const r = 30
  const c = 2 * Math.PI * r
  return (
    <div className="relative h-[76px] w-[76px] shrink-0">
      <svg viewBox="0 0 76 76" className="h-full w-full -rotate-90">
        <circle cx="38" cy="38" r={r} fill="none" strokeWidth="7" stroke="rgb(var(--card2-rgb))" />
        <circle
          cx="38" cy="38" r={r} fill="none" strokeWidth="7" strokeLinecap="round"
          stroke="rgb(var(--accent-rgb))"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(percent, 100) / 100)}
          style={{ transition: 'stroke-dashoffset 0.7s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-lg font-bold">{percent}%</div>
    </div>
  )
}

export function headline(data: MuscleMap): { title: string; text: string } {
  if (data.scope === 'week' && data.start && data.end) {
    const left = (data.days_left ?? 0) + 1
    return {
      title: `Неделя ${day(data.start)} - ${day(data.end)}`,
      text:
        left === 1
          ? 'Последний день недели, завтра карта начнётся заново.'
          : `Карта начнётся заново через ${left} ${plural(left, 'день', 'дня', 'дней')}.`,
    }
  }
  const cycle = data.cycle
  const name = data.program_name ? `«${data.program_name}»` : 'программы'
  if (!cycle || !data.start) {
    return { title: `Круг ${name}`, text: 'Круг ещё не начат: первая тренировка начнёт заполнять карту.' }
  }
  if (cycle.completed) {
    return { title: `Круг ${name} пройден`, text: 'Следующая тренировка начнёт новый круг с чистой карты.' }
  }
  return {
    title: `Круг ${name}`,
    text: `Тренировка ${cycle.done} из ${cycle.total}. Карта обнулится, когда круг будет пройден.`,
  }
}
