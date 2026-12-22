import { crmHandler, rateLimit } from '@/lib/crm/http';
import { requireSocialEmployee, listPosts, createPost, publicBaseUrl } from '@/lib/crm/social';

export const config = { maxDuration: 60 };

export default crmHandler({
  GET: async (req, res) => {
    const { companyId } = await requireSocialEmployee(req);
    return res.status(200).json({ posts: await listPosts(companyId, publicBaseUrl(req)) });
  },
  POST: async (req, res) => {
    const { companyId, employeeId, actor } = await requireSocialEmployee(req);
    rateLimit(`social-post:${companyId}:${employeeId}`, 30, 60 * 60 * 1000);
    return res.status(201).json({ post: await createPost(companyId, req.body || {}, actor, publicBaseUrl(req)) });
  },
});
