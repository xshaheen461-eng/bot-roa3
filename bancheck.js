// bancheck.js — v5.0 (يعرض فقط ما يقدر يتأكد منه)
const fs = require('fs');
const CH_FILE = 'channels_tracked.json';
const SUBSCRIBED_QUERY = '6388546374527196'; // استعلام "القنوات المتابعة" (قد يغيره واتساب)

let HOOKS = {};
const USER_CHANNELS = {};
let dirty = false;
try {
  const r = JSON.parse(fs.readFileSync(CH_FILE, 'utf8'));
  for (const k in r) USER_CHANNELS[k] = new Set(r[k]);
} catch (e) {}
setInterval(() => {
  if (!dirty) return;
  try {
    const o = {};
    for (const k in USER_CHANNELS) o[k] = [...USER_CHANNELS[k]];
    fs.writeFileSync(CH_FILE, JSON.stringify(o));
    dirty = false;
  } catch (e) {}
}, 20000).unref();

const init = (h) => { Object.assign(HOOKS, h || {}); };
const jidNum = (x) => String(x || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
const getSock = (o) => { const s = (o && o.sock) || HOOKS.sock; return typeof s === 'function' ? s() : s; };
const has = (list, n) => !!(list && list.map(jidNum).includes(n));

function trackNewsletterJid() {} // رسالة قناة لا تعني بالضرورة متابعة، فالعد يجي من واتساب

function trackChannelsFromMessage(sender, msg) {
  try {
    const s = jidNum(sender);
    if (!s || !msg) return;
    const u = HOOKS.unwrapMsg ? HOOKS.unwrapMsg(msg) : msg;
    for (const k in u) {
      const info = u[k] && u[k].contextInfo && u[k].contextInfo.forwardedNewsletterMessageInfo;
      if (info && info.newsletterJid) {
        (USER_CHANNELS[s] || (USER_CHANNELS[s] = new Set())).add(String(info.newsletterJid));
        dirty = true;
      }
    }
  } catch (e) {}
}

// عدد القنوات التي يتابعها رقم البوت، من واتساب مباشرة
async function fetchMyChannelCount(sock) {
  try {
    const res = await sock.query({
      tag: 'iq',
      attrs: { id: sock.generateMessageTag(), type: 'get', to: '@s.whatsapp.net', xmlns: 'w:mex' },
      content: [{ tag: 'query', attrs: { query_id: SUBSCRIBED_QUERY }, content: Buffer.from(JSON.stringify({ variables: {} })) }]
    }, 10000);
    const node = (res.content || []).find((c) => c.tag === 'result');
    const body = JSON.parse(Buffer.from(node.content).toString());
    const list = body && body.data && body.data.xwa2_newsletter_subscribed;
    if (!Array.isArray(list)) throw new Error(JSON.stringify(body).slice(0, 200));
    return list.length;
  } catch (e) {
    console.log('bancheck channels:', e.message);
    return null;
  }
}

async function getChannelCount(num, sock, isSelf) {
  if (isSelf) {
    const n = await fetchMyChannelCount(sock);
    return { count: n, source: n === null ? 'تعذرت القراءة' : 'من واتساب مباشرة' };
  }
  const seen = (USER_CHANNELS[jidNum(num)] || new Set()).size;
  return { count: null, seen, source: 'واتساب لا يظهر قنوات الآخرين' };
}

async function checkFullProfile(number, opts = {}) {
  const sock = getSock(opts);
  const n = jidNum(number);
  if (!n || n.length < 9) return { ok: false, error: 'رقم غير صالح' };

  const me = sock && sock.user ? [jidNum(sock.user.id), jidNum(sock.user.lid)] : [];
  const isSelf = me.includes(n);

  let registered = null;
  if (!isSelf) {
    try {
      const r = await sock.onWhatsApp(n + '@s.whatsapp.net');
      if (Array.isArray(r)) registered = !!(r[0] && r[0].exists);
    } catch (e) {}
  }

  let lock = null; // يخص رقم البوت فقط
  if (isSelf && typeof sock.fetchAccountReachoutTimelock === 'function') {
    try { lock = await sock.fetchAccountReachoutTimelock(); } catch (e) {}
  }

  return {
    ok: true, number: n, isSelf, registered, lock,
    channels: await getChannelCount(n, sock, isSelf),
    banRecord: (HOOKS.BAN_REASONS && HOOKS.BAN_REASONS[n]) || null,
    inBlack: has(HOOKS.blackList, n),
    inWhite: has(HOOKS.whiteList, n),
    isKnownBot: has(HOOKS.knownBots, n)
  };
}

function formatProfile(p) {
  const lines = ['『 🔎 فحص الحساب 』', '', `📱 الرقم: +${p.number}${p.isSelf ? ' (رقم البوت)' : ''}`];
  if (p.isSelf) {
    lines.push('📊 الحظر: ✅ غير محظور (البوت متصل به الآن)');
    if (!p.lock) lines.push('⚠️ التقييد: تعذر فحصه');
    else if (p.lock.isActive) {
      const t = p.lock.timeEnforcementEnds ? new Date(p.lock.timeEnforcementEnds) : null;
      lines.push('⚠️ التقييد: مقيد من بدء محادثات جديدة' + (t && !isNaN(t) ? ' حتى ' + t.toLocaleString('en-GB') : ''));
    } else lines.push('⚠️ التقييد: لا يوجد تقييد على بدء المحادثات');
    lines.push(`📡 القنوات المتابعة: ${p.channels.count === null ? 'تعذرت القراءة' : p.channels.count}`);
  } else {
    if (p.registered === true) lines.push('📲 مسجل في واتساب: نعم');
    else if (p.registered === false) lines.push('📲 مسجل في واتساب: لا (محذوف أو محظور أو ما سجل أصلاً)');
    else lines.push('📲 مسجل في واتساب: تعذر الفحص');
    lines.push('ℹ️ الحظر المؤقت والتقييد والقنوات لرقم غيرك: ما أقدر أفحصها');
    if (p.channels.seen) lines.push(`📡 قنوات حوّل منها أمام البوت: ${p.channels.seen}`);
  }
  lines.push('', '📋 سجل البوت:');
  lines.push(p.banRecord ? `• طرد سابق: ${p.banRecord.reason || '-'} (${p.banRecord.group || '-'})` : '• طرد سابق: لا يوجد');
  lines.push(`• أسود: ${p.inBlack ? 'نعم 🚫' : 'لا'} | أبيض: ${p.inWhite ? 'نعم' : 'لا'} | بوت معروف: ${p.isKnownBot ? 'نعم' : 'لا'}`);
  return lines.join('\n');
}

// يستخدمها تنبيه مغادرة الأعضاء: يعتمد على سجل البوت فقط
async function isDangerous(number) {
  const n = jidNum(number);
  const dangerous = !!((HOOKS.BAN_REASONS && HOOKS.BAN_REASONS[n]) || has(HOOKS.blackList, n));
  return { dangerous, info: { label: 'عليه سجل طرد أو في القائمة السوداء' } };
}

function resolveTargets({ from, text, ctx, quotedParticipant, msg }) {
  const map = (jid) => { const n = jidNum(jid); return (HOOKS.lidMap && HOOKS.lidMap[n]) || n; };
  const tagged = (ctx && ctx.mentionedJid && ctx.mentionedJid[0]) || (ctx && ctx.quotedMessage && quotedParticipant);
  if (tagged) return [map(tagged)];
  const typed = HOOKS.extractAllNumbers ? HOOKS.extractAllNumbers(text || '') : [];
  if (typed.length) return typed;
  if (from && !String(from).endsWith('@g.us')) return [map((msg && msg.key && msg.key.remoteJidAlt) || from)];
  return [];
}

async function handleCommand(opts) {
  const { from, reply } = opts;
  const sock = getSock(opts);
  const send = (t) => reply(from, t).catch(() => {});
  const targets = resolveTargets(opts);
  if (!targets.length) { await send('❌ منشن الشخص أو رد عليه أو اكتب رقمه، أو اكتب الأمر بالخاص.'); return true; }
  for (const num of targets.slice(0, 3)) {
    const p = await checkFullProfile(num, { sock });
    await send(p.ok ? formatProfile(p) : `❌ فشل الفحص عن +${num}: ${p.error}`);
  }
  return true;
}

module.exports = {
  init, trackNewsletterJid, trackChannelsFromMessage, isDangerous,
  checkFullProfile, formatProfile, handleCommand, getChannelCount
};
