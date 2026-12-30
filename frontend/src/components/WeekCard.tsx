import clsx from 'clsx'
import type { Streak, WeekSummary } from '../services/api'
import { plural } from '../utils/plural'
import { Card, fmtNum } from './ui'
import Icon from './Icon'

const DAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']

/** Один блок о текущей неделе: цель, дни, серия и объём. */
export default function WeekCard({ streak, week }: { streak: Streak; week?: WeekSummary }) {
  const left = Math.max(0, streak.weekly_goal - streak.this_week)
  return (
    <Card className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <div className="font-semibold">
          Неделя: {streak.this_week} из {streak.weekly_goal}
        </div>
        {streak.current > 0 && (
          <div className="flex items-center gap-1 text-sm text-brand">
            <Icon name="flame" size={15} /> Серия {streak.current} {plural(streak.current, 'неделя', 'недели', 'недель')}
          </div>
        )}
      </div>
      {week && (
        <div className="grid grid-cols-7 gap-1 text-center">
          {DAYS.map((name, i) => {
            const done = week.days.includes(i)
            return (
              <div key={name}>
                <div
                  className={clsx(
                    'mx-auto flex h-9 w-9 items-center justify-center rounded-full',
                    done ? 'bg-accent text-accent-fg' : 'bg-card2',
                    i === week.today && 'ring-2 ring-accent',
                  )}
                >
                  {done && <Icon name="check" size={18} strokeWidth={2.8} />}
                </div>
                <div className={clsx('mt-1 text-[11px]', i === week.today ? 'font-bold text-fg' : 'text-hint')}>{name}</div>
              </div>
            )
          })}
        </div>
      )}
      <div className="text-sm text-hint">
        {left ? `Осталось: ${left} ${plural(left, 'тренировка', 'тренировки', 'тренировок')}` : 'Цель недели выполнена'}
        {week && week.sets > 0 && (
          <>
            {' · '}
            <span className="whitespace-nowrap">{week.sets} подх.</span>
            {' · '}
            <span className="whitespace-nowrap">{fmtNum(week.volume)} кг</span>
          </>
        )}
      </div>
    </Card>
  )
}
