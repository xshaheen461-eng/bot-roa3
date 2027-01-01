// bancheck.js — v8.0
const fs = require('fs');
const crypto = require('crypto');
const CH_FILE = 'channels_tracked.json';
const SUBSCRIBED_QUERY = '6388546374527196';
const _cache = new Map(), TTL = 4 * 60 * 1000;

let HOOKS = {};
const USER_CHANNELS = {};
let dirty = false;
try { const r = JSON.parse(fs.readFileSync(CH_FILE, 'utf8')); for (const k in r) USER_CHANNELS[k] = new Set(r[k]); } catch (e) {}
setInterval(() => { if (!dirty) return; try { const o = {}; for (const k in USER_CHANNELS) o[k] = [...USER_CHANNELS[k]]; fs.writeFileSync(CH_FILE, JSON.stringify(o)); dirty = false; } catch (e) {} }, 20000).unref();

const init = (h) => { Object.assign(HOOKS, h || {}); };
const jidNum = (x) => String(x || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
const getSock = (o) => { const s = (o && o.sock) || HOOKS.sock; return typeof s === 'function' ? s() : s; };
const has = (list, n) => !!(list && list.map(jidNum).includes(n));

function addChannel(num, id) {
  const n = jidNum(num); if (!n || !id) return;
  const s = USER_CHANNELS[n] || (USER_CHANNELS[n] = new Set());
  if (!s.has(String(id))) { s.add(String(id)); dirty = true; }
}

function trackNewsletterJid() {}
function trackChannelsFromMessage(sender, msg, remoteJid) {
  try {
    if (remoteJid && String(remoteJid).endsWith('@newsletter')) return;
    const s = jidNum(sender); if (!s || !msg) return;
    const u = HOOKS.unwrapMsg ? HOOKS.unwrapMsg(msg) : msg;
    for (const k in u) {
      const m = u[k] || {};
      const info = m.contextInfo && m.contextInfo.forwardedNewsletterMessageInfo;
      if (info && info.newsletterJid) addChannel(s, info.newsletterJid);
      if (m.newsletterJid) addChannel(s, m.newsletterJid);
    }
    const txt = String(u.conversation || (u.extendedTextMessage && u.extendedTextMessage.text) || '');
    for (const m of txt.matchAll(/whatsapp\.com\/channel\/([A-Za-z0-9]+)/gi)) addChannel(s, 'link:' + m[1]);
  } catch (e) {}
}

async function fetchMyChannelCount(sock) {
  try {
    const id = (sock && typeof sock.generateMessageTag === 'function') ? sock.generateMessageTag() : crypto.randomBytes(8).toString('hex');
    const res = await sock.query({
      tag: 'iq',
      attrs: { id, type: 'get', to: '@s.whatsapp.net', xmlns: 'w:mex' },
      content: [{ tag: 'query', attrs: { query_id: SUBSCRIBED_QUERY }, content: Buffer.from(JSON.stringify({ variables: {} })) }]
    }, 10000);
    const node = (res.content || []).find((c) => c.tag === 'result');
    if (!node) return null;
    const body = JSON.parse(Buffer.isBuffer(node.content) ? node.content.toString() : String(node.content || ''));
    const list = body && body.data && body.data.xwa2_newsletter_subscribed;
    return Array.isArray(list) ? list.length : null;
  } catch (e) { return null; }
}

// محاولة استعلام قنوات الرقم الهدف مباشرة (واتساب غالباً يرفض ويرجع قنوات البوت أو خطأ)
async function tryTargetChannelQuery(sock, n, isSelf) {
  if (isSelf) return { ok: false, skipped: true };
  const varsList = [
    { jid: n + '@s.whatsapp.net' },
    { phone_number: '+' + n },
    { user_jid: n + '@s.whatsapp.net' },
    { contact_id: n + '@s.whatsapp.net' }
  ];
  for (const variables of varsList) {
    try {
      const id = (sock && typeof sock.generateMessageTag === 'function') ? sock.generateMessageTag() : crypto.randomBytes(8).toString('hex');
      const res = await sock.query({
        tag: 'iq',
        attrs: { id, type: 'get', to: '@s.whatsapp.net', xmlns: 'w:mex' },
        content: [{ tag: 'query', attrs: { query_id: SUBSCRIBED_QUERY }, content: Buffer.from(JSON.stringify({ variables })) }]
      }, 7000);
      const node = (res.content || []).find((c) => c.tag === 'result');
      if (!node) continue;
      const body = JSON.parse(Buffer.isBuffer(node.content) ? node.content.toString() : String(node.content || ''));
      const list = body && body.data && body.data.xwa2_newsletter_subscribed;
      if (Array.isArray(list)) return { ok: true, count: list.length, note: 'رد واتساب لاستعلام الرقم' };
    } catch (e) {}
  }
  return { ok: false };
}

async function getChannelInfo(num, sock, isSelf, aboutText) {
  const n = jidNum(num);
  const tracked = (USER_CHANNELS[n] || new Set()).size;
  // روابط قنوات في النبذة/الحالة
  let fromBio = 0;
  if (aboutText) {
    const m = String(aboutText).match(/whatsapp\.com\/channel\/[A-Za-z0-9]+/gi);
    fromBio = m ? m.length : 0;
  }
  if (isSelf) {
    const c = await fetchMyChannelCount(sock);
    return { count: c === null ? Math.max(tracked, fromBio) : c, source: c === null ? 'مرصود' : 'مباشر من واتساب (رقم البوت)' };
  }
  const tq = await tryTargetChannelQuery(sock, n, false);
  if (tq.ok && tq.count > 0) return { count: tq.count, source: 'استعلام مباشر للرقم' };
  return {
    count: Math.max(tracked, fromBio),
    source: tracked || fromBio ? 'مرصود من رسائل/روابط/نبذة' : 'واتساب لا يسمح بقراءة قنوات رقم آخر (المرصود 0)'
  };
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
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'WhatsApp/2.24.10.79 Android/30', 'Accept': '*/*' },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(8000)
    });
    const d = await res.json().catch(() => null);
    if (!d) return { ok: false, error: 'HTTP ' + res.status };
    const st = String(d.status || '').toLowerCase();
    if (st === 'ok') {
      const banned = d.banned === true || String(d.banned) === 'true';
      const registered = d.registered !== false && String(d.registered) !== 'false';
      return { ok: true, banned, registered, status: banned ? 'banned' : (registered ? 'active' : 'not_registered'), reason: d.reason || '' };
    }
    return { ok: false, error: d.reason || st || 'fail' };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function getDevicesInfo(sock, n) {
  let primary = false, linked = 0, ok = false, err = '';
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
  } catch (e) { err = e.message || 'usync-error'; }
  return { ok, primary, linked, err };
}

