// استئناف تعليق القروب عبر استعلام MEX من Baileys (نفس استعلام zapo-js 1.14.0)
const fs = require('fs');
const CACHE_FILE = 'groups_cache.json';
const DOC_ID = '25946115325088226'; // GroupSuspensionAppeal
let deps = {};
let cache = { list: [], groups: {} };
try { const c = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); cache = { list: c.list || [], groups: c.groups || {} }; } catch (e) {}
let timer = null;

const get = (k) => (typeof deps[k] === 'function' ? deps[k]() : undefined);

// نحفظ الأسماء وترتيب القائمة، لأن القروب المحظور قد يختفي لاحقاً
function remember() {
  try {
    const add = (jid, name) => {
      if (!String(jid).endsWith('@g.us')) return;
      const g = cache.groups[jid] || (cache.groups[jid] = {});
      if (name && name !== jid) g.name = name;
    };
    const gl = get('GROUP_LIST') || [];
    if (gl.length) cache.list = gl.map((g) => g.jid);
    gl.forEach((g) => add(g.jid, g.name || g.subject));
    const fl = get('fahsList') || {};
    (fl.jids || []).forEach((j, i) => add(j, (fl.names || [])[i]));
    Object.entries(get('groupNameCache') || {}).forEach(([j, n]) => add(j, n));
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache));
  } catch (e) { console.log('groupappeal cache:', e.message); }
}

function init(d) {
  deps = d || {};
  clearInterval(timer);
  timer = setInterval(remember, 60 * 1000);
}

const activeJids = () => {
  const gl = get('GROUP_LIST') || [];
  return gl.length ? gl.map((x) => x.jid) : cache.list;
};
// قروبات محفوظة لم تعد تظهر (محظورة أو البوت خرج منها)
const missingJids = () => {
  const act = new Set(activeJids());
  return Object.keys(cache.groups).filter((j) => j !== get('CONTROL_GROUP') && !act.has(j));
};
function missingText() {
  remember();
  const start = activeJids().length;
  const lines = missingJids().map((j, i) => (start + i + 1) + ') ' + (cache.groups[j].name || j) + '\n' + j);
  return lines.length ? '⚠️ قروبات محفوظة لا تظهر حالياً (للاسترجاع):\n' + lines.join('\n') : '';
}
// رقم من .قروبات أو JID مباشر
function findGroup(input) {
  const jid = input.endsWith('@g.us') ? input : activeJids().concat(missingJids())[Number(input) - 1];
  return jid ? { jid, ...(cache.groups[jid] || {}) } : null;
}

async function appealGroup(sock, groupJid, reason) {
  const variables = { input: {
    group_jid: String(groupJid).split('@')[0],
    appeal_reason: reason,
    debug_info: '{}'
  } };
  const res = await sock.query({
    tag: 'iq',
    attrs: { id: sock.generateMessageTag(), type: 'get', to: '@s.whatsapp.net', xmlns: 'w:mex' },
    content: [{ tag: 'query', attrs: { query_id: DOC_ID }, content: Buffer.from(JSON.stringify({ queryId: DOC_ID, variables })) }]
  });
  const node = Array.isArray(res.content) && res.content.find((c) => c.tag === 'result');
  if (!node) throw new Error('رد غير متوقع من واتساب');
  const json = JSON.parse(Buffer.from(node.content).toString('utf8'));
  if (json.errors && json.errors.length) throw new Error(json.errors.map((e) => ((e.extensions && e.extensions.error_code) || '?') + ': ' + e.message + ' ' + JSON.stringify(e.extensions || {})).join(' | '));
  const r = (json.data && json.data.wa_create_group_suspension_appeal) || {};
  return {
    success: r.response_code === 'SUCCESS' || r.response_code === 'APPEAL_ALREADY_EXISTS',
    code: r.response_code || 'UNKNOWN',
    error: r.error_message || ''
  };
}

async function handleAppealCommand({ sock, from, text, reply }) {
  const control = get('CONTROL_GROUP') || from;
  const send = (t) => reply(control, t);
  try {
    const raw = String(text || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
    const m = raw.match(/(استرجاع|بلاغ)\s+(\d{10,}@g\.us|\d{1,3})(?=\s|$)/i);
    if (!m) return await send('اكتب: .استرجاع <رقم القروب أو JID> [رابط اختياري]');
    const userLink = (raw.match(/https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+/) || [])[0];
    remember();
    const g = findGroup(m[2].toLowerCase());
    if (!g) return await send('❌ ما لقيت قروب برقم ' + m[2] + ' (اكتب .قروبات)');
    if (m[1] === 'بلاغ') {
      // نص جاهز للنسخ: صاحب البوت يرسله بنفسه من: الإعدادات > المساعدة > تواصل معنا
      await send('📋 انسخ الرسالة التالية وأرسلها من: الإعدادات > المساعدة > تواصل معنا');
      return await send([
        'Subject: URGENT: Wrongful Ban - Please Restore My Group',
        'Dear WhatsApp Support Team,',
        'I am the admin of the WhatsApp group below, which has been unfairly suspended without any warning or valid reason:',
        'Group ID: ' + g.jid,
        'I confirm with full responsibility that this group does NOT violate WhatsApp Terms of Service, Privacy Policy, or Community Guidelines.',
        'There is no spam, no illegal content, no hate speech, no harassment, and no prohibited material in this group.',
        'This ban has caused great harm to me and to all members, as the group is used for legitimate and respectful communication.',
        'I believe this suspension was caused by an automated system mistake or by false / malicious reports.',
        'I strongly request a MANUAL HUMAN REVIEW of this case, not an automatic reply, and the immediate restoration of my group.',
        'If there is a specific reason for this ban, please explain it clearly so I can address it. Banning without explanation is unfair.',
        'I trust WhatsApp\'s justice system and I hope you will correct this mistake as soon as possible.',
        'Thank you.',
      ].join('\n\n'));
    }
    let link = userLink || g.link || '';
    if (userLink) { (cache.groups[g.jid] || (cache.groups[g.jid] = {})).link = userLink; remember(); }
    else try {
      const code = await sock.groupInviteCode(g.jid);
      if (code) {
        link = 'https://chat.whatsapp.com/' + code;
        (cache.groups[g.jid] || (cache.groups[g.jid] = {})).link = link;
        remember();
      }
    } catch (e) {}
    const info = '\n🏷️ ' + (g.name || 'بدون اسم') + '\n🆔 ' + g.jid + '\n🔗 ' + (link || 'لا يوجد رابط');
    try {
      const r = await appealGroup(sock, g.jid, 'We believe this group was suspended by mistake. Please review it.');
      if (r.code === 'APPEAL_ALREADY_EXISTS') await send('ℹ️ يوجد استئناف سابق لهذا القروب' + info);
      else if (r.success) await send('✅ تم إرسال الاستئناف' + info);
      else await send('❌ رفض واتساب الطلب: ' + r.code + ' ' + r.error + info);
    } catch (e) { const detail = e.data ? ' ' + JSON.stringify(e.data) : '';
      await send('❌ فشل الاستئناف: ' + e.message + detail + info); }
  } catch (e) { console.log('groupappeal:', e.message); }
}

module.exports = { init, appealGroup, handleAppealCommand, remember, missingText };
