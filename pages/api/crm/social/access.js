// GET -> { allowed } : whether the admin gave this employee social media access.
import { crmHandler } from '@/lib/crm/http';
import { requireEmployee } from '@/lib/crm/employeeAuth';
import { hasSocialAccess } from '@/lib/crm/social';

export default crmHandler({
  GET: async (req, res) => {
    const { companyId, employeeId } = await requireEmployee(req);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ allowed: await hasSocialAccess(companyId, employeeId) });
  },
});
