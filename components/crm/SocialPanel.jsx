// Social media for employees the admin allowed: create posts, Reels and Stories
// on the company's connected Pages. Copied from the admin panel's
// components/crm/SocialPanel.jsx (connecting accounts stays in the admin panel).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, ErrorBanner, EmptyState, Field, inputClass, Badge, useToast, cx, formatDateTime, toLocalInput } from './ui';
import { crmFetch } from '../../utils/crmClient';

// Shrinks the picture in the browser so uploads are fast and fit the server
// limit; also pads it to an aspect ratio Instagram accepts (4:5 to 1.91:1).
export async function prepareImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Choose a JPEG, PNG or WebP image');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error('Could not read the image')); i.src = url; });
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    const scale = Math.min(1, 1440 / Math.max(w, h));
    w = Math.round(w * scale); h = Math.round(h * scale);
    let cw = w; let ch = h;
    const ratio = w / h;
    if (ratio < 0.8) cw = Math.round(h * 0.8);
    if (ratio > 1.91) ch = Math.round(w / 1.91);
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(img, Math.round((cw - w) / 2), Math.round((ch - h) / 2), w, h);
    for (const q of [0.88, 0.8, 0.7, 0.6, 0.5]) {
      const dataUrl = canvas.toDataURL('image/jpeg', q);
      if (dataUrl.length * 0.75 < 880 * 1024) return dataUrl;
    }
    throw new Error('The image is too large even after compression');
  } finally {
    URL.revokeObjectURL(url);
  }
}


const VIDEO_TYPES = ['video/mp4', 'video/quicktime'];
const MAX_VIDEO = 1024 * 1024 * 1024;

// Uploads a video straight to storage with a signed URL, reporting progress.
function uploadVideo(file, onProgress) {
  return new Promise((resolve, reject) => {
    if (!VIDEO_TYPES.includes(file.type)) { reject(new Error('Choose an MP4 or MOV video')); return; }
    if (file.size > MAX_VIDEO) { reject(new Error('Video is too large (max 1 GB)')); return; }
    crmFetch('/api/crm/social/video-upload', { method: 'POST', body: { contentType: file.type, size: file.size } }).then((r) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', r.uploadUrl);
      xhr.setRequestHeader('Content-Type', r.contentType);
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve(r.videoId) : reject(new Error(`Video upload failed (HTTP ${xhr.status})`)));
      xhr.onerror = () => reject(new Error('Video upload was blocked. Firebase Storage must be enabled in the admin Firebase project (and allow uploads from this site). Ask your admin.'));
      xhr.send(file);
    }, reject);
  });
}

const TYPE_INFO = {
  post: { label: 'Post', hint: 'Text, link, image or video. Facebook posts can be scheduled.' },
  reel: { label: 'Reel', hint: 'Vertical video (9:16), 3–90 seconds recommended. Published immediately.' },
  story: { label: 'Story', hint: 'Image or video, shown for 24 hours. Published immediately; captions are not shown on Stories.' },
};

