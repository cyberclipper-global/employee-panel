// Email campaign to the signed-in employee's own leads.
// GET  ?status=&priority=           -> how many can be emailed + templates
// POST { action: 'start', subject, body, filters } -> { campaignId, audience }
// POST { action: 'send', campaignId }              -> next emails; call until done
import { crmHandler, queryString, rateLimit } from '@/lib/crm/http';
import { requireEmployee } from '@/lib/crm/employeeAuth';
import { badRequest } from '@/lib/crm/errors';
import { emailAudience, emailTemplates, startEmployeeCampaign, sendEmployeeCampaignChunk } from '@/lib/crm/emailOutreach';

export const config = { maxDuration: 60 };

export default crmHandler({
  GET: async (req, res) => {
    const { companyId, employeeId } = await requireEmployee(req);
    const [audience, templates] = await Promise.all([
      emailAudience(companyId, employeeId, { status: queryString(req.query.status, 40), priority: queryString(req.query.priority, 20) }),
      emailTemplates(companyId),
    ]);
    return res.status(200).json({ ...audience, templates });
  },
  POST: async (req, res) => {
    const session = await requireEmployee(req);
    const b = req.body || {};
    if (b.action === 'start') {
      rateLimit(`emp-campaign:${session.companyId}:${session.employeeId}`, 10, 60 * 60 * 1000);
      return res.status(201).json(await startEmployeeCampaign(session.companyId, session, b));
    }
    if (b.action === 'send') {
      rateLimit(`emp-campaign-send:${session.companyId}:${session.employeeId}`, 120, 60 * 60 * 1000);
      return res.status(200).json(await sendEmployeeCampaignChunk(session.companyId, session, b.campaignId));
    }
    throw badRequest('Unknown action');
  },
});