async function refreshGroupsLive(sock) {
  try {
    const all = await sock.groupFetchAllParticipating();
    const mc = HOOKS.META_CACHE || (HOOKS.META_CACHE = {});
    for (const jid in all) if (all[jid]) mc[jid] = { m: all[jid], t: Date.now() };
  } catch (e) {}
}

async function checkFullProfile(number, opts = {}) {
  const sock = getSock(opts), n = jidNum(number);
  if (!n || n.length < 9) return { ok: false, error: 'رقم صالح' };
  const c = _cache.get(n);
  if (c && Date.now() - c.t < TTL && !opts.force) return { ...c.data, cached: true };

  const me = [];
  if (sock && sock.user) { if (sock.user.id) me.push(jidNum(sock.user.id)); if (sock.user.lid) me.push(jidNum(sock.user.lid)); }
  if (HOOKS.OWNER_NUMBER) me.push(jidNum(HOOKS.OWNER_NUMBER));
  const isSelf = me.includes(n);
  const jid = n + '@s.whatsapp.net';
  const targetLid = HOOKS.lidMap ? Object.keys(HOOKS.lidMap).find(k => jidNum(HOOKS.lidMap[k]) === n) : '';

  let registered = null;
  try { const r = await sock.onWhatsApp(jid); if (Array.isArray(r) && r[0]) registered = !!r[0].exists; } catch (e) {}

  const v2 = isSelf ? { ok: true, banned: false, registered: true, status: 'active' } : await checkV2(n);
  if (v2.ok && v2.registered === false) registered = false;
  if (v2.ok && v2.registered === true && registered === null) registered = true;

  const dev = await getDevicesInfo(sock, n);

  let lock = null;
  if (isSelf && typeof sock.fetchAccountReachoutTimelock === 'function') {
    try { lock = await sock.fetchAccountReachoutTimelock(); } catch (e) {}
  }

  // إشارات البروفايل وسجل الأخطاء (مؤشرات فنش)
  let pfp = false, about = false, aboutText = '', business = false, profileErrors = 0;
  try { pfp = !!(await sock.profilePictureUrl(jid, 'image').catch(() => { profileErrors++; return null; })); } catch (e) { profileErrors++; }
  try { const s = await sock.fetchStatus(jid).catch(() => { profileErrors++; return null; }); aboutText = (s && (s.status || String(s))) || ''; about = !!aboutText.trim(); } catch (e) { profileErrors++; }
  try { if (typeof sock.getBusinessProfile === 'function') { const b = await sock.getBusinessProfile(jid).catch(() => null); business = !!(b && (b.description || b.category || b.email)); } } catch (e) {}

  // تحديث القروبات لحظياً + مطابقة دقيقة
  if (opts.force) await refreshGroupsLive(sock);
  let groupsCount = 0, isGroupAdmin = false, username = '';
  const mc = HOOKS.META_CACHE || {};
  for (const gjid in mc) {
    const g = mc[gjid] && mc[gjid].m; if (!g || !g.participants) continue;
    const p = g.participants.find(x => {
      const ids = [jidNum(x.id), jidNum(x.phoneNumber), jidNum(x.lid)].filter(Boolean);
      if (ids.includes(n)) return true;
      if (targetLid && ids.includes(jidNum(targetLid))) return true;
      return false;
    });
    if (p) { groupsCount++; if (p.admin) isGroupAdmin = true; if (p.username) username = p.username; }
  }

  const banRecord = (HOOKS.BAN_REASONS && HOOKS.BAN_REASONS[n]) || null;
  const inBlack = has(HOOKS.blackList, n);
  const inWhite = has(HOOKS.whiteList, n);
  const isKnownBot = has(HOOKS.knownBots, n);
  const name = (HOOKS.NAMES && HOOKS.NAMES[n]) || '';

  const channels = await getChannelInfo(n, sock, isSelf, aboutText);

  let statusKey = 'active', statusLabel = '✅ مسجل ونشط على واتساب';
  if (isSelf) {
    statusLabel = '✅ غير محظور (البوت متصل به الآن)';
    if (lock && lock.isActive) { statusKey = 'restricted'; statusLabel = '⚠️ مقيد من بدء محادثات جديدة'; }
  } else if (v2.ok && v2.banned) { statusKey = 'banned'; statusLabel = '🚫 محظور (حسب واتساب)'; }
  else if ((v2.ok && v2.status === 'not_registered') || registered === false) { statusKey = 'not_registered'; statusLabel = '🚫 غير مسجل / محظور على واتساب'; }
  else if (banRecord) { statusKey = 'flagged_history'; statusLabel = '⚠️ نشط لكن عليه سجل طرد/بلاغ داخل البوت'; }

  // تقييم "مفنش" من الإشارات المتاحة
  let finshedScore = 0;
  if (statusKey === 'banned' || statusKey === 'not_registered') finshedScore += 90;
  if (statusKey === 'restricted') finshedScore += 55;
  if (banRecord) finshedScore += 30;
  if (inBlack) finshedScore += 30;
  if (isKnownBot) finshedScore += 30;
  if (dev.linked >= 2) finshedScore += 25; else if (dev.linked === 1) finshedScore += 10;
  if (dev.err) finshedScore += 15;
  if (profileErrors >= 2) finshedScore += 15;
  if (!pfp && !about && !business) finshedScore += 10;
  if ((channels.count || 0) >= 30) finshedScore += 30;
  else if ((channels.count || 0) >= 10) finshedScore += 15;
  if (inWhite) finshedScore -= 15;
  finshedScore = Math.max(0, Math.min(100, finshedScore));

  let label = 'رقم عادي', reportsToBan = '10+ بلاغ';
  if (finshedScore >= 70) { label = '🔥 مفنش / خطر عالي جداً'; reportsToBan = '2 إلى 3 بلاغات'; }
  else if (finshedScore >= 40) { label = '⚡ قوي / مشبوه'; reportsToBan = '3 إلى 5 بلاغات'; }
  else if (finshedScore >= 20) { label = '📱 نشط متوسط'; reportsToBan = '6 إلى 9 بلاغات'; }

  const data = {
    ok: true, number: n, isSelf, registered, statusKey, statusLabel,
    v2Ok: v2.ok, lock, devices: dev, profile: { pfp, about, business, username, errors: profileErrors },
    channels, groupsCount, isGroupAdmin, name, inBlack, inWhite, isKnownBot, banRecord, lidMapped: targetLid,
    finshedScore, label, reportsToBan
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
    lines.push(p.lock && p.lock.isActive ? '⚠️ التقييد: مقيد حالياً' : '⚠️ التقييد: لا يوجد تقييد على بدء المحادثات');
  } else {
    lines.push(`📲 مسجل في واتساب: ${p.registered === true ? 'نعم' : p.registered === false ? 'لا (محذوف/محظور/غير مسجل)' : 'تعذر'}`);
    lines.push(`🚫 حظر/تقييد مباشر: ${p.statusKey === 'banned' || p.statusKey === 'not_registered' ? 'نعم' : 'لا توجد إشارة مباشرة'}`);
  }
  lines.push(`📱 الأجهزة: ${p.devices.linked} إضافية | الأساسي: ${p.devices.primary ? 'موجود' : 'غير ظاهر'}`);
  lines.push(`👤 البروفايل: صورة ${p.profile.pfp ? 'نعم' : 'لا'} | نبذة ${p.profile.about ? 'نعم' : 'لا'} | أعمال ${p.profile.business ? 'نعم' : 'لا'}${p.profile.username ? ' | @' + p.profile.username : ''}`);
  lines.push(`📡 القنوات المتابعة: ${p.channels.count} (${p.channels.source})`);
  lines.push(`🏷️ القروبات المشترك بها مع البوت: ${p.groupsCount}${p.isGroupAdmin ? ' (مشرف 👑)' : ''}`);
  lines.push('', '📋 سجل البوت:');
  lines.push(p.banRecord ? `• طرد/بلاغ سابق: ${p.banRecord.reason || '-'} (${p.banRecord.group || '-'})` : '• طرد/بلاغ سابق: لا يوجد');
  lines.push(`• أسود: ${p.inBlack ? 'نعم 🚫' : 'لا'} | أبيض: ${p.inWhite ? 'نعم ✅' : 'لا'} | بوت: ${p.isKnownBot ? 'نعم 🤖' : 'لا'}`);
  lines.push('', `🧮 التصنيف: ${p.label} | مؤشر فنش: ${p.finshedScore}/100 | تبنيد القروب: ${p.reportsToBan}`);
  return lines.join('\n');
}

