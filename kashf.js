// kashf.js - v7 - كشف الرقم من المنشن/الرد/بطاقة/اليوزرنيم + تفرقة Meta AI
// متوافق مع index.js - bot-roa3 v35.8-KASHF6

const ONLY_OWNER = true;

// ===== ثوابت Meta AI (حسابات رسمية من ميتا - مو بوتات ولا تهديدات) =====
const META_AI_IDS = ['867051314767696', '13135550002'];
const META_DEVICE = '99'; // جهاز @hosted المستضاف عند ميتا

const _hooks = {
  link: () => {},
  lookup: () => '',
  usernameLookup: () => '',   // index يعطينا: من يوزرنيم → رقم
  reverseUsername: () => ''   // index يعطينا: من رقم → يوزرنيم
};

function setHooks(h) {
  if (h && typeof h.link === 'function') _hooks.link = h.link;
  if (h && typeof h.lookup === 'function') _hooks.lookup = h.lookup;
  if (h && typeof h.usernameLookup === 'function') _hooks.usernameLookup = h.usernameLookup;
  if (h && typeof h.reverseUsername === 'function') _hooks.reverseUsername = h.reverseUsername;
}

const getDigits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
const isPhoneNum = (n) => !!n && /^\d{9,15}$/.test(n);

// ===== هل هذا حساب Meta AI الرسمي؟ =====
function isMetaAI(x) {
  const id = String((x && typeof x === 'object') ? (x.id || '') : (x || ''));
  const clean = id.split('@')[0].split(':')[0];
  return META_AI_IDS.indexOf(clean) !== -1;
}

// ===== هل هذا جهاز Meta مستضاف (@hosted - device 99)؟ =====
function isMetaHosted(x) {
  const id = String((x && typeof x === 'object') ? (x.id || '') : (x || ''));
  const parts = id.split(':');
  if (parts.length >= 2 && parts[1].split('@')[0] === META_DEVICE) return true;
  return false;
}

function linkLidSafe(lid, phone) {
  const l = getDigits(lid), p = getDigits(phone);
  if (!l || !p || l === p) return;
  try { _hooks.link(l, p); } catch (e) {}
}

function lookupLidSafe(lid) {
  const l = getDigits(lid);
  if (!l) return '';
  try { const v = _hooks.lookup(l); return v ? getDigits(v) : ''; } catch (e) { return ''; }
}

// ===== استخراج معلومات vCard (مع دعم اليوزرنيم) =====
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
    else { const n = getDigits(raw); if (isPhoneNum(n)) out.phone = out.phone || n; }
  }

  const jid = str.match(/jid=([^;\r\n]+)/i);
  if (jid && jid[1]) {
    const raw = jid[1].trim();
    if (/@lid/i.test(raw)) out.lid = out.lid || getDigits(raw);
    else if (/@s\.whatsapp\.net/i.test(raw)) out.phone = out.phone || getDigits(raw);
  }

  const userMatch =
    str.match(/X-WA-USERNAME[^:]*:\s*(.+)/i) ||
    str.match(/username[^:]*:\s*(.+)/i) ||
    str.match(/user[^:]*:\s*@?([a-zA-Z0-9._-]+)/i);
  if (userMatch && userMatch[1]) out.username = userMatch[1].trim().replace(/^@/, '');

  if (!out.lid && out.phone && out.phone.length === 15 && /^[12]/.test(out.phone)) {
    out.lid = out.phone; out.phone = '';
  }
  return out;
}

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
  if (ctx && ctx.quotedMessage) collect(ctx.quotedMessage);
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

