// kashf.js - v4 - كشف الرقم الحقيقي (يدعم @lid + lidsync)
const ONLY_OWNER = true;

// ============ تحويل أي JID إلى رقم حقيقي ============
async function resolveRealNumber(sock, jid, groupJid, h) {
    const getNum = h.getNum || ((j) => String(j || '').split('@')[0].split(':')[0]);
    if (!jid) return { number: '', hidden: true };

    if (!jid.endsWith('@lid')) return { number: getNum(jid), hidden: false };

    const lidNum = getNum(jid);
    const lidJid = lidNum + '@lid';
    const found = (pn) => {
        const n = getNum(pn);
        if (!n || n === lidNum) return null;
        try { if (h.linkLid) h.linkLid(lidJid, n); } catch (e) {}
        return { number: n, hidden: false };
    };

    // 1) المصدر الأقوى: lidsync (تتعلم تلقائياً من كل حدث)
    try {
        if (sock.lid && typeof sock.lid.resolve === 'function') {
            const resolvedJid = await sock.lid.resolve(lidJid);
            if (resolvedJid && resolvedJid.endsWith('@s.whatsapp.net')) {
                const r = found(resolvedJid);
                if (r) return r;
            }
        }
    } catch (e) {}

    // 2) الخريطة المحفوظة في البوت (lidMap)
    try {
        const saved = h.lookupLid && h.lookupLid(lidNum);
        if (saved) { const r = found(saved); if (r) return r; }
    } catch (e) {}

    // 3) خريطة Baileys الداخلية (LID -> رقم)
    try {
        const lm = sock.signalRepository && sock.signalRepository.lidMapping;
        if (lm && lm.getPNForLID) {
            const pn = await lm.getPNForLID(lidJid);
            if (pn) { const r = found(pn); if (r) return r; }
        }
    } catch (e) {}

    // 4) بيانات أعضاء القروب الحالي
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

    // كل المصادر فشلت: الرقم مخفي تماماً عن البوت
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

        if (ctx && ctx.mentionedJid && ctx.mentionedJid.length > 0) {
            targetJid = ctx.mentionedJid[0];
            source = 'المنشن';
        }
        if (!targetJid && ctx && ctx.participant) {
            targetJid = ctx.participant;
            source = 'الرد على رسالته';
        }

        if (!targetJid) {
            await sock.sendMessage(chat, {
                text: '❗ منشن الشخص أو رد على رسالته مع الأمر.\nمثال: .كشف @الشخص'
            }, { quoted: m });
            return true;
        }

        const getNum = h.getNum || ((j) => String(j || '').split('@')[0].split(':')[0]);
        const lidOriginal = targetJid.endsWith('@lid') ? getNum(targetJid) : '';
        const { number, hidden } = await resolveRealNumber(sock, targetJid, chat, h);

        let name = '';
        try { if (h.nameOf) name = h.nameOf([number, lidOriginal]) || ''; } catch (e) {}
        if (!name) name = 'غير معروف';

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

async function autoContactReveal(sock, m) {
    // يمكنك تركها فارغة أو إضافة منطقك الخاص
    return false;
}

module.exports = { kashfCommand, autoContactReveal };
