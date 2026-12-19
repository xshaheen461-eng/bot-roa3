// kashf.js - v6 FINAL - كشف الرقم من المنشن / الرد / جهة الاتصال المخفية (vCard + LID)
// متوافق مع index.js - bot-roa3 v35.1-GUARD

const ONLY_OWNER = true; // true = الأمر .كشف للمالك فقط

const _hooks = {
  link: () => {},
  lookup: () => ''
};

function setHooks(h) {
  if (h && typeof h.link === 'function') _hooks.link = h.link;
  if (h && typeof h.lookup === 'function') _hooks.lookup = h.lookup;
}

const getDigits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');

function isPhoneNum(n) {
  return !!n && /^\d{9,15}$/.test(n);
}

function linkLidSafe(lid, phone) {
  const l = getDigits(lid);
  const p = getDigits(phone);
  if (!l || !p || l === p) return;
  try { _hooks.link(l, p); } catch (e) {}
}

function lookupLidSafe(lid) {
  const l = getDigits(lid);
  if (!l) return '';
  try {
    const v = _hooks.lookup(l);
    return v ? getDigits(v) : '';
  } catch (e) {
    return '';
  }
}

// ===== استخراج معلومات بطاقة جهة الاتصال من vCard =====
function parseVcard(vcard) {
  const out = { name: '', phone: '', lid: '', username: '', rawNumber: '' };
  if (!vcard) return out;
  const str = String(vcard);

  const fn = str.match(/FN[^:]*:\s*(.+)/i);
  if (fn && fn[1]) out.name = fn[1].trim().replace(/\r/g, '');

  const waid = str.match(/waid=([^;\r\n]+)/i);
  if (waid && waid[1]) {
    const raw = waid[1].trim();
    out.rawNumber = getDigits(raw);
    if (/@lid/i.test(raw)) out.lid = getDigits(raw);
    else if (isPhoneNum(out.rawNumber)) out.phone = out.rawNumber;
  }

  const tel = str.match(/TEL[^:]*:\s*(.+)/i);
  if (tel && tel[1]) {
    const raw = tel[1].trim();
    if (/@lid/i.test(raw)) out.lid = out.lid || getDigits(raw);
    else {
      const n = getDigits(raw);
      if (isPhoneNum(n)) out.phone = out.phone || n;
    }
  }

  const jid = str.match(/jid=([^;\r\n]+)/i);
  if (jid && jid[1]) {
    const raw = jid[1].trim();
    if (/@lid/i.test(raw)) out.lid = out.lid || getDigits(raw);
    else if (/@s\.whatsapp\.net/i.test(raw)) out.phone = out.phone || getDigits(raw);
  }

  const userMatch =
    str.match(/X-WA-USERNAME[^:]*:\s*(.+)/i) ||
    str.match(/username[^:]*:\s*(.+)/i);
  if (userMatch && userMatch[1]) out.username = userMatch[1].trim();

  // إذا الرقم 15 خانة ويبدأ بـ 1 أو 2 فهو غالباً LID وليس رقم هاتف
  if (!out.lid && out.phone && out.phone.length === 15 && /^[12]/.test(out.phone)) {
    out.lid = out.phone;
    out.phone = '';
  }

  return out;
}

// ===== استخراج جهات الاتصال من الرسالة أو المقتبس منها =====
function extractContactsFromMessage(msg) {
  const list = [];
  if (!msg) return list;

  const collect = (m) => {
    if (!m) return;
    if (m.contactMessage && m.contactMessage.vcard) {
      const info = parseVcard(m.contactMessage.vcard);
      if (m.contactMessage.displayName) info.name = info.name || m.contactMessage.displayName;
      list.push(info);
    }
    if (m.contactsArrayMessage && Array.isArray(m.contactsArrayMessage.contacts)) {
      for (const c of m.contactsArrayMessage.contacts) {
        if (c && c.vcard) {
          const info = parseVcard(c.vcard);
          if (c.displayName) info.name = info.name || c.displayName;
          list.push(info);
        }
      }
    }
  };

  collect(msg);

  const ctx = getContextInfo({ message: msg });
  if (ctx && ctx.quotedMessage) {
    collect(ctx.quotedMessage);
  }

  return list;
}

