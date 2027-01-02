// groupappeal.js — v1.0
// إرسال استئناف للقروب المحظور عبر zapo-js / zapo-baileys
let HOOKS = {};
const init = (h) => Object.assign(HOOKS, h || {});

function getSock(o) {
  if (o && o.sock) { try { return typeof o.sock === 'function' ? o.sock() : o.sock; } catch (e) {} }
  let s = HOOKS.sock;
  if (typeof s === 'function') { try { s = s(); } catch (e) {} }
  return s;
}
function getControlGroup() {
  let v = HOOKS.CONTROL_GROUP;
  if (typeof v === 'function') { try { v = v(); } catch (e) {} }
  return String(v || '');
}
function getGroupName(jid) {
  try {
    const fn = HOOKS.getGroupName;
    if (typeof fn === 'function') return fn(jid);
  } catch (e) {}
  return jid;
}

// دالة إرسال الاستئناف
async function appealGroup(sock, groupJid, reason) {
  try {
    // المحاولة 1: عبر الكائن group في zapo (الواجهة الأصلية)
    if (sock.group && typeof sock.group.submitGroupSuspensionAppeal === 'function') {
      const res = await sock.group.submitGroupSuspensionAppeal(groupJid, {
        appealReason: reason || 'Group suspended by mistake'
      });
      return { ok: true, method: 'zapo-native', result: res };
    }

    // المحاولة 2: عبر client.group إذا كان المحول يمرر client
    if (sock.client && sock.client.group && typeof sock.client.group.submitGroupSuspensionAppeal === 'function') {
      const res = await sock.client.group.submitGroupSuspensionAppeal(groupJid, {
        appealReason: reason || 'Group suspended by mistake'
      });
      return { ok: true, method: 'zapo-client', result: res };
    }

    // المحاولة 3: عبر query مباشر (احتياطي)
    if (typeof sock.query === 'function') {
      const id = (typeof sock.generateMessageTag === 'function')
        ? sock.generateMessageTag()
        : Date.now().toString(16);
      const res = await sock.query({
        tag: 'iq',
        attrs: { id, type: 'get', to: '@s.whatsapp.net', xmlns: 'w:mex' },
        content: [{
          tag: 'query',
          attrs: { query_id: 'xwa2_group_submit_suspension_appeal' },
          content: Buffer.from(JSON.stringify({
            variables: { group_jid: groupJid, appeal_reason: reason || '' }
          }))
        }]
      }, 8000);
      return { ok: true, method: 'mex-query', result: res };
    }

    return { ok: false, error: 'لا توجد طريقة متاحة لإرسال الاستئناف' };
  } catch (e) {
    return { ok: false, error: e.message || 'فشل الاستئناف' };
  }
}

// أمر .استرجاع [رقم القروب]
async function handleAppealCommand(opts) {
  const { from, text, reply } = opts;
  const sock = getSock(opts);
  const send = async (t) => { try { await reply(from, t); } catch (e) {} };

  const m = String(text || '').match(/^[.．]?\s*استرجاع\s+(\d{1,3})\s*$/i);
  if (!m) {
    await send('❌ الاستخدام: .استرجاع [رقم القروب من قائمة .قروبات]');
    return true;
  }

  const idx = parseInt(m[1], 10);
  // جلب القائمة من الكاشات المتاحة في البوت
  let list = [];
  try {
    if (typeof HOOKS.GROUP_LIST === 'function') list = HOOKS.GROUP_LIST() || [];
    else if (typeof HOOKS.GROUP_LIST === 'object' && HOOKS.GROUP_LIST) list = HOOKS.GROUP_LIST;
    if (!list.length && typeof HOOKS.fahsList === 'function') {
      const fl = HOOKS.fahsList();
      if (fl && fl.jids) list = fl.jids.map((jid, i) => ({ jid, name: (fl.names && fl.names[i]) || jid }));
    }
  } catch (e) {}

  if (!list.length) {
    await send('❌ قائمة القروبات غير متاحة. اكتب .قروبات أولاً ثم أعد المحاولة.');
    return true;
  }

  const target = list[idx - 1];
  if (!target) {
    await send('❌ رقم القروب غير موجود في القائمة.');
    return true;
  }

  const groupJid = target.jid || target.id || target;
  const groupName = target.name || target.subject || groupJid;

  await send(`⏳ جاري إرسال طلب مراجعة للقروب: ${groupName} ...`);

  const res = await appealGroup(sock, groupJid, 'Group suspended by mistake');

  let msg = '';
  if (res.ok) {
    msg = `✅ تم إرسال طلب المراجعة بنجاح.\n🏷️ القروب: ${groupName}\n🆔 المعرف: ${groupJid}\n⚙️ الطريقة: ${res.method}`;
    if (res.result && res.result.success !== undefined) msg += `\n📌 النتيجة: ${JSON.stringify(res.result).slice(0, 200)}`;
  } else {
    msg = `⚠️ تعذر إرسال الاستئناف برمجياً.\n🏷️ القروب: ${groupName}\n📌 السبب: ${res.error || 'خطأ غير معروف'}`;
  }
  await send(msg);

  const ctrl = getControlGroup();
  if (ctrl && from !== ctrl && sock) {
    try { await sock.sendMessage(ctrl, { text: `📋 نتيجة الاسترجاع من ${from}:\n\n${msg}` }); } catch (e) {}
  }
  return true;
}

module.exports = { init, appealGroup, handleAppealCommand };
