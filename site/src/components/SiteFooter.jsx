import { Link } from 'react-router-dom'
import googlePlayIcon from '../assets/stores/google-play-icon.webp'
import { CLIENT_ANDROID_PLAY_URL, CLIENT_IOS_APP_STORE_URL } from '../constants/appStores'
import {
  PLATFORM_PAYMENT_NOTE,
  SITE_EMAIL,
  SITE_INN,
  SITE_MAILTO,
  SITE_OGRNIP,
  SITE_OPERATOR,
  SITE_PHONE,
  SITE_PHONE_TEL,
  SITE_TELEGRAM_URL,
} from '../constants/siteContacts'
import '../styles/site-footer.css'

export default function SiteFooter() {
  return (
    <footer className="pm-footer" id="contact">
      <div className="pm-footer__inner">
        <div className="pm-footer__grid">
          <div>
            <p className="pm-footer__brandName">ONTHEWATER</p>
            <p className="pm-footer__brandTag">
              Аренда катеров по России.
              <br />
              Заявка на сайте, расчёт с владельцем.
            </p>
            <div className="pm-footer__social" aria-label="Соцсети">
              <a href={SITE_TELEGRAM_URL} target="_blank" rel="noopener noreferrer" aria-label="Telegram">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M9.5 15.5 9 19l3-2 6.5 4.5L22 4 2 12.5l5.5 1.7L17 8l-7.5 7.5z" />
                </svg>
              </a>
            </div>
            <div className="pm-footer__stores" aria-label="Мобильные приложения">
              <a
                href={CLIENT_IOS_APP_STORE_URL}
                className="pm-footer__store"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Скачать ONTHEWATER в App Store"
              >
                <svg className="pm-footer__storeIcon" width="20" height="24" viewBox="0 0 24 24" aria-hidden>
                  <path
                    fill="currentColor"
                    d="M16.7 12.6c0-2.1 1.7-3.1 1.8-3.2-1-1.4-2.5-1.6-3.1-1.6-1.3-.1-2.5.8-3.2.8-.7 0-1.7-.7-2.8-.7-1.4 0-2.8.9-3.5 2.2-1.5 2.6-.4 6.5 1.1 8.6.7 1 1.6 2.2 2.8 2.1 1.1 0 1.5-.7 2.9-.7s1.7.7 2.9.7c1.2 0 1.9-1 2.6-2 .8-1.2 1.2-2.3 1.2-2.4-.1 0-2.3-.9-2.3-3.4zM14.7 6.5c.6-.8 1.1-1.8.9-2.9-1 .1-2.1.7-2.8 1.5-.6.7-1.1 1.8-.9 2.8 1.1.1 2.1-.5 2.8-1.4z"
                  />
                </svg>
                <span className="pm-footer__storeText">
                  <span className="pm-footer__storeEyebrow">Загрузите в</span>
                  <span className="pm-footer__storeName">App Store</span>
                </span>
              </a>
              <a
                href={CLIENT_ANDROID_PLAY_URL}
                className="pm-footer__store"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Скачать ONTHEWATER в Google Play"
              >
                <img
                  className="pm-footer__storeIcon pm-footer__storeIcon--play"
                  src={googlePlayIcon}
                  alt=""
                  width="18"
                  height="18"
                  aria-hidden
                />
                <span className="pm-footer__storeText">
                  <span className="pm-footer__storeEyebrow">Доступно в</span>
                  <span className="pm-footer__storeName">Google Play</span>
                </span>
              </a>
            </div>
          </div>

          <div>
            <p className="pm-footer__colTitle">Навигация</p>
            <ul className="pm-footer__links">
              <li>
                <Link to="/boats">Катера</Link>
              </li>
              <li>
                <Link to="/#destinations">Направления</Link>
              </li>
              <li>
                <Link to="/owners">Владельцам</Link>
              </li>
              <li>
                <Link to="/about">О нас</Link>
              </li>
            </ul>
          </div>

          <div>
            <p className="pm-footer__colTitle">Поддержка</p>
            <ul className="pm-footer__links">
              <li>
                <Link to="/faq">Вопросы и ответы</Link>
              </li>
              <li>
                <Link to="/terms">Условия</Link>
              </li>
              <li>
                <Link to="/privacy">Конфиденциальность</Link>
              </li>
              <li>
                <Link to="/sitemap">Карта сайта</Link>
              </li>
              <li>
                <Link to="/login">Войти</Link>
              </li>
              <li>
                <Link to="/register">Регистрация</Link>
              </li>
            </ul>
          </div>

          <div>
            <p className="pm-footer__colTitle">Контакты</p>
            <p className="pm-footer__contact">
              <a href={SITE_PHONE_TEL}>{SITE_PHONE}</a>
            </p>
            <p className="pm-footer__contact">
              <a href={SITE_MAILTO}>{SITE_EMAIL}</a>
            </p>
            <p className="pm-footer__contact">
              <a href={SITE_TELEGRAM_URL} target="_blank" rel="noopener noreferrer">
                Telegram-поддержка
              </a>
            </p>
            <p className="pm-footer__contact">{SITE_OPERATOR}</p>
            <p className="pm-footer__contact">ИНН {SITE_INN}</p>
            <p className="pm-footer__contact">ОГРНИП {SITE_OGRNIP}</p>
            <p className="pm-footer__contact">Россия</p>
            <p className="pm-footer__newsLead">{PLATFORM_PAYMENT_NOTE}</p>
          </div>
        </div>

        <div className="pm-footer__bottom">
          <span>© {new Date().getFullYear()} ONTHEWATER</span>
          <div className="pm-footer__legal">
            <Link to="/privacy">Политика конфиденциальности</Link>
            <Link to="/terms">Пользовательское соглашение</Link>
            <Link to="/faq">FAQ</Link>
          </div>
        </div>
      </div>
    </footer>
  )
}
