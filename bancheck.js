// bancheck.js — v4.3 (عدد القنوات فقط بدون أسماء + خطر يبدأ من 0)
const fs = require('fs');
const TTL = 5 * 60 * 1000, _cache = new Map(), CH_FILE = 'channels_tracked.json';
const APIS = [
  { url: n => `https://checkban-api.vercel.app/api/checkban?number=${encodeURIComponent(n)}`, method: 'GET' },
  { url: () => `https://inconnu-check-ban-api.onrender.com/check`, method: 'POST' },
  { url: () => `https://api.venomtechwrld.name.ng/check/status`, method: 'POST' }
];
let HOOKS = {}, USER_CHANNELS = {}, _chDirty = false;
try { const r = JSON.parse(fs.readFileSync(CH_FILE, 'utf8')); for (const k in r) USER_CHANNELS[k] = new Set(r[k]); } catch (e) {}
const saveCh = () => { try { const o = {}; for (const k in USER_CHANNELS) o[k] = [...USER_CHANNELS[k]]; fs.writeFileSync(CH_FILE, JSON.stringify(o)); _chDirty = false; } catch (e) {} };
setInterval(() => { if (_chDirty) saveCh(); }, 30000);

const init = h => { HOOKS = Object.assign(HOOKS, h || {}); };
const jidNum = x => String(x || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
const normNum = n => String(n || '').replace(/[^0-9]/g, '');
function getSock(opts) { let s = (opts && opts.sock) || HOOKS.sock || null; if (typeof s === 'function') s = s(); return s; }

function trackChannelsFromMessage(sender, msg) {
  try {
    const s = jidNum(sender); if (!s || !msg) return;
    const u = HOOKS.unwrapMsg ? HOOKS.unwrapMsg(msg) : msg;
    const set = USER_CHANNELS[s] || (USER_CHANNELS[s] = new Set());
    for (const k in u) {
      const m = u[k] || {};
      const ci = m.contextInfo;
      if (ci && ci.forwardedNewsletterMessageInfo) {
        const id = ci.forwardedNewsletterMessageInfo.newsletterJid || ci.forwardedNewsletterMessageInfo.serverId || 'ch';
        set.add(String(id)); _chDirty = true;
      }
      if (m.newsletterJid) { set.add(String(m.newsletterJid)); _chDirty = true; }
    }
    const txt = String(u.conversation || (u.extendedTextMessage && u.extendedTextMessage.text) || '');
    for (const m of txt.matchAll(/whatsapp\.com\/channel\/([A-Za-z0-9]+)/gi)) {
      set.add('link:' + m[1]); _chDirty = true;
    }
  } catch (e) {}
}

async function fetchRealChannelCount(sock) {
  if (!sock) return { ok: false, count: 0, source: 'لا يوجد اتصال' };
  try {
    if (typeof sock.newsletterSubscribed === 'function') {
      const list = await sock.newsletterSubscribed();
      if (Array.isArray(list)) return { ok: true, count: list.length, source: 'مباشر من واتساب' };
    }
    if (sock.newsletter && typeof sock.newsletter.subscribed === 'function') {
      const list = await sock.newsletter.subscribed();
      if (Array.isArray(list)) return { ok: true, count: list.length, source: 'مباشر من واتساب' };
    }
  } catch (e) {}
  const variants = [
    { xmlns: 'newsletter', tag: 'newsletter_subscribed' },
    { xmlns: 'w:newsletter', tag: 'newsletter_subscribed' },
    { xmlns: 'newsletter', tag: 'subscribed' },
    { xmlns: 'w:newsletter', tag: 'subscribed' }
  ];
  for (const v of variants) {
    try {
      const res = await sock.query({
        tag: 'iq',
        attrs: { to: '@s.whatsapp.net', type: 'get', xmlns: v.xmlns },
        content: [{ tag: v.tag, attrs: {} }]
      }, 8000);
      const found = new Set();
      const walk = node => {
        if (!node) return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node.tag === 'newsletter' && node.attrs) {
          const id = node.attrs.id || node.attrs.jid || node.attrs.server_id;
          if (id) found.add(String(id));
        }
        if (node.content) walk(node.content);
      };
      walk(res);
      if (found.size) return { ok: true, count: found.size, source: 'مباشر من واتساب' };
    } catch (e) {}
  }
  return { ok: false, count: 0, source: 'تعذر قراءة القنوات من واتساب' };
}

