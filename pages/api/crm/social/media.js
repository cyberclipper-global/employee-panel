// Image upload for posts (already compressed in the browser).
import { crmHandler, rateLimit } from '@/lib/crm/http';
import { requireSocialEmployee, saveImage, imageUrl, publicBaseUrl } from '@/lib/crm/social';

export const config = { api: { bodyParser: { sizeLimit: '1.5mb' } } };

export default crmHandler({
  POST: async (req, res) => {
    const { companyId, employeeId } = await requireSocialEmployee(req);
    rateLimit(`social-media:${companyId}:${employeeId}`, 60, 60 * 60 * 1000);
    const { id, ext } = await saveImage(companyId, req.body?.dataUrl);
    return res.status(201).json({ mediaId: id, mediaExt: ext, url: imageUrl(publicBaseUrl(req), id, ext) });
  },
});
