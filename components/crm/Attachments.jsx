// "Attach files" for the email windows: screenshots and PDFs of findings.
// Each file is uploaded as soon as it is picked; the send only lists the ids.
import React, { useRef, useState } from 'react';
import { Paperclip, X, FileText, Image as ImageIcon } from 'lucide-react';
import { crmFetch } from '../../utils/crmClient';
import { cx } from './ui';

const TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
const MAX_FILE = 3 * 1024 * 1024;
const MAX_FILES = 5;
const MAX_TOTAL = 10 * 1024 * 1024;

const size = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const readAsDataUrl = (file) => new Promise((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => fail(new Error(`Could not read ${file.name}`));
  r.readAsDataURL(file);
});

// files: [{ key, name, size, status: 'uploading' | 'ready' | 'error', id?, error? }]
export function useAttachments() {
  const [files, setFiles] = useState([]);
  const update = (key, patch) => setFiles((l) => l.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  const add = async (picked, onError) => {
    const current = files.filter((f) => f.status !== 'error');
    let total = current.reduce((n, f) => n + f.size, 0);
    let count = current.length;
    for (const file of picked) {
      const type = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
      if (!TYPES.includes(type)) { onError(`${file.name}: only PDF, PNG, JPG and WebP files can be attached`); continue; }
      if (file.size > MAX_FILE) { onError(`${file.name} is too large (max 3 MB)`); continue; }
      if (count >= MAX_FILES) { onError(`Up to ${MAX_FILES} attachments`); break; }
      if (total + file.size > MAX_TOTAL) { onError('Attachments are too large together (max 10 MB)'); continue; }
      count += 1; total += file.size;
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setFiles((l) => [...l, { key, name: file.name, size: file.size, type, status: 'uploading' }]);
      try {
        const dataUrl = await readAsDataUrl(file);
        const r = await crmFetch('/api/crm/email-attachments', { method: 'POST', body: { name: file.name, dataUrl } });
        update(key, { status: 'ready', id: r.id, name: r.name });
      } catch (err) {
        update(key, { status: 'error', error: err.message || 'Upload failed' });
      }
    }
  };
  const remove = (key) => setFiles((l) => l.filter((f) => f.key !== key));
  const ids = files.filter((f) => f.status === 'ready').map((f) => f.id);
  const uploading = files.some((f) => f.status === 'uploading');
  return { files, ids, uploading, add, remove, clear: () => setFiles([]) };
}

export function AttachmentPicker({ att, disabled, onError }) {
  const input = useRef(null);
  const full = att.files.filter((f) => f.status !== 'error').length >= MAX_FILES;
  return (
    <div data-testid="attachments">
      <input
        ref={input}
        type="file"
        multiple
        accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
        className="hidden"
        data-testid="attach-input"
        onChange={(e) => { const picked = [...(e.target.files || [])]; e.target.value = ''; att.add(picked, onError); }}
      />
      <button
        type="button"
        disabled={disabled || full}
        onClick={() => input.current?.click()}
        className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
        data-testid="attach-files"
      >
        <Paperclip className="h-4 w-4" /> Attach files
      </button>
      <span className="ml-2 text-xs text-gray-500">Screenshots or PDFs · up to {MAX_FILES} files, 3 MB each</span>
      {att.files.length > 0 && (
        <ul className="mt-2 space-y-1">
          {att.files.map((f) => (
            <li key={f.key} className={cx('flex items-center gap-2 rounded-md border px-2 py-1 text-sm', f.status === 'error' ? 'border-red-200 bg-red-50' : 'border-gray-200 bg-gray-50')} data-testid="attachment-item">
              {f.type === 'application/pdf' ? <FileText className="h-4 w-4 flex-none text-red-600" /> : <ImageIcon className="h-4 w-4 flex-none text-blue-600" />}
              <span className="min-w-0 flex-1 truncate text-gray-800" title={f.name}>{f.name}</span>
              <span className="flex-none text-xs text-gray-500">
                {f.status === 'uploading' ? 'Uploading…' : f.status === 'error' ? <span className="text-red-700">{f.error}</span> : size(f.size)}
              </span>
              <button type="button" disabled={disabled} onClick={() => att.remove(f.key)} className="flex-none rounded p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-700" aria-label={`Remove ${f.name}`}>
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