async function getChannelCount(num, sock, isSelf) {
  const s = jidNum(num);
  if (isSelf) {
    const real = await fetchRealChannelCount(sock);
    if (real.ok) return { count: real.count, source: real.source, real: true };
    return { count: USER_CHANNELS[s]?.size || 0, source: real.source + ' — البديل من رصد البوت', real: false };
  }
  // لباقي الأرقام: العدد فقط (بدون أسماء) من الرصد
  return { count: USER_CHANNELS[s]?.size || 0, source: 'مرصود بالبوت فقط (واتساب لا يعطي قنوات الآخرين)', real: false };
}

async function fetchSelfRestriction(sock) {
  try {
    if (sock && typeof sock.fetchAccountReachoutTimelock === 'function') {
      const lock = await sock.fetchAccountReachoutTimelock();
      if (lock && lock.isActive) {
        const until = lock.timeEnforcementEnds ? new Date(Number(lock.timeEnforcementEnds) * 1000).toLocaleString('en-GB') : 'غير محدد';
        return { restricted: true, label: `⚠️ مقيد من بدء محادثات جديدة حتى ${until}` };
      }
      return { restricted: false, label: '' };
    }
  } catch (e) {}
  return { restricted: false, label: '' };
}

async function fetchExternalBan(num) {
  const n = normNum(num), errors = [];
  for (const api of APIS) {
    try {
      const opts = { method: api.method, headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(9000) };
      if (api.method === 'POST') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify({ number: '+' + n });
      }
      const res = await fetch(api.url(n), opts);
      if (!res.ok) { errors.push(res.status); continue; }
      const d = await res.json();
      const st = String(d?.status || d?.state || '').toLowerCase();
      const rsn = String(d?.reason || d?.message || '').toLowerCase();
      if (/fail|error|timeout/i.test(rsn) && !d?.banned && !d?.isBanned) { errors.push('fail'); continue; }
      const banned = d?.banned === true || d?.isBanned === true || st === 'banned';
      const restricted = d?.restricted === true || ['restricted','blocked','rate_limited','temp_banned','temporary_ban'].includes(st);
      const active = d?.banned === false || d?.isBanned === false || ['active','ok','not_banned'].includes(st);
      if (banned || restricted) return { ok: true, banned: !!banned, restricted: !!restricted, status: st || (banned ? 'banned' : 'restricted'), reason: d?.reason || d?.banReason || d?.message || '' };
      if (active) return { ok: true, banned: false, restricted: false, status: 'active', reason: '' };
      errors.push('unknown');
    } catch (e) { errors.push(e.message || 'err'); }
  }
  return { ok: false, errors };
}

