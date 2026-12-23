import { useSyncExternalStore } from 'react'

/** Новогодняя тема: включена, пока её не выключат в настройках. */
const listeners = new Set<() => void>()

/** Праздничный сезон по часам телефона: с 1 декабря по 17 января включительно. */
export function inSeason(now = new Date()): boolean {
  return now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 17)
}
let value = read()
mark()

/** По этой метке стили кладут снег на кнопки. */
function mark() {
  document.documentElement.dataset.holiday = value && inSeason() ? 'on' : 'off'
}

function read(): boolean {
  try {
    return localStorage.getItem('holiday') !== 'off'
  } catch {
    return true
  }
}

export function setHoliday(on: boolean) {
  value = on
  mark()
  try {
    localStorage.setItem('holiday', on ? 'on' : 'off')
  } catch {
    /* до перезапуска */
  }
  listeners.forEach((l) => l())
}

export function useHoliday(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => value && inSeason(),
  )
}
