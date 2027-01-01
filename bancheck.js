// ============================================================
// bancheck.js — v4.0
// فحص شامل: حالة الحساب + التقييد + قوة البلاغات + القنوات + سجل البوت
// يدعم: المنشن / الرد / الخاص / الرقم
// ============================================================

const CACHE_TTL_MS = 5 * 60 * 1000;
const _cache = new Map();

const APIS = [
  { url: (n) => `https://checkban-api.vercel.app/api/checkban?number=+${n}`, method: 'GET' },
  { url: () => `https://inconnu-check-ban-api.onrender.com/check`, method: 'POST' },
  { url: () => `https://api.venomtechwrld.name.ng/check/status`, method: 'POST' }
];

let HOOKS = {};
function init(hooks) { HOOKS = Object.assign(HOOKS, hooks || {}); }

function normNum(n) { return String(n || '').replace(/[^0-9]/g, ''); }

// ===== رصد قنوات الشخص من الرسائل المحوّلة / روابط القنوات =====
const USER_CHANNELS = {};
function trackChannelsFromMessage(senderNum, message) {
  try {
    const s = normNum(senderNum);
    if (!s || !message) return;
    const u = HOOKS.unwrapMsg ? HOOKS.unwrapMsg(message) : message;
    const set = USER_CHANNELS[s] || (USER_CHANNELS[s] = new Set());

    // 1) رسالة محوّلة من قناة
    for (const k of Object.keys(u || {})) {
      const ci = u[k] && u[k].contextInfo;
      if (ci && ci.forwardedNewsletterMessageInfo) {
        const id = ci.forwardedNewsletterMessageInfo.newsletterJid || ci.forwardedNewsletterMessageInfo.serverId || 'ch';
        set.add(String(id));
      }
    }
    // 2) روابط قنوات في النص
    const txt = String(u.conversation || (u.extendedTextMessage && u.extendedTextMessage.text) || '');
    for (const m of txt.matchAll(/whatsapp\.com\/channel\/([A-Za-z0-9]+)/gi)) {
      set.add('link:' + m[1]);
    }
  } catch (e) {}
}

function getTrackedChannelCount(num) {
  const s = normNum(num);
  return USER_CHANNELS[s] ? USER_CHANNELS[s].size : 0;
}

async function getChannelCount(num, sock) {
  const s = normNum(num);
  // لو الرقم هو البوت/المالك: قراءة مباشرة من واتساب
  try {
    const myIds = [];
    if (sock && sock.user) {
      if (sock.user.id) myIds.push(normNum(sock.user.id));
      if (sock.user.lid) myIds.push(normNum(sock.user.lid));
    }
    const owner = normNum(HOOKS.OWNER_NUMBER || '218920972444');
    myIds.push(owner);
    if (myIds.includes(s) && sock && typeof sock.newsletterSubscribed === 'function') {
      const list = await sock.newsletterSubscribed();
      if (Array.isArray(list)) return { count: list.length, source: 'مباشر من واتساب' };
    }
  } catch (e) {}

  // لباقي الأرقام: العدد المرصود من رسائلهم/روابطهم بالقروبات
  return { count: getTrackedChannelCount(s), source: 'مرصود بالبوت من القنوات والروابط' };
}

// ===== جلب الحظر من الواجهات الثلاث (يتخطى fail) =====
async function fetchExternalBan(num) {
  const n = normNum(num);
  for (const api of APIS) {
    try {
      const opts = {
        method: api.method,
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(10000)
      };
      if (api.method === 'POST') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify({ number: '+' + n });
      }
      const res = await fetch(api.url(n), opts);
      if (!res.ok) continue;
      const data = await res.json();
      const st = String(data && (data.status || data.state || '')).toLowerCase();
      const reason = String(data && (data.reason || data.message || '')).toLowerCase();
      const banned = data && (data.banned === true || data.isBanned === true || st === 'banned');
      const restricted = data && (data.restricted === true || st === 'restricted' || st === 'blocked' || st === 'rate_limited' || st === 'temp_banned' || st === 'temporary_ban');
      const explicitActive = data && (data.banned === false || data.isBanned === false || st === 'active' || st === 'ok' || st === 'not_banned');
      if (banned || restricted) {
        return { ok: true, banned: !!banned, restricted: !!restricted, status: st || (banned ? 'banned' : 'restricted'), reason: data.reason || data.banReason || data.message || '', raw: data };
      }
      if (explicitActive && !/fail|error|timeout/i.test(reason)) {
        return { ok: true, banned: false, restricted: false, status: 'active', reason: '', raw: data };
      }
    } catch (e) {}
  }
  return { ok: false };
}

