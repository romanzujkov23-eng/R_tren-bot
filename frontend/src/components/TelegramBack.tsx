import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { bindBackButton } from '../utils/telegram'

const TABS = ['/', '/plan', '/calendar', '/stats', '/settings']

/** На вкладках кнопки нет, на вложенных экранах она возвращает назад. */
export default function TelegramBack() {
  const { pathname } = useLocation()
  const nav = useNavigate()
  useEffect(
    () =>
      bindBackButton(!TABS.includes(pathname), () => {
        // по прямой ссылке возвращаться некуда: уходим на главную
        if (window.history.state?.idx > 0) nav(-1)
        else nav('/')
      }),
    [pathname, nav],
  )
  return null
}
