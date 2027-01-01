// bancheck.js — v7.0 (فحص شامل لكل رقم + تصنيف مفنش/قوي/عادي)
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

function trackChannelsFromMessage(sender, msg, remoteJid) {
  try {
    if (remoteJid && String(remoteJid).endsWith('@newsletter')) return;
    const s = jidNum(sender);
    if (!s || !msg) return;
    const u = HOOKS.unwrapMsg ? HOOKS.unwrapMsg(msg) : msg;
    const set = USER_CHANNELS[s] || (USER_CHANNELS[s] = new Set());
    for (const k in u) {
      const m = u[k] || {};
      const info = m.contextInfo && m.contextInfo.forwardedNewsletterMessageInfo;
      if (info && info.newsletterJid) { set.add(String(info.newsletterJid)); dirty = true; }
      if (m.newsletterJid) { set.add(String(m.newsletterJid)); dirty = true; }
    }
    const txt = String(u.conversation || (u.extendedTextMessage && u.extendedTextMessage.text) || '');
    for (const m of txt.matchAll(/whatsapp\.com\/channel\/([A-Za-z0-9]+)/gi)) { set.add('link:' + m[1]); dirty = true; }
  } catch (e) {}
}

async function fetchMyChannelCount(sock) {
  try {
    const id = (sock && typeof sock.generateMessageTag === 'function')
      ? sock.generateMessageTag()
      : crypto.randomBytes(8).toString('hex');
    const res = await sock.query({
      tag: 'iq',
      attrs: { id, type: 'get', to: '@s.whatsapp.net', xmlns: 'w:mex' },
      content: [{ tag: 'query', attrs: { query_id: SUBSCRIBED_QUERY }, content: Buffer.from(JSON.stringify({ variables: {} })) }]
    }, 10000);
    const node = (res.content || []).find((c) => c.tag === 'result');
    if (!node) return null;
    const raw = Buffer.isBuffer(node.content) ? node.content.toString() : String(node.content || '');
    const body = JSON.parse(raw);
    const list = body && body.data && body.data.xwa2_newsletter_subscribed;
    return Array.isArray(list) ? list.length : null;
  } catch (e) {
    console.log('bancheck channels:', e.message);
    return null;
  }
}

