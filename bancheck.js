// ============================================================
// bancheck.js — v3.0
// يعتمد على sh4456/checkban-api (فحص مباشر عبر نقطة تسجيل واتساب)
// ============================================================

const CHECK_API = 'https://checkban-api.vercel.app/api/checkban';
const CACHE_TTL_MS = 10 * 60 * 1000; // كاش 10 دقائق لكل رقم
const _cache = new Map();

function _norm(n) {
  return String(n || '').replace(/[^0-9]/g, '');
}

function interpret(raw) {
  const make = (verdict, label) => ({
    verdict, label,
    banned: verdict === 'banned' || verdict === 'blocked',
    restricted: verdict === 'restricted',
    active: verdict === 'active'
  });
  const unknown = make('unknown', '❓ غير معروف');
  if (!raw || typeof raw !== 'object') return unknown;

  const status = String(raw.status || '').toLowerCase();

  // حالات صريحة من الواجهة
  if (status === 'banned') return make('banned', '🚫 محظور');
  if (status === 'blocked') return make('blocked', '⛔ محجوب / محظور');
  if (status === 'active') return make('active', '✅ نشط');
  if (status === 'rate_limited') return make('rate_limited', '⏳ مقيّد مؤقتاً (Rate Limited)');
  if (status === 'not_registered') return make('not_registered', '❌ غير مسجل على واتساب');

  // إذا الواجهة أعادت isBanned صريح
  if (raw.isBanned === true) return make('banned', '🚫 محظور');
  if (raw.isBanned === false) return make('active', '✅ نشط');

  // أي شيء آخر = غير معروف (ولا نعتبره نشطاً)
  return unknown;
}

async function checkStatus(number) {
  const clean = _norm(number);
  if (!clean || clean.length < 9) {
    return { ok: false, error: 'رقم غير صالح' };
  }

  const hit = _cache.get(clean);
  if (hit && Date.now() - hit.t < CACHE_TTL_MS) {
    return { ok: true, raw: hit.raw, cached: true };
  }

  try {
    const url = `${CHECK_API}?number=+${clean}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(15000)
    });

    if (!res.ok) {
      console.log('bancheck v3: HTTP', res.status);
      return { ok: false, error: `HTTP ${res.status}` };
    }

    const data = await res.json();

    // الواجهة ترجع success:true و status صريح
    if (data && data.success === true && data.status) {
      _cache.set(clean, { raw: data, t: Date.now() });
      return { ok: true, raw: data };
    }

    // إذا كان rate_limited من واتساب نفسه
    if (data && String(data.status || '').toLowerCase() === 'rate_limited') {
      return { ok: true, raw: data };
    }

    console.log('bancheck v3: رد غير متوقع:', JSON.stringify(data).slice(0, 300));
    return { ok: false, error: 'رد غير مفهوم من الواجهة' };

  } catch (e) {
    return { ok: false, error: e.message || 'فشل الاتصال' };
  }
}

function format(number, raw) {
  const clean = _norm(number);
  const info = interpret(raw);
  const lines = [];
  lines.push(`📱 الرقم: +${clean}`);
  lines.push(`📊 الحالة: ${info.label}`);

  if (raw && raw.banInfo) {
    if (raw.banInfo.banType) lines.push(`📌 نوع الحظر: ${raw.banInfo.banType}`);
    if (raw.banInfo.violationReason) lines.push(`📌 السبب: ${raw.banInfo.violationReason}`);
    if (raw.banInfo.canAppeal === true) lines.push('✅ يمكن الاستئناف عبر واتساب');
    else if (raw.banInfo.canAppeal === false) lines.push('⛔ حظر دائم — لا يمكن الاستئناف');
  }

  return lines.join('\n');
}

async function isDangerous(number) {
  const r = await checkStatus(number);
  if (!r.ok) return { dangerous: false, error: r.error };
  const info = interpret(r.raw);
  return { dangerous: info.banned || info.restricted, info, raw: r.raw };
}

async function handleAccountCheck(from, text, extractAllNumbers, replyFn) {
  const nums = extractAllNumbers(text);
  if (!nums.length) {
    await replyFn('❌ الاستخدام: .فحص_حساب +218XXXXXXXXX');
    return;
  }

  for (const num of nums.slice(0, 3)) {
    await replyFn(`⏳ جاري الاستعلام عن +${num} ...`);
    const result = await checkStatus(num);

    if (!result.ok) {
      await replyFn(`❌ فشل الفحص عن +${num}: ${result.error}\nالحالة غير معروفة.`);
      continue;
    }

    await replyFn(
      `『 🔎 حالة الحساب 』\n\n${format(num, result.raw)}\n\n` +
      `⚠️ المصدر: واجهة طرف ثالث غير رسمية — قد تخطئ`
    );
  }
}

module.exports = {
  checkStatus,
  interpret,
  format,
  isDangerous,
  handleAccountCheck
};
