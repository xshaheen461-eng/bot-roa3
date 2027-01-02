// ===== توافق مع الكود القديم الذي ينادي checkStatus =====
async function checkStatus(number, opts = {}) {
  const profile = await checkFullProfile(number, opts);
  if (!profile || !profile.ok) return profile || { ok: false, error: 'فشل الفحص' };
  // نرفق raw + status للأكواد القديمة
  return {
    ...profile,
    raw: profile,
    status: profile.statusKey || 'active',
    banned: profile.statusKey === 'banned' || profile.statusKey === 'not_registered',
    restricted: profile.statusKey === 'restricted' || profile.isRestrictedNow
  };
}

function formatLegacy(number, data) {
  if (data && data.number && (data.score !== undefined || data.label)) {
    return formatProfile(data);
  }
  return `📱 الرقم: +${jidNum(number)}\n📊 الحالة: نشط`;
}