function getContextInfo(msg) {
  const m = (msg && msg.message) || {};
  return (
    (m.extendedTextMessage && m.extendedTextMessage.contextInfo) ||
    (m.imageMessage && m.imageMessage.contextInfo) ||
    (m.videoMessage && m.videoMessage.contextInfo) ||
    (m.documentMessage && m.documentMessage.contextInfo) ||
    (m.audioMessage && m.audioMessage.contextInfo) ||
    null
  );
}

function numberFromText(text) {
  const m = String(text || '').match(/\b(\+?\d{9,15})\b/);
  return m ? getDigits(m[1]) : '';
}

// ===== تحويل LID أو بطاقة إلى رقم حقيقي =====
async function resolveLidToPhone(sock, target, groupJid) {
  // ملاحظة: rawNumber ما يتحول LID اذا فيه رقم هاتف صريح (كان يسبب ان كل بطاقة عادية تطلع 'مخفي')
  const lid = getDigits(target.lid || (String(target.id || '').endsWith('@lid') ? target.id : '') || (target.phone ? '' : target.rawNumber) || '');
  const directPhone = getDigits(target.phone || (String(target.id || '').endsWith('@s.whatsapp.net') ? target.id : '') || '');

  if (directPhone && directPhone !== lid && isPhoneNum(directPhone)) {
    return { phone: directPhone, hidden: false, lid, source: 'بطاقة جهة الاتصال / JID مباشر' };
  }

  if (!lid) {
    if (target.username) {
      return { phone: '', hidden: true, lid: '', source: 'يوزرنيم فقط (' + target.username + ')' };
    }
    return { phone: '', hidden: true, lid: '', source: 'لا يوجد رقم أو LID' };
  }

  // 1) كاش البوت (lidMap)
  const cached = lookupLidSafe(lid);
  if (cached && cached !== lid && isPhoneNum(cached)) {
    return { phone: cached, hidden: false, lid, source: 'ذاكرة البوت (lidMap)' };
  }

  // 2) lidsync أو sock.lid.resolve
  try {
    if (sock && sock.lid && typeof sock.lid.resolve === 'function') {
      const r = await sock.lid.resolve(lid + '@lid');
      const n = getDigits(r);
      if (n && n !== lid && isPhoneNum(n)) {
        linkLidSafe(lid, n);
        return { phone: n, hidden: false, lid, source: 'lidsync' };
      }
    }
  } catch (e) {}

  // 3) Baileys signalRepository lidMapping
  try {
    const lm = sock && sock.signalRepository && sock.signalRepository.lidMapping;
    if (lm) {
      if (lm.lidToPN) {
        const v = lm.lidToPN[lid + '@lid'] || lm.lidToPN[lid];
        const n = getDigits(v);
        if (n && n !== lid && isPhoneNum(n)) {
          linkLidSafe(lid, n);
          return { phone: n, hidden: false, lid, source: 'lidMapping (كاش داخلي)' };
        }
      }
      if (typeof lm.getPNForLID === 'function') {
        for (const cand of [lid + '@lid', lid]) {
          try {
            const pn = await lm.getPNForLID(cand);
            const n = getDigits(pn);
            if (n && n !== lid && isPhoneNum(n)) {
              linkLidSafe(lid, n);
              return { phone: n, hidden: false, lid, source: 'سيرفر واتساب (getPNForLID)' };
            }
          } catch (e) {}
        }
      }
    }
  } catch (e) {}

  // 4) بيانات القروب الحالي
  if (groupJid && groupJid.endsWith('@g.us')) {
    try {
      const meta = await sock.groupMetadata(groupJid);
      for (const p of (meta.participants || [])) {
        const pid = getDigits(p.id);
        const plid = getDigits(p.lid || '');
        const ppn = getDigits(p.phoneNumber || '');
        if (pid === lid || plid === lid) {
          if (ppn && ppn !== lid && isPhoneNum(ppn)) {
            linkLidSafe(lid, ppn);
            return { phone: ppn, hidden: false, lid, source: 'بيانات القروب الحالي' };
          }
          if (String(p.id || '').endsWith('@s.whatsapp.net') && isPhoneNum(pid) && pid !== lid) {
            linkLidSafe(lid, pid);
            return { phone: pid, hidden: false, lid, source: 'بيانات القروب الحالي' };
          }
        }
      }
    } catch (e) {}
  }

  // 5) مسح كل القروبات
  try {
    const all = await sock.groupFetchAllParticipating();
    for (const gjid in all) {
      const parts = all[gjid] && all[gjid].participants;
      if (!Array.isArray(parts)) continue;
      for (const p of parts) {
        const pid = getDigits(p.id);
        const plid = getDigits(p.lid || '');
        const ppn = getDigits(p.phoneNumber || '');
        if (pid === lid || plid === lid) {
          if (ppn && ppn !== lid && isPhoneNum(ppn)) {
            linkLidSafe(lid, ppn);
            return { phone: ppn, hidden: false, lid, source: 'مسح كل القروبات' };
          }
          if (String(p.id || '').endsWith('@s.whatsapp.net') && isPhoneNum(pid) && pid !== lid) {
            linkLidSafe(lid, pid);
            return { phone: pid, hidden: false, lid, source: 'مسح كل القروبات' };
          }
        }
      }
    }
  } catch (e) {}

  // 6) الاحتياط: البحث في القيمة المعكوسة بـ lidMap إن كان الرقم هو المدخل
  return { phone: '', hidden: true, lid, source: 'واتساب لم يرسل الربط بين LID والرقم' };
}

