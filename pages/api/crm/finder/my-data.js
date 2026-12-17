// My Data Center (employees): the businesses this employee found with Find businesses.
// GET -> rows (masked phones), with each one's status and task.
// POST { action: 'assign', ids } -> "Assign to me": a calling task in My Tasks with
// those businesses, worked on in the task sheet like a task from the admin.
import { crmHandler, rateLimit } from '@/lib/crm/http';
import { requireEmployee } from '@/lib/crm/employeeAuth';
import { listMyDataCenter, selfAssignTask } from '@/lib/crm/finder';
import { badRequest } from '@/lib/crm/errors';

export const config = { maxDuration: 60, api: { bodyParser: { sizeLimit: '64kb' } } };

export default crmHandler({
  GET: async (req, res) => {
    const { companyId, employeeId } = await requireEmployee(req);
    return res.status(200).json(await listMyDataCenter(companyId, employeeId));
  },
  POST: async (req, res) => {
    const { companyId, employeeId, employee } = await requireEmployee(req);
    if (req.body?.action !== 'assign') throw badRequest('Unknown action');
    rateLimit(`my-data-assign:${companyId}:${employeeId}`, 60, 60 * 60 * 1000);
    return res.status(200).json(await selfAssignTask(companyId, req.body.ids, { employeeId, employee }));
  },
});
