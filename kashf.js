// kashf.js - v2 - كشف الرقم المخفي بأقصى عدد من المصادر
// ملاحظة: واتساب يحمي الخصوصية. البوت يجيب الرقم فقط إذا كان متاحاً
// من أحد المصادر (participantPn / cache / getPNForLID / groupMeta ...)

const _hooks = { link: () => {}, lookup: () => '' };

function setHooks(h) {
  if (h && typeof h.link === 'function') _hooks.link = h.link;
  if (h && typeof h.lookup === 'function') _hooks.lookup = h.lookup;
}

function _digits(s) {
  return String(s || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

function _isValidPhone(n) {
  return !!n && n.length >= 9 && n.length <= 15;
}

// استخراج كل المصادر المحتملة من الرسالة والسياق
function _extractPNSources(msgKey, contextInfo, quotedParticipant) {
  const out = [];
  if (msgKey) {
    if (msgKey.participantPn) out.push(msgKey.participantPn);
    if (msgKey.participantAlt) out.push(msgKey.participantAlt);
    if (msgKey.remoteJidAlt) out.push(msgKey.remoteJidAlt);
  }
  if (contextInfo) {
    if (contextInfo.participant) out.push(contextInfo.participant);
    if (contextInfo.participantPn) out.push(contextInfo.participantPn);
  }
  if (quotedParticipant) out.push(quotedParticipant);
  return out.filter(Boolean);
}

// محاولة إيجاد الرقم داخل قائمة مشاركين
function _findPhoneInParticipants(participants, lidNum) {
  if (!Array.isArray(participants)) return null;
  for (const p of participants) {
    const pid = _digits(p.id);
    const plid = _digits(p.lid || '');
    if (pid !== lidNum && plid !== lidNum) continue;
    if (p.phoneNumber) {
      const n = _digits(p.phoneNumber);
      if (_isValidPhone(n) && n !== lidNum) return n;
    }
  }
  return null;
}

// محاولة شاملة لتحويل LID إلى رقم
async function _resolvePhone(sock, lidNum, opts, h) {
  opts = opts || {};
  h = h || {};
  const linkFn = h.linkLid || _hooks.link;
  const lookupFn = h.lookupLid || _hooks.lookup;
  const tried = [];

  // 1) participantPn / participantAlt / contextInfo
  const sources = _extractPNSources(opts.msgKey, opts.contextInfo, opts.quotedParticipant);
  for (const c of sources) {
    const cs = String(c);
    if (cs.endsWith('@lid')) continue; // هذا LID ثاني، تجاهل
    const n = _digits(cs);
    if (!_isValidPhone(n) || n === lidNum) continue;
    if (cs.endsWith('@s.whatsapp.net') || /^\d+$/.test(cs)) {
      try { linkFn(lidNum, n); } catch (_) {}
      return { phone: n, source: 'participantPn' };
    }
  }
  tried.push('participantPn');

  // 2) الكاش الداخلي (lidMap)
  try {
    const cached = lookupFn(lidNum);
    if (cached && cached !== lidNum && _isValidPhone(cached)) {
      return { phone: cached, source: 'cache' };
    }
  } catch (_) {}
  tried.push('cache');

  // 3) getPNForLID API + الـ cache الداخلي للـ lidMapping
  try {
    const lm = sock.signalRepository && sock.signalRepository.lidMapping;
    if (lm) {
      // 3a) الـ map الداخلي
      try {
        if (lm.lidToPN) {
          const v1 = lm.lidToPN[lidNum + '@lid'] || lm.lidToPN[lidNum];
          const n1 = _digits(v1);
          if (_isValidPhone(n1) && n1 !== lidNum) {
            try { linkFn(lidNum, n1); } catch (_) {}
            return { phone: n1, source: 'lidMapping.cache' };
          }
        }
      } catch (_) {}
      // 3b) الـ API
      if (typeof lm.getPNForLID === 'function') {
        const pn = await lm.getPNForLID(lidNum + '@lid');
        const n = _digits(pn);
        if (_isValidPhone(n) && n !== lidNum) {
          try { linkFn(lidNum, n); } catch (_) {}
          return { phone: n, source: 'getPNForLID' };
        }
      }
    }
  } catch (_) {}
  tried.push('getPNForLID');

  // 4) onWhatsApp (يحاول استعلام السيرفر بالـ LID)
  try {
    if (typeof sock.onWhatsApp === 'function') {
      const r = await sock.onWhatsApp(lidNum + '@s.whatsapp.net');
      if (Array.isArray(r) && r[0]) {
        const j = r[0].jid || r[0].phone || '';
        const n = _digits(j);
        if (_isValidPhone(n) && n !== lidNum) {
          try { linkFn(lidNum, n); } catch (_) {}
          return { phone: n, source: 'onWhatsApp' };
        }
      }
    }
  } catch (_) {}
  tried.push('onWhatsApp');

  // 5) بيانات القروب الحالي
  if (opts.groupJid) {
    try {
      const meta = await sock.groupMetadata(opts.groupJid);
      const found = _findPhoneInParticipants(meta.participants, lidNum);
      if (found) {
        try { linkFn(lidNum, found); } catch (_) {}
        return { phone: found, source: 'groupMeta' };
      }
    } catch (_) {}
  }
  tried.push('groupMeta');

  // 6) مسح كل القروبات (بطيء لكن شامل)
  if (opts.deep !== false) {
    try {
      const all = await sock.groupFetchAllParticipating();
      for (const gjid in all) {
        const g = all[gjid];
        if (!g || !g.participants) continue;
        const found = _findPhoneInParticipants(g.participants, lidNum);
        if (found) {
          try { linkFn(lidNum, found); } catch (_) {}
          return { phone: found, source: 'allGroups' };
        }
      }
    } catch (_) {}
  }
  tried.push('allGroups');

  return { phone: null, tried };
}

// ===== الأمر .كشف =====
async function kashfCommand(sock, m, h) {
  try {
    if (!m || !m.key || !m.message) return;
    const from = m.key.remoteJid;
    if (!from || !from.endsWith('@g.us')) return;

    // استخرج نص الرسالة من كل الأنواع الممكنة
    const msg = m.message;
    let text = '';
    if (msg.conversation) text = msg.conversation;
    else if (msg.extendedTextMessage && msg.extendedTextMessage.text) text = msg.extendedTextMessage.text;
    else if (msg.imageMessage && msg.imageMessage.caption) text = msg.imageMessage.caption;
    else if (msg.videoMessage && msg.videoMessage.caption) text = msg.videoMessage.caption;
    else if (msg.documentMessage && msg.documentMessage.caption) text = msg.documentMessage.caption;
    text = String(text || '').trim();

    // فعّل فقط على .كشف
    if (!/^[.．]\s*كشف\b/i.test(text)) return;

    // مالك فقط
    if (!h.isOwnerMsg || !h.isOwnerMsg(m)) return;

    // استخرج السياق (الرد والمنشن)
    const ctx = (msg.extendedTextMessage && msg.extendedTextMessage.contextInfo) ||
                (msg.imageMessage && msg.imageMessage.contextInfo) ||
                (msg.videoMessage && msg.videoMessage.contextInfo) ||
                (msg.documentMessage && msg.documentMessage.contextInfo) ||
                (msg.audioMessage && msg.audioMessage.contextInfo) || {};

    let targetJid = null;
    let quotedParticipant = null;

    // 1) رد على رسالة → الهدف = مرسل الرسالة المقتبسة
    if (ctx.quotedMessage) {
      quotedParticipant = ctx.participant || ctx.participantPn || null;
      targetJid = quotedParticipant;
    }

    // 2) منشن
    if (!targetJid && ctx.mentionedJid && ctx.mentionedJid.length) {
      targetJid = ctx.mentionedJid[0];
    }

    // 3) رقم مكتوب في الأمر
    if (!targetJid) {
      const nums = text.match(/\d{9,15}/g);
      if (nums && nums.length) targetJid = nums[0];
    }

    if (!targetJid) {
      await sock.sendMessage(from, {
        text: '❌ الطريقة:\n• رد على رسالة الشخص واكتب .كشف\n• أو امنشنه واكتب .كشف'
      }, { quoted: m });
      return;
    }

    const targetNum = _digits(targetJid);
    const targetIsLid = String(targetJid).endsWith('@lid');

    let phone = null, source = null, tried = [];

    if (!targetIsLid && _isValidPhone(targetNum)) {
      // الرقم أصلاً ظاهر
      phone = targetNum;
      source = 'visible';
    } else {
      // نحاول نكشفه من LID
      const res = await _resolvePhone(sock, targetNum, {
        msgKey: m.key,
        contextInfo: ctx,
        quotedParticipant: quotedParticipant,
        groupJid: from,
        deep: true
      }, h);
      phone = res.phone;
      source = res.source;
      tried = res.tried || [];
    }

    const name = (h.nameOf && h.nameOf([targetNum, phone])) || '';

    if (phone) {
      const srcLabel = {
        'visible': 'الرقم ظاهر أصلاً (بدون LID)',
        'participantPn': 'من بيانات الرسالة (participantPn)',
        'cache': 'من ذاكرة البوت (lidMap)',
        'lidMapping.cache': 'من cache سيرفر واتساب',
        'getPNForLID': 'من سيرفر واتساب (API)',
        'onWhatsApp': 'من استعلام واتساب',
        'groupMeta': 'من بيانات القروب',
        'allGroups': 'من مسح القروبات'
      }[source] || source || '';

      const reply =
        `🔍 *نتيجة الكشف*\n\n` +
        `👤 الاسم: ${name || 'غير معروف'}\n` +
        `📱 الرقم: +${phone}\n` +
        `🆔 المعرف الداخلي (LID): ${targetNum}\n` +
        `📍 المصدر: ${srcLabel}\n\n` +
        `🔗 https://wa.me/${phone}`;

      await sock.sendMessage(from, {
        text: reply,
        mentions: [targetJid + (String(targetJid).includes('@') ? '' : '@s.whatsapp.net')]
      }, { quoted: m });
    } else {
      // ما قدرنا نكشف - نشرح بصراحة
      const reply =
        `🔍 *نتيجة الكشف*\n\n` +
        `👤 الاسم: ${name || 'غير معروف'}\n` +
        `🆔 المعرف الداخلي (LID): ${targetNum}\n\n` +
        `⚠️ *ما قدرت أجيب الرقم*\n` +
        `📌 السبب: الشخص مفعّل الخصوصية (رقمه مخفي عن البوت على مستوى واتساب)\n\n` +
        `💡 *حلول بديلة:*\n` +
        `1) احفظ جهة الاتصال من القروب - رقمه راح يظهر لك في تطبيق واتساب\n` +
        `2) اضغط على منشن الشخص في رسالته - بطاقته راح تظهر لك\n` +
        `3) رد على رسالته واطلب منه يرسل رقمه\n\n` +
        `🔎 المصادر اللي جربتها: ${tried.join(' | ')}`;

      await sock.sendMessage(from, {
        text: reply,
        mentions: [targetJid + (String(targetJid).includes('@') ? '' : '@s.whatsapp.net')]
      }, { quoted: m });
    }
  } catch (e) {
    console.error('kashf error:', e && e.message);
  }
}

// ===== كشف تلقائي عند جهة اتصال =====
async function autoContactReveal(sock, m) {
  try {
    if (!m || !m.message || !m.key) return;
    const from = m.key.remoteJid;
    if (!from || !from.endsWith('@g.us')) return;

    const sender = m.key.participant || m.key.remoteJid;
    const senderPn = m.key.participantPn || m.key.participantAlt || '';
    const senderNum = _digits(sender);
    const pnNum = _digits(senderPn);

    if (String(sender).endsWith('@lid') && _isValidPhone(pnNum) && pnNum !== senderNum) {
      try { _hooks.link(senderNum, pnNum); } catch (_) {}
    }
  } catch (_) {}
}

// ===== التقاط LID→PN من كل رسالة =====
function harvestLid(sock, m) {
  try {
    if (!m || !m.key) return;
    const k = m.key;
    const who = k.participant || k.remoteJid;
    const alt = k.participantPn || k.participantAlt || k.remoteJidAlt || '';
    if (!who || !alt) return;

    const wStr = String(who);
    const aStr = String(alt);
    const wNum = _digits(wStr);
    const aNum = _digits(aStr);
    if (!wNum || !aNum || wNum === aNum) return;

    // لو واحد @lid والثاني @s.whatsapp.net
    if (wStr.endsWith('@lid') && aStr.endsWith('@s.whatsapp.net')) {
      try { _hooks.link(wNum, aNum); } catch (_) {}
    } else if (aStr.endsWith('@lid') && wStr.endsWith('@s.whatsapp.net')) {
      try { _hooks.link(aNum, wNum); } catch (_) {}
    }
  } catch (_) {}
}

// ===== التقاط LID→PN من تحديثات القروبات =====
function harvestGroupUpdate(u) {
  try {
    if (!u || !u.participants) return;
    for (const p of u.participants) {
      if (typeof p !== 'object' || !p) continue;
      const pnStr = p.phoneNumber || '';
      if (!pnStr) continue;
      const pnNum = _digits(pnStr);
      if (!_isValidPhone(pnNum)) continue;

      if (p.lid) {
        const lidNum = _digits(p.lid);
        if (lidNum && lidNum !== pnNum) {
          try { _hooks.link(lidNum, pnNum); } catch (_) {}
        }
      }
      if (p.id && String(p.id).endsWith('@lid')) {
        const lidNum = _digits(p.id);
        if (lidNum && lidNum !== pnNum) {
          try { _hooks.link(lidNum, pnNum); } catch (_) {}
        }
      }
    }
  } catch (_) {}
}

module.exports = {
  kashfCommand,
  autoContactReveal,
  harvestLid,
  harvestGroupUpdate,
  setHooks
};
