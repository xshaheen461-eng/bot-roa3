// ============================================================
// bancheck.js — v1.0
// فحص حالة حساب واتساب (نشط / محظور / مقيّد)
// يستخدم Venom Ban Checker API (طرف ثالث، مجاني، بدون مفتاح)
// ملاحظة: هذه الواجهة ليست رسمية من واتساب — النتائج للإشارة فقط
// ============================================================

const VENOM_API = 'https://api.venomtechwrld.name.ng/check/status';
const CACHE_TTL_MS = 10 * 60 * 1000; // كاش 10 دقائق لكل رقم
const _cache = new Map();

function _norm(n) {
  return String(n || '').replace(/[^0-9]/g, '');
}

// ===== الاستعلام الأساسي =====
async function checkStatus(number) {
  const clean = _norm(number);
  if (!clean || clean.length < 9) {
    return { ok: false, error: 'رقم غير صالح' };
  }

  // كاش
  const hit = _cache.get(clean);
  if (hit && Date.now() - hit.t < CACHE_TTL_MS) {
    return { ok: true, raw: hit.raw, cached: true };
  }

  try {
    const res = await fetch(VENOM_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: '+' + clean }),
      signal: AbortSignal.timeout(12000)
    });

    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }

    const data = await res.json();
    _cache.set(clean, { raw: data, t: Date.now() });
    return { ok: true, raw: data };
  } catch (e) {
    return { ok: false, error: e.message || 'فشل الاتصال' };
  }
}

// ===== تفسير النتيجة =====
function interpret(raw) {
  if (!raw || typeof raw !== 'object') {
    return { verdict: 'unknown', label: '❓ غير معروف', banned: false, restricted: false, active: false };
  }

  const status = String(raw.status || raw.account_status || raw.state || '').toLowerCase();
  const isBanned = raw.isBanned === true || raw.banned === true || /ban/.test(status);
  const isRestricted = raw.isRestricted === true || /restrict/.test(status);
  const isActive = raw.exists === true || /active|normal|ok/.test(status);

  if (isBanned) {
    return { verdict: 'banned', label: '🚫 محظور', banned: true, restricted: false, active: false };
  }
  if (isRestricted) {
    return { verdict: 'restricted', label: '⚠️ مقيّد', banned: false, restricted: true, active: false };
  }
  if (isActive) {
    return { verdict: 'active', label: '✅ نشط', banned: false, restricted: false, active: true };
  }
  return { verdict: 'unknown', label: '❓ غير معروف', banned: false, restricted: false, active: false };
}

// ===== تنسيق للعرض =====
function format(number, raw) {
  const clean = _norm(number);
  const info = interpret(raw);
  const lines = [];
  lines.push(`📱 الرقم: +${clean}`);
  lines.push(`📊 الحالة: ${info.label}`);

  if (info.banned) {
    if (raw.banType) lines.push(`📌 نوع الحظر: ${raw.banType}`);
    if (raw.banReason) lines.push(`📌 السبب: ${raw.banReason}`);
    if (raw.banDate) lines.push(`📅 تاريخ الحظر: ${raw.banDate}`);
    if (raw.canAppeal === false) lines.push('⛔ حظر دائم — لا يمكن الاستئناف');
    else if (raw.canAppeal === true) lines.push('✅ يمكن الاستئناف عبر واتساب');
  } else if (info.restricted) {
    lines.push('⚠️ الحساب مقيّد — قد يكون لديه سجل إبلاغات');
  }

  return lines.join('\n');
}

// ===== هل الرقم "خطير" (محظور أو مقيّد)؟ =====
async function isDangerous(number) {
  const r = await checkStatus(number);
  if (!r.ok) return { dangerous: false, error: r.error };
  const info = interpret(r.raw);
  return { dangerous: info.banned || info.restricted, info, raw: r.raw };
}

// ===== معالج أمر البوت: .فحص_حساب +218XXXXXXXXX =====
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
      await replyFn(`❌ فشل الاستعلام عن +${num}: ${result.error}`);
      continue;
    }

    const formatted = format(num, result.raw);
    await replyFn(
      `『 🔎 حالة الحساب 』\n\n${formatted}\n\n` +
      `⚠️ المصدر: واجهة طرف ثالث — للإشارة فقط`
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
