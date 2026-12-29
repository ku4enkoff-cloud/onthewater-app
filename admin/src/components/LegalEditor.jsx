import React, { useCallback } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { toEditorHtml } from '../lib/legalHtml';
import styles from './LegalEditor.module.css';

function ToolBtn({ active, disabled, onClick, title, children }) {
  return (
    <button
      type="button"
      className={`${styles.tool}${active ? ` ${styles.toolActive}` : ''}`}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      aria-pressed={active ? 'true' : 'false'}
    >
      {children}
    </button>
  );
}

export default function LegalEditor({ value, onChange, disabled }) {
  const editor = useEditor({
    immediatelyRender: true,
    shouldRerenderOnTransaction: true,
    editable: !disabled,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        codeBlock: false,
        code: false,
        blockquote: false,
        link: {
          openOnClick: false,
          autolink: true,
          HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
        },
      }),
      Placeholder.configure({
        placeholder: 'Заголовок, абзацы, списки и ссылки — как в документе на сайте.',
      }),
    ],
    content: toEditorHtml(value),
    onUpdate: ({ editor: ed }) => {
      onChange(ed.getHTML());
    },
  });

  const setLink = useCallback(() => {
    if (!editor) return;
    const prev = editor.getAttributes('link').href || '';
    const href = window.prompt('Адрес ссылки (https://…)', prev);
    if (href === null) return;
    if (!href.trim()) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: href.trim() }).run();
  }, [editor]);

  if (!editor) return <div className={styles.shell} />;

  const idle = disabled || !editor;

  return (
    <div className={styles.shell}>
      <div className={styles.toolbar} role="toolbar" aria-label="Форматирование">
        <ToolBtn
          title="Жирный"
          active={editor.isActive('bold')}
          disabled={idle}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <b>Ж</b>
        </ToolBtn>
        <ToolBtn
          title="Курсив"
          active={editor.isActive('italic')}
          disabled={idle}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <i>К</i>
        </ToolBtn>
        <ToolBtn
          title="Подчёркнутый"
          active={editor.isActive('underline')}
          disabled={idle}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        >
          <u>Ч</u>
        </ToolBtn>
        <span className={styles.sep} />
        <ToolBtn
          title="Заголовок раздела"
          active={editor.isActive('heading', { level: 2 })}
          disabled={idle}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          H2
        </ToolBtn>
        <ToolBtn
          title="Подзаголовок"
          active={editor.isActive('heading', { level: 3 })}
          disabled={idle}
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        >
          H3
        </ToolBtn>
        <span className={styles.sep} />
        <ToolBtn
          title="Маркированный список"
          active={editor.isActive('bulletList')}
          disabled={idle}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          • Список
        </ToolBtn>
        <ToolBtn
          title="Нумерованный список"
          active={editor.isActive('orderedList')}
          disabled={idle}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          1. Список
        </ToolBtn>
        <span className={styles.sep} />
        <ToolBtn title="Ссылка" active={editor.isActive('link')} disabled={idle} onClick={setLink}>
          Ссылка
        </ToolBtn>
        <ToolBtn
          title="Отменить"
          disabled={idle || !editor.can().undo()}
          onClick={() => editor.chain().focus().undo().run()}
        >
          ←
        </ToolBtn>
        <ToolBtn
          title="Повторить"
          disabled={idle || !editor.can().redo()}
          onClick={() => editor.chain().focus().redo().run()}
        >
          →
        </ToolBtn>
      </div>
      <EditorContent editor={editor} className={styles.surface} />
    </div>
  );
}
