// kashf.js - نسخة محدثة تدعم الأرقام المخفية @lid

const OWNER_GROUPS = ['true'];

// دالة مساعدة: تحوّل أي JID (lid أو عادي) إلى الرقم الحقيقي
async function resolveRealJid(sock, jid, groupJid) {
    try {
        if (!jid) return null;

        // لو الرقم أصلاً @s.whatsapp.net رجّعه زي ما هو
        if (jid.endsWith('@s.whatsapp.net')) return jid;

        // لو @lid لازم نحوّله
        if (jid.endsWith('@lid')) {
            // الطريقة 1: lidMapping في Baileys الجديد
            try {
                if (sock.signalRepository?.lidMapping) {
                    const real = await sock.signalRepository.lidMapping.getPNForLID(jid);
                    if (real) return real;
                }
            } catch (e) {}

            // الطريقة 2: من خلال groupMetadata (participants فيها lid و jid الحقيقي)
            try {
                const meta = await sock.groupMetadata(groupJid);
                const participant = meta.participants.find(
                    p => p.lid === jid || p.id === jid
                );
                if (participant) {
                    // في النسخ الحديثة بيكون فيه participant.jid أو participant.id
                    if (participant.jid && participant.jid.endsWith('@s.whatsapp.net'))
                        return participant.jid;
                    if (participant.id && participant.id.endsWith('@s.whatsapp.net'))
                        return participant.id;
                }
            } catch (e) {}

            // الطريقة 3: onWhatsApp (آخر محاولة)
            try {
                const res = await sock.onWhatsApp(jid);
                if (res && res[0]?.jid) return res[0].jid;
            } catch (e) {}
        }

        return jid;
    } catch (err) {
        console.error('resolveRealJid error:', err);
        return jid;
    }
}

