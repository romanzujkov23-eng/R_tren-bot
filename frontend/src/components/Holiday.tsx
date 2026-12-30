import { useEffect, useState, type CSSProperties } from 'react'
import { useHoliday } from '../utils/holiday'
import './holiday.css'

const FLAKES = Array.from({ length: 24 }, (_, i) => ({
  left: `${(i * 41 + 7) % 100}%`,
  size: 3 + (i % 4),
  duration: 9 + (i % 7) * 1.6,
  delay: -((i * 1.7) % 14),
  drift: (i % 2 ? 1 : -1) * (12 + (i % 5) * 7),
}))
const COLORS = ['#ff4d5e', '#ffc93c', '#35c46a', '#4aa8ff']
const SPOTS = ['left', 'right', 'corner-left', 'corner-right'] as const

function Snow() {
  return (
    <>
      {FLAKES.map((f, i) => (
        <i
          key={i}
          className="ny-flake"
          style={{ left: f.left, width: f.size, height: f.size, animationDuration: `${f.duration}s`, animationDelay: `${f.delay}s`, '--drift': `${f.drift}px` } as CSSProperties}
        />
      ))}
    </>
  )
}

function Garland() {
  return (
    <div className="ny-garland">
      {Array.from({ length: 14 }, (_, i) => (
        <span key={i}>
          <b style={{ background: COLORS[i % 4], color: COLORS[i % 4], animationDelay: `${(i % 4) * 0.5}s` }} />
        </span>
      ))}
    </div>
  )
}

/** Пасхалка: котик иногда быстро выглядывает из-за края экрана. */
function Cat() {
  const [spot, setSpot] = useState<(typeof SPOTS)[number] | null>(null)
  useEffect(() => {
    let timer: number
    const plan = (ms: number) => {
      timer = window.setTimeout(() => {
        if (!document.hidden) setSpot(SPOTS[Math.floor(Math.random() * SPOTS.length)])
        plan(30000 + Math.random() * 45000)
      }, ms)
    }
    plan(8000)
    return () => window.clearTimeout(timer)
  }, [])
  if (!spot) return null
  return (
    <div className={`ny-cat ny-cat-${spot}`}>
      <img src="/ny-cat-3.webp" alt="" onAnimationEnd={() => setSpot(null)} />
    </div>
  )
}

export default function Holiday() {
  const on = useHoliday()
  if (!on) return null
  return (
    <div className="ny" aria-hidden>
      <Snow />
      <Garland />
      <Cat />
    </div>
  )
}
