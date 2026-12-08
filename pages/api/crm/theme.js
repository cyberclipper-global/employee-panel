import { crmHandler } from '@/lib/crm/http';
import { requireEmployeeSession } from '@/lib/auth/employee';
import { getTheme } from '@/lib/crm/theme';

// The colour theme the company's admin picked, so the employee panel matches.
export default crmHandler({
  GET: async (req, res) => {
    const { companyId } = await requireEmployeeSession(req);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).json({ theme: await getTheme(companyId) });
  },
});
