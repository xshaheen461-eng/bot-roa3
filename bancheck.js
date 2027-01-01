// bancheck.js — v4.4 (قنوات مباشرة + فحص واتساب مباشر /v2/exist + كشف تقييد)
const fs = require('fs');
const crypto = require('crypto');
const TTL = 5 * 60 * 1000, _cache = new Map();
const CH_FILE = 'channels_tracked.json', SELF_CH_FILE = 'self_channels.json';

let HOOKS = {};
let USER_CHANNELS = {}; // { num: Set }
let SELF_CHANNELS = new Set(); // @newsletter jids لرقم البوت
let _chDirty = false;

try {
  const r = JSON.parse(fs.readFileSync(CH_FILE, 'utf8'));
  for (const k in r) USER_CHANNELS[k] = new Set(r[k]);
} catch (e) {}
try {
  const arr = JSON.parse(fs.readFileSync(SELF_CH_FILE, 'utf8'));
  if (Array.isArray(arr)) SELF_CHANNELS = new Set(arr);
} catch (e) {}

const saveCh = () => {
  try {
    const o = {};
    for (const k in USER_CHANNELS) o[k] = [...USER_CHANNELS[k]];
    fs.writeFileSync(CH_FILE, JSON.stringify(o));
    fs.writeFileSync(SELF_CH_FILE, JSON.stringify([...SELF_CHANNELS]));
    _chDirty = false;
  } catch (e) {}
};
setInterval(() => { if (_chDirty) saveCh(); }, 20000);