async function checkFullProfile(number, opts = {}) {
  const sock = getSock(opts), n = normNum(number);
  if (!n || n.length < 9) return { ok: false, error: 'رقم غير صالح' };
  const c = _cache.get(n);
  if (c && Date.now() - c.t < TTL && !opts.force) return { ...c.data, cached: true };

  const jid = n + '@s.whatsapp.net', myIds = [];
  if (sock?.user) {
    if (sock.user.id) myIds.push(jidNum(sock.user.id));
    if (sock.user.lid) myIds.push(jidNum(sock.user.lid));
  }
  if (HOOKS.OWNER_NUMBER) myIds.push(jidNum(HOOKS.OWNER_NUMBER));
  const isSelf = myIds.includes(n);

  let registered = null;
  try {
    const r = await sock?.onWhatsApp?.(jid);
    if (Array.isArray(r) && r[0]) registered = !!r[0].exists;
  } catch (e) {}

  const ext = await fetchExternalBan(n);
  const selfLock = isSelf ? await fetchSelfRestriction(sock) : { restricted: false, label: '' };

  let linkedDevices = 0;
  try {
    const list = await sock?.getUSyncDevices?.([jid], false, false);
    linkedDevices = new Set((list || []).filter(d => String(d.user) === n && !['0','99'].includes(String(d.device))).map(d => String(d.device))).size;
  } catch (e) {}

  const banRec = HOOKS.BAN_REASONS?.[n] || null;
  const inBlack = !!(HOOKS.blackList?.map(normNum).includes(n));
  const isKnownBot = !!(HOOKS.knownBots?.map(normNum).includes(n));
  const inWhite = !!(HOOKS.whiteList?.map(normNum).includes(n));
  const savedName = HOOKS.NAMES?.[n] || '';
  const lidMapped = HOOKS.lidMap ? Object.keys(HOOKS.lidMap).find(k => normNum(HOOKS.lidMap[k]) === n) : '';

  let groupsCount = 0, isGroupAdmin = false;
  for (const gjid in (HOOKS.META_CACHE || {})) {
    const g = HOOKS.META_CACHE[gjid]?.m; if (!g?.participants) continue;
    const p = g.participants.find(x => normNum(x.id) === n || (x.phoneNumber && normNum(x.phoneNumber) === n) || (x.lid && normNum(x.lid) === n));
    if (p) { groupsCount++; if (p.admin) isGroupAdmin = true; }
  }

  const channels = await getChannelCount(n, sock, isSelf);

  let statusKey = 'active', statusLabel = '✅ نشط (مسجل على واتساب، لا يوجد دليل حظر)', isRestrictedNow = false;
  if (ext.ok && ext.banned) { statusKey = 'banned'; statusLabel = '🚫 محظور (حسب واجهة الفحص)'; }
  else if (ext.ok && ext.restricted) { statusKey = 'restricted'; statusLabel = '⚠️ مقيد حالياً (حسب واجهة الفحص)'; isRestrictedNow = true; }
  else if (selfLock.restricted) { statusKey = 'restricted'; statusLabel = selfLock.label; isRestrictedNow = true; }
  else if (registered === false) { statusKey = 'not_registered'; statusLabel = '🚫 محظور أو غير مسجل على واتساب'; }
  else if (banRec) { statusKey = 'flagged_history'; statusLabel = '⚠️ عليه سجل طرد/باند داخل البوت'; isRestrictedNow = true; }
  else if (!ext.ok) {
    statusLabel = registered === true
      ? '✅ نشط على واتساب (الواجهات الخارجية فشلت — لا يعني عدم وجود تقييد)'
      : '❓ تعذر الفحص الخارجي';
  }

  // الخطر يبدأ من 0 — لا توجد نقاط وهمية للجميع
  let risk = 0;
  if (statusKey === 'banned') risk += 70;
  if (ext.ok && ext.restricted) risk += 55;
  if (selfLock.restricted) risk += 55;
  if (registered === false) risk += 45;
  if (banRec) risk += 25;
  if (inBlack) risk += 25;
  if (isKnownBot) risk += 25;
  if (linkedDevices >= 1) risk += 10;
  if (isSelf && channels.real && channels.count >= 30) risk += 10;
  if (inWhite) risk = Math.max(0, risk - 20);
  risk = Math.max(0, Math.min(100, risk));

  let reportPower = 'طبيعي / لا توجد إشارات خطر', reportsToBanGroup = 'يحتاج بلاغات كثيرة (10+)';
  if (risk >= 70) { reportPower = 'خطر عالٍ جداً'; reportsToBanGroup = '2 إلى 3 بلاغات'; }
  else if (risk >= 45) { reportPower = 'خطر عالٍ'; reportsToBanGroup = '3 إلى 5 بلاغات'; }
  else if (risk >= 20) { reportPower = 'خطر متوسط'; reportsToBanGroup = '6 إلى 9 بلاغات'; }

  const data = {
    ok: true, number: n, isSelf, registered, statusKey, statusLabel, isRestrictedNow,
    extOk: ext.ok, extErrors: ext.errors || [], selfLock, linkedDevices, channels,
    groupsCount, isGroupAdmin, name: savedName, inBlack, isKnownBot, inWhite,
    banRecord: banRec, lidMapped, risk, reportsToBanGroup, reportPower
  };
  _cache.set(n, { data, t: Date.now() });
  return data;
}

