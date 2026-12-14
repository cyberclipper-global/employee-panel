// Find businesses (employees). GET -> whether it is set up for employees + business types.
// POST { category, keyword, city, onlyWithContact, pageToken } -> Google Places results with
// masked phones; new businesses go to the shared Data Center marked as found by this employee.
// The API key stays with the admin (set up once in the admin panel) and is never sent here.
import { crmHandler, rateLimit } from '@/lib/crm/http';
import { requireEmployee } from '@/lib/crm/employeeAuth';
import { finderStatus, employeeSearch } from '@/lib/crm/finder';

export const config = { maxDuration: 30 };

export default crmHandler({
  GET: async (req, res) => {
    const { companyId } = await requireEmployee(req);
    return res.status(200).json(await finderStatus(companyId));
  },
  POST: async (req, res) => {
    const { companyId, employeeId, actor } = await requireEmployee(req);
    rateLimit(`emp-google-search:${companyId}:${employeeId}`, 30, 10 * 60 * 1000);
    return res.status(200).json(await employeeSearch(companyId, req.body || {}, { actor, employeeId }));
  },
});
