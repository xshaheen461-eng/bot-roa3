// bancheck.js — v6.0 (فحص شامل للكل: تسجيل + أجهزة مرتبطة + قنوات + تقييد + سجل)
const fs = require('fs');
const crypto = require('crypto');
const CH_FILE = 'channels_tracked.json';
const SUBSCRIBED_QUERY = '6388546374527196';
const _cache = new Map(), TTL = 5 * 60 * 1000;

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

function trackNewsletterJid() {}

function trackChannelsFromMessage(sender, msg) {
  try {
    const s = jidNum(sender);
    if (!s || !msg) return;
    const u = HOOKS.unwrapMsg ? HOOKS.unwrapMsg(msg) : msg;
    const set = USER_CHANNELS[s] || (USER_CHANNELS[s] = new Set());
    for (const k in u) {
      const info = u[k] && u[k].contextInfo && u[k].contextInfo.forwardedNewsletterMessageInfo;
      if (info && info.newsletterJid) { set.add(String(info.newsletterJid)); dirty = true; }
      if (u[k] && u[k].newsletterJid) { set.add(String(u[k].newsletterJid)); dirty = true; }
    }
    const txt = String(u.conversation || (u.extendedTextMessage && u.extendedTextMessage.text) || '');
    for (const m of txt.matchAll(/whatsapp\.com\/channel\/([A-Za-z0-9]+)/gi)) { set.add('link:' + m[1]); dirty = true; }
  } catch (e) {}
}

async function fetchMyChannelCount(sock) {
  try {
    const id = typeof sock.generateMessageTag === 'function' ? sock.generateMessageTag() : crypto.randomBytes(8).toString('hex');
    const res = await sock.query({
      tag: 'iq',
      attrs: { id, type: 'get', to: '@s.whatsapp.net', xmlns: 'w:mex' },
      content: [{ tag: 'query', attrs: { query_id: SUBSCRIBED_QUERY }, content: Buffer.from(JSON.stringify({ variables: {} })) }]
    }, 10000);
    const node = (res.content || []).find((c) => c.tag === 'result');
    if (!node) return null;
    const body = JSON.parse(Buffer.from(node.content).toString());
    const list = body && body.data && body.data.xwa2_newsletter_subscribed;
    return Array.isArray(list) ? list.length : null;
  } catch (e) { return null; }
}

async function getChannelCount(num, sock, isSelf) {
  const n = jidNum(num);
  if (isSelf) {
    const c = await fetchMyChannelCount(sock);
    return { count: c, source: c === null ? 'تعذرت القراءة' : 'من واتساب مباشرة' };
  }
  return { count: (USER_CHANNELS[n] || new Set()).size, source: 'مرصود بالبوت' };
}

function splitCC(num) {
  const n = jidNum(num);
  const codes = ['218','966','971','20','212','213','216','249','965','974','973','968','967','962','961','964','963','98','92','91','90','86','48','49','44','33','39','34','31','32','41','43','46','47','7','1'];
  for (const c of codes) if (n.startsWith(c) && n.length > c.length + 5) return { cc: c, inNum: n.slice(c.length) };
  return { cc: n.slice(0, 3), inNum: n.slice(3) };
}

