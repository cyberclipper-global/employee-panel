// My Data Center (employees): businesses this employee found or was given.
// GET -> rows (masked phones). PUT { rows: [{ id, status, reason, email }] } -> saves;
// anything other than New becomes / updates a lead assigned to them.
// POST { action: 'claim', ids } -> "Add to my leads" for free businesses.
import { crmHandler, rateLimit } from '@/lib/crm/http';
import { requireEmployee } from '@/lib/crm/employeeAuth';
import { listMyDataCenter, saveMyDataCenter, claimEntries } from '@/lib/crm/finder';
import { badRequest } from '@/lib/crm/errors';

export const config = { maxDuration: 60, api: { bodyParser: { sizeLimit: '256kb' } } };

export default crmHandler({
  GET: async (req, res) => {
    const { companyId, employeeId } = await requireEmployee(req);
    return res.status(200).json(await listMyDataCenter(companyId, employeeId));
  },
  PUT: async (req, res) => {
    const { companyId, employeeId, employee, actor } = await requireEmployee(req);
    rateLimit(`my-data-save:${companyId}:${employeeId}`, 120, 60 * 60 * 1000);
    return res.status(200).json(await saveMyDataCenter(companyId, employeeId, req.body?.rows, { actor, employee }));
  },
  POST: async (req, res) => {
    const { companyId, employeeId, employee, actor } = await requireEmployee(req);
    if (req.body?.action !== 'claim') throw badRequest('Unknown action');
    rateLimit(`my-data-claim:${companyId}:${employeeId}`, 60, 60 * 60 * 1000);
    return res.status(200).json(await claimEntries(companyId, req.body.ids, { employeeId, employee, actor }));
  },
});
