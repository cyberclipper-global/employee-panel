// WhatsApp from the panel, through Meta's WhatsApp Business Cloud API: messages
// go out from the company's WhatsApp Business number, so employees never see
// the customer's number.
//
// Setup (Vercel environment variables of the employee panel; never NEXT_PUBLIC_):
//   WHATSAPP_ACCESS_TOKEN         System User token with whatsapp_business_messaging
//                                 and whatsapp_business_management
//   WHATSAPP_PHONE_NUMBER_ID      the sending number's ID (WhatsApp Manager → API setup)
//   WHATSAPP_BUSINESS_ACCOUNT_ID  the WhatsApp Business Account ID (to list approved templates)
//
// Meta's rules: the first message to someone must be an approved template.
// A free-text message only goes through within 24 hours of their last reply.
import { CrmError, badRequest } from './errors';

const GRAPH = () => (process.env.WHATSAPP_GRAPH_URL || process.env.META_GRAPH_URL || 'https://graph.facebook.com').replace(/\/+$/, '');
const VERSION = () => process.env.WHATSAPP_GRAPH_VERSION || 'v21.0';

export function whatsappConfig({ required = true } = {}) {
  const cfg = {
    token: process.env.WHATSAPP_ACCESS_TOKEN || '',
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
    accountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '',
  };
  cfg.configured = Boolean(cfg.token && cfg.phoneNumberId && cfg.accountId);
  if (required && !cfg.configured) {
    throw new CrmError(503, 'WhatsApp is not set up yet. Ask your admin to connect the WhatsApp Business number.', 'whatsapp_not_configured');
  }
  return cfg;
}

async function graph(path, { method = 'GET', body, query } = {}) {
  const cfg = whatsappConfig();
  const url = new URL(`${GRAPH()}/${VERSION()}/${path}`);
  Object.entries(query || {}).forEach(([k, v]) => url.searchParams.set(k, String(v)));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let res;
  try {
    res = await fetch(url, {
      method,
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${cfg.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new CrmError(502, 'Could not reach WhatsApp. Please try again.', 'whatsapp_unreachable');
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw whatsappError(data.error || {}, res.status);
  return data;
}

// Meta's errors in plain words. The token never appears in messages.
function whatsappError(e, status) {
  const code = Number(e.code);
  let msg;
  if (code === 131047 || code === 470) msg = 'They have not replied in the last 24 hours, so WhatsApp only allows a template message. Choose a template.';
  else if (code === 131026) msg = 'This number cannot receive the message (it may not be on WhatsApp).';
  else if (code === 132001) msg = 'This template does not exist or is not approved for this language.';
  else if (code === 132000) msg = 'The template needs a different number of values. Fill in every field.';
  else if (code === 190 || status === 401) msg = 'The WhatsApp token has expired or is wrong. Ask your admin to update WHATSAPP_ACCESS_TOKEN.';
  else if (code === 131056 || code === 4 || code === 80007) msg = 'Too many WhatsApp messages right now. Please wait a minute.';
  else if (code === 131031 || code === 368) msg = 'Your WhatsApp Business account is restricted. Ask your admin to check WhatsApp Manager.';
  else msg = `WhatsApp could not send the message${e.message ? `: ${String(e.message).slice(0, 160)}` : ''}.`;
  const err = new CrmError(status >= 500 ? 502 : 400, msg, 'whatsapp_error');
  err.whatsappCode = code || null;
  return err;
}

const placeholders = (text) => {
  const n = new Set();
  for (const m of String(text || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)) n.add(Number(m[1]));
  return n.size ? Math.max(...n) : 0;
};

let cache = { at: 0, list: null };
// Approved templates that can be sent with text values only.
export async function listWhatsappTemplates() {
  if (cache.list && Date.now() - cache.at < 5 * 60 * 1000) return cache.list;
  const cfg = whatsappConfig();
  const data = await graph(`${cfg.accountId}/message_templates`, { query: { status: 'APPROVED', fields: 'name,language,category,components', limit: 100 } });
  const list = (data.data || []).map((t) => {
    const comps = t.components || [];
    const body = comps.find((c) => c.type === 'BODY')?.text || '';
    const header = comps.find((c) => c.type === 'HEADER');
    const supported = !header || (header.format === 'TEXT' && !placeholders(header.text));
    return {
      id: `${t.name}:${t.language}`,
      name: t.name,
      language: t.language,
      category: t.category || '',
      header: header?.format === 'TEXT' ? header.text : '',
      body,
      footer: comps.find((c) => c.type === 'FOOTER')?.text || '',
      params: placeholders(body),
      supported,
    };
  }).filter((t) => t.supported);
  cache = { at: Date.now(), list };
  return list;
}

export function _resetWhatsappCacheForTest() { cache = { at: 0, list: null }; }

// Sends a template ({ name, language, params }) or a free-text message to an
// E.164 number. Returns { messageId, preview }.
export async function sendWhatsapp(e164, { template, text }) {
  const cfg = whatsappConfig();
  const to = String(e164).replace(/\D/g, '');
  let payload;
  let preview;
  if (template) {
    const list = await listWhatsappTemplates();
    const tpl = list.find((t) => t.name === template.name && t.language === template.language);
    if (!tpl) throw badRequest('This template is not approved (or was removed). Refresh and choose another.');
    const params = (Array.isArray(template.params) ? template.params : []).slice(0, tpl.params).map((p) => String(p ?? '').trim().slice(0, 500));
    if (params.length < tpl.params || params.some((p) => !p)) throw badRequest('Fill in every value of the template.');
    payload = {
      type: 'template',
      template: { name: tpl.name, language: { code: tpl.language }, ...(params.length ? { components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: p })) }] } : {}) },
    };
    preview = tpl.body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, i) => params[Number(i) - 1] ?? '');
  } else {
    const body = String(text || '').trim().slice(0, 4000);
    if (!body) throw badRequest('Write a message.');
    payload = { type: 'text', text: { body, preview_url: false } };
    preview = body;
  }
  const data = await graph(`${cfg.phoneNumberId}/messages`, { method: 'POST', body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, ...payload } });
  return { messageId: data.messages?.[0]?.id || null, preview };
}
