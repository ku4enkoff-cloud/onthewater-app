import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getCookieConsent, setCookieConsent, loadYandexMetrika } from '../lib/yandexMetrika.js'
import '../styles/cookie-banner.css'

export default function CookieBanner() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const consent = getCookieConsent()
    if (consent === 'all') {
      loadYandexMetrika()
      return
    }
    if (!consent) setVisible(true)
  }, [])

  const accept = () => {
    setCookieConsent('all')
    loadYandexMetrika()
    setVisible(false)
  }

  const decline = () => {
    setCookieConsent('necessary')
    setVisible(false)
  }

  if (!visible) return null

  return (
    <div className="otw-cookie" role="dialog" aria-label="Согласие на cookie и аналитику">
      <p className="otw-cookie__text">
        Мы используем необходимые cookie, чтобы сайт работал. Аналитика Яндекс.Метрики
        (включая вебвизор) включается только с вашего согласия.{' '}
        <Link to="/privacy">Политика конфиденциальности</Link>
      </p>
      <div className="otw-cookie__actions">
        <button type="button" className="otw-cookie__btn otw-cookie__btn--ok" onClick={accept}>
          Принять
        </button>
        <button type="button" className="otw-cookie__btn otw-cookie__btn--no" onClick={decline}>
          Только необходимые
        </button>
      </div>
    </div>
  )
}
