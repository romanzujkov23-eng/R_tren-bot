import { useState, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { api, type YearRecap as Data } from '../services/api'
import Icon from './Icon'
import { fmtNum, useLoad } from './ui'
import './recap.css'
import { plural } from '../utils/plural'

const WEEKDAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']

export const useRecap = () => useLoad(() => api.yearRecap(), [], 'recap')

type Slide = { title: string; bg: string; body: ReactNode }
type IconName = Parameters<typeof Icon>[0]['name']

const GOLD = '#ffd86b'
const delay = (i: number) => ({ animationDelay: `${0.08 + i * 0.12}s` })

/** Цветной значок в кружке. */
function Badge({ icon, color }: { icon: IconName; color: string }) {
  return (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-[#16264a]" style={{ background: color }}>
      <Icon name={icon} size={30} />
    </span>
  )
}

function Row({ i, icon, color, value, label }: { i: number; icon: IconName; color: string; value: ReactNode; label: string }) {
  return (
    <div className="rc-row rc-up flex shrink-0 items-center gap-4 rounded-3xl border border-white/15 bg-white/10 px-5 py-4" style={delay(i)}>
      <Badge icon={icon} color={color} />
      <div className="min-w-0">
        <div className="break-words text-[28px] font-extrabold leading-tight tabular-nums">{value}</div>
        <div className="text-base leading-snug text-white/80">{label}</div>
      </div>
    </div>
  )
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const PALETTE = ['#ffd86b', '#7be3a4', '#8fd0ff', '#ff9db0', '#c9a7ff', '#ffab6b']
const GROUPS: Record<string, string> = { chest: 'Грудь', back: 'Спина', legs: 'Ноги', shoulders: 'Плечи', arms: 'Руки', core: 'Пресс', cardio: 'Кардио', other: 'Другое' }
const dayText = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })

/** Дополнительные экраны: показываются только те, для которых есть данные. */
function extraSlides(r: Data): Slide[] {
  const out: Slide[] = []
  const months = r.months ?? []
  const most = Math.max(0, ...months)
  if (most > 0) {
    out.push({
      title: 'Месяц за месяцем',
      bg: 'from-[#a8431f] via-[#8a2a55] to-[#3a1f6b]',
      body: (
        <>
          <div className="rc-up text-center" style={delay(0)}>
            <div className="text-base text-white/80">Самый активный месяц</div>
            <div className="text-5xl font-extrabold uppercase" style={{ color: GOLD }}>{MONTHS[months.indexOf(most)]}</div>
          </div>
          <div className="rc-up flex h-64 shrink-0 items-end gap-1.5 rounded-3xl bg-white/10 px-3 pb-3 pt-4" style={delay(1)}>
            {months.map((n, i) => (
              <div key={MONTHS[i]} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                <span className="text-xs font-bold">{n || ''}</span>
                <div className="w-full rounded-full" style={{ height: `${Math.max(3, (n / most) * 78)}%`, background: PALETTE[i % PALETTE.length] }} />
                <span className="text-[10px] text-white/70">{MONTHS[i]}</span>
              </div>
            ))}
          </div>
        </>
      ),
    })
  }
  if (r.lifts?.length) {
    out.push({
      title: 'Самые тяжёлые веса',
      bg: 'from-[#7a5a0c] via-[#7a3320] to-[#3b1648]',
      body: (
        <>
          {r.lifts.map((l, i) => (
            <div key={l.name} className="rc-row rc-up flex shrink-0 items-center gap-3 rounded-3xl border border-white/15 bg-white/10 px-4 py-3" style={delay(i)}>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl font-extrabold text-[#2a1a10]" style={{ background: PALETTE[i] }}>{i + 1}</span>
              <span className="min-w-0 flex-1 break-words text-sm leading-snug">{l.name}</span>
              <span className="shrink-0 text-right">
                <span className="block whitespace-nowrap text-2xl font-extrabold" style={{ color: PALETTE[i] }}>{fmtNum(l.weight)} кг</span>
                <span className="text-xs text-white/70">× {l.reps}</span>
              </span>
            </div>
          ))}
        </>
      ),
    })
  }
  const total = (r.groups ?? []).reduce((n, g) => n + g.sets, 0)
  if (total > 0) {
    out.push({
      title: 'Что качали',
      bg: 'from-[#0b6b6a] via-[#155a86] to-[#2c2470]',
      body: (
        <>
          {r.groups!.map((g, i) => (
            <div key={g.group} className="rc-up shrink-0" style={delay(i)}>
              <div className="mb-1 flex items-baseline justify-between">
                <span className="text-lg font-bold">{GROUPS[g.group] ?? g.group}</span>
                <span className="text-2xl font-extrabold" style={{ color: PALETTE[i] }}>{Math.round((g.sets / total) * 100)}%</span>
              </div>
              <div className="h-4 overflow-hidden rounded-full bg-white/15">
                <div className="h-full rounded-full" style={{ width: `${(g.sets / r.groups![0].sets) * 100}%`, background: PALETTE[i] }} />
              </div>
            </div>
          ))}
        </>
      ),
    })
  }
  const moments = [
    r.big_day && { icon: 'dumbbell' as const, value: `${fmtNum(r.big_day.value)} кг`, label: `самая мощная тренировка, ${dayText(r.big_day.date)}` },
    r.long_day && { icon: 'clock' as const, value: `${r.long_day.value} мин`, label: `самая долгая, ${dayText(r.long_day.date)}` },
    r.top[0] && { icon: 'repeat' as const, value: r.top[0].name, label: `любимое упражнение: ${r.top[0].sets} ${plural(r.top[0].sets, 'подход', 'подхода', 'подходов')}` },
  ].filter((m): m is { icon: 'dumbbell' | 'clock' | 'repeat'; value: string; label: string } => !!m)
  if (moments.length) {
    out.push({
      title: 'Моменты года',
      bg: 'from-[#5b2a9d] via-[#8a2a6e] to-[#1f2a66]',
      body: <>{moments.map((m, i) => <Row key={m.label} i={i} icon={m.icon} color={PALETTE[(i + 2) % PALETTE.length]} value={m.value} label={m.label} />)}</>,
    })
  }
  return out
}

function slides(r: Data): Slide[] {
  const first = new Date(`${r.first_day}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
  const tonnes = r.volume >= 1000
  const cars = Math.round(r.volume / 1500) // легковая машина весит примерно полторы тонны
  const hours = Math.round(r.hours)
  const colors = [GOLD, '#7be3a4', '#8fd0ff', '#ff9db0']
  const awards: { icon: IconName; value: string; label: string }[] = [
    { icon: 'calendar' as const, value: `${r.days} ${plural(r.days, 'день', 'дня', 'дней')}`, label: 'с тренировками' },
    ...(r.best_streak > 0 ? [{ icon: 'flame' as const, value: `${r.best_streak} ${plural(r.best_streak, 'неделя', 'недели', 'недель')}`, label: 'самая длинная серия' }] : []),
    ...(r.records > 0 ? [{ icon: 'medal' as const, value: `${r.records} ${plural(r.records, 'рекорд', 'рекорда', 'рекордов')}`, label: 'побито за год' }] : []),
    ...(r.weekday !== null ? [{ icon: 'check' as const, value: WEEKDAYS[r.weekday], label: 'любимый день' }] : []),
    ...(r.goals > 0 ? [{ icon: 'target' as const, value: `${r.goals} ${plural(r.goals, 'цель', 'цели', 'целей')}`, label: plural(r.goals, 'выполнена', 'выполнены', 'выполнено') }] : []),
  ]
  return [
    {
      title: 'С чего начинали',
      bg: 'from-[#0f4c6b] via-[#1b3a6b] to-[#2a2466]',
      body: (
        <>
          <div className="rc-up py-2 text-center" style={delay(0)}>
            <div className="text-base text-white/80">Первая тренировка года</div>
            <div className="text-5xl font-extrabold" style={{ color: GOLD }}>{first}</div>
          </div>
          {r.growth.map((g, i) => (
            <div key={g.name} className="rc-row rc-up flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-2.5" style={delay(i + 1)}>
              <span className="min-w-0 break-words text-sm leading-snug text-white/85">{g.name}</span>
              <span className="shrink-0 whitespace-nowrap text-2xl font-extrabold tabular-nums">
                {g.to > g.from && <span className="text-base font-semibold text-white/60">{fmtNum(g.from)} → </span>}
                <span style={{ color: GOLD }}>{fmtNum(g.to)}</span> <span className="text-sm">{g.unit}</span>
              </span>
            </div>
          ))}
          {!r.growth.length && r.top.map((e, i) => (
            <Row key={e.name} i={i + 1} icon="dumbbell" color={colors[i]} value={e.name} label={`${e.sets} ${plural(e.sets, 'подход', 'подхода', 'подходов')}: с этого всё началось`} />
          ))}
        </>
      ),
    },
    {
      title: 'Ваш год в цифрах',
      bg: 'from-[#4b2a7b] via-[#33307a] to-[#173a63]',
      body: (
        <>
          <div className="rc-up flex flex-[2] flex-col items-center justify-center py-2" style={delay(0)}>
            <div className="rc-big text-[108px] font-extrabold leading-none tabular-nums" style={{ color: GOLD }}>{r.workouts}</div>
            <div className="text-xl font-semibold">{plural(r.workouts, 'тренировка', 'тренировки', 'тренировок')}</div>
          </div>
          {r.volume > 0 && (
            <Row i={1} icon="dumbbell" color="#8fd0ff" value={`${fmtNum(tonnes ? Math.round(r.volume / 100) / 10 : r.volume)} ${tonnes ? 'т' : 'кг'}`}
              label={cars >= 2 ? `поднято: как ${cars} ${plural(cars, 'легковая машина', 'легковые машины', 'легковых машин')}` : 'поднято за год'} />
          )}
          <Row i={2} icon="repeat" color="#7be3a4" value={fmtNum(r.sets)} label={plural(r.sets, 'подход', 'подхода', 'подходов')} />
          {hours > 0 && <Row i={3} icon="clock" color="#ff9db0" value={`${hours} ч`} label="в зале" />}
        </>
      ),
    },
    {
      title: 'Достижения',
      bg: 'from-[#8a2846] via-[#5a2560] to-[#232a62]',
      body: <>{awards.map((a, i) => <Row key={a.label} i={i} icon={a.icon} color={colors[i % colors.length]} value={a.value} label={a.label} />)}</>,
    },
    ...extraSlides(r),
    {
      title: 'Отличный год!',
      bg: 'from-[#0e5a47] via-[#154a5c] to-[#1d2b5e]',
      body: (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
          <div className="rc-up relative" style={delay(0)}>
            <div className="absolute -inset-8 rounded-full bg-[radial-gradient(closest-side,rgba(255,216,107,0.45),transparent)]" />
            <img src="/ny-cat-3.webp" alt="Кот в новогоднем колпаке" className="relative h-[42vh] max-h-80 w-auto" />
          </div>
          <div className="rc-up" style={delay(1)}>
            <p className="text-2xl font-extrabold">{new Date().getMonth() === 11 ? 'С наступающим!' : 'С новыми целями!'}</p>
            <p className="text-white/80">{new Date().getMonth() === 11 ? `В ${r.year + 1} увидимся в зале` : `Продолжаем в ${r.year + 1} году`}</p>
          </div>
          <div className="rc-up flex flex-wrap justify-center gap-2 text-sm font-bold text-[#16264a]" style={delay(2)}>
            <span className="rounded-full bg-[#ffd86b] px-4 py-1.5">{r.workouts} {plural(r.workouts, 'тренировка', 'тренировки', 'тренировок')}</span>
            <span className="rounded-full bg-[#7be3a4] px-4 py-1.5">{r.days} {plural(r.days, 'день', 'дня', 'дней')} в деле</span>
          </div>
        </div>
      ),
    },
  ]
}

/** Снег и огоньки поверх фона. */
function Decor() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -right-20 top-10 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.16),transparent_70%)]" />
      <div className="absolute -left-24 bottom-20 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(255,216,107,0.18),transparent_70%)]" />
      {Array.from({ length: 16 }, (_, i) => (
        <i key={i} className="rc-flake" style={{ left: `${(i * 37 + 5) % 100}%`, width: 3 + (i % 3), height: 3 + (i % 3), animationDuration: `${8 + (i % 6) * 1.5}s`, animationDelay: `${-((i * 1.9) % 12)}s` }} />
      ))}
    </div>
  )
}

/** Итоги на весь экран, листаются нажатием: справа - дальше, слева - назад. */
export default function YearRecap({ onClose }: { onClose: () => void }) {
  const q = useRecap()
  const [step, setStep] = useState(0)
  const list = q.data && !q.data.empty ? slides(q.data) : []
  const index = Math.min(step, Math.max(0, list.length - 1))
  const last = index === list.length - 1

  const tap = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return
    if (e.clientX < window.innerWidth * 0.3) setStep(Math.max(0, index - 1))
    else if (!last) setStep(index + 1)
  }

  return createPortal(
    <div role="dialog" aria-label="Итоги года" onClick={tap} className={`fixed inset-0 z-[70] bg-gradient-to-b text-white ${list[index]?.bg ?? 'from-[#16264a] to-[#27497d]'}`}>
      <Decor />
      <div
        className="relative mx-auto flex h-full max-w-md flex-col px-5"
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 14px)', paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 18px)' }}
      >
        <div className="flex gap-1.5">
          {list.map((s, i) => <span key={s.title} className={`h-1 flex-1 rounded-full ${i <= index ? 'bg-white' : 'bg-white/25'}`} />)}
        </div>
        <div className="mt-2 flex items-center justify-between">
          <span className="text-sm text-white/70">{q.data ? `Итоги ${q.data.year}` : 'Итоги года'}</span>
          <button aria-label="Закрыть" onClick={onClose} className="-mr-2 flex h-11 w-11 items-center justify-center">
            <Icon name="x" size={24} />
          </button>
        </div>

        {list.length > 0 ? (
          <>
            <h2 className="mb-3 text-3xl font-extrabold">{list[index].title}</h2>
            <div key={index} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto [justify-content:safe_center]">{list[index].body}</div>
            <button onClick={last ? onClose : () => setStep(index + 1)} className="mt-4 w-full rounded-2xl bg-[#ffd86b] py-3.5 font-bold text-[#16264a]">
              {last ? 'Готово' : 'Дальше'}
            </button>
          </>
        ) : (
          <p className="m-auto text-center text-white/80">
            {q.data?.empty ? `За ${q.data.year} год тренировок в приложении нет.` : q.error ? 'Не удалось загрузить итоги. Попробуйте позже.' : 'Считаем ваш год...'}
          </p>
        )}
      </div>
    </div>,
    document.body,
  )
}
