/** ID счётчика Яндекс.Метрики. Инициализация — только после согласия на cookie. */
export const YANDEX_METRIKA_ID = 101036660
export const COOKIE_CONSENT_KEY = 'otw_cookie_consent'

export function getCookieConsent() {
  try {
    return window.localStorage.getItem(COOKIE_CONSENT_KEY)
  } catch {
    return null
  }
}

export function setCookieConsent(value) {
  try {
    window.localStorage.setItem(COOKIE_CONSENT_KEY, value)
  } catch {
    /* ignore quota / private mode */
  }
}

export function loadYandexMetrika() {
  if (typeof window === 'undefined') return
  if (window.__otwMetrikaLoaded) return
  window.__otwMetrikaLoaded = true

  const m = window
  const i = 'ym'
  m[i] =
    m[i] ||
    function () {
      ;(m[i].a = m[i].a || []).push(arguments)
    }
  m[i].l = 1 * new Date()

  const src = `https://mc.yandex.ru/metrika/tag.js?id=${YANDEX_METRIKA_ID}`
  if (![...document.scripts].some((s) => s.src === src)) {
    const k = document.createElement('script')
    k.async = 1
    k.src = src
    const a = document.getElementsByTagName('script')[0]
    a?.parentNode?.insertBefore(k, a)
  }

  try {
    window.ym(YANDEX_METRIKA_ID, 'init', {
      ssr: true,
      webvisor: true,
      trackHash: true,
      clickmap: true,
      referrer: document.referrer,
      url: location.href,
      accurateTrackBounce: true,
      trackLinks: true,
    })
  } catch {
    /* ignore */
  }
}

/**
 * SPA: при смене маршрута React Router отправляем виртуальный просмотр,
 * иначе Метрика видит только первую загрузку.
 */
export function metrikaHit(url, title) {
  if (typeof window === 'undefined' || typeof window.ym !== 'function') return
  if (getCookieConsent() !== 'all') return
  try {
    window.ym(YANDEX_METRIKA_ID, 'hit', url, { title: title || document.title })
  } catch {
    /* ignore */
  }
}
