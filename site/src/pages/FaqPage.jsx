import { Link } from 'react-router-dom'
import { useEffect } from 'react'
import { applyDocumentSeo, buildJsonLd } from '../seo/documentSeo.js'
import { getPublicSiteOrigin } from '../lib/publicSiteUrl.js'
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
} from '../constants/siteContacts.js'

const FAQ = [
  {
    q: 'Как забронировать катер?',
    a: 'Выберите судно, дату и слот, отправьте заявку (нужен вход). Владелец подтвердит её в приложении. Маршрут и место встречи уточняются в чате после запроса.',
  },
  {
    q: 'Нужно ли платить на сайте?',
    a: PLATFORM_PAYMENT_NOTE,
  },
  {
    q: 'Когда владелец подтвердит бронирование?',
    a: 'Обычно в течение нескольких часов. Статус появится в разделе «Мои бронирования», на почту придёт письмо.',
  },
  {
    q: 'Как отменить поездку?',
    a: 'Пока заявка на рассмотрении, её можно отменить в карточке бронирования. После подтверждения напишите владельцу в чат — условия отмены указаны в объявлении.',
  },
  {
    q: 'Где точный адрес причала?',
    a: 'Адрес и детали встречи владелец сообщает после подтверждения бронирования.',
  },
  {
    q: 'Почему в каталоге нет Санкт-Петербурга и других городов?',
    a: 'На витрине только города, где сейчас есть активные суда. Сейчас это Москва, Московская область и Тверская область. Когда появятся объявления в других регионах, направления откроются сами.',
  },
  {
    q: 'Как сдать свой катер?',
    a: 'Размещение объявления — в приложении владельца. На сайте можно оставить заявку гостя и посмотреть каталог.',
  },
  {
    q: 'Кто оператор сервиса?',
    a: `${SITE_OPERATOR}, ИНН ${SITE_INN}, ОГРНИП ${SITE_OGRNIP}. Телефон ${SITE_PHONE}, почта ${SITE_EMAIL}.`,
  },
]

export default function FaqPage() {
  useEffect(() => {
    const origin = getPublicSiteOrigin()
    const canonicalUrl = `${origin}/faq`
    const revertDoc = applyDocumentSeo({
      title: 'Вопросы и ответы — ONTHEWATER',
      description:
        'Как забронировать катер на ONTHEWATER, как проходит расчёт с владельцем, отмена и контакты сервиса.',
      canonicalUrl,
    })
    const revertLd = buildJsonLd('seo-jsonld-faq', {
      '@graph': [
        {
          '@type': 'FAQPage',
          '@id': `${canonicalUrl}#faq`,
          url: canonicalUrl,
          inLanguage: 'ru-RU',
          mainEntity: FAQ.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: {
              '@type': 'Answer',
              text: item.a,
            },
          })),
        },
      ],
    })
    return () => {
      revertLd()
      revertDoc()
    }
  }, [])

  return (
    <main className="legal-page">
      <div className="legal-page__wrap">
        <nav className="legal-page__nav" aria-label="Документы">
          <Link to="/faq" className="legal-page__navLink is-active">
            Вопросы и ответы
          </Link>
          <Link to="/terms" className="legal-page__navLink">
            Условия использования
          </Link>
          <Link to="/privacy" className="legal-page__navLink">
            Политика конфиденциальности
          </Link>
        </nav>
        <article className="legal-page__inner">
          <h1 className="legal-page__title">Вопросы и ответы</h1>
          <p className="legal-page__lead">
            Коротко о заявке, расчёте с владельцем и контактах. {SITE_OPERATOR}, ИНН {SITE_INN}.
            Телефон: <a href={SITE_PHONE_TEL}>{SITE_PHONE}</a>, почта:{' '}
            <a href={SITE_MAILTO}>{SITE_EMAIL}</a>. Telegram:{' '}
            <a href={SITE_TELEGRAM_URL} target="_blank" rel="noopener noreferrer">
              @onthewater_support
            </a>
            .
          </p>
          <div className="faq-list">
            {FAQ.map((item) => (
              <details key={item.q} className="faq-list__item">
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </article>
      </div>
    </main>
  )
}
