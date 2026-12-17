// A lead-calling task's sheet (businesses from the Data Center).
// GET -> task summary + rows. PUT { rows: [{ id, status, reason, email }], submit } -> saves;
// businesses with a status other than New are added to / updated in All Leads.
// POST { action: 'find-emails' } -> checks the next few business websites for an email.
// POST { action: 'call', rowId } -> the business as a lead (assigned to the employee) to call with web calling.
// POST { action: 'outreach-options' } -> WhatsApp / email templates.
// POST { action: 'whatsapp', rowId, template | text } / { action: 'email', rowId, to, subject, body } -> sends from the company.
// POST { action: 'bulk-email', rowIds (up to 8), subject, body } -> "Email all": call again with the next ids.
// Employees only ever get masked numbers.
import { crmHandler, queryString, rateLimit } from '@/lib/crm/http';
import { requireEmployee } from '@/lib/crm/employeeAuth';
import { getTaskSheet, saveTaskSheet, findTaskEmails, prepareCall, outreachOptions, sendRowWhatsapp, sendRowEmail, sendBulkEmail } from '@/lib/crm/taskLeads';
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
    const taskId = queryString(req.query.taskId, 128);
    const ctx = { actor, employee };
    if (req.body?.action === 'outreach-options') return res.status(200).json(await outreachOptions(companyId, employeeId, taskId));
    if (req.body?.action === 'whatsapp') {
      rateLimit(`task-wa:${companyId}:${employeeId}`, 40, 60 * 60 * 1000);
      return res.status(200).json(await sendRowWhatsapp(companyId, employeeId, taskId, req.body.rowId, req.body, ctx));
    }
    if (req.body?.action === 'email') {
      rateLimit(`task-mail:${companyId}:${employeeId}`, 40, 60 * 60 * 1000);
      return res.status(200).json(await sendRowEmail(companyId, employeeId, taskId, req.body.rowId, req.body, ctx));
    }
    if (req.body?.action === 'bulk-email') {
      // About 500 emails an hour per employee (Gmail allows about 500 a day).
      rateLimit(`task-bulk-mail:${companyId}:${employeeId}`, 70, 60 * 60 * 1000);
      return res.status(200).json(await sendBulkEmail(companyId, employeeId, taskId, req.body, ctx));
    }
    if (req.body?.action !== 'find-emails') throw badRequest('Unknown action');
    rateLimit(`task-find-emails:${companyId}:${employeeId}`, 60, 60 * 60 * 1000);
    return res.status(200).json(await findTaskEmails(companyId, employeeId, queryString(req.query.taskId, 128)));
  },
});