async function kashfCommand(sock, m) {
    try {
        const prefix = '.';
        const body = m.message?.conversation ||
                     m.message?.extendedTextMessage?.text || '';

        if (!body.startsWith(prefix)) return false;

        const command = body.slice(1).trim().split(' ')[0];
        if (command !== 'كشف') return false;

        const groupJid = m.key.remoteJid;
        const isGroup = groupJid.endsWith('@g.us');
        if (!isGroup) {
            await sock.sendMessage(groupJid, {
                text: '❗ هذا الأمر يعمل داخل القروبات فقط.'
            }, { quoted: m });
            return true;
        }

        let targetJid = null;
        let source = '';

        // 1) منشن مباشر
        const mentioned = m.message?.extendedTextMessage?.contextInfo?.mentionedJid;
        if (mentioned && mentioned.length > 0) {
            targetJid = mentioned[0];
            source = 'المنشن';
        }

        // 2) vCard
        if (!targetJid) {
            const contactMsg = m.message?.contactMessage || m.message?.contactsArrayMessage;
            if (contactMsg) {
                const vcard = contactMsg.vcard ||
                              contactMsg.contacts?.[0]?.vcard;
                if (vcard) {
                    const match = vcard.match(/waid=(\d+)/) ||
                                  vcard.match(/TEL[^:]*:(\+?\d+)/);
                    if (match) {
                        targetJid = match[1].replace(/\+/g, '') + '@s.whatsapp.net';
                        source = 'جهة الاتصال';
                    }
                }
            }
        }

        // 3) رد على رسالة
        if (!targetJid) {
            const quoted = m.message?.extendedTextMessage?.contextInfo?.participant;
            if (quoted) {
                targetJid = quoted;
                source = 'الرد على رسالته';
            }
        }

        if (!targetJid) {
            await sock.sendMessage(groupJid, {
                text: '❗ منشن الشخص أو أرسل جهة اتصاله أو رد على رسالته مع الأمر.\nمثال: .كشف @الشخص'
            }, { quoted: m });
            return true;
        }

        // ✅ أهم خطوة: تحويل LID إلى رقم حقيقي
        const lidOriginal = targetJid.endsWith('@lid') ? targetJid : null;
        const realJid = await resolveRealJid(sock, targetJid, groupJid);

        const number = realJid.split('@')[0].split(':')[0];
        const isStillHidden = realJid.endsWith('@lid'); // لو ما قدر يحوّله

        let pfp = null;
        try { pfp = await sock.profilePictureUrl(realJid, 'image'); } catch (e) {}

        let name = 'غير معروف';
        try {
            const meta = await sock.onWhatsApp(realJid);
            if (meta && meta[0]) name = meta[0].notify || number;
        } catch (e) {}

        let info = 『 🔍 كَشـف الـرقـم 』\n\n;
        info += 👤 *الاسم:* ${name}\n;
        if (isStillHidden) {
            info += 📱 *الرقم:* ⚠️ غير قابل للكشف (مخفي بالكامل)\n;
            info +=🆔 *LID:* ${number}\n`;
        } else {
            info +=📱 *الرقم:* +${number}\n`;
            info +=🔗 *الرابط:* wa.me/${number}\n`;
        }
        if (lidOriginal) info +=🔒 *LID الأصلي:* ${lidOriginal.split('@')[0]}\n`;
        info +=📡 *المصدر:* ${source}\n`;
        info +=🛰️ *المنصة:* WhatsApp\n\n`;
        info += isStillHidden
            ? ⚠️ الشخص مفعّل خصوصية الرقم الكاملة — لا يمكن كشفه حاليًا.
            : ✅ تم الكشف حتى لو الرقم مخفي بخصوصية ID.;

        if (pfp) {
            await sock.sendMessage(groupJid, { image: { url: pfp }, caption: info }, { quoted: m });
        } else {
            await sock.sendMessage(groupJid, { text: info }, { quoted: m });
        }

        return true;
    } catch (err) {
        console.error('خطأ في kashf:', err);
        return false;
    }
}

// نفس الـ autoContactReveal زي ما هو (مش محتاج تعديل)
async function autoContactReveal(sock, m) {
    try {
        const isGroup = m.key.remoteJid.endsWith('@g.us');
        if (!isGroup) return false;

        const ownerGroups = OWNER_GROUPS.includes('true') ? null : OWNER_GROUPS;
        if (ownerGroups && !ownerGroups.includes(m.key.remoteJid)) return false;

        const contactMsg = m.message?.contactMessage || m.message?.contactsArrayMessage;
        if (!contactMsg) return false;

        let vcard = contactMsg.vcard || contactMsg.contacts?.[0]?.vcard;
        if (!vcard) return false;

        const match = vcard.match(/waid=(\d+)/) || vcard.match(/TEL[^:]*:(\+?\d+)/);
        if (!match) return false;

        const number = match[1].replace(/\+/g, '');
        const jid = number + '@s.whatsapp.net';

        let name = 'غير معروف';
        const nameMatch = vcard.match(/FN:(.+)/);
        if (nameMatch) name = nameMatch[1].trim();

        let pfp = null;
        try { pfp = await sock.profilePictureUrl(jid, 'image'); } catch (e) {}

        let info =『 📇 كشف تلقائي لجهة الاتصال 』\n\n`;
        info +=👤 *الاسم:* ${name}\n`;
        info +=📱 *الرقم:* +${number}\n`;
        info +=🔗 *الرابط:* wa.me/${number}\n`;
        info +=🛡️ *تم الكشف رغم إخفاء الرقم.*`;

        if (pfp) {
            await sock.sendMessage(m.key.remoteJid, { image: { url: pfp }, caption: info }, { quoted: m });
        } else {
            await sock.sendMessage(m.key.remoteJid, { text: info }, { quoted: m });
        }
        return true;
    } catch (err) {
        console.error('خطأ في autoContactReveal:', err);
        return false;
    }
}

module.exports = { kashfCommand, autoContactReveal };
