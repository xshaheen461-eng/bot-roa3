// kashf.js
// أمر كشف الرقم المخفي - يعمل مع Baileys

const OWNER_GROUPS = ['true']; // اجعلها 'true' لتطبيق كشف جهات الاتصال في كل القروبات، أو أدخل JIDs القروبات المسموحة مفصولة بفاصلة

async function kashfCommand(sock, m) {
    try {
        const prefix = '.';
        const body = m.message?.conversation ||
                     m.message?.extendedTextMessage?.text || '';

        if (!body.startsWith(prefix)) return false;

        const command = body.slice(1).trim().split(' ')[0];
        if (command !== 'كشف') return false;

        const isGroup = m.key.remoteJid.endsWith('@g.us');
        if (!isGroup) {
            await sock.sendMessage(m.key.remoteJid, {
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

        // 2) جهة اتصال مرسلة (vCard)
        if (!targetJid) {
            const contactMsg = m.message?.contactMessage ||
                m.message?.contactsArrayMessage;

            if (contactMsg) {
                if (contactMsg.vcard) {
                    // جهة واحدة
                    const match = contactMsg.vcard.match(/waid=(\d+)/) ||
                                  contactMsg.vcard.match(/TEL[^:]*:(\+?\d+)/);
                    if (match) {
                        targetJid = match[1].replace(/\+/g, '') + '@s.whatsapp.net';
                        source = 'جهة الاتصال';
                    }
                } else if (contactMsg.contacts) {
                    // عدة جهات
                    const first = contactMsg.contacts[0];
                    const match = first.vcard.match(/waid=(\d+)/) ||
                                  first.vcard.match(/TEL[^:]*:(\+?\d+)/);
                    if (match) {
                        targetJid = match[1].replace(/\+/g, '') + '@s.whatsapp.net';
                        source = 'جهة الاتصال';
                    }
                }
            }
        }

        // 3) رد على رسالة شخص
        if (!targetJid) {
            const quoted = m.message?.extendedTextMessage?.contextInfo?.participant;
            if (quoted) {
                targetJid = quoted;
                source = 'الرد على رسالته';
            }
        }

        if (!targetJid) {
            await sock.sendMessage(m.key.remoteJid, {
                text: '❗ منشن الشخص أو أرسل جهة اتصاله أو رد على رسالته مع الأمر.\nمثال: .كشف @الشخص'
            }, { quoted: m });
            return true;
        }

        const number = targetJid.split('@')[0].split(':')[0];
        const jid = number + '@s.whatsapp.net';

        // جلب صورة الحساب (onRequest حتا لو مخفي)
        let pfp = null;
        try {
            pfp = await sock.profilePictureUrl(jid, 'image');
        } catch (e) { pfp = null; }

        // جلب الاسم
        let name = 'غير معروف';
        try {
            const meta = await sock.onWhatsApp(jid);
            if (meta && meta[0]) name = meta[0].notify || number;
        } catch (e) {}

        let info = `『 🔍 كَشـف الـرقـم 』\n\n`;
        info += `👤 *الاسم:* ${name}\n`;
        info += `📱 *الرقم:* ${'+' + number}\n`;
        info += `🔗 *الرابط:* wa.me/${number}\n`;
        info += `📡 *المصدر:* ${source}\n`;
        info += `🛰️ *المنصة:* WhatsApp\n\n`;
        info += `✅ تم الكشف حتى لو الرقم مخفي بخصوصية ID.`;

        if (pfp) {
            await sock.sendMessage(m.key.remoteJid, {
                image: { url: pfp },
                caption: info
            }, { quoted: m });
        } else {
            await sock.sendMessage(m.key.remoteJid, {
                text: info
            }, { quoted: m });
        }

        return true;
    } catch (err) {
        console.error('خطأ في kashf:', err);
        return false;
    }
}

// كشف تلقائي عند إرسال جهة اتصال في قروب التحكم
async function autoContactReveal(sock, m) {
    try {
        const isGroup = m.key.remoteJid.endsWith('@g.us');
        if (!isGroup) return false;

        const ownerGroups = OWNER_GROUPS.includes('true')
            ? null
            : OWNER_GROUPS;

        if (ownerGroups && !ownerGroups.includes(m.key.remoteJid)) return false;

        const contactMsg = m.message?.contactMessage ||
                          m.message?.contactsArrayMessage;
        if (!contactMsg) return false;

        let vcard = contactMsg.vcard;
        if (!vcard && contactMsg.contacts) vcard = contactMsg.contacts[0]?.vcard;
        if (!vcard) return false;

        const match = vcard.match(/waid=(\d+)/) ||
                      vcard.match(/TEL[^:]*:(\+?\d+)/);
        if (!match) return false;

        const number = match[1].replace(/\+/g, '');
        const jid = number + '@s.whatsapp.net';

        let name = 'غير معروف';
        const nameMatch = vcard.match(/FN:(.+)/);
        if (nameMatch) name = nameMatch[1].trim();

        let pfp = null;
        try { pfp = await sock.profilePictureUrl(jid, 'image'); } catch (e) {}

        let info = `『 📇 كشف تلقائي لجهة الاتصال 』\n\n`;
        info += `👤 *الاسم:* ${name}\n`;
        info += `📱 *الرقم:* ${'+' + number}\n`;
        info += `🔗 *الرابط:* wa.me/${number}\n`;
        info += `🛡️ *تم الكشف رغم إخفاء الرقم.*`;

        if (pfp) {
            await sock.sendMessage(m.key.remoteJid, {
                image: { url: pfp },
                caption: info
            }, { quoted: m });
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
