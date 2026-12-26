// POST { name, dataUrl } -> { id, name, size, contentType }
// Uploads one attachment (PDF, PNG, JPG or WebP, up to 3 MB) for an email the
// employee is about to send; the send then lists its id in attachmentIds.
import { crmHandler, rateLimit } from '@/lib/crm/http';
import { requireEmployee } from '@/lib/crm/employeeAuth';
import { saveAttachment } from '@/lib/crm/emailAttachments';

// 3 MB file as base64 is about 4 MB (Vercel accepts request bodies up to 4.5 MB).
export const config = { api: { bodyParser: { sizeLimit: '4.4mb' } } };

export default crmHandler({
  POST: async (req, res) => {
    const { companyId, employeeId } = await requireEmployee(req);
    rateLimit(`email-attach:${companyId}:${employeeId}`, 60, 60 * 60 * 1000);
    return res.status(201).json(await saveAttachment(companyId, employeeId, req.body || {}));
  },
});