async function checkV2(num) {
  try {
    const { cc, inNum } = splitCC(num);
    const params = {
      cc, in: inNum, lg: 'en', lc: 'GB', id: crypto.randomBytes(16).toString('hex'),
      mistyped: '6', network_radio_type: '1', simnum: '1', simros_str: '',
      smoke_auth_key: '', type: 'android', pid: '', af: '', fdid: '', fid: '', hasp: '',
      account_type: '1', extexist: '1', external_source: 'WhatsApp'
    };
    const res = await fetch('https://v.whatsapp.net/v2/exist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'WhatsApp/2.24.10.79 Android/30' },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(8000)
    });
    const d = await res.json().catch(() => null);
    if (!d) return { ok: false };
    const st = String(d.status || '').toLowerCase();
    if (st === 'ok') {
      const banned = d.banned === true;
      const registered = d.registered !== false;
      return { ok: true, banned, registered, restricted: false, status: banned ? 'banned' : (registered ? 'active' : 'not_registered'), reason: d.reason || '' };
    }
    return { ok: false, error: d.reason || st || 'fail' };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function getDevicesInfo(sock, n) {
  let primary = false, linked = 0, ok = false;
  try {
    const list = await sock.getUSyncDevices([n + '@s.whatsapp.net'], false, false);
    const mine = (list || []).filter(d => String(d.user) === n);
    ok = mine.length > 0;
    const linkedSet = new Set();
    for (const d of mine) {
      const dev = String(d.device || '0');
      if (dev === '0') primary = true;
      else if (dev !== '99') linkedSet.add(dev);
    }
    linked = linkedSet.size;
  } catch (e) {}
  return { ok, primary, linked };
}

async function checkFullProfile(number, opts = {}) {
  const sock = getSock(opts), n = jidNum(number);
  if (!n || n.length < 9) return { ok: false, error: 'رقم غير صالح' };
  const c = _cache.get(n);
  if (c && Date.now() - c.t < TTL && !opts.force) return { ...c.data, cached: true };

  const me = sock && sock.user ? [jidNum(sock.user.id), jidNum(sock.user.lid)] : [];
  if (HOOKS.OWNER_NUMBER) me.push(jidNum(HOOKS.OWNER_NUMBER));
  const isSelf = me.includes(n);
  const jid = n + '@s.whatsapp.net';

  let registered = null;
  try {
    const r = await sock.onWhatsApp(jid);
    if (Array.isArray(r) && r[0]) registered = !!r[0].exists;
  } catch (e) {}

  const v2 = isSelf ? { ok: true, banned: false, registered: true, status: 'active', restricted: false } : await checkV2(n);
  if (v2.ok && v2.registered === false) registered = false;
  if (v2.ok && v2.registered === true && registered === null) registered = true;

  const dev = await getDevicesInfo(sock, n);

  let lock = null;
  if (isSelf && typeof sock.fetchAccountReachoutTimelock === 'function') {
    try { lock = await sock.fetchAccountReachoutTimelock(); } catch (e) {}
  }

  let pfp = false, about = false, business = false;
  try { pfp = !!(await sock.profilePictureUrl(jid, 'image').catch(() => null)); } catch (e) {}
  try { const s = await sock.fetchStatus(jid).catch(() => null); about = !!(s && (s.status || String(s).trim())); } catch (e) {}
  try { if (typeof sock.getBusinessProfile === 'function') { const b = await sock.getBusinessProfile(jid).catch(() => null); business = !!(b && (b.description || b.category || b.email)); } } catch (e) {}

  let groupsCount = 0, isGroupAdmin = false;
  for (const gjid in (HOOKS.META_CACHE || {})) {
    const g = HOOKS.META_CACHE[gjid] && HOOKS.META_CACHE[gjid].m;
    if (!g || !g.participants) continue;
    const p = g.participants.find(x => jidNum(x.id) === n || (x.phoneNumber && jidNum(x.phoneNumber) === n) || (x.lid && jidNum(x.lid) === n));
    if (p) { groupsCount++; if (p.admin) isGroupAdmin = true; }
  }

  const banRecord = (HOOKS.BAN_REASONS && HOOKS.BAN_REASONS[n]) || null;
  const inBlack = has(HOOKS.blackList, n);
  const inWhite = has(HOOKS.whiteList, n);
  const isKnownBot = has(HOOKS.knownBots, n);
  const name = (HOOKS.NAMES && HOOKS.NAMES[n]) || '';
  const lidMapped = HOOKS.lidMap ? Object.keys(HOOKS.lidMap).find(k => jidNum(HOOKS.lidMap[k]) === n) : '';

  const channels = await getChannelCount(n, sock, isSelf);

  let statusKey = 'active', statusLabel = '✅ نشط', isRestrictedNow = false;
  if (isSelf) {
    statusKey = 'active'; statusLabel = '✅ غير محظور (البوت متصل به الآن)';
    if (lock && lock.isActive) { statusKey = 'restricted'; statusLabel = '⚠️ مقيد من بدء محادثات جديدة'; isRestrictedNow = true; }
  } else if (v2.ok && v2.banned) {
    statusKey = 'banned'; statusLabel = '🚫 محظور (حسب واتساب)';
  } else if (v2.ok && v2.status === 'not_registered') {
    statusKey = 'not_registered'; statusLabel = '🚫 غير مسجل / محظور على واتساب';
  } else if (registered === false) {
    statusKey = 'not_registered'; statusLabel = '🚫 غير مسجل أو محظور على واتساب';
  } else if (v2.ok && v2.restricted) {
    statusKey = 'restricted'; statusLabel = '⚠️ مقيد / حظر مؤقت'; isRestrictedNow = true;
  } else if (banRecord) {
    statusKey = 'flagged_history'; statusLabel = '⚠️ عليه سجل طرد/بلاغ سابق بالبوت'; isRestrictedNow = true;
  } else if (registered === true || (v2.ok && v2.status === 'active')) {
    statusKey = 'active'; statusLabel = '✅ مسجل ونشط على واتساب';
  } else {
    statusKey = 'active'; statusLabel = '✅ نشط حسب المتاح';
  }

  let risk = 0;
  if (statusKey === 'banned') risk += 75;
  if (statusKey === 'not_registered') risk += 50;
  if (isRestrictedNow) risk += 50;
  if (banRecord) risk += 25;
  if (inBlack) risk += 25;
  if (isKnownBot) risk += 25;
  if (dev.linked >= 1) risk += Math.min(30, dev.linked * 15);
  if (isSelf && channels.count >= 30) risk += 10;
  if (isGroupAdmin) risk += 5;
  if (groupsCount >= 10) risk += 5;
  if (inWhite) risk = Math.max(0, risk - 20);
  risk = Math.max(0, Math.min(100, risk));

  let reportPower = 'طبيعي / لا توجد إشارات خطر', reportsToBanGroup = 'يحتاج بلاغات كثيرة (10+)';
  if (risk >= 70) { reportPower = 'خطر عالٍ جداً'; reportsToBanGroup = '2 إلى 3 بلاغات'; }
  else if (risk >= 45) { reportPower = 'خطر عالٍ'; reportsToBanGroup = '3 إلى 5 بلاغات'; }
  else if (risk >= 20) { reportPower = 'خطر متوسط'; reportsToBanGroup = '6 إلى 9 بلاغات'; }

  const data = {
    ok: true, number: n, isSelf, registered, statusKey, statusLabel, isRestrictedNow,
    v2Ok: v2.ok, v2Error: v2.error || '', lock, devices: dev,
    profile: { pfp, about, business }, channels,
    groupsCount, isGroupAdmin, name, inBlack, inWhite, isKnownBot, banRecord, lidMapped,
    risk, reportPower, reportsToBanGroup
  };
  _cache.set(n, { data, t: Date.now() });
  return data;
}

function formatProfile(p) {
  const lines = ['『 🔎 فحص الحساب 』', '', `📱 الرقم: +${p.number}${p.isSelf ? ' (رقم البوت)' : ''}`];
  if (p.isSelf) {
    lines.push('📊 الحظر: ✅ غير محظور (البوت متصل به الآن)');
    if (!p.lock) lines.push('⚠️ التقييد: تعذر فحصه');
    else if (p.lock.isActive) {
      const t = p.lock.timeEnforcementEnds ? new Date(Number(p.lock.timeEnforcementEnds) * 1000) : null;
      lines.push('⚠️ التقييد: مقيد من بدء محادثات جديدة' + (t && !isNaN(t) ? ' حتى ' + t.toLocaleString('en-GB') : ''));
    } else lines.push('⚠️ التقييد: لا يوجد تقييد على بدء المحادثات');
    lines.push(`📡 القنوات المتابعة: ${p.channels.count === null ? 'تعذرت القراءة' : p.channels.count}`);
  } else {
    lines.push(`📊 الحالة: ${p.statusLabel}`);
    if (p.registered === true) lines.push('📲 مسجل في واتساب: نعم');
    else if (p.registered === false) lines.push('📲 مسجل في واتساب: لا (محذوف/محظور/غير مسجل)');
    else lines.push('📲 مسجل في واتساب: تعذر');
    lines.push(`⚠️ مقيد حالياً؟: ${p.isRestrictedNow ? 'نعم / عليه إشارة' : 'لا توجد إشارة تقييد'}`);
    lines.push(`📱 الأجهزة المرتبطة: ${p.devices.linked} إضافية | الأساسي: ${p.devices.primary ? 'موجود' : 'غير ظاهر'}`);
    lines.push(`👤 صورة: ${p.profile.pfp ? 'نعم' : 'لا'} | نبذة: ${p.profile.about ? 'نعم' : 'لا'} | أعمال: ${p.profile.business ? 'نعم' : 'لا'}`);
    lines.push(`📡 القنوات المتابعة (مرصود): ${p.channels.count}`);
  }
  lines.push('', '📋 سجل البوت:');
  lines.push(p.banRecord ? `• طرد سابق: ${p.banRecord.reason || '-'} (${p.banRecord.group || '-'})` : '• طرد سابق: لا يوجد');
  lines.push(`• أسود: ${p.inBlack ? 'نعم 🚫' : 'لا'} | أبيض: ${p.inWhite ? 'نعم ✅' : 'لا'} | بوت معروف: ${p.isKnownBot ? 'نعم 🤖' : 'لا'}`);
  lines.push(`• القروبات: ${p.groupsCount}${p.isGroupAdmin ? ' (مشرف 👑)' : ''}`);
  lines.push('', `📈 قوة الخطر: ${p.risk}/100 | ${p.reportPower} | تبنيد القروب: ${p.reportsToBanGroup}`);
  return lines.join('\n');
}

async function isDangerous(number, opts) {
  const n = jidNum(number);
  const banRecord = HOOKS.BAN_REASONS && HOOKS.BAN_REASONS[n];
  const inBlack = has(HOOKS.blackList, n);
  if (banRecord || inBlack) return { dangerous: true, info: { label: 'عليه سجل طرد أو في القائمة السوداء' } };
  const sock = getSock(opts);
  if (sock) {
    const v2 = await checkV2(n);
    if (v2.ok && (v2.banned || v2.restricted)) return { dangerous: true, info: { label: v2.banned ? 'محظور' : 'مقيد' } };
    const dev = await getDevicesInfo(sock, n);
    if (dev.linked >= 2) return { dangerous: true, info: { label: 'أجهزة مرتبطة متعددة (' + dev.linked + ')' } };
  }
  return { dangerous: false, info: { label: 'طبيعي' } };
}

function resolveTargets({ from, text, ctx, quotedParticipant, msg }) {
  const out = [];
  const add = (j) => {
    let n = jidNum(j);
    if (!n) return;
    if (HOOKS.lidMap && HOOKS.lidMap[n]) n = jidNum(HOOKS.lidMap[n]);
    if (n.length >= 9 && !out.includes(n)) out.push(n);
  };
  if (ctx && ctx.mentionedJid) for (const j of ctx.mentionedJid) add(j);
  if (quotedParticipant) add(quotedParticipant);
  if (HOOKS.extractAllNumbers) for (const n of HOOKS.extractAllNumbers(text || '')) add(n);
  if (!out.length && from && !String(from).endsWith('@g.us')) add((msg && msg.key && msg.key.remoteJidAlt) || from);
  if (!out.length && msg && msg.key && msg.key.participant) add(msg.key.participant);
  return out;
}

async function handleCommand(opts) {
  const { from, reply } = opts;
  const sock = getSock(opts);
  const send = (t) => reply(from, t).catch(() => {});
  const targets = resolveTargets(opts);
  if (!targets.length) { await send('❌ منشن الشخص أو رد عليه أو اكتب رقمه، أو اكتب الأمر بالخاص.'); return true; }
  for (const num of targets.slice(0, 3)) {
    await send(`⏳ جاري الفحص عن +${num} ...`);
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

module.exports = { init, trackNewsletterJid, trackChannelsFromMessage, isDangerous, checkFullProfile, formatProfile, handleCommand, getChannelCount };
