// Public image URL for social posts (Facebook and Instagram download the
// image from here). Ids are long random values, so URLs cannot be guessed.
import { readImage } from '@/lib/crm/social';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
  const id = String(req.query.file || '').replace(/\.(jpg|png)$/, '');
  try {
    const img = await readImage(id);
    if (!img) return res.status(404).end();
    res.setHeader('Content-Type', img.contentType);
    res.setHeader('Content-Length', img.bytes.length);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    return res.status(200).send(req.method === 'HEAD' ? '' : img.bytes);
  } catch {
    return res.status(500).end();
  }
}