// ===== فحص حالة الحساب وسجله وقوة بلاغاته =====
async function checkFullProfile(number, opts) {
  const sock = (opts && opts.sock) || HOOKS.sock || null;
  const n = normNum(number);
  if (!n || n.length < 9) return { ok: false, error: 'رقم غير صالح' };

  const cached = _cache.get(n);
  if (cached && Date.now() - cached.t < CACHE_TTL_MS && !(opts && opts.force)) {
    return Object.assign({}, cached.data, { cached: true });
  }

  const jid = n + '@s.whatsapp.net';
  let registered = null;
  try {
    if (sock && typeof sock.onWhatsApp === 'function') {
      const r = await sock.onWhatsApp(jid);
      if (Array.isArray(r) && r[0]) registered = !!r[0].exists;
    }
  } catch (e) {}

  const ext = await fetchExternalBan(n);

  // الأجهزة المرتبطة
  let linkedDevices = 0;
  try {
    if (sock && typeof sock.getUSyncDevices === 'function') {
      const list = await sock.getUSyncDevices([jid], false, false);
      const mine = (list || []).filter(d => String(d.user) === n);
      const uniq = new Set(mine.map(d => String(d.device || 0)).filter(d => d !== '0' && d !== '99'));
      linkedDevices = uniq.size;
    }
  } catch (e) {}

  // سجل البوت الداخلي
  const banRec = (HOOKS.BAN_REASONS && HOOKS.BAN_REASONS[n]) || null;
  const inBlack = !!(HOOKS.blackList && HOOKS.blackList.map(normNum).includes(n));
  const isKnownBot = !!(HOOKS.knownBots && HOOKS.knownBots.map(normNum).includes(n));
  const inWhite = !!(HOOKS.whiteList && HOOKS.whiteList.map(normNum).includes(n));
  const savedName = (HOOKS.NAMES && HOOKS.NAMES[n]) || '';
  const lidMapped = HOOKS.lidMap ? Object.keys(HOOKS.lidMap).find(k => normNum(HOOKS.lidMap[k]) === n) : '';

  // عدد القروبات المشترك فيها عند البوت
  let groupsCount = 0;
  let isGroupAdmin = false;
  try {
    const mc = HOOKS.META_CACHE || {};
    for (const gjid of Object.keys(mc)) {
      const g = mc[gjid] && mc[gjid].m;
      if (!g || !g.participants) continue;
      const p = g.participants.find(x =>
        normNum(x.id) === n || (x.phoneNumber && normNum(x.phoneNumber) === n) || (x.lid && normNum(x.lid) === n)
      );
      if (p) {
        groupsCount++;
        if (p.admin) isGroupAdmin = true;
      }
    }
  } catch (e) {}

  // القنوات
  const chInfo = await getChannelCount(n, sock);

  // تحديد الحالة النهائية بدون "غير معروف"
  let statusKey = 'active';
  let statusLabel = '✅ نشط (غير محظور حالياً)';
  let isRestrictedNow = false;

  if (ext.ok && ext.banned) {
    statusKey = 'banned';
    statusLabel = '🚫 محظور';
  } else if (ext.ok && ext.restricted) {
    statusKey = 'restricted';
    statusLabel = '⚠️ مقيد حالياً (Restricted / Temp Ban)';
    isRestrictedNow = true;
  } else if (registered === false) {
    if (ext.ok && (ext.banned || ext.restricted)) {
      statusKey = ext.banned ? 'banned' : 'restricted';
      statusLabel = ext.banned ? '🚫 محظور' : '⚠️ مقيد / محجوب';
    } else {
      statusKey = 'not_registered';
      statusLabel = '🚫 محظور أو غير مسجل على واتساب';
    }
  } else if (registered === true) {
    // مسجل على واتساب والواجهات لم ترصد حظراً صريحاً
    if (banRec && !isRestrictedNow) {
      statusKey = 'flagged_history';
      statusLabel = '⚠️ نشط ظاهرياً لكن عليه سجل باند/بلاغات سابق بالبوت';
      isRestrictedNow = true;
    } else {
      statusKey = 'active';
      statusLabel = '✅ نشط (غير محظور حالياً)';
    }
  } else {
    // فشل onWhatsApp والواجهات لم ترجع شيئاً
    statusKey = ext.ok && ext.banned ? 'banned' : 'active_unverified';
    statusLabel = ext.ok && ext.banned ? '🚫 محظور' : '✅ نشط حسب آخر فحص متاح';
  }

  // درجة قوة الرقم / قوة البلاغ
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
  if (chInfo.count >= 10) risk += 10;
  if (chInfo.count >= 30) risk += 10;
  if (inWhite) risk -= 20;
  risk = Math.max(0, Math.min(100, risk));

  let reportsToBanGroup = '7 إلى 12 بلاغ';
  let reportPower = 'عادية';
  if (risk >= 75) { reportsToBanGroup = '2 إلى 3 بلاغات'; reportPower = 'قوية جداً (خطر تبنيد فوري للقروب)'; }
  else if (risk >= 50) { reportsToBanGroup = '4 إلى 6 بلاغات'; reportPower = 'قوية'; }
  else if (risk >= 30) { reportsToBanGroup = '6 إلى 9 بلاغات'; reportPower = 'متوسطة'; }

  const data = {
    ok: true,
    number: n,
    registered,
    statusKey,
    statusLabel,
    isRestrictedNow,
    ext,
    linkedDevices,
    channels: chInfo,
    groupsCount,
    isGroupAdmin,
    name: savedName,
    inBlack,
    isKnownBot,
    inWhite,
    banRecord: banRec,
    lidMapped,
    risk,
    reportsToBanGroup,
    reportPower
  };
  _cache.set(n, { data, t: Date.now() });
  return data;
}

