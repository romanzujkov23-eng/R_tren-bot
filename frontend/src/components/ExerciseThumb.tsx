import { useEffect, useState } from 'react'
import { api } from '../services/api'
import Icon from './Icon'

let cache: Promise<Map<string, string>> | null = null
const load = () =>
  (cache ??= api.catalog()
    .then((all) => new Map(all.flatMap((c) => (c.images?.[0] ? [[c.name.toLowerCase(), c.images[0]] as [string, string]] : []))))
    .catch(() => {
      cache = null
      return new Map<string, string>()
    }))

export default function ExerciseThumb({ name }: { name: string }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => {
    void load().then((m) => setSrc(m.get(name.toLowerCase())))
  }, [name])
  return src ? (
    <img src={src} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl bg-white object-cover" />
  ) : (
    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-card2 text-hint"><Icon name="dumbbell" size={22} /></span>
  )
}