// ===== الأمر .كشف =====
async function kashfCommand(sock, m, helpers) {
  const h = helpers || {};
  try {
    if (!m || !m.message || !m.key) return false;
    const msg = m.message;

    const raw =
      msg.conversation ||
      (msg.extendedTextMessage && msg.extendedTextMessage.text) ||
      (msg.imageMessage && msg.imageMessage.caption) ||
      (msg.videoMessage && msg.videoMessage.caption) ||
      (msg.documentMessage && msg.documentMessage.caption) ||
      '';

    const body = String(raw).replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim();
    if (!/^[.．]\s*كشف\b/i.test(body)) return false;

    const chat = m.key.remoteJid;
    if (!chat || !chat.endsWith('@g.us')) {
      await sock.sendMessage(chat, { text: '❗ هذا الأمر يعمل داخل القروبات فقط.' }, { quoted: m });
      return true;
    }

    const isOwner = m.key.fromMe || (h.isOwnerMsg && h.isOwnerMsg(m));
    if (ONLY_OWNER && !isOwner) return false;

    const ctx = getContextInfo(m);

    // 1) إذا كان الأمر رداً على جهة اتصال أو جهة اتصال داخل الرسالة
    const contacts = extractContactsFromMessage(msg);
    if (contacts.length > 0) {
      for (const c of contacts) {
        const res = await resolveLidToPhone(sock, c, chat);
        const name = c.name || (h.nameOf && h.nameOf([res.phone, res.lid])) || 'غير معروف';

        let info = '『 📇 كشف جهة الاتصال 』\n\n';
        info += `👤 *الاسم:* ${name}\n`;
        if (c.username) info += `🪪 *يوزرنيم:* ${c.username}\n`;

        if (res.phone) {
          info += `📱 *الرقم:* +${res.phone}\n`;
          info += `🔗 *الرابط:* https://wa.me/${res.phone}\n`;
        } else {
          info += `📱 *الرقم:* ⚠️ تعذّر الحصول عليه (مخفي عن البوت)\n`;
          if (res.lid) info += `🆔 *المعرّف (LID):* ${res.lid}\n`;
        }
        info += `📍 *المصدر:* ${res.source}\n`;

        if (!res.phone) {
          info += '\n⚠️ واتساب أرسل البطاقة بدون الرقم الحقيقي (رقم مخفي / يوزرنيم).\n💡 اضغط على جهة الاتصال من جوالك أو احفظها لتظهر لك.';
        }

        await sock.sendMessage(chat, { text: info }, { quoted: m });
      }
      return true;
    }

    // 2) تحديد الهدف: منشن / رد على شخص / رقم نصي
    let target = { id: '', lid: '', phone: '', name: '' };
    let source = '';

    if (ctx && Array.isArray(ctx.mentionedJid) && ctx.mentionedJid.length) {
      target.id = ctx.mentionedJid[0];
      source = 'المنشن';
      if (ctx.participantPn && isPhoneNum(getDigits(ctx.participantPn))) {
        target.phone = getDigits(ctx.participantPn);
      }
    } else if (ctx && (ctx.participant || ctx.participantPn || ctx.participantAlt)) {
      target.id = ctx.participant || ctx.participantPn || ctx.participantAlt;
      source = 'الرد على رسالته';
      if (ctx.participantPn && isPhoneNum(getDigits(ctx.participantPn))) {
        target.phone = getDigits(ctx.participantPn);
      } else if (ctx.participantAlt && isPhoneNum(getDigits(ctx.participantAlt))) {
        target.phone = getDigits(ctx.participantAlt);
      }
    } else {
      const n = numberFromText(body);
      if (n) {
        target.id = n + '@s.whatsapp.net';
        source = 'رقم مكتوب';
      }
    }

    if (!target.id) {
      await sock.sendMessage(chat, {
        text: '❗ منشن الشخص أو رد على رسالته/جهة الاتصال مع كتابة .كشف'
      }, { quoted: m });
      return true;
    }

    if (String(target.id).endsWith('@lid')) {
      target.lid = getDigits(target.id);
    } else if (String(target.id).endsWith('@s.whatsapp.net') || isPhoneNum(getDigits(target.id))) {
      target.phone = target.phone || getDigits(target.id);
    }

    const res = await resolveLidToPhone(sock, target, chat);
    const name = (h.nameOf && h.nameOf([res.phone, res.lid || getDigits(target.id)])) || 'غير معروف';

    let info = '『 🔍 كَشـف الـرقـم 』\n\n';
    info += `👤 *الاسم:* ${name}\n`;

    if (res.phone) {
      info += `📱 *الرقم:* +${res.phone}\n`;
      info += `🔗 *الرابط:* https://wa.me/${res.phone}\n`;
    } else {
      info += `📱 *الرقم:* ⚠️ تعذّر الحصول عليه\n`;
      if (res.lid) info += `🆔 *المعرّف (LID):* ${res.lid}\n`;
    }

    info += `📍 *المصدر:* ${source} (${res.source})\n`;

    if (!res.phone) {
      info += '\n⚠️ واتساب ما أعطى البوت الربط بين هذا المعرّف ورقمه، فما أقدر أكشفه الحين.\n💡 جرّب مرة ثانية بعد ما يرسل رسالة أو ستيكر في القروب.';
    }

    const mentionJid = target.id.includes('@') ? target.id : (target.id + '@s.whatsapp.net');
    await sock.sendMessage(chat, { text: info, mentions: [mentionJid] }, { quoted: m });
    return true;
  } catch (err) {
    console.error('kashfCommand error:', err && err.message ? err.message : err);
    return false;
  }
}