function formatProfile(p) {
  return [
    '『 🔎 تقرير الحساب الشامل 』', '',
    `📱 الرقم: +${p.number}${p.isSelf ? ' (رقم البوت/المالك)' : ''}`,
    p.name ? `👤 الاسم: ${p.name}` : '',
    p.lidMapped ? `🆔 LID: ${p.lidMapped}` : '',
    `📊 حالة الحساب: ${p.statusLabel}`,
    `⚠️ مقيد حالياً؟: ${p.isRestrictedNow ? 'نعم' : 'لا'}`, '',
    '📋 سجل البوت:',
    `• أسود: ${p.inBlack ? 'نعم 🚫' : 'لا'} | بوت معروف: ${p.isKnownBot ? 'نعم 🤖' : 'لا'} | أبيض: ${p.inWhite ? 'نعم ✅' : 'لا'}`,
    p.banRecord ? `• سجل باند سابق: ${p.banRecord.reason || 'غير محدد'} (${p.banRecord.group || '-'})` : '• سجل باند سابق: لا يوجد',
    `• القروبات: ${p.groupsCount}${p.isGroupAdmin ? ' (مشرف 👑)' : ''} | أجهزة مرتبطة: ${p.linkedDevices}`,
    `📡 عدد القنوات المتابعة: ${p.channels.count} (${p.channels.source})`,
    `🌐 الفحص الخارجي: ${p.extOk ? 'نجح' : 'فشل (' + (p.extErrors.join(',') || 'لا رد') + ')'}`, '',
    `📈 قوة الخطر: ${p.risk}/100 | التقييم: ${p.reportPower} | تبنيد القروب: ${p.reportsToBanGroup}`
  ].filter(Boolean).join('\n');
}

async function resolveTargets({ from, text, ctx, quotedParticipant, msg }) {
  const nums = [], add = x => { const n = jidNum(x); if (n.length >= 9 && !nums.includes(n)) nums.push(n); };
  if (HOOKS.extractAllNumbers) for (const n of HOOKS.extractAllNumbers(text || '')) add(n);
  for (const j of (ctx?.mentionedJid || [])) { add(j); if (HOOKS.lidMap?.[jidNum(j)]) add(HOOKS.lidMap[jidNum(j)]); }
  if (quotedParticipant) { add(quotedParticipant); if (HOOKS.lidMap?.[jidNum(quotedParticipant)]) add(HOOKS.lidMap[jidNum(quotedParticipant)]); }
  if (!nums.length && from && !String(from).endsWith('@g.us')) { add(from); if (HOOKS.lidMap?.[jidNum(from)]) add(HOOKS.lidMap[jidNum(from)]); }
  if (!nums.length && msg?.key?.participant) add(msg.key.participant);
  return nums;
}

async function handleCommand(opts) {
  const { from, reply } = opts, sock = getSock(opts), send = t => reply(from, t).catch(() => {});
  const targets = await resolveTargets(opts);
  if (!targets.length) { await send('❌ حدد شخصاً بالمنشن/الرد/رقم أو أرسل الأمر بالخاص.'); return true; }
  for (const num of targets.slice(0, 3)) {
    await send(`⏳ جاري الفحص الشامل عن +${num} ...`);
    const p = await checkFullProfile(num, { sock, force: true });
    if (!p.ok) { await send(`❌ فشل الفحص عن +${num}: ${p.error}`); continue; }
    const txt = formatProfile(p);
    await send(txt);
    if (HOOKS.CONTROL_GROUP && from !== HOOKS.CONTROL_GROUP) {
      try { await sock.sendMessage(HOOKS.CONTROL_GROUP, { text: `📋 نتيجة فحص من ${from}:\n\n${txt}` }); } catch (e) {}
    }
  }
  return true;
}

module.exports = { init, trackChannelsFromMessage, checkFullProfile, formatProfile, handleCommand, getChannelCount, fetchRealChannelCount };
