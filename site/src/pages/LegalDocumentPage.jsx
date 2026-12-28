import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchLegalDocument } from '../api/legalDocuments.js'
import { legalBodyToHtml } from '../lib/legalBody.js'
import { applyDocumentSeo } from '../seo/documentSeo.js'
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
} from '../constants/siteContacts.js'

export default function LegalDocumentPage({ slug, defaultTitle, pathForCanonical }) {
  const [title, setTitle] = useState(defaultTitle || 'Документ')
  const [bodyHtml, setBodyHtml] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!slug) {
      setError('Не указан документ')
      setLoading(false)
      return
    }
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError('')
      try {
        const data = await fetchLegalDocument(slug)
        if (cancelled) return
        if (data?.title) setTitle(data.title)
        setBodyHtml(legalBodyToHtml(typeof data?.body === 'string' ? data.body : ''))
      } catch (e) {
        if (!cancelled) {
          const raw = e?.message || ''
          setError(
            /failed to fetch|networkerror|load failed/i.test(raw)
              ? 'Не удалось загрузить документ'
              : raw || 'Не удалось загрузить документ',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [slug])

  useEffect(() => {
    const origin = getPublicSiteOrigin()
    const path = pathForCanonical || '/'
    return applyDocumentSeo({
      title: `${title} — ONTHEWATER`,
      description: `${title} сервиса ONTHEWATER.`,
      canonicalUrl: `${origin}${path}`,
    })
  }, [title, pathForCanonical])

  return (
    <main className="legal-page">
      <div className="legal-page__wrap">
        <nav className="legal-page__nav" aria-label="Юридические документы">
          <Link
            to="/terms"
            className={`legal-page__navLink${pathForCanonical === '/terms' ? ' is-active' : ''}`}
          >
            Условия использования
          </Link>
          <Link
            to="/privacy"
            className={`legal-page__navLink${pathForCanonical === '/privacy' ? ' is-active' : ''}`}
          >
            Политика конфиденциальности
          </Link>
          <Link to="/faq" className="legal-page__navLink">
            Вопросы и ответы
          </Link>
        </nav>

        <article className="legal-page__inner">
          <h1 className="legal-page__title">{title}</h1>
          <p className="legal-page__lead">
            {PLATFORM_PAYMENT_NOTE} Оператор: {SITE_OPERATOR}, ИНН {SITE_INN}, ОГРНИП {SITE_OGRNIP}.
            Телефон: <a href={SITE_PHONE_TEL}>{SITE_PHONE}</a>, почта:{' '}
            <a href={SITE_MAILTO}>{SITE_EMAIL}</a>.
          </p>

          {loading && <p className="legal-page__status">Загружаем…</p>}

          {!loading && error && (
            <p className="legal-page__error">
              {error}. <Link to="/">Вернуться на главную</Link>
            </p>
          )}

          {!loading && !error && (
            <div className="legal-page__body" dangerouslySetInnerHTML={{ __html: bodyHtml }} />
          )}
        </article>
      </div>
    </main>
  )
}