// ===== الكشف التلقائي عند إرسال جهة اتصال =====
// h اختياري: { ownerOnly, isOwnerMsg(m), replyTo: jid يستلم النتيجة بدل القروب, groupName(jid) }
async function autoContactReveal(sock, m, h) {
  try {
    const chat = m && m.key && m.key.remoteJid;
    if (!chat || !chat.endsWith('@g.us')) return false;
    if (h && h.ownerOnly && !(m.key.fromMe || (h.isOwnerMsg && h.isOwnerMsg(m)))) return false;
    const dest = (h && h.replyTo) || chat;

    const contacts = extractContactsFromMessage(m.message);
    if (!contacts.length) return false;

    for (const c of contacts) {
      const res = await resolveLidToPhone(sock, c, chat);
      const name = c.name || 'غير معروف';

      let info = '『 📇 كشف تلقائي لجهة الاتصال 』\n\n';
      info += `👤 *الاسم:* ${name}\n`;

      if (res.phone) {
        info += `📱 *الرقم:* +${res.phone}\n`;
        info += `🔗 *الرابط:* https://wa.me/${res.phone}`;
      } else {
        info += `📱 *الرقم:* ⚠️ مخفي عن البوت\n`;
        if (c.username) info += `🪪 *يوزرنيم:* ${c.username}\n`;
        if (res.lid) info += `🆔 *المعرّف (LID):* ${res.lid}\n`;
        info += `📍 *السبب:* ${res.source}`;
      }

      if (dest !== chat && h && typeof h.groupName === 'function') { try { info += '\n🏷️ من قروب: ' + (await h.groupName(chat)); } catch (e) {} }
      await sock.sendMessage(dest, { text: info }, dest === chat ? { quoted: m } : undefined).catch(() => {});
    }
    return true;
  } catch (err) {
    console.error('autoContactReveal error:', err && err.message ? err.message : err);
    return false;
  }
}