function formatProfile(p) {
  const lines = [];
  lines.push(`『 🔎 تقرير الحساب الشامل 』`);
  lines.push('');
  lines.push(`📱 الرقم: +${p.number}`);
  if (p.name) lines.push(`👤 الاسم: ${p.name}`);
  if (p.lidMapped) lines.push(`🆔 LID: ${p.lidMapped}`);
  lines.push(`📊 حالة الحساب: ${p.statusLabel}`);
  lines.push(`⚠️ مقيد حالياً؟: ${p.isRestrictedNow ? 'نعم (مقيد / عليه سجل خطر)' : 'لا'}`);
  lines.push('');

  lines.push(`📋 سجل البوت:`);
  lines.push(`• في القائمة السوداء: ${p.inBlack ? 'نعم 🚫' : 'لا'}`);
  lines.push(`• معروف كبوت: ${p.isKnownBot ? 'نعم 🤖' : 'لا'}`);
  lines.push(`• في القائمة البيضاء: ${p.inWhite ? 'نعم ✅' : 'لا'}`);
  if (p.banRecord) {
    lines.push(`• سجل طرد/باند سابق: نعم — السبب: ${p.banRecord.reason || 'غير محدد'} (قروب: ${p.banRecord.group || '-'})`);
  } else {
    lines.push(`• سجل طرد/باند سابق: لا يوجد بالبوت`);
  }
  lines.push(`• القروبات المشترك بها عند البوت: ${p.groupsCount}${p.isGroupAdmin ? ' (مشرف 👑)' : ''}`);
  lines.push(`• الأجهزة الإضافية المرتبطة: ${p.linkedDevices}`);
  lines.push(`📡 عدد القنوات المتابعة: ${p.channels.count} (${p.channels.source})`);
  lines.push('');

  lines.push(`📈 تقييم قوة الرقم والبلاغ:`);
  lines.push(`• قوة الخطر: ${p.risk}/100`);
  lines.push(`• قوة البلاغات منه: ${p.reportPower}`);
  lines.push(`• كم بلاغ يكفي لتبنيد القروب منه: ${p.reportsToBanGroup}`);
  return lines.join('\n');
}

