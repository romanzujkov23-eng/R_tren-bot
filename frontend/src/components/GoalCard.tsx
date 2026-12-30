import clsx from 'clsx'
import type { Goal, GoalKind } from '../services/api'
import { Card, ProgressBar, fmtNum } from './ui'
import Icon from './Icon'
import { MONTHS_GEN } from '../utils/dates'

export const KIND_INFO: Record<GoalKind, { icon: string; name: string; hint: string }> = {
  body_weight: { icon: 'scale', name: 'Вес тела', hint: 'Похудеть или набрать до нужного веса' },
  lift: { icon: 'dumbbell', name: 'Результат в упражнении', hint: 'Например, жим лёжа 100 кг или 20 подтягиваний' },
  monthly: { icon: 'calendar', name: 'Тренировок в месяц', hint: 'Сколько дней в месяце вы хотите заниматься' },
}

function fmtShort(iso: string) {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`)
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`
}

function daysLeft(iso: string) {
  const today = new Date()
  today.setHours(12, 0, 0, 0)
  return Math.round((new Date(`${iso}T12:00:00`).getTime() - today.getTime()) / 86_400_000)
}

function detail(g: Goal): string {
  if (g.kind === 'monthly') return `${g.current} из ${g.target} дней в этом месяце`
  if (g.kind === 'body_weight') {
    const left = Math.abs(g.target - g.current)
    return g.achieved ? `Сейчас ${fmtNum(g.current)} кг` : `Сейчас ${fmtNum(g.current)} кг · осталось ${fmtNum(Math.round(left * 10) / 10)} кг`
  }
  if (g.kind === 'lift' && (g.target_reps ?? 1) > 1) {
    return g.best ? `Лучший подход: ${g.best}` : `Цель: ${fmtNum(g.target)} кг × ${g.target_reps}`
  }
  const left = Math.max(0, g.target - g.current)
  return g.achieved
    ? `Лучший результат: ${fmtNum(g.current)} ${g.unit}`
    : `${fmtNum(g.current)} из ${fmtNum(g.target)} ${g.unit} · осталось ${fmtNum(Math.round(left * 10) / 10)} ${g.unit}`
}

export function GoalRow({ g }: { g: Goal }) {
  const left = g.deadline && !g.achieved ? daysLeft(g.deadline) : null
  return (
    <div className="px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Icon name={KIND_INFO[g.kind].icon} size={18} className="shrink-0 text-brand" />
          <span className="min-w-0 text-base font-bold leading-snug">{g.title}</span>
        </div>
        <span className="shrink-0 text-sm font-bold">{Math.round(g.progress * 100)}%</span>
      </div>
      <ProgressBar value={g.progress} done={g.achieved} className="mt-2 !h-2.5" />
      <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-hint">
        <span className="truncate">{detail(g)}</span>
        {left !== null && left >= 0 && <span className="shrink-0">{left === 0 ? 'сегодня' : `${left} дн.`}</span>}
      </div>
    </div>
  )
}

export function GoalCard({ g, onDelete, onWeight, compact }: { g: Goal; onDelete?: () => void; onWeight?: () => void; compact?: boolean }) {
  const left = g.deadline && !g.achieved ? daysLeft(g.deadline) : null
  return (
    <Card className={clsx(g.achieved && 'border-ok/40', compact && '!p-3.5')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Icon name={KIND_INFO[g.kind].icon} size={20} className="shrink-0 text-brand" />
            <div className="min-w-0 text-lg font-bold leading-snug">{g.title}</div>
          </div>
        </div>
        {g.achieved ? (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-ok/15 px-2.5 py-1 text-xs font-bold text-ok">
            <Icon name="check" size={14} strokeWidth={3} /> {g.kind === 'monthly' ? 'Выполнена' : 'Достигнута'}
          </span>
        ) : (
          <span className="shrink-0 text-base font-bold">{Math.round(g.progress * 100)}%</span>
        )}
      </div>
      <ProgressBar value={g.progress} done={g.achieved} className="mt-2.5" />
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-hint">
        <span>{detail(g)}</span>
        {left !== null && (
          <span className={clsx('shrink-0 font-medium', left < 0 ? 'text-danger' : left <= 7 && 'text-fg')}>
            {left < 0 ? 'срок прошёл' : left === 0 ? 'до конца сегодня' : `ещё ${left} дн.`}
          </span>
        )}
        {g.achieved && g.achieved_at && g.kind !== 'monthly' && <span className="shrink-0">{fmtShort(g.achieved_at)}</span>}
      </div>
      {!compact && (onDelete || (onWeight && g.kind === 'body_weight')) && (
        <div className="mt-3 flex items-center gap-4 text-xs text-hint">
          {onWeight && g.kind === 'body_weight' && (
            <button className="flex items-center gap-1.5 font-medium text-brand" onClick={onWeight}>
              <Icon name="plus" size={14} /> Записать вес
            </button>
          )}
          {onDelete && (
            <button className="flex items-center gap-1.5" onClick={onDelete}>
              <Icon name="trash" size={14} /> Удалить
            </button>
          )}
        </div>
      )}
    </Card>
  )
}
