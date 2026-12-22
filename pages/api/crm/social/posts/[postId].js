// POST { action: 'check' } -> finishes Instagram videos once processed.
import { crmHandler } from '@/lib/crm/http';
import { badRequest } from '@/lib/crm/errors';
import { requireSocialEmployee, checkPost, publicBaseUrl } from '@/lib/crm/social';

export const config = { maxDuration: 60 };

export default crmHandler({
  POST: async (req, res) => {
    const { companyId } = await requireSocialEmployee(req);
    if (req.body?.action !== 'check') throw badRequest('Unknown action');
    return res.status(200).json({ post: await checkPost(companyId, String(req.query.postId), publicBaseUrl(req)) });
  },
});
