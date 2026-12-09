// Interested lead → deal, straight away. The admin panel's daily automation
// adds these too (lib/crm/automation/smart.js there); this does the same the
// moment an employee marks a lead Interested, so the deal shows at once.
// It follows the admin's switch (Lead Management → Automation → auto deals)
// and never throws: a failure here must not undo the status change, and the
// daily run picks the lead up later. The deal written here has the same shape
// as one the admin panel creates.
import { refs, getCrmDb, FieldValue } from './firestore';
import { addActivity } from './leads';

const AUTOMATION = { type: 'system', id: 'automation', name: 'Automation' };
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export async function dealIfInterested(companyId, leadId) {
  try {
    if (!leadId) return false;
    const settings = await refs.settings(companyId).get();
    const cfg = (settings.exists && settings.get('automation')?.autoDeals) || {};
    if (cfg.enabled === false || cfg.onInterested === false) return false;
    const deals = refs.company(companyId).collection('crmDeals');
    const existing = await deals.where('leadId', '==', leadId).limit(1).get();
    const leadRef = refs.lead(companyId, leadId);
    return await getCrmDb().runTransaction(async (tx) => {
      const snap = await tx.get(leadRef);
      if (!snap.exists) return false;
      const lead = snap.data() || {};
      if (lead.status !== 'interested' || lead.autoDealAt) return false;
      if (existing.empty) {
        const ref = deals.doc();
        const title = line(`${lead.companyName || lead.fullName || 'New'} deal`, 120);
        tx.set(ref, {
          title,
          value: 0,
          stage: 'new',
          expectedCloseDate: '',
          notes: 'Added automatically: the lead marked Interested.',
          ownerId: lead.assignedTo || null,
          ownerName: lead.assignedTo ? line(lead.assignedToName, 120) : '',
          leadId,
          leadName: line(lead.fullName, 120),
          leadCompany: line(lead.companyName, 160),
          history: [{ from: null, to: 'new', at: new Date(), by: AUTOMATION.name }],
          createdBy: { id: AUTOMATION.id, name: AUTOMATION.name },
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          closedAt: null,
        });
        addActivity(tx, companyId, leadId, { type: 'updated', description: `Deal created: ${title} · New deal`, actor: AUTOMATION, meta: { dealId: ref.id } });
      }
      // Marked even when a deal exists, so it is added once only (as in the admin panel).
      tx.update(leadRef, { autoDealAt: FieldValue.serverTimestamp() });
      return existing.empty;
    });
  } catch (err) {
    console.warn('[autoDeal] not created now, the daily run will retry:', err.message);
    return false;
  }
}