const init = h => { HOOKS = Object.assign(HOOKS, h || {}); };
const jidNum = x => String(x || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
const normNum = n => String(n || '').replace(/[^0-9]/g, '');
function getSock(opts) {
  let s = (opts && opts.sock) || HOOKS.sock || null;
  if (typeof s === 'function') s = s();
  return s;
}

// تسجيل قناة من رسائل القنوات الواردة لرقم البوت
function trackNewsletterJid(jid) {
  try {
    const s = String(jid || '');
    if (!s.endsWith('@newsletter')) return;
    if (!SELF_CHANNELS.has(s)) {
      SELF_CHANNELS.add(s);
      _chDirty = true;
    }
  } catch (e) {}
}

// تسجيل قنوات من الرسائل المحوّلة/روابط القنوات لأي عضو
function trackChannelsFromMessage(sender, msg, remoteJid) {
  try {
    if (String(remoteJid || '').endsWith('@newsletter')) {
      trackNewsletterJid(remoteJid);
      return;
    }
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

// قراءة القنوات المباشرة لرقم البوت من واتساب
async function fetchRealChannelIds(sock) {
  if (!sock) return { ok: false, ids: new Set(), source: 'لا يوجد اتصال' };

  // 1) دوال Baileys الحديثة إن وجدت
  try {
    if (typeof sock.newsletterSubscribed === 'function') {
      const list = await sock.newsletterSubscribed();
      if (Array.isArray(list)) {
        const ids = new Set();
        for (const it of list) {
          const id = it?.id || it?.jid || (typeof it === 'string' ? it : '');
          if (id) ids.add(String(id).endsWith('@newsletter') ? String(id) : String(id) + '@newsletter');
        }
        if (ids.size) return { ok: true, ids, source: 'مباشر من واتساب (newsletterSubscribed)' };
      }
    }
    if (sock.newsletter && typeof sock.newsletter.subscribed === 'function') {
      const list = await sock.newsletter.subscribed();
      if (Array.isArray(list)) {
        const ids = new Set();
        for (const it of list) {
          const id = it?.id || it?.jid || (typeof it === 'string' ? it : '');
          if (id) ids.add(String(id).endsWith('@newsletter') ? String(id) : String(id) + '@newsletter');
        }
        if (ids.size) return { ok: true, ids, source: 'مباشر من واتساب (newsletter.subscribed)' };
      }
    }
  } catch (e) {}

  // 2) استعلام IQ مباشر (تم إصلاح @ الزائدة في to)
  const variants = [
    { xmlns: 'newsletter', tag: 'newsletter_subscribed' },
    { xmlns: 'w:newsletter', tag: 'newsletter_subscribed' },
    { xmlns: 'newsletter', tag: 'subscribed' },
    { xmlns: 'w:newsletter', tag: 'subscribed' },
    { xmlns: 'urn:xmpp:whatsapp:newsletter', tag: 'newsletter_subscribed' }
  ];
  for (const v of variants) {
    try {
      const res = await sock.query({
        tag: 'iq',
        attrs: { to: 's.whatsapp.net', type: 'get', xmlns: v.xmlns },
        content: [{ tag: v.tag, attrs: {} }]
      }, 8000);
      const ids = new Set();
      const walk = node => {
        if (!node) return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node.tag === 'newsletter' && node.attrs) {
          const id = node.attrs.id || node.attrs.jid || node.attrs.server_id;
          if (id) ids.add(String(id).endsWith('@newsletter') ? String(id) : String(id) + '@newsletter');
        }
        if (node.content) walk(node.content);
      };
      walk(res);
      if (ids.size) return { ok: true, ids, source: `مباشر من واتساب (${v.xmlns})` };
    } catch (e) {}
  }
  return { ok: false, ids: new Set(), source: 'فشل استعلام القنوات المباشر' };
}

async function getChannelCount(num, sock, isSelf) {
  const s = jidNum(num);
  if (isSelf) {
    const real = await fetchRealChannelIds(sock);
    const all = new Set([...(real.ids || []), ...SELF_CHANNELS]);
    if (all.size > 0) {
      return { count: all.size, source: real.ok ? real.source : 'مرصود من رسائل القنوات + استعلام واتساب', real: real.ok };
    }
    return { count: 0, source: real.source, real: false };
  }
  return {
    count: USER_CHANNELS[s]?.size || 0,
    source: 'مرصود بالبوت فقط (بدون أسماء)',
    real: false
  };
}

// كشف تقييد رقم البوت نفسه من واتساب
async function fetchSelfRestriction(sock) {
  try {
    if (sock && typeof sock.fetchAccountReachoutTimelock === 'function') {
      const lock = await sock.fetchAccountReachoutTimelock();
      if (lock && lock.isActive) {
        const until = lock.timeEnforcementEnds
          ? new Date(Number(lock.timeEnforcementEnds) * 1000).toLocaleString('en-GB')
          : 'غير محدد';
        return { restricted: true, label: `⚠️ مقيد حالياً من بدء محادثات جديدة حتى ${until}` };
      }
    }
  } catch (e) {}
  return { restricted: false, label: '' };
}

// تقسيم الرقم إلى كود دولة + الرقم
function splitCC(num) {
  const n = normNum(num);
  const codes = ['218','966','971','20','212','213','216','249','965','974','973','968','967','962','961','964','963','98','92','91','90','86','44','33','49','39','34','31','32','41','43','46','47','48','7','1'];
  for (const c of codes) {
    if (n.startsWith(c) && n.length > c.length + 5) {
      return { cc: c, inNum: n.slice(c.length) };
    }
  }
  return { cc: n.slice(0, 3), inNum: n.slice(3) };
}

// فحص مباشر لحالة الرقم من واتساب (/v2/exist)
async function checkExistV2(num) {
  try {
    const { cc, inNum } = splitCC(num);
    const res = await fetch('https://v.whatsapp.net/v2/exist', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'WhatsApp/2.24.10.79 Android/30'
      },
      body: JSON.stringify({
        cc, in: inNum,
        lg: 'en', lc: 'GB',
        id: crypto.randomBytes(16).toString('hex'),
        mistyped: '6', network_radio_type: '1', simnum: '1',
        simros_str: '', smoke_auth_key: '', type: 'android',
        pid: '', af: '', fdid: '', fid: '', hasp: '',
        account_type: '1', extexist: '1', external_source: 'WhatsApp'
      }),
      signal: AbortSignal.timeout(10000)
    });
    const d = await res.json().catch(() => null);
    if (!d) return { ok: false, error: 'HTTP ' + res.status };
    const st = String(d.status || '').toLowerCase();
    if (st === 'ok') {
      return {
        ok: true,
        banned: d.banned === true,
        registered: d.registered !== false,
        status: d.banned ? 'banned' : (d.registered === false ? 'not_registered' : 'active'),
        reason: d.reason || ''
      };
    }
    return { ok: false, error: d.reason || st || 'fail' };
  } catch (e) {
    return { ok: false, error: e.message || 'err' };
  }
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

  // 1) تسجيل واتساب
  let registered = null;
  try {
    const r = await sock?.onWhatsApp?.(jid);
    if (Array.isArray(r) && r[0]) registered = !!r[0].exists;
  } catch (e) {}

  // 2) /v2/exist المباشر
  const v2 = await checkExistV2(n);
  if (v2.ok) {
    if (v2.registered === false) registered = false;
    if (v2.registered === true && registered === null) registered = true;
  }

  // 3) تقييد رقم البوت
  const selfLock = isSelf ? await fetchSelfRestriction(sock) : { restricted: false, label: '' };

  // 4) الأجهزة المرتبطة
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

  let statusKey = 'active', statusLabel = '✅ نشط', isRestrictedNow = false;
  let directOk = v2.ok || registered !== null;

  if (v2.ok && v2.banned) {
    statusKey = 'banned'; statusLabel = '🚫 محظور (حسب واتساب)';
  } else if (v2.ok && v2.status === 'not_registered') {
    statusKey = 'not_registered'; statusLabel = '🚫 غير مسجل / محظور على واتساب';
  } else if (registered === false) {
    statusKey = 'not_registered'; statusLabel = '🚫 غير مسجل أو محظور على واتساب';
  } else if (selfLock.restricted) {
    statusKey = 'restricted'; statusLabel = selfLock.label; isRestrictedNow = true;
  } else if (banRec) {
    statusKey = 'flagged_history'; statusLabel = '⚠️ عليه سجل طرد/باند داخل البوت'; isRestrictedNow = true;
  } else if (registered === true || (v2.ok && v2.status === 'active')) {
    statusKey = 'active'; statusLabel = '✅ نشط (مسجل على واتساب)';
  } else {
    statusKey = 'active'; statusLabel = '✅ نشط حسب آخر فحص متاح';
  }

  // الخطر يبدأ من 0
  let risk = 0;
  if (statusKey === 'banned') risk += 75;
  if (statusKey === 'not_registered') risk += 50;
  if (isRestrictedNow) risk += 50;
  if (banRec) risk += 25;
  if (inBlack) risk += 25;
  if (isKnownBot) risk += 25;
  if (linkedDevices >= 1) risk += 10;
  if (isSelf && channels.count >= 30) risk += 10;
  if (inWhite) risk = Math.max(0, risk - 20);
  risk = Math.max(0, Math.min(100, risk));

  let reportPower = 'طبيعي / لا توجد إشارات خطر', reportsToBanGroup = 'يحتاج بلاغات كثيرة (10+)';
  if (risk >= 70) { reportPower = 'خطر عالٍ جداً'; reportsToBanGroup = '2 إلى 3 بلاغات'; }
  else if (risk >= 45) { reportPower = 'خطر عالٍ'; reportsToBanGroup = '3 إلى 5 بلاغات'; }
  else if (risk >= 20) { reportPower = 'خطر متوسط'; reportsToBanGroup = '6 إلى 9 بلاغات'; }

  const data = {
    ok: true, number: n, isSelf, registered, statusKey, statusLabel, isRestrictedNow,
    directOk, v2, selfLock, linkedDevices, channels,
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
    `🌐 الفحص المباشر: ${p.directOk ? 'نجح' : 'فشل'}${p.v2 && p.v2.error ? ' (' + p.v2.error + ')' : ''}`, '',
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

module.exports = {
  init, trackNewsletterJid, trackChannelsFromMessage,
  checkFullProfile, formatProfile, handleCommand, getChannelCount
};
