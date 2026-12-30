import { useEffect, useState } from 'react'
import { addToHomeScreen, checkHomeScreen } from '../utils/telegram'
import Icon from './Icon'

export default function HomeScreenButton() {
  const [show, setShow] = useState(false)
  useEffect(() => checkHomeScreen(setShow), [])
  if (!show) return null
  return (
    <button className="flex w-full items-center gap-3 rounded-3xl bg-card px-4 py-4 text-left font-semibold" onClick={addToHomeScreen}>
      <Icon name="plus" size={22} className="shrink-0 text-brand" />
      Значок на экран телефона
    </button>
  )
}