async function isDangerous(number, opts) {
  const n = jidNum(number);
  if ((HOOKS.BAN_REASONS && HOOKS.BAN_REASONS[n]) || has(HOOKS.blackList, n)) return { dangerous: true, info: { label: 'سجل/بلاك' } };
  const sock = getSock(opts);
  if (sock) {
    const v2 = await checkV2(n);
    if (v2.ok && (v2.banned || v2.registered === false)) return { dangerous: true, info: { label: v2.banned ? 'محظور' : 'غير مسجل' } };
    const dev = await getDevicesInfo(sock, n);
    if (dev.linked >= 2) return { dangerous: true, info: { label: 'أجهزة متعددة' } };
  }
  return { dangerous: false, info: { label: 'طبيعي' } };
}

function resolveTargets({ from, text, ctx, quotedParticipant, msg }) {
  const out = [];
  const add = (j) => { let n = jidNum(j); if (!n) return; if (HOOKS.lidMap && HOOKS.lidMap[n]) n = jidNum(HOOKS.lidMap[n]); if (n.length >= 9 && !out.includes(n)) out.push(n); };
  if (ctx && ctx.mentionedJid) for (const j of ctx.mentionedJid) add(j);
  if (quotedParticipant) add(quotedParticipant);
  if (HOOKS.extractAllNumbers) for (const n of HOOKS.extractAllNumbers(text || '')) add(n);
  if (!out.length && from && !String(from).endsWith('@g.us')) add((msg && msg.key && (msg.key.remoteJidAlt || msg.key.remoteJid)) || from);
  if (!out.length && msg && msg.key) add(msg.key.participantAlt || msg.key.participant);
  return out;
}

async function handleCommand(opts) {
  const { from, reply } = opts, sock = getSock(opts), send = (t) => reply(from, t).catch(() => {});
  const targets = resolveTargets(opts);
  if (!targets.length) { await send('❌ منشن/رد/رقم أو بالخاص.'); return true; }
  for (const num of targets.slice(0, 3)) {
    await send(`⏳ جاري الفحص عن +${num} ...`);
    const p = await checkFullProfile(num, { sock, force: true });
    if (!p.ok) { await send(`❌ فشل: ${p.error}`); continue; }
    const txt = formatProfile(p);
    await send(txt);
    if (HOOKS.CONTROL_GROUP && from !== HOOKS.CONTROL_GROUP) {
      try { await sock.sendMessage(HOOKS.CONTROL_GROUP, { text: `📋 فحص من ${from}:\n\n${txt}` }); } catch (e) {}
    }
  }
  return true;
}

module.exports = { init, trackNewsletterJid, trackChannelsFromMessage, isDangerous, checkFullProfile, formatProfile, handleCommand };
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
