// bancheck.js — v4.1 (مختصر + إصلاح القنوات)
const fs = require('fs');
const TTL = 5 * 60 * 1000, _cache = new Map(), CH_FILE = 'channels_tracked.json';
const APIS = [
  { url: n => `https://checkban-api.vercel.app/api/checkban?number=+${n}`, method: 'GET' },
  { url: () => `https://inconnu-check-ban-api.onrender.com/check`, method: 'POST' },
  { url: () => `https://api.venomtechwrld.name.ng/check/status`, method: 'POST' }
];
let HOOKS = {}, USER_CHANNELS = {}, _chDirty = false;
try { const r = JSON.parse(fs.readFileSync(CH_FILE, 'utf8')); for (const k in r) USER_CHANNELS[k] = new Set(r[k]); } catch (e) {}
const saveCh = () => { try { const o = {}; for (const k in USER_CHANNELS) o[k] = [...USER_CHANNELS[k]]; fs.writeFileSync(CH_FILE, JSON.stringify(o)); _chDirty = false; } catch (e) {} };
setInterval(() => { if (_chDirty) saveCh(); }, 30000);

const init = h => { HOOKS = Object.assign(HOOKS, h || {}); };
const jidNum = x => String(x || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, ''); // يصلح مشكلة :12@s.whatsapp.net
const normNum = n => String(n || '').replace(/[^0-9]/g, '');

function trackChannelsFromMessage(sender, msg) {
  try {
    const s = jidNum(sender); if (!s || !msg) return;
    const u = HOOKS.unwrapMsg ? HOOKS.unwrapMsg(msg) : msg;
    const set = USER_CHANNELS[s] || (USER_CHANNELS[s] = new Set());
    for (const k in u) {
      const ci = u[k] && u[k].contextInfo;
      if (ci && ci.forwardedNewsletterMessageInfo) {
        set.add(String(ci.forwardedNewsletterMessageInfo.newsletterJid || ci.forwardedNewsletterMessageInfo.serverId || 'ch'));
        _chDirty = true;
      }
    }
    const txt = String(u.conversation || (u.extendedTextMessage && u.extendedTextMessage.text) || '');
    for (const m of txt.matchAll(/whatsapp\.com\/channel\/([A-Za-z0-9]+)/gi)) { set.add('link:' + m[1]); _chDirty = true; }
  } catch (e) {}
}

async function getChannelCount(num, sock) {
  const s = jidNum(num), myIds = [];
  if (sock && sock.user) { if (sock.user.id) myIds.push(jidNum(sock.user.id)); if (sock.user.lid) myIds.push(jidNum(sock.user.lid)); }
  if (HOOKS.OWNER_NUMBER) myIds.push(jidNum(HOOKS.OWNER_NUMBER));
  if (myIds.includes(s)) {
    if (sock && typeof sock.newsletterSubscribed === 'function') {
      try {
        const list = await sock.newsletterSubscribed();
        if (Array.isArray(list)) return { count: list.length, source: 'مباشر من واتساب' };
      } catch (e) { return { count: USER_CHANNELS[s]?.size || 0, source: 'فشل القراءة المباشرة: ' + (e.message || 'خطأ') }; }
    }
    return { count: USER_CHANNELS[s]?.size || 0, source: 'غير مدعوم في Baileys - من رصد البوت' };
  }
  return { count: USER_CHANNELS[s]?.size || 0, source: 'مرصود بالبوت (قنوات الآخرين غير متاحة)' };
}

async function fetchExternalBan(num) {
  const n = normNum(num);
  for (const api of APIS) {
    try {
      const opts = { method: api.method, headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) };
      if (api.method === 'POST') { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify({ number: '+' + n }); }
      const res = await fetch(api.url(n), opts); if (!res.ok) continue;
      const d = await res.json(), st = String(d?.status || d?.state || '').toLowerCase(), rsn = String(d?.reason || d?.message || '').toLowerCase();
      const banned = d?.banned === true || d?.isBanned === true || st === 'banned';
      const restricted = d?.restricted === true || ['restricted','blocked','rate_limited','temp_banned','temporary_ban'].includes(st);
      const active = d?.banned === false || d?.isBanned === false || ['active','ok','not_banned'].includes(st);
      if (banned || restricted) return { ok: true, banned: !!banned, restricted: !!restricted, status: st || (banned ? 'banned' : 'restricted'), reason: d?.reason || d?.banReason || d?.message || '' };
      if (active && !/fail|error|timeout/i.test(rsn)) return { ok: true, banned: false, restricted: false, status: 'active', reason: '' };
    } catch (e) {}
  }
  return { ok: false };
}