// ===== [جديد] تحويل يوزرنيم → رقم =====
async function resolveUsernameToPhone(sock, username, groupJid) {
  const clean = String(username || '').replace(/^@/, '').trim();
  if (!clean) return null;

  // 1) خريطة مشتركة من index.js (USERNAMES)
  const cached = _hooks.usernameLookup ? _hooks.usernameLookup(clean) : '';
  if (cached && isPhoneNum(cached)) {
    return { phone: cached, lid: '', jid: cached + '@s.whatsapp.net', source: 'خريطة اليوزرنيم (ذاكرة البوت)' };
  }

  // 2) onWhatsApp API (بعض اليوزرنيمات تنحل)
  try {
    if (sock && typeof sock.onWhatsApp === 'function') {
      for (const cand of [clean, '@' + clean, clean + '@s.whatsapp.net']) {
        try {
          const res = await sock.onWhatsApp(cand);
          if (Array.isArray(res) && res[0] && res[0].exists && res[0].jid) {
            const jid = String(res[0].jid);
            if (jid.includes('@s.whatsapp.net')) {
              const phone = getDigits(jid);
              if (isPhoneNum(phone)) return { phone, lid: '', jid, source: 'onWhatsApp API' };
            }
            return { phone: '', lid: jid.includes('@lid') ? getDigits(jid) : '', jid, source: 'onWhatsApp (بدون رقم ظاهر)' };
          }
        } catch (e) {}
      }
    }
  } catch (e) {}

  // 3) القروب الحالي
  if (groupJid && groupJid.endsWith('@g.us')) {
    try {
      const meta = await sock.groupMetadata(groupJid);
      for (const p of (meta.participants || [])) {
        const un = String(p.username || '').replace(/^@/, '').toLowerCase();
        if (un && un === clean.toLowerCase()) {
          const phone = getDigits(p.phoneNumber || (String(p.id).endsWith('@s.whatsapp.net') ? p.id : ''));
          if (isPhoneNum(phone)) return { phone, lid: getDigits(p.lid || ''), jid: p.id, source: 'بيانات القروب الحالي' };
          return { phone: '', lid: getDigits(p.lid || p.id || ''), jid: p.id, source: 'عضو بالقروب - رقمه غير متوفر للبوت' };
        }
      }
    } catch (e) {}
  }

  // 4) مسح كل القروبات
  try {
    const all = await sock.groupFetchAllParticipating();
    for (const gjid in all) {
      const parts = all[gjid] && all[gjid].participants;
      if (!Array.isArray(parts)) continue;
      for (const p of parts) {
        const un = String(p.username || '').replace(/^@/, '').toLowerCase();
        if (un && un === clean.toLowerCase()) {
          const phone = getDigits(p.phoneNumber || (String(p.id).endsWith('@s.whatsapp.net') ? p.id : ''));
          if (isPhoneNum(phone)) return { phone, lid: getDigits(p.lid || ''), jid: p.id, source: 'مسح كل القروبات' };
          return { phone: '', lid: getDigits(p.lid || p.id || ''), jid: p.id, source: 'موجود بقروب ثاني - رقمه غير متوفر' };
        }
      }
    }
  } catch (e) {}

  return { phone: '', lid: '', jid: '', source: 'اليوزرنيم غير معروف للبوت (ما لقيناه بأي قروب)' };
}

// ===== [جديد] تحويل يوزرنيم → JID (للرد) =====
async function resolveUsernameToJid(sock, username, groupJid) {
  const r = await resolveUsernameToPhone(sock, username, groupJid);
  if (!r) return null;
  if (r.phone) return r.phone + '@s.whatsapp.net';
  if (r.lid) return r.lid + '@lid';
  if (r.jid) return r.jid;
  return null;
}

