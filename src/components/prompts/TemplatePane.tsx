import { useMemo, useState } from 'react';
import { notify } from '../../lib/notify';
import { openTemplatePreview, sanitizeTemplateHtml } from '../../lib/templatePreview';
import { useConfirmDialog } from '../useConfirmDialog';

/** Keyboard focus shown on the label that wraps the hidden file input. */
const FOCUS_RING = '[&:has(:focus-visible)]:ring-2 [&:has(:focus-visible)]:ring-sky-600 dark:[&:has(:focus-visible)]:ring-sky-400';

/**
 * A resume unit's HTML template: upload (.html), full preview in a new tab, remove, and a scaled inline preview.
 * Template HTML is untrusted: it is sanitized and shown in a script-less sandboxed iframe.
 */
export default function TemplatePane({
  html,
  name,
  onChange,
}: {
  html: string;
  name: string;
  onChange: (html: string, name: string) => void;
}) {
  const [status, setStatus] = useState('');
  const preview = useMemo(() => (html ? sanitizeTemplateHtml(html) : ''), [html]);
  const [confirm, confirmDialog] = useConfirmDialog();

  async function handleFile(file: File) {
    if (!file.name.toLowerCase().endsWith('.html')) {
      notify.error('Only .html files are supported.');
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch (err) {
      notify.error(err, "Couldn't read the file");
      return;
    }
    onChange(text, file.name);
    setStatus(`${file.name} loaded. Save to keep it.`);
  }

  async function remove() {
    const ok = await confirm({
      title: 'Remove this unit’s template?',
      body: 'Auto apply can’t tailor with a unit that has no template. Nothing changes until you save the page.',
      confirmLabel: 'Remove template',
    });
    if (!ok) return;
    onChange('', '');
    setStatus('Template removed. Save to keep the change.');
  }

  const upload = (
    <input
      type="file"
      accept=".html,text/html"
      className="sr-only"
      aria-label="Upload HTML template"
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) void handleFile(f);
        e.target.value = '';
      }}
    />
  );

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="card-title">HTML template</h3>
        {html && (
          <span className="flex items-center gap-3 text-xs">
            <label className={`link relative cursor-pointer rounded ${FOCUS_RING}`}>
              Upload
              {upload}
            </label>
            <button
              type="button"
              className="link"
              onClick={() => {
                try {
                  openTemplatePreview(html, name || 'template.html');
                } catch (err) {
                  notify.error(err, "Couldn't open the preview");
                }
              }}
              title="Open the template in a new tab"
            >
              Preview
            </button>
            <button type="button" className="text-red-700 hover:underline dark:text-red-400" onClick={() => void remove()}>
              Remove
            </button>
          </span>
        )}
      </div>
      <div role="status" className="sr-only">
        {status}
      </div>
      {html ? (
        <>
          <p className="truncate text-sm text-zinc-700 dark:text-zinc-300" title={name}>
            <span className="font-medium">{name || 'template.html'}</span>
            <span className="ml-2 text-xs text-muted">{(new Blob([html]).size / 1024).toFixed(1)} KB</span>
          </p>
          {/* Scaled to fit: the page is laid out at 816px (letter width) and shrunk to the column. A thumbnail only
              (Preview opens the real page), so it is out of the tab order. */}
          <div className="relative min-h-[18rem] flex-1 overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-700">
            <iframe
              title={`Preview of ${name || 'the template'}`}
              sandbox=""
              srcDoc={preview}
              tabIndex={-1}
              className="pointer-events-none absolute left-0 top-0 h-[250%] w-[250%] origin-top-left scale-[0.4] border-0"
            />
          </div>
        </>
      ) : (
        <label
          className={`relative flex min-h-[18rem] flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-zinc-200 p-6 text-center transition hover:border-sky-600 hover:bg-sky-50/40 dark:border-zinc-700 dark:hover:border-sky-400 dark:hover:bg-sky-950/20 ${FOCUS_RING}`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void handleFile(f);
          }}
        >
          {upload}
          <span className="text-sm font-medium text-amber-700 dark:text-amber-300">No HTML template</span>
          <span className="text-xs text-muted">Auto apply can’t tailor with this unit.</span>
          <span className="mt-2 text-xs text-muted">
            Drop an <code>.html</code> file here, or click to choose
          </span>
        </label>
      )}
      {confirmDialog}
    </div>
  );
}
