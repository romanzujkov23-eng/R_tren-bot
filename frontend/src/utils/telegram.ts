interface TgWebApp {
  initData: string
  colorScheme: 'light' | 'dark'
  themeParams: Record<string, string>
  ready: () => void
  expand: () => void
  setHeaderColor?: (c: string) => void
  setBackgroundColor?: (c: string) => void
  setBottomBarColor?: (c: string) => void
  disableVerticalSwipes?: () => void
  enableVerticalSwipes?: () => void
  HapticFeedback?: {
    impactOccurred: (s: 'light' | 'medium' | 'heavy') => void
    notificationOccurred: (t: 'error' | 'success' | 'warning') => void
    selectionChanged: () => void
  }
  BackButton?: { show: () => void; hide: () => void; onClick: (cb: () => void) => void; offClick: (cb: () => void) => void }
  isVersionAtLeast?: (v: string) => boolean
  addToHomeScreen?: () => void
  checkHomeScreenStatus?: (cb: (status: string) => void) => void
  showConfirm?: (msg: string, cb: (ok: boolean) => void) => void
  onEvent?: (e: string, cb: () => void) => void
  offEvent?: (e: string, cb: () => void) => void
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp }
  }
}

const tg = (): TgWebApp | undefined => window.Telegram?.WebApp

export const getInitData = (): string => tg()?.initData ?? ''
export async function waitForInitData(timeoutMs = 800): Promise<string> {
  let v = getInitData()
  if (v || !tg()) return v
  const end = Date.now() + timeoutMs
  while (!v && Date.now() < end) {
    await new Promise((r) => window.setTimeout(r, 100))
    v = getInitData()
  }
  return v
}

export const isInTelegram = (): boolean => !!getInitData()

export function initTelegram() {
  const w = tg()
  if (!w) return
  w.ready()
  w.expand()
}

export const haptic = {
  tap: () => tg()?.HapticFeedback?.impactOccurred('light'),
  success: () => tg()?.HapticFeedback?.notificationOccurred('success'),
  error: () => tg()?.HapticFeedback?.notificationOccurred('error'),
  select: () => tg()?.HapticFeedback?.selectionChanged(),
}

export function confirmAction(message: string): Promise<boolean> {
  const w = tg()
  if (w?.showConfirm && isInTelegram()) {
    return new Promise((resolve) => w.showConfirm!(message, resolve))
  }
  return Promise.resolve(window.confirm(message))
}

export function onAppResume(cb: () => void): () => void {
  const onVisible = () => {
    if (document.visibilityState === 'visible') cb()
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', cb)
  const w = tg()
  w?.onEvent?.('activated', cb)
  return () => {
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('online', cb)
    w?.offEvent?.('activated', cb)
  }
}

/** Открывает выбор чата Telegram с готовым текстом и ссылкой на бота. */
export function shareToChat(url: string, text: string) {
  const link = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`
  const app = window.Telegram?.WebApp as { openTelegramLink?: (u: string) => void } | undefined
  if (isInTelegram() && app?.openTelegramLink) app.openTelegramLink(link)
  else window.open(link, '_blank', 'noopener')
}

/** Системная кнопка «Назад» в шапке Telegram. Возвращает функцию, которая убирает обработчик. */
export function bindBackButton(visible: boolean, onBack: () => void): () => void {
  const button = tg()?.BackButton
  if (!button) return () => undefined
  if (!visible) {
    button.hide()
    return () => undefined
  }
  button.onClick(onBack)
  button.show()
  return () => button.offClick(onBack)
}

/** Ярлык на экран телефона есть в Telegram начиная с Bot API 8.0 и не на всех устройствах. */
export function checkHomeScreen(cb: (canAdd: boolean) => void) {
  const w = tg()
  if (!w?.isVersionAtLeast?.('8.0') || !w.checkHomeScreenStatus) return cb(false)
  // «unknown» значит, что устройство не сообщает, добавлен ли ярлык: кнопку всё равно показываем
  w.checkHomeScreenStatus((status) => cb(status === 'missed' || status === 'unknown'))
}

export const addToHomeScreen = () => tg()?.addToHomeScreen?.()