// ===== تحويل LID → رقم (مع دعم Meta AI) =====
async function resolveLidToPhone(sock, target, groupJid) {
  // 1) هل Meta AI رسمي؟
  if (isMetaAI(target) || isMetaAI(target.id) || isMetaHosted(target)) {
    return {
      phone: '', hidden: true, lid: '', isMeta: true,
      username: target.username || '',
      source: 'حساب Meta AI الرسمي - مو شخص (لا يُعتبر تهديد/بوت)'
    };
  }

  const lid = getDigits(target.lid || (String(target.id || '').endsWith('@lid') ? target.id : '') || (target.phone ? '' : target.rawNumber) || '');
  const directPhone = getDigits(target.phone || (String(target.id || '').endsWith('@s.whatsapp.net') ? target.id : '') || '');

  // 2) رقم مباشر
  if (directPhone && directPhone !== lid && isPhoneNum(directPhone)) {
    return { phone: directPhone, hidden: false, lid, username: target.username || '', source: 'بطاقة / JID مباشر' };
  }

  // 3) يوزرنيم فقط (بدون LID) - نحاول نحوّله
  if (!lid && target.username) {
    const u = await resolveUsernameToPhone(sock, target.username, groupJid);
    if (u && u.phone) return { phone: u.phone, hidden: false, lid: u.lid || '', username: target.username, source: 'يوزرنيم → رقم (' + u.source + ')' };
    if (u && u.lid) {
      // حول Yوزرنيم لـ LID ثم حاول مرة ثانية
      const cached = lookupLidSafe(u.lid);
      if (cached && isPhoneNum(cached)) return { phone: cached, hidden: false, lid: u.lid, username: target.username, source: 'يوزرنيم → LID → رقم' };
      return { phone: '', hidden: true, lid: u.lid, username: target.username, source: 'يوزرنيم بدون رقم ظاهر (' + u.source + ')' };
    }
    return { phone: '', hidden: true, lid: '', username: target.username, source: 'يوزرنيم فقط - ' + (u ? u.source : 'غير معروف') };
  }

  if (!lid) {
    return { phone: '', hidden: true, lid: '', username: target.username || '', source: 'لا يوجد رقم أو LID' };
  }

  // 4) كاش البوت
  const cached = lookupLidSafe(lid);
  if (cached && cached !== lid && isPhoneNum(cached)) {
    return { phone: cached, hidden: false, lid, username: target.username || '', source: 'ذاكرة البوت (lidMap)' };
  }

  // 5) lidsync
  try {
    if (sock && sock.lid && typeof sock.lid.resolve === 'function') {
      const r = await sock.lid.resolve(lid + '@lid');
      const n = getDigits(r);
      if (n && n !== lid && isPhoneNum(n)) { linkLidSafe(lid, n); return { phone: n, hidden: false, lid, username: target.username || '', source: 'lidsync' }; }
    }
  } catch (e) {}

  // 6) signalRepository
  try {
    const lm = sock && sock.signalRepository && sock.signalRepository.lidMapping;
    if (lm) {
      if (lm.lidToPN) {
        const v = lm.lidToPN[lid + '@lid'] || lm.lidToPN[lid];
        const n = getDigits(v);
        if (n && n !== lid && isPhoneNum(n)) { linkLidSafe(lid, n); return { phone: n, hidden: false, lid, username: target.username || '', source: 'lidMapping' }; }
      }
      if (typeof lm.getPNForLID === 'function') {
        for (const cand of [lid + '@lid', lid]) {
          try {
            const pn = await lm.getPNForLID(cand);
            const n = getDigits(pn);
            if (n && n !== lid && isPhoneNum(n)) { linkLidSafe(lid, n); return { phone: n, hidden: false, lid, username: target.username || '', source: 'getPNForLID' }; }
          } catch (e) {}
        }
      }
    }
  } catch (e) {}

  // 7) القروب الحالي
  if (groupJid && groupJid.endsWith('@g.us')) {
    try {
      const meta = await sock.groupMetadata(groupJid);
      for (const p of (meta.participants || [])) {
        const pid = getDigits(p.id), plid = getDigits(p.lid || ''), ppn = getDigits(p.phoneNumber || '');
        if (pid === lid || plid === lid) {
          const un = p.username || target.username || '';
          if (ppn && ppn !== lid && isPhoneNum(ppn)) { linkLidSafe(lid, ppn); return { phone: ppn, hidden: false, lid, username: un, source: 'بيانات القروب' }; }
          if (String(p.id || '').endsWith('@s.whatsapp.net') && isPhoneNum(pid) && pid !== lid) { linkLidSafe(lid, pid); return { phone: pid, hidden: false, lid, username: un, source: 'بيانات القروب' }; }
        }
      }
    } catch (e) {}
  }

  // 8) كل القروبات
  try {
    const all = await sock.groupFetchAllParticipating();
    for (const gjid in all) {
      const parts = all[gjid] && all[gjid].participants;
      if (!Array.isArray(parts)) continue;
      for (const p of parts) {
        const pid = getDigits(p.id), plid = getDigits(p.lid || ''), ppn = getDigits(p.phoneNumber || '');
        if (pid === lid || plid === lid) {
          const un = p.username || target.username || '';
          if (ppn && ppn !== lid && isPhoneNum(ppn)) { linkLidSafe(lid, ppn); return { phone: ppn, hidden: false, lid, username: un, source: 'مسح كل القروبات' }; }
          if (String(p.id || '').endsWith('@s.whatsapp.net') && isPhoneNum(pid) && pid !== lid) { linkLidSafe(lid, pid); return { phone: pid, hidden: false, lid, username: un, source: 'مسح كل القروبات' }; }
        }
      }
    }
  } catch (e) {}

  return { phone: '', hidden: true, lid, username: target.username || '', source: 'واتساب لم يرسل الربط بين LID والرقم' };
}