export function Composer({ accounts, onPosted }) {
  const [type, setType] = useState('post');
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const [image, setImage] = useState(null); // { preview, mediaId, mediaExt }
  const [video, setVideo] = useState(null); // { preview, videoId, name }
  const [progress, setProgress] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [targets, setTargets] = useState({});
  const [schedule, setSchedule] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const imageRef = useRef(null);
  const videoRef = useRef(null);
  const toast = useToast();
  const key = (id, n) => `${id}:${n}`;
  const chosen = Object.entries(targets).filter(([, v]) => v).map(([k]) => { const [accountId, network] = k.split(':'); return { accountId, network }; });
  const igChosen = chosen.some((t) => t.network === 'instagram');
  const canSchedule = type === 'post' && !igChosen;
  const allowImage = type !== 'reel';
  const allowVideo = true;

  const pickImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true); setError(null);
    try {
      const dataUrl = await prepareImage(file);
      const r = await crmFetch('/api/crm/social/media', { method: 'POST', body: { dataUrl } });
      setVideo(null);
      setImage({ preview: dataUrl, mediaId: r.mediaId, mediaExt: r.mediaExt });
    } catch (err) { setError(err); } finally { setUploading(false); }
  };
  const pickVideo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true); setError(null); setProgress(0);
    try {
      const videoId = await uploadVideo(file, setProgress);
      setImage(null);
      setVideo({ preview: URL.createObjectURL(file), videoId, name: file.name });
    } catch (err) { setError(err); } finally { setUploading(false); setProgress(null); }
  };
  const changeType = (t) => {
    setType(t);
    setSchedule('');
    if (t === 'reel') setImage(null);
  };
  const publish = async () => {
    setBusy(true); setError(null);
    try {
      const r = await crmFetch('/api/crm/social/posts', { method: 'POST', body: {
        type, message, link: type === 'post' ? link : '', mediaId: image?.mediaId, mediaExt: image?.mediaExt, videoId: video?.videoId,
        targets: chosen, scheduleAt: canSchedule && schedule ? new Date(schedule).toISOString() : undefined,
      } });
      const failed = r.post.results.filter((x) => !x.ok && !x.pending);
      if (failed.length) toast(`${r.post.results.length - failed.length} of ${r.post.results.length} sent; see details below`, 'error');
      else if (r.post.status === 'processing') toast('Uploading to Instagram; this can take a few minutes');
      else toast(schedule ? 'Post scheduled' : 'Published');
      if (!failed.length) { setMessage(''); setLink(''); setImage(null); setVideo(null); setSchedule(''); }
      onPosted(r.post);
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  if (!accounts.length) return null;
  return (
    <div className="rounded-xl bg-white p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-gray-800">Create</h3>
        <div className="flex rounded-lg bg-gray-100 p-1" role="tablist" aria-label="Post type">
          {Object.entries(TYPE_INFO).map(([t, info]) => (
            <button key={t} type="button" role="tab" aria-selected={type === t} onClick={() => changeType(t)} className={cx('rounded-md px-4 py-1.5 text-sm font-medium', type === t ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900')}>{info.label}</button>
          ))}
        </div>
      </div>
      <p className="mb-3 text-xs text-gray-500">{TYPE_INFO[type].hint}</p>
      <ErrorBanner error={error} />
      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <div className="space-y-3">
          {type !== 'story' && <Field label={type === 'reel' ? 'Caption' : 'Text'}><textarea className={inputClass} rows={5} maxLength={5000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={type === 'reel' ? 'Caption for the Reel' : 'What do you want to share?'} /></Field>}
          {type === 'post' && <Field label="Link (optional)"><input className={inputClass} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" /></Field>}
          <div className="flex flex-wrap items-center gap-2">
            <input ref={imageRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pickImage} />
            <input ref={videoRef} type="file" accept="video/mp4,video/quicktime" className="hidden" onChange={pickVideo} />
            {allowImage && <Button variant="secondary" disabled={uploading} onClick={() => imageRef.current?.click()}>{image ? 'Change image' : 'Add image'}</Button>}
            {allowVideo && <Button variant="secondary" disabled={uploading} onClick={() => videoRef.current?.click()}>{video ? 'Change video' : 'Add video'}</Button>}
            {(image || video) && <Button variant="ghost" onClick={() => { setImage(null); setVideo(null); }}>Remove</Button>}
            {progress !== null && <span className="text-xs text-gray-600">Uploading video… {progress}%</span>}
            {uploading && progress === null && <span className="text-xs text-gray-600">Uploading…</span>}
          </div>
          {image && <img src={image.preview} alt="Image preview" className="max-h-64 rounded-lg border border-gray-200" />}
          {video && <video src={video.preview} controls className="max-h-72 rounded-lg border border-gray-200" />}
        </div>
        <div className="space-y-3">
          <div>
            <div className="mb-1 text-sm font-medium text-gray-700">Post to</div>
            <div className="space-y-1 rounded-lg border border-gray-200 p-2">
              {accounts.map((a) => (
                <React.Fragment key={a.id}>
                  <label className="flex items-center gap-2 px-1 py-1 text-sm text-gray-700"><input type="checkbox" checked={Boolean(targets[key(a.id, 'facebook')])} onChange={(e) => setTargets((t) => ({ ...t, [key(a.id, 'facebook')]: e.target.checked }))} /> Facebook · {a.name}</label>
                  {a.instagram && <label className="flex items-center gap-2 px-1 py-1 text-sm text-gray-700"><input type="checkbox" checked={Boolean(targets[key(a.id, 'instagram')])} onChange={(e) => setTargets((t) => ({ ...t, [key(a.id, 'instagram')]: e.target.checked }))} /> Instagram · @{a.instagram.username}</label>}
                </React.Fragment>
              ))}
            </div>
          </div>
          {type === 'post' && (
            <Field label="Schedule (optional)" hint={igChosen ? 'Instagram posts go out immediately; untick Instagram to schedule.' : 'Facebook: 10 minutes to 29 days ahead.'}>
              <input className={inputClass} type="datetime-local" value={schedule} disabled={!canSchedule} min={toLocalInput(new Date(Date.now() + 11 * 60000))} onChange={(e) => setSchedule(e.target.value)} />
            </Field>
          )}
          <Button className="w-full" loading={busy} disabled={!chosen.length || uploading} onClick={publish}>
            {schedule && canSchedule ? 'Schedule post' : `Publish ${TYPE_INFO[type].label.toLowerCase()} now`}
          </Button>
        </div>
      </div>
    </div>
  );
}

const STATUS = {
  published: 'bg-success-50 text-success-700 ring-success-600/20',
  scheduled: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  processing: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  partial: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  failed: 'bg-red-50 text-red-700 ring-red-600/20',
};

// Loads accounts + posts once, and finishes Instagram videos in the background.
export function useSocialData() {
  const [accountsData, setAccountsData] = useState(null);
  const [postsList, setPostsList] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const [a, p] = await Promise.all([crmFetch('/api/crm/social/accounts'), crmFetch('/api/crm/social/posts')]);
      setAccountsData(a); setPostsList(p.posts);
    } catch (err) { setError(err); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Instagram videos are finished in the background: check every 6 s while
  // any post is still processing (stops after ~15 minutes).
  const processing = (postsList || []).filter((p) => p.status === 'processing').map((p) => p.id).join(',');
  useEffect(() => {
    if (!processing) return undefined;
    let n = 0;
    const timer = setInterval(async () => {
      n += 1;
      if (n > 150) { clearInterval(timer); return; }
      for (const id of processing.split(',')) {
        try {
          const r = await crmFetch(`/api/crm/social/posts/${id}`, { method: 'POST', body: { action: 'check' } });
          setPostsList((list) => (list || []).map((x) => (x.id === id ? r.post : x)));
        } catch { /* try again next time */ }
      }
    }, 6000);
    return () => clearInterval(timer);
  }, [processing]);

  const addPost = useCallback((p) => setPostsList((l) => [p, ...(l || [])]), []);
  return { accountsData, postsList, error, load, addPost };
}

export function PostsList({ posts, hasAccounts }) {
  return (
    <div className="rounded-xl bg-white shadow-sm">
      <div className="border-b border-gray-200 p-3 text-sm font-medium text-gray-700">Posts sent from the panel</div>
      {!posts?.length ? (
        <EmptyState title="No posts yet" description={hasAccounts ? 'Create your first post, Reel or Story.' : 'Your admin has not connected a Facebook Page yet.'} />
      ) : (
        <ul className="divide-y divide-gray-100">
          {posts.map((p) => (
            <li key={p.id} className="flex gap-3 px-4 py-3">
              {p.imageUrl ? <img src={p.imageUrl} alt="" className="h-16 w-16 flex-none rounded object-cover" /> : p.hasVideo ? <div className="flex h-16 w-16 flex-none items-center justify-center rounded bg-gray-900 text-xl text-white">▶</div> : null}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                  <Badge className="bg-gray-100 text-gray-700 ring-gray-500/20">{TYPE_INFO[p.type]?.label || 'Post'}</Badge>
                  <Badge className={STATUS[p.status] || STATUS.failed}>{p.status}</Badge>
                  {formatDateTime(p.createdAt)}{p.scheduledAt ? ` · goes live ${formatDateTime(p.scheduledAt)}` : ''}{p.createdBy ? ` · ${p.createdBy}` : ''}
                </div>
                <div className="mt-1 line-clamp-2 whitespace-pre-line text-sm text-gray-800">{p.message || p.link || (p.type === 'story' ? 'Story' : '')}</div>
                <div className="mt-1 flex flex-wrap gap-3 text-xs">
                  {p.results.map((r) => (
                    <span key={`${r.accountId}:${r.network}`} className={r.ok ? 'text-green-700' : r.pending ? 'text-blue-700' : 'text-red-600'}>
                      {r.ok ? '✓' : r.pending ? '…' : '✗'} {r.label}
                      {r.ok && r.url ? <> · <a className="underline" href={r.url} target="_blank" rel="noopener noreferrer">view</a></> : ''}
                      {r.pending ? ': Instagram is processing the video' : ''}
                      {!r.ok && !r.pending ? `: ${r.error}` : ''}
                    </span>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
