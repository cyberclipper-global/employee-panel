// GET -> the company's connected Pages / Instagram accounts (names only).
// Connecting and removing accounts is done in the admin panel.
import { crmHandler } from '@/lib/crm/http';
import { requireSocialEmployee, listAccounts } from '@/lib/crm/social';

export default crmHandler({
  GET: async (req, res) => {
    const { companyId } = await requireSocialEmployee(req);
    return res.status(200).json({ accounts: await listAccounts(companyId) });
  },
});