async function getChannelCount(num, sock, isSelf) {
  const n = jidNum(num);
  const tracked = (USER_CHANNELS[n] || new Set()).size;
  if (isSelf) {
    const c = await fetchMyChannelCount(sock);
    return { count: c === null ? tracked : c, tracked, source: c === null ? 'مرصود (تعذر المباشر)' : 'مباشر من واتساب' };
  }
  return { count: tracked, tracked, source: 'مرصود من القنوات/الروابط' };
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
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'WhatsApp/2.24.10.79 Android/30',
        'Accept': '*/*'
      },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(8000)
    });
    const d = await res.json().catch(() => null);
    if (!d) return { ok: false, error: 'HTTP ' + res.status };
    const st = String(d.status || '').toLowerCase();
    if (st === 'ok') {
      const banned = d.banned === true || String(d.banned) === 'true';
      const registered = d.registered !== false && String(d.registered) !== 'false';
      return { ok: true, banned, registered, restricted: false, status: banned ? 'banned' : (registered ? 'active' : 'not_registered'), reason: d.reason || '' };
    }
    return { ok: false, error: d.reason || st || 'fail' };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function getDevicesInfo(sock, n) {
  let primary = false, linked = 0, ok = false;
  try {
    const list = await sock.getUSyncDevices([n + '@s.whatsapp.net'], false, false);
    const mine = (list || []).filter(d => String(d.user) === n || jidNum(d.user) === n || jidNum(d.jid) === n);
    ok = mine.length > 0;
    const linkedSet = new Set();
    for (const d of mine) {
      const dev = String(d.device ?? '0');
      if (dev === '0' || dev === '' || dev === 'undefined') primary = true;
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

  const me = [];
  if (sock && sock.user) {
    if (sock.user.id) me.push(jidNum(sock.user.id));
    if (sock.user.lid) me.push(jidNum(sock.user.lid));
  }
  if (HOOKS.OWNER_NUMBER) me.push(jidNum(HOOKS.OWNER_NUMBER));
  const isSelf = me.includes(n);
  const jid = n + '@s.whatsapp.net';

  let registered = null;
  try {
    const r = await sock.onWhatsApp(jid);
    if (Array.isArray(r) && r[0]) registered = !!r[0].exists;
  } catch (e) {}

  const v2 = isSelf ? { ok: true, banned: false, registered: true, status: 'active' } : await checkV2(n);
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

  let groupsCount = 0, isGroupAdmin = false, username = '';
  for (const gjid in (HOOKS.META_CACHE || {})) {
    const g = HOOKS.META_CACHE[gjid] && HOOKS.META_CACHE[gjid].m;
    if (!g || !g.participants) continue;
    const p = g.participants.find(x =>
      jidNum(x.id) === n || (x.phoneNumber && jidNum(x.phoneNumber) === n) || (x.lid && jidNum(x.lid) === n)
    );
    if (p) {
      groupsCount++;
      if (p.admin) isGroupAdmin = true;
      if (p.username) username = p.username;
    }
  }

  const banRecord = (HOOKS.BAN_REASONS && HOOKS.BAN_REASONS[n]) || null;
  const inBlack = has(HOOKS.blackList, n);
  const inWhite = has(HOOKS.whiteList, n);
  const isKnownBot = has(HOOKS.knownBots, n);
  const name = (HOOKS.NAMES && HOOKS.NAMES[n]) || '';
  const lidMapped = HOOKS.lidMap ? Object.keys(HOOKS.lidMap).find(k => jidNum(HOOKS.lidMap[k]) === n) : '';

  const channels = await getChannelCount(n, sock, isSelf);

  let statusKey = 'active', statusLabel = '✅ مسجل ونشط على واتساب';
  if (isSelf) {
    statusLabel = '✅ غير محظور (البوت متصل به الآن)';
    if (lock && lock.isActive) { statusKey = 'restricted'; statusLabel = '⚠️ مقيد من بدء محادثات جديدة'; }
  } else if (v2.ok && v2.banned) {
    statusKey = 'banned'; statusLabel = '🚫 محظور (حسب واتساب)';
  } else if ((v2.ok && v2.status === 'not_registered') || registered === false) {
    statusKey = 'not_registered'; statusLabel = '🚫 غير مسجل / محظور على واتساب';
  } else if (banRecord) {
    statusKey = 'flagged_history'; statusLabel = '⚠️ نشط لكن عليه سجل طرد/بلاغ داخل البوت';
  }

  // حساب قوة الرقم (مفنش/قوي/عادي) — نقاط حقيقية فقط
  let score = 0;
  if (statusKey === 'banned' || statusKey === 'not_registered') score += 95;
  if (statusKey === 'restricted') score += 55;
  if (banRecord) score += 30;
  if (inBlack) score += 30;
  if (isKnownBot) score += 30;

  if (dev.linked >= 3) score += 35;
  else if (dev.linked === 2) score += 25;
  else if (dev.linked === 1) score += 10;

  const ch = channels.count || 0;
  if (ch >= 30) score += 30;
  else if (ch >= 10) score += 15;
  else if (ch >= 3) score += 10;
  else if (ch >= 1) score += 5;

  if (business) score += 10;
  if (username) score += 5;
  if (pfp && about) score += 5;
  if (groupsCount >= 10) score += 10;
  else if (groupsCount >= 3) score += 5;
  if (isGroupAdmin) score += 5;
  if (inWhite) score -= 15;
  score = Math.max(0, Math.min(100, score));

  let farmLabel = 'رقم عادي / خفيف';
  let reportsToBan = 'يحتاج بلاغات كثيرة (10+)';
  if (score >= 75) { farmLabel = '🔥 رقم مفنش / قوي جداً'; reportsToBan = '2 إلى 3 بلاغات'; }
  else if (score >= 45) { farmLabel = '⚡ رقم قوي'; reportsToBan = '3 إلى 5 بلاغات'; }
  else if (score >= 20) { farmLabel = '📱 رقم نشط متوسط'; reportsToBan = '6 إلى 9 بلاغات'; }

  const data = {
    ok: true, number: n, isSelf, registered, statusKey, statusLabel,
    v2Ok: v2.ok, v2Error: v2.error || '', lock, devices: dev,
    profile: { pfp, about, business, username }, channels,
    groupsCount, isGroupAdmin, name, inBlack, inWhite, isKnownBot, banRecord, lidMapped,
    score, farmLabel, reportsToBan
  };
  _cache.set(n, { data, t: Date.now() });
  return data;
}

function formatProfile(p) {
  const lines = ['『 🔎 فحص الحساب 』', '', `📱 الرقم: +${p.number}${p.isSelf ? ' (رقم البوت)' : ''}`];
  if (p.name) lines.push(`👤 الاسم: ${p.name}`);
  if (p.lidMapped) lines.push(`🆔 LID: ${p.lidMapped}`);
  lines.push(`📊 الحالة: ${p.statusLabel}`);

  if (p.isSelf) {
    lines.push('🛡️ الحظر: ✅ غير محظور');
    if (!p.lock) lines.push('⚠️ التقييد: تعذر فحصه');
    else if (p.lock.isActive) {
      const t = p.lock.timeEnforcementEnds ? new Date(Number(p.lock.timeEnforcementEnds) * 1000) : null;
      lines.push('⚠️ التقييد: مقيد حالياً من بدء المحادثات' + (t && !isNaN(t) ? ' حتى ' + t.toLocaleString('en-GB') : ''));
    } else lines.push('⚠️ التقييد: لا يوجد تقييد على بدء المحادثات');
  } else {
    lines.push(`📲 مسجل في واتساب: ${p.registered === true ? 'نعم' : p.registered === false ? 'لا (محذوف/محظور/غير مسجل)' : 'تعذر — لا إشارة'}`);
    lines.push(`🚫 حظر/تقييد من واتساب: ${p.statusKey === 'banned' || p.statusKey === 'not_registered' ? 'نعم (محظور/غير مسجل)' : p.statusKey === 'restricted' ? 'مقيد' : 'لا توجد إشارة حظر مباشرة'}`);
    lines.push('ℹ️ تقييم التقييد الداخلي لغير رقم البوت: واتساب يخفيه بروتوكولياً — التصنيف أدناه من الأجهزة والقنوات والنشاط والسجل');
  }

  lines.push(`📱 الأجهزة المرتبطة: ${p.devices.linked} إضافية | الأساسي: ${p.devices.primary ? 'موجود' : 'غير ظاهر'}`);
  lines.push(`👤 البروفايل: صورة ${p.profile.pfp ? 'نعم' : 'لا'} | نبذة ${p.profile.about ? 'نعم' : 'لا'} | أعمال ${p.profile.business ? 'نعم' : 'لا'}${p.profile.username ? ' | يوزر: @' + p.profile.username : ''}`);
  lines.push(`📡 القنوات المتابعة: ${p.channels.count} (${p.channels.source})`);
  lines.push(`🏷️ القروبات المشترك بها: ${p.groupsCount}${p.isGroupAdmin ? ' (مشرف 👑)' : ''}`);

  lines.push('', '📋 سجل البوت:');
  lines.push(p.banRecord ? `• طرد/بلاغ سابق: ${p.banRecord.reason || '-'} (${p.banRecord.group || '-'})` : '• طرد/بلاغ سابق: لا يوجد');
  lines.push(`• أسود: ${p.inBlack ? 'نعم 🚫' : 'لا'} | أبيض: ${p.inWhite ? 'نعم ✅' : 'لا'} | بوت معروف: ${p.isKnownBot ? 'نعم 🤖' : 'لا'}`);

  lines.push('', `🧮 التصنيف: ${p.farmLabel} | قوة الرقم: ${p.score}/100 | تبنيد القروب: ${p.reportsToBan}`);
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
    if (v2.ok && (v2.banned || v2.restricted || v2.registered === false)) return { dangerous: true, info: { label: v2.banned ? 'محظور' : v2.restricted ? 'مقيد' : 'غير مسجل' } };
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
  if (!out.length && from && !String(from).endsWith('@g.us')) {
    add((msg && msg.key && (msg.key.remoteJidAlt || msg.key.remoteJid)) || from);
  }
  if (!out.length && msg && msg.key) {
    add(msg.key.participantAlt || msg.key.participant);
  }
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