// ===== صياغة تقرير موحّد =====
function formatKashfReport(name, res, extra) {
  let info = '『 🔍 كَشـف الـرقـم 』\n\n';
  info += `👤 *الاسم:* ${name}\n`;

  if (res.isMeta) {
    info += `🤖 *الحساب:* Meta AI الرسمي (مو شخص)\n`;
    info += `ℹ️ هذا حساب من ميتا - لا يُعتبر تهديد ولا بوت\n`;
    return info;
  }

  if (res.username) info += `🪪 *اليوزرنيم:* @${res.username}\n`;

  if (res.phone) {
    info += `📱 *الرقم:* +${res.phone}\n`;
    info += `🔗 *الرابط:* https://wa.me/${res.phone}\n`;
  } else {
    info += `📱 *الرقم:* ⚠️ تعذّر الحصول عليه\n`;
    if (res.lid) info += `🆔 *المعرّف (LID):* ${res.lid}\n`;
  }

  if (extra) info += `📍 *المصدر:* ${extra}\n`;
  info += `📍 *طريقة الحل:* ${res.source}\n`;

  if (!res.phone && !res.isMeta) {
    info += '\n⚠️ واتساب ما أعطى البوت الربط بين هذا المعرّف ورقمه.\n';
    if (res.username) info += '💡 اليوزرنيم محفوظ - لو راسلته بالمنشن باليوزرنيم ممكن يشتغل.\n';
    else info += '💡 جرّب مرة ثانية بعد ما يرسل رسالة أو ستيكر في القروب.\n';
  }
  return info;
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

    // ===== بطاقة جهة اتصال =====
    const contacts = extractContactsFromMessage(msg);
    if (contacts.length > 0) {
      for (const c of contacts) {
        // أولاً: جرب اليوزرنيم اذا موجود وما فيه رقم
        let res;
        if (!c.phone && !c.lid && c.username) {
          const u = await resolveUsernameToPhone(sock, c.username, chat);
          if (u && u.phone) res = { phone: u.phone, hidden: false, lid: u.lid || '', username: c.username, source: 'يوزرنيم → رقم (' + u.source + ')' };
          else res = { phone: '', hidden: true, lid: (u && u.lid) || '', username: c.username, source: (u ? u.source : 'يوزرنيم غير معروف') };
        } else {
          res = await resolveLidToPhone(sock, c, chat);
        }
        const name = c.name || (h.nameOf && h.nameOf([res.phone, res.lid])) || 'غير معروف';
        const info = formatKashfReport(name, res, 'بطاقة جهة اتصال');
        await sock.sendMessage(chat, { text: info }, { quoted: m });
      }
      return true;
    }

    // ===== منشن / رد / رقم / يوزرنيم مكتوب =====
    let target = { id: '', lid: '', phone: '', username: '', name: '' };
    let source = '';

    // (أ) منشن
    if (ctx && Array.isArray(ctx.mentionedJid) && ctx.mentionedJid.length) {
      target.id = ctx.mentionedJid[0];
      source = 'المنشن';
      if (ctx.participantPn && isPhoneNum(getDigits(ctx.participantPn))) target.phone = getDigits(ctx.participantPn);
    }
    // (ب) رد على رسالة
    else if (ctx && (ctx.participant || ctx.participantPn || ctx.participantAlt)) {
      target.id = ctx.participant || ctx.participantPn || ctx.participantAlt;
      source = 'الرد على رسالته';
      if (ctx.participantPn && isPhoneNum(getDigits(ctx.participantPn))) target.phone = getDigits(ctx.participantPn);
      else if (ctx.participantAlt && isPhoneNum(getDigits(ctx.participantAlt))) target.phone = getDigits(ctx.participantAlt);
    }
    // (ج) رقم أو @يوزرنيم مكتوب
    else {
      // @username مكتوب
      const unMention = body.match(/@([a-zA-Z0-9._-]{3,30})/);
      const numTxt = numberFromText(body);
      if (numTxt) {
        target.id = numTxt + '@s.whatsapp.net';
        source = 'رقم مكتوب';
      } else if (unMention && unMention[1]) {
        target.username = unMention[1];
        source = 'يوزرنيم مكتوب (@' + unMention[1] + ')';
        // حاول نحوّل اليوزرنيم لـ JID
        const resolved = await resolveUsernameToPhone(sock, unMention[1], chat);
        if (resolved && resolved.jid) target.id = resolved.jid;
        else if (resolved && resolved.lid) { target.id = resolved.lid + '@lid'; target.lid = resolved.lid; }
        else if (resolved && resolved.phone) { target.id = resolved.phone + '@s.whatsapp.net'; target.phone = resolved.phone; }
      }
    }

    if (!target.id && !target.username) {
      await sock.sendMessage(chat, { text: '❗ منشن الشخص أو رد على رسالته أو اكتب @يوزرنيم مع .كشف' }, { quoted: m });
      return true;
    }

    if (String(target.id).endsWith('@lid')) target.lid = getDigits(target.id);
    else if (String(target.id).endsWith('@s.whatsapp.net') || isPhoneNum(getDigits(target.id))) {
      target.phone = target.phone || getDigits(target.id);
    }

    // اذا الهدف يوزرنيم فقط وما عندنا JID - نحاول مرة ثانية
    if (!target.id && target.username) {
      const u = await resolveUsernameToPhone(sock, target.username, chat);
      if (u && u.jid) target.id = u.jid;
      else if (u && u.lid) { target.id = u.lid + '@lid'; target.lid = u.lid; }
      else if (u && u.phone) { target.id = u.phone + '@s.whatsapp.net'; target.phone = u.phone; }
    }

    const res = await resolveLidToPhone(sock, target, chat);
    const name = (h.nameOf && h.nameOf([res.phone, res.lid || getDigits(target.id || target.username || '')])) || target.username || 'غير معروف';
    const info = formatKashfReport(name, res, source);
    const mentionJid = target.id && target.id.includes('@') ? target.id : (target.phone ? target.phone + '@s.whatsapp.net' : null);
    const payload = { text: info };
    if (mentionJid) payload.mentions = [mentionJid];
    await sock.sendMessage(chat, payload, { quoted: m });
    return true;
  } catch (err) {
    console.error('kashfCommand error:', err && err.message ? err.message : err);
    return false;
  }
}

