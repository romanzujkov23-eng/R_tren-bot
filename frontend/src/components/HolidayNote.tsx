import { useEffect, useState } from 'react'
import Icon from './Icon'
import { inSeason, useHoliday } from '../utils/holiday'

const two = (n: number) => String(n).padStart(2, '0')

/** Карточка на главной: сколько осталось до Нового года по часам телефона. */
export default function HolidayNote() {
  const on = useHoliday()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!on) return
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [on])

  const month = now.getMonth()
  const newYear = month === 0
  // карточка пропадает вместе со всем оформлением после 17 января, даже если приложение открыто
  if (!on || !inSeason(now)) return null

  // округление вверх до секунды: в полночь отсчёт доходит ровно до нуля
  const left = Math.max(0, Math.ceil((new Date(now.getFullYear() + 1, 0, 1).getTime() - now.getTime()) / 1000))
  const days = Math.floor(left / 86_400)
  const clock = `${two(Math.floor(left / 3600) % 24)}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`
  const word = days % 10 === 1 && days % 100 !== 11 ? 'день' : days % 10 >= 2 && days % 10 <= 4 && (days % 100 < 12 || days % 100 > 14) ? 'дня' : 'дней'
  return (
    <div className="relative flex items-center gap-3.5 overflow-hidden rounded-3xl bg-gradient-to-br from-[#16264a] to-[#27497d] px-4 py-3.5 text-white">
      {newYear ? (
        <div className="text-xl font-extrabold">С Новым годом!</div>
      ) : (
        <>
          {days > 0 && <div className="text-[44px] font-extrabold leading-none tabular-nums">{days}</div>}
          <div className="leading-tight">
            <div>
              {days > 0 && `${word} `}
              <span className="text-sm tabular-nums opacity-60">{clock}</span>
            </div>
            <div className="opacity-75">до Нового года</div>
          </div>
        </>
      )}
      <Icon name="snow" size={26} className="absolute right-20 top-2.5 opacity-50" />
      <Icon name="snow" size={16} className="absolute right-28 bottom-2.5 opacity-40" />
      <Icon name="tree" size={38} className="ml-auto shrink-0 text-[#ffd86b]" />
    </div>
  )
}
