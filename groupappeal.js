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

// الرقم = ترتيب .قروبات
function findGroup(n) {
  const gl = get('GROUP_LIST') || [];
  const jid = gl.length ? (gl[n - 1] && gl[n - 1].jid) : cache.list[n - 1];
  return jid ? { jid, ...(cache.groups[jid] || {}) } : null;
}

async function appealGroup(sock, groupJid, reason) {
  // مع zapo-baileys نستخدم دالة zapo الأصلية
  const z = sock.zapo && sock.zapo.group;
  if (z && typeof z.submitGroupSuspensionAppeal === 'function') {
    const x = await z.submitGroupSuspensionAppeal(groupJid, { reason });
    return { success: x.success, code: x.responseCode || 'UNKNOWN', error: x.errorMessage || '' };
  }
  const variables = { input: {
    group_jid: String(groupJid).split('@')[0],
    appeal_reason: reason,
    debug_info: '{}'
  } };
  const res = await sock.query({
    tag: 'iq',
    attrs: { id: sock.generateMessageTag(), type: 'get', to: '@s.whatsapp.net', xmlns: 'w:mex' },
    content: [{ tag: 'query', attrs: { query_id: DOC_ID }, content: Buffer.from(JSON.stringify({ variables })) }]
  });
  const node = Array.isArray(res.content) && res.content.find((c) => c.tag === 'result');
  if (!node) throw new Error('رد غير متوقع من واتساب');
  const json = JSON.parse(Buffer.from(node.content).toString('utf8'));
  if (json.errors && json.errors.length) throw new Error(json.errors.map((e) => e.message).join(', '));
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
    const m = String(text || '').match(/استرجاع\s+(\d{1,3})/);
    if (!m) return await send('اكتب: .استرجاع <رقم القروب>');
    remember();
    const g = findGroup(Number(m[1]));
    if (!g) return await send('❌ ما لقيت قروب برقم ' + m[1] + ' (اكتب .قروبات)');
    let link = g.link || '';
    try {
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
    } catch (e) { await send('❌ فشل الاستئناف: ' + e.message + info); }
  } catch (e) { console.log('groupappeal:', e.message); }
}

module.exports = { init, appealGroup, handleAppealCommand };