// ===== الكشف التلقائي عند إرسال جهة اتصال =====
async function autoContactReveal(sock, m, h) {
  try {
    const chat = m && m.key && m.key.remoteJid;
    if (!chat || !chat.endsWith('@g.us')) return false;
    if (h && h.ownerOnly && !(m.key.fromMe || (h.isOwnerMsg && h.isOwnerMsg(m)))) return false;
    const dest = (h && h.replyTo) || chat;
    const contacts = extractContactsFromMessage(m.message);
    if (!contacts.length) return false;

    for (const c of contacts) {
      let res;
      if (!c.phone && !c.lid && c.username) {
        const u = await resolveUsernameToPhone(sock, c.username, chat);
        if (u && u.phone) res = { phone: u.phone, hidden: false, lid: u.lid || '', username: c.username, source: 'يوزرنيم → رقم (' + u.source + ')' };
        else res = { phone: '', hidden: true, lid: (u && u.lid) || '', username: c.username, source: (u ? u.source : 'يوزرنيم غير معروف') };
      } else {
        res = await resolveLidToPhone(sock, c, chat);
      }
      const name = c.name || 'غير معروف';
      let info = '『 📇 كشف تلقائي 』\n\n';
      info += `👤 *الاسم:* ${name}\n`;
      if (res.isMeta) {
        info += '🤖 Meta AI الرسمي - مو شخص\n';
      } else {
        if (res.username) info += `🪪 *يوزرنيم:* @${res.username}\n`;
        if (res.phone) { info += `📱 *الرقم:* +${res.phone}\n🔗 https://wa.me/${res.phone}`; }
        else {
          info += `📱 *الرقم:* ⚠️ مخفي عن البوت\n`;
          if (res.lid) info += `🆔 *LID:* ${res.lid}\n`;
          info += `📍 *السبب:* ${res.source}`;
        }
      }
      if (dest !== chat && h && typeof h.groupName === 'function') {
        try { info += '\n🏷️ من قروب: ' + (await h.groupName(chat)); } catch (e) {}
      }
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

function harvestGroupUpdate(u) {
  try {
    if (!u || !Array.isArray(u.participants)) return;
    for (const p of u.participants) {
      if (!p || typeof p !== 'object') continue;
      const id = getDigits(p.id || ''), lid = getDigits(p.lid || ''), pn = getDigits(p.phoneNumber || '');
      if (pn && id && id !== pn && isPhoneNum(pn)) linkLidSafe(id, pn);
      if (pn && lid && lid !== pn && isPhoneNum(pn)) linkLidSafe(lid, pn);
      if (id && lid && String(p.id).endsWith('@lid') && String(p.lid).endsWith('@s.whatsapp.net') && isPhoneNum(lid)) linkLidSafe(id, lid);
      if (id && pn && String(p.id).endsWith('@lid') && isPhoneNum(pn)) linkLidSafe(id, pn);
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
  extractContactsFromMessage,
  // نصدّرها عشان index يقدر يستخدمها
  isMetaAI,
  isMetaHosted,
  resolveUsernameToPhone,
  resolveUsernameToJid,
  META_AI_IDS,
  META_DEVICE
};