// ===== حفظ علاقات LID من الرسائل =====
function harvestLid(sock, m) {
  try {
    if (!m || !m.key) return;
    const k = m.key;
    const who = k.participant || k.remoteJid || '';
    const alts = [k.participantPn, k.participantAlt, k.remoteJidAlt].filter(Boolean);

    const whoStr = String(who);

    if (whoStr.endsWith('@lid')) {
      const lid = getDigits(whoStr);
      for (const a of alts) {
        const aStr = String(a);
        if (aStr.endsWith('@s.whatsapp.net') || isPhoneNum(getDigits(aStr))) {
          const p = getDigits(aStr);
          if (p && p !== lid && isPhoneNum(p)) linkLidSafe(lid, p);
        }
      }
    } else if (whoStr.endsWith('@s.whatsapp.net')) {
      const phone = getDigits(whoStr);
      for (const a of alts) {
        const aStr = String(a);
        if (aStr.endsWith('@lid')) {
          const l = getDigits(aStr);
          if (l && l !== phone) linkLidSafe(l, phone);
        }
      }
    }
  } catch (e) {}
}

// ===== حفظ علاقات LID من تحديثات القروب =====
function harvestGroupUpdate(u) {
  try {
    if (!u || !Array.isArray(u.participants)) return;
    for (const p of u.participants) {
      if (!p || typeof p !== 'object') continue;
      const id = getDigits(p.id || '');
      const lid = getDigits(p.lid || '');
      const pn = getDigits(p.phoneNumber || '');

      if (pn && id && id !== pn && isPhoneNum(pn)) linkLidSafe(id, pn);
      if (pn && lid && lid !== pn && isPhoneNum(pn)) linkLidSafe(lid, pn);

      if (id && lid && String(p.id).endsWith('@lid') && String(p.lid).endsWith('@s.whatsapp.net') && isPhoneNum(lid)) {
        linkLidSafe(id, lid);
      }
      if (id && pn && String(p.id).endsWith('@lid') && isPhoneNum(pn)) {
        linkLidSafe(id, pn);
      }
    }
  } catch (e) {}
}

module.exports = {
  kashfCommand,
  autoContactReveal,
  harvestLid,
  harvestGroupUpdate,
  setHooks,
  parseVcard,
  extractContactsFromMessage
};
