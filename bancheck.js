// bancheck.js — v8.1 (يرجع القنوات والتقييد والأجهزة والقروبات وتقييم الخطر)
const fs = require('fs'), crypto = require('crypto');
const CH_FILE = 'channels_tracked.json', SUB_Q = '6388546374527196', TTL = 4 * 60 * 1000;
const _cache = new Map();
let HOOKS = {}, USER_CHANNELS = {}, dirty = false;

try { const r = JSON.parse(fs.readFileSync(CH_FILE, 'utf8')); for (const k in r) USER_CHANNELS[k] = new Set(r[k]); } catch (e) {}
setInterval(() => { if (!dirty) return; try { const o = {}; for (const k in USER_CHANNELS) o[k] = [...USER_CHANNELS[k]]; fs.writeFileSync(CH_FILE, JSON.stringify(o)); dirty = false; } catch (e) {} }, 20000).unref();

const init = (h) => { Object.assign(HOOKS, h || {}); };
const jidNum = (x) => String(x || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
const getSock = (o) => { const s = (o && o.sock) || HOOKS.sock; return typeof s === 'function' ? s() : s; };
const has = (list, n) => !!(list && list.map(jidNum).includes(n));

function trackNewsletterJid() {}
function trackChannelsFromMessage(sender, msg, remoteJid) {
  try {
    if (remoteJid && String(remoteJid).endsWith('@newsletter')) return;
    const s = jidNum(sender); if (!s || !msg) return;
    const u = HOOKS.unwrapMsg ? HOOKS.unwrapMsg(msg) : msg;
    const set = USER_CHANNELS[s] || (USER_CHANNELS[s] = new Set());
    for (const k in u) {
      const m = u[k] || {}, ci = m.contextInfo;
      if (ci && ci.forwardedNewsletterMessageInfo && ci.forwardedNewsletterMessageInfo.newsletterJid) { set.add(String(ci.forwardedNewsletterMessageInfo.newsletterJid)); dirty = true; }
      if (m.newsletterJid) { set.add(String(m.newsletterJid)); dirty = true; }
    }
    const txt = String(u.conversation || (u.extendedTextMessage && u.extendedTextMessage.text) || '');
    for (const m of txt.matchAll(/whatsapp\.com\/channel\/([A-Za-z0-9]+)/gi)) { set.add('link:' + m[1]); dirty = true; }
  } catch (e) {}
}

async function fetchMyChannels(sock) {
  try {
    const id = (sock && typeof sock.generateMessageTag === 'function') ? sock.generateMessageTag() : crypto.randomBytes(8).toString('hex');
    const res = await sock.query({ tag: 'iq', attrs: { id, type: 'get', to: '@s.whatsapp.net', xmlns: 'w:mex' }, content: [{ tag: 'query', attrs: { query_id: SUB_Q }, content: Buffer.from(JSON.stringify({ variables: {} })) }] }, 10000);
    const node = (res.content || []).find((c) => c.tag === 'result');
    if (!node) return null;
    const body = JSON.parse(Buffer.isBuffer(node.content) ? node.content.toString() : String(node.content || ''));
    const list = body && body.data && body.data.xwa2_newsletter_subscribed;
    return Array.isArray(list) ? list.length : null;
  } catch (e) { return null; }
}

function splitCC(num) {
  const n = jidNum(num), codes = ['218','966','971','20','212','213','216','249','965','974','973','968','967','962','961','964','963','98','92','91','90','86','48','49','44','33','39','34','31','32','41','43','46','47','7','1'];
  for (const c of codes) if (n.startsWith(c) && n.length > c.length + 5) return { cc: c, inNum: n.slice(c.length) };
  return { cc: n.slice(0, 3), inNum: n.slice(3) };
}

async function checkV2(num) {
  try {
    const { cc, inNum } = splitCC(num);
    const p = { cc, in: inNum, lg: 'en', lc: 'GB', id: crypto.randomBytes(16).toString('hex'), mistyped: '6', network_radio_type: '1', simnum: '1', simros_str: '', smoke_auth_key: '', type: 'android', pid: '', af: '', fdid: '', fid: '', hasp: '', account_type: '1', extexist: '1', external_source: 'WhatsApp' };
    const res = await fetch('https://v.whatsapp.net/v2/exist', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'WhatsApp/2.24.10.79 Android/30' }, body: new URLSearchParams(p).toString(), signal: AbortSignal.timeout(8000) });
    const d = await res.json().catch(() => null);
    if (!d) return { ok: false };
    const st = String(d.status || '').toLowerCase();
    if (st === 'ok') return { ok: true, banned: d.banned === true || String(d.banned) === 'true', registered: d.registered !== false && String(d.registered) !== 'false', status: d.banned ? 'banned' : (d.registered === false ? 'not_registered' : 'active') };
    return { ok: false, error: d.reason || st };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function getDevices(sock, n) {
  let primary = false, linked = 0;
  try {
    const list = await sock.getUSyncDevices([n + '@s.whatsapp.net'], false, false);
    const mine = (list || []).filter(d => String(d.user) === n || jidNum(d.user) === n);
    const set = new Set();
    for (const d of mine) { const dev = String(d.device ?? '0'); if (dev === '0' || dev === '' || dev === 'undefined') primary = true; else if (dev !== '99') set.add(dev); }
    linked = set.size;
  } catch (e) {}
  return { primary, linked };
}

async function checkFullProfile(number, opts = {}) {
  const sock = getSock(opts), n = jidNum(number);
  if (!n || n.length < 9) return { ok: false, error: 'رقم صالح' };
  const c = _cache.get(n); if (c && Date.now() - c.t < TTL && !opts.force) return { ...c.data, cached: true };

  const me = [];
  if (sock && sock.user) { if (sock.user.id) me.push(jidNum(sock.user.id)); if (sock.user.lid) me.push(jidNum(sock.user.lid)); }
  if (HOOKS.OWNER_NUMBER) me.push(jidNum(HOOKS.OWNER_NUMBER));
  const isSelf = me.includes(n), jid = n + '@s.whatsapp.net';
  const lidMapped = HOOKS.lidMap ? Object.keys(HOOKS.lidMap).find(k => jidNum(HOOKS.lidMap[k]) === n) : '';

  let registered = null;
  try { const r = await sock.onWhatsApp(jid); if (Array.isArray(r) && r[0]) registered = !!r[0].exists; } catch (e) {}
  const v2 = isSelf ? { ok: true, banned: false, registered: true, status: 'active' } : await checkV2(n);
  if (v2.ok) { if (v2.registered === false) registered = false; if (v2.registered === true && registered === null) registered = true; }

  const dev = await getDevices(sock, n);
  let lock = null;
  if (isSelf && typeof sock.fetchAccountReachoutTimelock === 'function') { try { lock = await sock.fetchAccountReachoutTimelock(); } catch (e) {} }

  let pfp = false, about = false, business = false, aboutText = '';
  try { pfp = !!(await sock.profilePictureUrl(jid, 'image').catch(() => null)); } catch (e) {}
  try { const s = await sock.fetchStatus(jid).catch(() => null); aboutText = (s && (s.status || String(s))) || ''; about = !!aboutText.trim(); } catch (e) {}
  try { if (typeof sock.getBusinessProfile === 'function') { const b = await sock.getBusinessProfile(jid).catch(() => null); business = !!(b && (b.description || b.category || b.email)); } } catch (e) {}

  try { if (opts.force) { const all = await sock.groupFetchAllParticipating(); const mc = HOOKS.META_CACHE || (HOOKS.META_CACHE = {}); for (const g in all) if (all[g]) mc[g] = { m: all[g], t: Date.now() }; } } catch (e) {}
  let groupsCount = 0, isAdmin = false, uname = '';
  const mc = HOOKS.META_CACHE || {};
  for (const g in mc) {
    const gm = mc[g] && mc[g].m; if (!gm || !gm.participants) continue;
    const p = gm.participants.find(x => [jidNum(x.id), jidNum(x.phoneNumber), jidNum(x.lid)].filter(Boolean).includes(n) || (lidMapped && jidNum(x.lid) === jidNum(lidMapped)));
    if (p) { groupsCount++; if (p.admin) isAdmin = true; if (p.username) uname = p.username; }
  }

  const banRec = (HOOKS.BAN_REASONS && HOOKS.BAN_REASONS[n]) || null;
  const inBlack = has(HOOKS.blackList, n), inWhite = has(HOOKS.whiteList, n), isKnownBot = has(HOOKS.knownBots, n);
  const name = (HOOKS.NAMES && HOOKS.NAMES[n]) || '';

  let chCount = (USER_CHANNELS[n] || new Set()).size, chSrc = 'مرصود من القنوات/الروابط';
  if (aboutText) { const mm = aboutText.match(/whatsapp\.com\/channel\/[A-Za-z0-9]+/gi); if (mm && mm.length > chCount) { chCount = mm.length; chSrc = 'من النبذة'; } }
  if (isSelf) { const c2 = await fetchMyChannels(sock); if (c2 !== null) { chCount = c2; chSrc = 'مباشر من واتساب'; } }

  let statusKey = 'active', statusLabel = '✅ مسجل ونشط على واتساب';
  if (isSelf) {
    statusLabel = '✅ غير محظور (البوت متصل به الآن)';
    if (lock && lock.isActive) { statusKey = 'restricted'; statusLabel = '⚠️ مقيد من بدء محادثات جديدة'; }
  } else if (v2.ok && v2.banned) { statusKey = 'banned'; statusLabel = '🚫 محظور (حسب واتساب)'; }
  else if ((v2.ok && v2.status === 'not_registered') || registered === false) { statusKey = 'not_registered'; statusLabel = '🚫 غير مسجل / محظور على واتساب'; }
  else if (banRec) { statusKey = 'flagged'; statusLabel = '⚠️ نشط لكن عليه سجل طرد/بلاغ بالبوت'; }

  let score = 0;
  if (statusKey === 'banned' || statusKey === 'not_registered') score += 85;
  if (statusKey === 'restricted') score += 55;
  if (banRec) score += 30; if (inBlack) score += 30; if (isKnownBot) score += 30;
  if (dev.linked >= 3) score += 35; else if (dev.linked === 2) score += 25; else if (dev.linked === 1) score += 10;
  if (chCount >= 30) score += 30; else if (chCount >= 10) score += 15; else if (chCount >= 1) score += 5;
  if (business) score += 10; if (uname) score += 5; if (pfp && about) score += 5;
  if (groupsCount >= 10) score += 10; else if (groupsCount >= 3) score += 5; if (isAdmin) score += 5;
  if (inWhite) score -= 15;
  score = Math.max(0, Math.min(100, score));

  let label = '📱 رقم عادي', reports = '10+ بلاغ';
  if (score >= 75) { label = '🔥 مفنش / قوي جداً'; reports = '2 إلى 3 بلاغات'; }
  else if (score >= 45) { label = '⚡ قوي'; reports = '3 إلى 5 بلاغات'; }
  else if (score >= 20) { label = '📱 نشط متوسط'; reports = '6 إلى 9 بلاغات'; }

  const data = { ok: true, number: n, isSelf, registered, statusKey, statusLabel, lock, devices: dev, profile: { pfp, about, business, uname }, channels: { count: chCount, source: chSrc }, groupsCount, isAdmin, name, inBlack, inWhite, isKnownBot, banRec, lidMapped, score, label, reports };
  _cache.set(n, { data, t: Date.now() });
  return data;
}

function formatProfile(p) {
  const L = ['『 🔎 فحص الحساب 』', '', `📱 الرقم: +${p.number}${p.isSelf ? ' (رقم البوت)' : ''}`];
  if (p.name) L.push(`👤 الاسم: ${p.name}`);
  if (p.lidMapped) L.push(`🆔 LID: ${p.lidMapped}`);
  L.push(`📊 الحالة: ${p.statusLabel}`);
  if (p.isSelf) {
    L.push('🛡️ الحظر: ✅ غير محظور');
    L.push(p.lock && p.lock.isActive ? '⚠️ التقييد: مقيد حالياً' : '⚠️ التقييد: لا يوجد تقييد على بدء المحادثات');
  } else {
    L.push(`📲 مسجل في واتساب: ${p.registered === true ? 'نعم' : p.registered === false ? 'لا (محذوف/محظور/غير مسجل)' : 'تعذر'}`);
    L.push(`🚫 حظر/تقييد مباشر: ${p.statusKey === 'banned' || p.statusKey === 'not_registered' ? 'نعم' : 'لا توجد إشارة مباشرة'}`);
  }
  L.push(`📱 الأجهزة المرتبطة: ${p.devices.linked} إضافية | الأساسي: ${p.devices.primary ? 'موجود' : 'غير ظاهر'}`);
  L.push(`👤 البروفايل: صورة ${p.profile.pfp ? 'نعم' : 'لا'} | نبذة ${p.profile.about ? 'نعم' : 'لا'} | أعمال ${p.profile.business ? 'نعم' : 'لا'}${p.profile.uname ? ' | @' + p.profile.uname : ''}`);
  L.push(`📡 القنوات المتابعة: ${p.channels.count} (${p.channels.source})`);
  L.push(`🏷️ القروبات المشترك بها: ${p.groupsCount}${p.isAdmin ? ' (مشرف 👑)' : ''}`);
  L.push('', '📋 سجل البوت:');
  L.push(p.banRec ? `• طرد/بلاغ سابق: ${p.banRec.reason || '-'} (${p.banRec.group || '-'})` : '• طرد/بلاغ سابق: لا يوجد');
  L.push(`• أسود: ${p.inBlack ? 'نعم 🚫' : 'لا'} | أبيض: ${p.inWhite ? 'نعم ✅' : 'لا'} | بوت: ${p.isKnownBot ? 'نعم 🤖' : 'لا'}`);
  L.push('', `🧮 التصنيف: ${p.label} | قوة الرقم: ${p.score}/100 | تبنيد القروب: ${p.reports}`);
  return L.join('\n');
}

async function isDangerous(number, opts) {
  const n = jidNum(number);
  if ((HOOKS.BAN_REASONS && HOOKS.BAN_REASONS[n]) || has(HOOKS.blackList, n)) return { dangerous: true, info: { label: 'سجل/بلاك' } };
  const sock = getSock(opts);
  if (sock) { const v2 = await checkV2(n); if (v2.ok && (v2.banned || v2.registered === false)) return { dangerous: true, info: { label: 'محظور/غير مسجل' } }; const d = await getDevices(sock, n); if (d.linked >= 2) return { dangerous: true, info: { label: 'أجهزة متعددة' } }; }
  return { dangerous: false, info: { label: 'طبيعي' } };
}

function resolveTargets({ from, text, ctx, quotedParticipant, msg }) {
  const out = [], add = (j) => { let n = jidNum(j); if (!n) return; if (HOOKS.lidMap && HOOKS.lidMap[n]) n = jidNum(HOOKS.lidMap[n]); if (n.length >= 9 && !out.includes(n)) out.push(n); };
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
    const txt = formatProfile(p); await send(txt);
  }
  return true;
}

module.exports = { init, trackNewsletterJid, trackChannelsFromMessage, isDangerous, checkFullProfile, formatProfile, handleCommand };