async function checkFullProfile(number, opts = {}) {
  const sock = opts.sock || HOOKS.sock || null, n = normNum(number);
  if (!n || n.length < 9) return { ok: false, error: 'رقم غير صالح' };
  const c = _cache.get(n); if (c && Date.now() - c.t < TTL && !opts.force) return { ...c.data, cached: true };

  const jid = n + '@s.whatsapp.net';
  let registered = null;
  try { const r = await sock?.onWhatsApp?.(jid); if (Array.isArray(r) && r[0]) registered = !!r[0].exists; } catch (e) {}
  const ext = await fetchExternalBan(n);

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

  const channels = await getChannelCount(n, sock);
  let statusKey = 'active', statusLabel = '✅ نشط (غير محظور حالياً)', isRestrictedNow = false;
  if (ext.ok && ext.banned) { statusKey = 'banned'; statusLabel = '🚫 محظور'; }
  else if (ext.ok && ext.restricted) { statusKey = 'restricted'; statusLabel = '⚠️ مقيد حالياً (Restricted / Temp Ban)'; isRestrictedNow = true; }
  else if (registered === false) { statusKey = 'not_registered'; statusLabel = '🚫 محظور أو غير مسجل على واتساب'; }
  else if (banRec) { statusKey = 'flagged_history'; statusLabel = '⚠️ نشط ظاهرياً لكن عليه سجل باند/بلاغات سابق'; isRestrictedNow = true; }

  let risk = 15;
  if (statusKey === 'banned') risk += 45;
  if (isRestrictedNow) risk += 40;
  if (banRec) risk += 25;
  if (inBlack) risk += 20;
  if (isKnownBot) risk += 25;
  if (linkedDevices >= 1) risk += 15;
  if (isGroupAdmin) risk += 10;
  if (groupsCount >= 3) risk += 10;
  if (savedName) risk += 5;
  if (channels.count >= 10) risk += 10;
  if (channels.count >= 30) risk += 10;
  if (inWhite) risk -= 20;
  risk = Math.max(0, Math.min(100, risk));

  let reportsToBanGroup = '7 إلى 12 بلاغ', reportPower = 'عادية';
  if (risk >= 75) { reportsToBanGroup = '2 إلى 3 بلاغات'; reportPower = 'قوية جداً (خطر تبنيد فوري)'; }
  else if (risk >= 50) { reportsToBanGroup = '4 إلى 6 بلاغات'; reportPower = 'قوية'; }
  else if (risk >= 30) { reportsToBanGroup = '6 إلى 9 بلاغات'; reportPower = 'متوسطة'; }

  const data = { ok: true, number: n, registered, statusKey, statusLabel, isRestrictedNow, ext, linkedDevices, channels, groupsCount, isGroupAdmin, name: savedName, inBlack, isKnownBot, inWhite, banRecord: banRec, lidMapped, risk, reportsToBanGroup, reportPower };
  _cache.set(n, { data, t: Date.now() });
  return data;
}

function formatProfile(p) {
  return [
    '『 🔎 تقرير الحساب الشامل 』', '',
    `📱 الرقم: +${p.number}`, p.name ? `👤 الاسم: ${p.name}` : '', p.lidMapped ? `🆔 LID: ${p.lidMapped}` : '',
    `📊 حالة الحساب: ${p.statusLabel}`, `⚠️ مقيد حالياً؟: ${p.isRestrictedNow ? 'نعم' : 'لا'}`, '',
    '📋 سجل البوت:',
    `• القائمة السوداء: ${p.inBlack ? 'نعم 🚫' : 'لا'} | بوت معروف: ${p.isKnownBot ? 'نعم 🤖' : 'لا'} | بيضاء: ${p.inWhite ? 'نعم ✅' : 'لا'}`,
    p.banRecord ? `• سجل باند سابق: ${p.banRecord.reason || 'غير محدد'} (${p.banRecord.group || '-'})` : '• سجل باند سابق: لا يوجد',
    `• القروبات: ${p.groupsCount}${p.isGroupAdmin ? ' (مشرف 👑)' : ''} | الأجهزة المرتبطة: ${p.linkedDevices}`,
    `📡 عدد القنوات المتابعة: ${p.channels.count} (${p.channels.source})`, '',
    `📈 قوة الخطر: ${p.risk}/100 | البلاغات: ${p.reportPower} | تبنيد القروب: ${p.reportsToBanGroup}`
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
  const { from, reply, sock } = opts, send = t => reply(from, t).catch(() => {});
  const targets = await resolveTargets(opts);
  if (!targets.length) return send('❌ حدد شخصاً بالمنشن/الرد/رقم أو أرسل الأمر بالخاص.') && true;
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

module.exports = { init, trackChannelsFromMessage, checkFullProfile, formatProfile, handleCommand, getChannelCount };
