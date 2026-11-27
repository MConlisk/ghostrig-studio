import { useEffect, useRef } from 'react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import type { SourceDoc } from '../types';

(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker: () => new EditorWorker()
};

let themeReady = false;

function ensureTheme() {
  if (themeReady) return;
  monaco.editor.defineTheme('ghostrig', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '5f7d6c', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'ff911c' },
      { token: 'string', foreground: '76ff84' },
      { token: 'number', foreground: '40afff' },
      { token: 'type', foreground: '26e0c6' },
      { token: 'identifier', foreground: 'e2ece7' },
      { token: 'delimiter', foreground: '8fa89b' }
    ],
    colors: {
      'editor.background': '#0b0f0d',
      'editorLineNumber.foreground': '#3c5a4b',
      'editorLineNumber.activeForeground': '#e8bc44',
      'editor.lineHighlightBackground': '#12211a',
      'editor.selectionBackground': '#1f4a33',
      'editorCursor.foreground': '#e8bc44',
      'editorGutter.background': '#0b0f0d'
    }
  });
  themeReady = true;
}

interface Props {
  doc: SourceDoc | null;
}

export function CodePane({ doc }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const decorationsRef = useRef<string[]>([]);

  useEffect(() => {
    if (!hostRef.current) return;
    ensureTheme();

    const editor = monaco.editor.create(hostRef.current, {
      value: '// open a package to inspect its source',
      language: 'csharp',
      theme: 'ghostrig',
      readOnly: true,
      domReadOnly: true,
      automaticLayout: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      fontSize: 12,
      lineHeight: 18,
      fontFamily: "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace",
      renderLineHighlight: 'all',
      lineNumbersMinChars: 3,
      padding: { top: 8, bottom: 8 },
      scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
      overviewRulerLanes: 0
    });

    editorRef.current = editor;

    const observer = new ResizeObserver(() => editor.layout());
    observer.observe(hostRef.current);

    return () => {
      observer.disconnect();
      editor.dispose();
      editorRef.current = null;
    };
  }, []);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;

    if (!doc) {
      editor.setValue('// no source loaded');
      return;
    }

    editor.setValue(doc.lines.join('\n'));

    const relative = Math.max(1, Math.min(doc.lines.length, doc.line - doc.highlightStart + 1));
    decorationsRef.current = editor.deltaDecorations(decorationsRef.current, [
      {
        range: new monaco.Range(relative, 1, relative, 1),
        options: { isWholeLine: true, className: 'gr-active-line' }
      }
    ]);

    editor.revealLineInCenterIfOutsideViewport(relative);
  }, [doc]);

  return (
    <div className="code">
      <div className="code-header">
        <span className="code-file">{doc?.file ?? 'source'}</span>
        <span className="code-line">{doc ? `L${doc.line}` : '--'}</span>
      </div>
      <div className="code-host" ref={hostRef} />
    </div>
  );
}
