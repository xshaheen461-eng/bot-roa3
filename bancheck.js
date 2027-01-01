// ============================================================
// bancheck.js — v2.1 (لا يعرض "نشط" إلا برد صريح من الواجهة)
// ============================================================

const CHECK_API = 'https://inconnu-check-ban-api.onrender.com/check';
const CACHE_TTL_MS = 10 * 60 * 1000;
const _cache = new Map();

function _norm(n) {
  return String(n || '').replace(/[^0-9]/g, '');
}

function interpret(raw) {
  const make = (verdict, label) => ({
    verdict, label,
    banned: verdict === 'banned',
    restricted: verdict === 'restricted',
    active: verdict === 'active'
  });
  const unknown = make('unknown', '❓ غير معروف');
  if (!raw || typeof raw !== 'object') return unknown;

  const status = String(raw.status || '').toLowerCase();

  if (raw.banned === true || raw.isBanned === true || status === 'banned') {
    return make('banned', '🚫 محظور');
  }
  if (raw.restricted === true || status === 'restricted') {
    return make('restricted', '⚠️ مقيّد');
  }
  // أي خطأ أو حالة غير مفهومة = غير معروف، وليس نشطاً
  if (raw.error || raw.success === false) return unknown;
  // مثل reason: "fail" مع banned: false = الواجهة لم تستطع الفحص
  if (/fail|error|timeout|limit/i.test(String(raw.reason || ''))) return unknown;
  if (status && !['active', 'ok', 'success'].includes(status)) return unknown;
  if (raw.banned === false || raw.isBanned === false || status === 'active') {
    return make('active', '✅ غير محظور (حسب الواجهة)');
  }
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
    const res = await fetch(CHECK_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: '+' + clean }),
      signal: AbortSignal.timeout(15000)
    });

    if (!res.ok) {
      console.log('bancheck: HTTP', res.status);
      return { ok: false, error: `HTTP ${res.status}` };
    }

    const data = await res.json();
    if (interpret(data).verdict === 'unknown') {
      console.log('bancheck: رد غير مفهوم:', JSON.stringify(data).slice(0, 300));
    } else {
      _cache.set(clean, { raw: data, t: Date.now() });
    }
    return { ok: true, raw: data };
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

  if (raw && raw.reason) {
    lines.push(`📌 السبب: ${raw.reason}`);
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
      `⚠️ المصدر: واجهة طرف ثالث غير رسمية — قد تخطئ، ولا تكشف التقييد بشكل موثوق`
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
