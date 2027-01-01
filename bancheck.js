// ============================================================
// bancheck.js — v2.0 (API بديل مجاني)
// ============================================================

const CHECK_API = 'https://inconnu-check-ban-api.onrender.com/check';
const CACHE_TTL_MS = 10 * 60 * 1000;
const _cache = new Map();

function _norm(n) {
  return String(n || '').replace(/[^0-9]/g, '');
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
    const res = await fetch(CHECK_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: '+' + clean }),
      signal: AbortSignal.timeout(15000)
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

function interpret(raw) {
  if (!raw || typeof raw !== 'object') {
    return { verdict: 'unknown', label: '❓ غير معروف', banned: false, restricted: false, active: false };
  }

  // الواجهة الجديدة ترجع banned: true/false و reason
  if (raw.banned === true) {
    return { verdict: 'banned', label: '🚫 محظور', banned: true, restricted: false, active: false };
  }
  // بعض الواجهات ترجع status
  if (raw.status === 'banned') {
    return { verdict: 'banned', label: '🚫 محظور', banned: true, restricted: false, active: false };
  }
  if (raw.banned === false) {
    return { verdict: 'active', label: '✅ نشط', banned: false, restricted: false, active: true };
  }
  return { verdict: 'unknown', label: '❓ غير معروف', banned: false, restricted: false, active: false };
}

function format(number, raw) {
  const clean = _norm(number);
  const info = interpret(raw);
  const lines = [];
  lines.push(`📱 الرقم: +${clean}`);
  lines.push(`📊 الحالة: ${info.label}`);

  if (raw && raw.reason) {
    lines.push(`📌 السبب: ${raw.reason}`);
  }

  return lines.join('\n');
}

async function isDangerous(number) {
  const r = await checkStatus(number);
  if (!r.ok) return { dangerous: false, error: r.error };
  const info = interpret(r.raw);
  return { dangerous: info.banned, info, raw: r.raw };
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
