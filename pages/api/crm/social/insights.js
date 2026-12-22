// GET ?accountId=&days=7|28|90 -> Facebook Page + Instagram insights.
import { crmHandler, queryString, rateLimit } from '@/lib/crm/http';
import { requireSocialEmployee } from '@/lib/crm/social';
import { getInsights } from '@/lib/crm/socialInsights';

export const config = { maxDuration: 60 };

export default crmHandler({
  GET: async (req, res) => {
    const { companyId, employeeId } = await requireSocialEmployee(req);
    rateLimit(`social-insights:${companyId}:${employeeId}`, 120, 60 * 60 * 1000);
    return res.status(200).json(await getInsights(companyId, queryString(req.query.accountId, 64), { days: Number(req.query.days) || 28 }));
  },
});
