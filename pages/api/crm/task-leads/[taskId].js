// A lead-calling task's sheet (businesses from the Data Center).
// GET -> task summary + rows. PUT { rows: [{ id, status, reason, email }], submit } -> saves;
// businesses with a status other than New are added to / updated in All Leads.
// POST { action: 'find-emails' } -> checks the next few business websites for an email.
// POST { action: 'call', rowId } -> the business as a lead (assigned to the employee) to call with web calling.
// Employees only ever get masked numbers.
import { crmHandler, queryString, rateLimit } from '@/lib/crm/http';
import { requireEmployee } from '@/lib/crm/employeeAuth';
import { getTaskSheet, saveTaskSheet, findTaskEmails, prepareCall } from '@/lib/crm/taskLeads';
import { badRequest } from '@/lib/crm/errors';

export const config = { maxDuration: 60, api: { bodyParser: { sizeLimit: '512kb' } } };

export default crmHandler({
  GET: async (req, res) => {
    const { companyId, employeeId } = await requireEmployee(req);
    return res.status(200).json(await getTaskSheet(companyId, employeeId, queryString(req.query.taskId, 128)));
  },
  PUT: async (req, res) => {
    const { companyId, employeeId, employee, actor } = await requireEmployee(req);
    rateLimit(`task-sheet:${companyId}:${employeeId}`, 120, 60 * 60 * 1000);
    return res.status(200).json(await saveTaskSheet(companyId, employeeId, queryString(req.query.taskId, 128), req.body || {}, { actor, employee }));
  },
  POST: async (req, res) => {
    const { companyId, employeeId, employee, actor } = await requireEmployee(req);
    if (req.body?.action === 'call') {
      rateLimit(`task-call:${companyId}:${employeeId}`, 60, 60 * 60 * 1000);
      return res.status(200).json(await prepareCall(companyId, employeeId, queryString(req.query.taskId, 128), req.body.rowId, { actor, employee }));
    }
    if (req.body?.action !== 'find-emails') throw badRequest('Unknown action');
    rateLimit(`task-find-emails:${companyId}:${employeeId}`, 60, 60 * 60 * 1000);
    return res.status(200).json(await findTaskEmails(companyId, employeeId, queryString(req.query.taskId, 128)));
  },
});
