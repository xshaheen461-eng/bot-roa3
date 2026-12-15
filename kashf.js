// kashf.js - كشف الرقم الحقيقي (يدعم المعرّفات المخفية @lid)
//
// الاستخدام من index.js:
//   await kashfCommand(sock, m, helpers);
//   await autoContactReveal(sock, m);
//
// helpers (اختياري لكن مهم، يعطيه index.js):
//   getNum(jid)            -> يرجّع الرقم بدون @ ولا :
//   lookupLid(lidNum)      -> رقم حقيقي من الخريطة المحفوظة (lidMap) أو ''
//   linkLid(lid, phone)    -> يحفظ الربط في الخريطة
//   nameOf([nums])         -> اسم معروف من أسماء البوت
//   isOwnerMsg(m)          -> true إذا المرسل هو المالك

// true = الأمر .كشف للمالك فقط (الأفضل للخصوصية). غيّرها إلى false لو تبيه للكل.
const ONLY_OWNER = true;

// القروبات المسموح بها للكشف التلقائي لجهات الاتصال. null = كل القروبات.
const AUTO_REVEAL_GROUPS = null;

const defaultGetNum = (j) => String(j || '').split('@')[0].split(':')[0];

// ============ تحويل أي JID إلى رقم حقيقي ============
// يرجّع { number, hidden }
async function resolveRealNumber(sock, jid, groupJid, h) {
    const getNum = h.getNum || defaultGetNum;
    if (!jid) return { number: '', hidden: true };

    // رقم عادي
    if (!jid.endsWith('@lid')) return { number: getNum(jid), hidden: false };

    const lidNum = getNum(jid);
    const lidJid = lidNum + '@lid';
    const found = (pn) => {
        const n = getNum(pn);
        if (!n || n === lidNum) return null;
        try { if (h.linkLid) h.linkLid(lidJid, n); } catch (e) {}
        return { number: n, hidden: false };
    };

    // 1) الخريطة المحفوظة في البوت
    try {
        const saved = h.lookupLid && h.lookupLid(lidNum);
        if (saved) { const r = found(saved); if (r) return r; }
    } catch (e) {}

    // 2) خريطة Baileys الداخلية (LID -> رقم)
    try {
        const lm = sock.signalRepository && sock.signalRepository.lidMapping;
        if (lm && lm.getPNForLID) {
            const pn = await lm.getPNForLID(lidJid);
            if (pn) { const r = found(pn); if (r) return r; }
        }
    } catch (e) {}

    // 3) بيانات أعضاء القروب (فيها phoneNumber للأعضاء)
    if (groupJid && groupJid.endsWith('@g.us')) {
        try {
            const meta = await sock.groupMetadata(groupJid);
            const p = (meta.participants || []).find(
                (x) => getNum(x.lid) === lidNum || getNum(x.id) === lidNum
            );
            if (p) {
                const cands = [p.phoneNumber, p.pn, p.jid, p.id];
                for (const c of cands) {
                    if (c && String(c).endsWith('@s.whatsapp.net')) {
                        const r = found(c);
                        if (r) return r;
                    }
                }
            }
        } catch (e) {}
    }

    // ما قدر يحوّله: واتساب ما أعطى البوت الربط
    return { number: lidNum, hidden: true };
}

// ============ تحديد الشخص المستهدف ============
function getContextInfo(msg) {
    const m = msg.message || {};
    return (
        (m.extendedTextMessage && m.extendedTextMessage.contextInfo) ||
        (m.imageMessage && m.imageMessage.contextInfo) ||
        (m.videoMessage && m.videoMessage.contextInfo) ||
        null
    );
}

function numberFromVcard(vcard) {
    if (!vcard) return '';
    const mt = vcard.match(/waid=(\d+)/) || vcard.match(/TEL[^:]*:\s*(\+?[\d\s-]+)/);
    return mt ? mt[1].replace(/[^\d]/g, '') : '';
}

