// Returns a short-lived signed URL; the browser uploads the video directly
// to Cloud Storage with it (videos are too large to pass through the server).
import { crmHandler, rateLimit } from '@/lib/crm/http';
import { requireSocialEmployee, publicBaseUrl } from '@/lib/crm/social';
import { createVideoUpload } from '@/lib/crm/socialVideo';

export default crmHandler({
  POST: async (req, res) => {
    const { companyId, employeeId } = await requireSocialEmployee(req);
    rateLimit(`social-video:${companyId}:${employeeId}`, 30, 60 * 60 * 1000);
    const origin = req.headers.origin || publicBaseUrl(req);
    return res.status(201).json(await createVideoUpload(companyId, req.body || {}, origin));
  },
});