// ===== استخراج الأهداف من المنشن / الرد / الخاص / النص =====
async function resolveTargets(opts) {
  const { from, text, ctx, quotedParticipant, msg } = opts;
  const nums = [];
  const add = (x) => {
    const n = normNum(x);
    if (n && n.length >= 9 && !nums.includes(n)) nums.push(n);
  };

  // 1) رقم مكتوب صراحة بالنص
  if (HOOKS.extractAllNumbers) {
    for (const n of HOOKS.extractAllNumbers(text || '')) add(n);
  }

  // 2) منشن
  if (ctx && Array.isArray(ctx.mentionedJid)) {
    for (const j of ctx.mentionedJid) {
      const n = HOOKS.getNum ? HOOKS.getNum(j) : normNum(j);
      add(n);
      if (HOOKS.lidMap && HOOKS.lidMap[n]) add(HOOKS.lidMap[n]);
    }
  }

  // 3) رد على رسالة
  if (quotedParticipant) {
    const n = HOOKS.getNum ? HOOKS.getNum(quotedParticipant) : normNum(quotedParticipant);
    add(n);
    if (HOOKS.lidMap && HOOKS.lidMap[n]) add(HOOKS.lidMap[n]);
  }

  // 4) في الخاص بدون رقم ولا منشن -> يفحص صاحب المحادثة
  const isPrivate = from && !String(from).endsWith('@g.us');
  if (!nums.length && isPrivate) {
    const n = HOOKS.getNum ? HOOKS.getNum(from) : normNum(from);
    add(n);
    if (HOOKS.lidMap && HOOKS.lidMap[n]) add(HOOKS.lidMap[n]);
  }

  // 5) لو رسالة في قروب بدون منشن/رد/رقم -> صاحب الرسالة
  if (!nums.length && msg && msg.key && msg.key.participant) {
    const n = HOOKS.getNum ? HOOKS.getNum(msg.key.participant) : normNum(msg.key.participant);
    add(n);
  }

  return nums;
}

async function handleCommand(opts) {
  const { from, reply, sock } = opts;
  const send = async (t) => { try { await reply(from, t); } catch (e) {} };
  const targets = await resolveTargets(opts);
  if (!targets.length) {
    await send('❌ حدد شخصاً بالمنشن أو بالرد أو اكتب الرقم بعد الأمر، أو أرسل الأمر في الخاص.');
    return true;
  }

  for (const num of targets.slice(0, 3)) {
    await send(`⏳ جاري الفحص الشامل عن +${num} ...`);
    const profile = await checkFullProfile(num, { sock, force: true });
    if (!profile.ok) {
      await send(`❌ فشل الفحص عن +${num}: ${profile.error}`);
      continue;
    }
    const text = formatProfile(profile);
    await send(text);
    if (HOOKS.CONTROL_GROUP && from !== HOOKS.CONTROL_GROUP && from !== CONTROL_GROUP) {
      try { await sock.sendMessage(HOOKS.CONTROL_GROUP || CONTROL_GROUP, { text: `📋 نتيجة فحص من ${from}:\n\n${text}` }); } catch (e) {}
    }
  }
  return true;
}

module.exports = {
  init,
  trackChannelsFromMessage,
  checkFullProfile,
  formatProfile,
  handleCommand,
  getChannelCount
};