async function kashfCommand(sock, m, helpers) {
    const h = helpers || {};
    try {
        const raw =
            (m.message && (m.message.conversation ||
                (m.message.extendedTextMessage && m.message.extendedTextMessage.text) ||
                (m.message.imageMessage && m.message.imageMessage.caption) ||
                (m.message.videoMessage && m.message.videoMessage.caption))) || '';
        const body = raw.replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim();
        if (!body.startsWith('.')) return false;

        const command = body.slice(1).trim().split(/\s+/)[0];
        if (command !== 'كشف') return false;

        const chat = m.key.remoteJid;
        if (!chat || !chat.endsWith('@g.us')) {
            await sock.sendMessage(chat, { text: '❗ هذا الأمر يعمل داخل القروبات فقط.' }, { quoted: m });
            return true;
        }

        if (ONLY_OWNER && !(m.key.fromMe || (h.isOwnerMsg && h.isOwnerMsg(m)))) return false;

        let targetJid = null;
        let source = '';
        const ctx = getContextInfo(m);

        // 1) منشن
        if (ctx && ctx.mentionedJid && ctx.mentionedJid.length > 0) {
            targetJid = ctx.mentionedJid[0];
            source = 'المنشن';
        }

        // 2) رد على رسالة
        if (!targetJid && ctx && ctx.participant) {
            targetJid = ctx.participant;
            source = 'الرد على رسالته';
        }

        // 3) جهة اتصال مرسلة مع الأمر
        if (!targetJid) {
            const cm = m.message && (m.message.contactMessage || m.message.contactsArrayMessage);
            if (cm) {
                const vcard = cm.vcard || (cm.contacts && cm.contacts[0] && cm.contacts[0].vcard);
                const n = numberFromVcard(vcard);
                if (n) { targetJid = n + '@s.whatsapp.net'; source = 'جهة الاتصال'; }
            }
        }

        if (!targetJid) {
            await sock.sendMessage(chat, {
                text: '❗ منشن الشخص أو رد على رسالته مع الأمر.\nمثال: .كشف @الشخص'
            }, { quoted: m });
            return true;
        }

        const getNum = h.getNum || defaultGetNum;
        const lidOriginal = targetJid.endsWith('@lid') ? getNum(targetJid) : '';
        const { number, hidden } = await resolveRealNumber(sock, targetJid, chat, h);

        // الاسم
        let name = '';
        try { if (h.nameOf) name = h.nameOf([number, lidOriginal]) || ''; } catch (e) {}
        if (!name) {
            try {
                const meta = await sock.groupMetadata(chat);
                const p = (meta.participants || []).find(
                    (x) => getNum(x.id) === getNum(targetJid) || getNum(x.lid) === lidOriginal
                );
                if (p) name = p.name || p.notify || '';
            } catch (e) {}
        }
        if (!name) name = 'غير معروف';

        // الصورة
        let pfp = null;
        const pfpJid = hidden ? targetJid : number + '@s.whatsapp.net';
        try { pfp = await sock.profilePictureUrl(pfpJid, 'image'); } catch (e) {}

        let info = '『 🔍 كَشـف الـرقـم 』\n\n';
        info += `👤 *الاسم:* ${name}\n`;
        if (hidden) {
            info += `📱 *الرقم:* ⚠️ تعذّر الحصول عليه\n`;
            info += `🆔 *المعرّف (LID):* ${number}\n`;
        } else {
            info += `📱 *الرقم:* +${number}\n`;
            info += `🔗 *الرابط:* wa.me/${number}\n`;
        }
        if (lidOriginal && !hidden) info += `🔒 *المعرّف المخفي:* ${lidOriginal}\n`;
        info += `📡 *المصدر:* ${source}\n\n`;
        info += hidden
            ? '⚠️ واتساب ما أعطى البوت الربط بين هذا المعرّف ورقمه، فما أقدر أكشفه الحين. جرّب مرة ثانية بعد ما يرسل رسالة في القروب.'
            : '✅ تم الكشف.';

        if (pfp) {
            await sock.sendMessage(chat, { image: { url: pfp }, caption: info }, { quoted: m });
        } else {
            await sock.sendMessage(chat, { text: info }, { quoted: m });
        }
        return true;
    } catch (err) {
        console.error('خطأ في kashf:', err);
        return false;
    }
}

// ============ كشف تلقائي لجهات الاتصال ============
async function autoContactReveal(sock, m) {
    try {
        const chat = m.key.remoteJid;
        if (!chat || !chat.endsWith('@g.us')) return false;
        if (AUTO_REVEAL_GROUPS && !AUTO_REVEAL_GROUPS.includes(chat)) return false;

        const msg = m.message || {};
        let vcards = [];
        if (msg.contactMessage && msg.contactMessage.vcard) vcards.push(msg.contactMessage.vcard);
        if (msg.contactsArrayMessage && msg.contactsArrayMessage.contacts) {
            for (const c of msg.contactsArrayMessage.contacts) if (c.vcard) vcards.push(c.vcard);
        }
        if (!vcards.length) return false;

        for (const vcard of vcards) {
            const number = numberFromVcard(vcard);
            if (!number) continue;

            let name = 'غير معروف';
            const nm = vcard.match(/FN:(.+)/);
            if (nm) name = nm[1].trim();

            let pfp = null;
            try { pfp = await sock.profilePictureUrl(number + '@s.whatsapp.net', 'image'); } catch (e) {}

            let info = '『 📇 كشف تلقائي لجهة الاتصال 』\n\n';
            info += `👤 *الاسم:* ${name}\n`;
            info += `📱 *الرقم:* +${number}\n`;
            info += `🔗 *الرابط:* wa.me/${number}`;

            if (pfp) {
                await sock.sendMessage(chat, { image: { url: pfp }, caption: info }, { quoted: m });
            } else {
                await sock.sendMessage(chat, { text: info }, { quoted: m });
            }
        }
        return true;
    } catch (err) {
        console.error('خطأ في autoContactReveal:', err);
        return false;
    }
}

module.exports = { kashfCommand, autoContactReveal };
