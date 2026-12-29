import React, { Suspense, useCallback, useMemo, useState, useEffect } from 'react';
import api from '../api';
import { sanitizeLegalHtml, toEditorHtml } from '../lib/legalHtml';
import tableStyles from './Table.module.css';
import styles from './Documents.module.css';

const LegalEditor = React.lazy(() => import('../components/LegalEditor'));

function formatUpdated(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return '';
  }
}

export default function Documents() {
  const [docs, setDocs] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [activeSlug, setActiveSlug] = useState('');
  const [mode, setMode] = useState('edit');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState({ type: '', text: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/legal-documents');
      const list = Array.isArray(data) ? data : [];
      setDocs(list);
      setDrafts(Object.fromEntries(list.map((d) => [d.slug, toEditorHtml(d.body ?? '')])));
      setActiveSlug((prev) => (prev && list.some((d) => d.slug === prev) ? prev : list[0]?.slug || ''));
    } catch (err) {
      setDocs([]);
      setDrafts({});
      setFlash({ type: 'err', text: err.response?.data?.error || 'Не удалось загрузить документы' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const active = useMemo(() => docs.find((d) => d.slug === activeSlug) || null, [docs, activeSlug]);
  const draft = active ? drafts[active.slug] ?? '' : '';
  const dirty = Boolean(active && draft !== toEditorHtml(active.body ?? ''));

  const handleSave = async () => {
    if (!active) return;
    setSaving(true);
    setFlash({ type: '', text: '' });
    try {
      const body = sanitizeLegalHtml(draft);
      const { data } = await api.put(`/admin/legal-documents/${active.slug}`, { body });
      setDocs((prev) => prev.map((d) => (d.slug === data.slug ? { ...d, ...data } : d)));
      setDrafts((prev) => ({ ...prev, [data.slug]: toEditorHtml(data.body ?? '') }));
      setFlash({ type: 'ok', text: 'Сохранено — текст на сайте обновится сразу' });
    } catch (err) {
      setFlash({ type: 'err', text: err.response?.data?.error || 'Ошибка сохранения' });
    } finally {
      setSaving(false);
    }
  };

  if (loading && docs.length === 0) {
    return <div className={tableStyles.loading}>Загрузка…</div>;
  }

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <div>
          <h1 className={tableStyles.title}>Документы</h1>
          <p className={tableStyles.desc}>
            Тексты политики, условий и обработки ПДн. Редактируете здесь — на сайте и в приложении
            показывается тот же HTML.
          </p>
        </div>
        {flash.text ? (
          <p className={flash.type === 'ok' ? styles.flashOk : styles.flashErr}>{flash.text}</p>
        ) : null}
      </header>

      {docs.length > 0 ? (
        <div className={styles.tabs} role="tablist" aria-label="Документы">
          {docs.map((doc) => {
            const isOn = doc.slug === activeSlug;
            const isDirty = (drafts[doc.slug] ?? '') !== toEditorHtml(doc.body ?? '');
            return (
              <button
                key={doc.slug}
                type="button"
                role="tab"
                aria-selected={isOn}
                className={`${styles.tab}${isOn ? ` ${styles.tabOn}` : ''}`}
                onClick={() => {
                  setActiveSlug(doc.slug);
                  setMode('edit');
                }}
              >
                {doc.title}
                {isDirty ? <span className={styles.dot} title="Есть несохранённые правки" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {active ? (
        <section className={styles.workspace}>
          <div className={styles.workspaceHead}>
            <div>
              <h2 className={styles.workspaceTitle}>{active.title}</h2>
              <p className={styles.meta}>
                {dirty ? 'Несохранено · ' : null}
                {active.updated_at ? `Последнее изменение ${formatUpdated(active.updated_at)}` : 'Ещё не сохраняли'}
              </p>
            </div>
            <div className={styles.workspaceActions}>
              <div className={styles.modeSeg} role="group" aria-label="Режим">
                <button
                  type="button"
                  className={`${styles.modeBtn}${mode === 'edit' ? ` ${styles.modeBtnOn}` : ''}`}
                  onClick={() => setMode('edit')}
                >
                  Редактор
                </button>
                <button
                  type="button"
                  className={`${styles.modeBtn}${mode === 'preview' ? ` ${styles.modeBtnOn}` : ''}`}
                  onClick={() => setMode('preview')}
                >
                  Как на сайте
                </button>
              </div>
              <button type="button" className={tableStyles.btn} disabled={saving || !dirty} onClick={handleSave}>
                {saving ? 'Сохранение…' : 'Сохранить'}
              </button>
            </div>
          </div>

          {mode === 'edit' ? (
            <Suspense fallback={<p className={styles.meta}>Загрузка редактора…</p>}>
              <LegalEditor
                key={active.slug}
                value={draft}
                disabled={saving}
                onChange={(html) => setDrafts((prev) => ({ ...prev, [active.slug]: html }))}
              />
            </Suspense>
          ) : (
            <div className={styles.preview} aria-label="Предпросмотр">
              <p className={styles.previewKicker}>Так текст выглядит на странице сайта</p>
              <h3 className={styles.previewTitle}>{active.title}</h3>
              <div className={styles.previewBody} dangerouslySetInnerHTML={{ __html: draft }} />
            </div>
          )}
        </section>
      ) : null}

      {!loading && docs.length === 0 ? (
        <p className={tableStyles.desc}>Нет данных. На сервере: npm run db:migrate</p>
      ) : null}
    </div>
  );
}
