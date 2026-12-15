// kashf.js — كشف الرقم الحقيقي خلف @lid
//
// الاستخدام من index.js:
//   const { kashfCommand, autoContactReveal, harvestLid } = require('./kashf');
//   // في كل رسالة واردة (قبل أي شيء):
//   harvestLid(sock, m);
//   await kashfCommand(sock, m, helpers);
//   await autoContactReveal(sock, m);
//
// helpers:
//   getNum(jid), nameOf([nums]), isOwnerMsg(m)

const fs = require('fs');
const path = require('path');

const ONLY_OWNER = true;
const AUTO_REVEAL_GROUPS = null;
const MAP_FILE = path.join(__dirname, 'lidmap.json');

// ============ خريطة lid -> رقم (دائمة على القرص) ============
let lidMap = {};
try { lidMap = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8')); } catch (e) {}

function saveMap() {
    try { fs.writeFileSync(MAP_FILE, JSON.stringify(lidMap, null, 2)); } catch (e) {}
}

const defaultGetNum = (j) => String(j || '').split('@')[0].split(':')[0];

function rememberLink(lidJid, pnJid) {
    if (!lidJid || !pnJid) return;
    const lid = defaultGetNum(lidJid);
    const pn  = defaultGetNum(pnJid);
    if (!lid || !pn || lid === pn) return;
    if (lidMap[lid] === pn) return;
    lidMap[lid] = pn;
    saveMap();
    console.log(`[kashf] ربط جديد: ${lid}@lid -> +${pn}`);
}

// ============ الحصّاد: يجمع الروابط من كل مكان ============
// نادِها في كل رسالة واردة. تجمع lid→pn من:
//  1) الرسائل اللي فيها participant بنوعين (lid + pn) — أشهر حالة
//  2) contextInfo للرسائل المقتبَسة
//  3) contactMessage المرسلة
//  4) أحداث group-participants-update
function harvestLid(sock, m) {
    try {
        if (!m || !m.key) return;
        const msg = m.message || {};
        const ctx = msg.extendedTextMessage?.contextInfo ||
                    msg.imageMessage?.contextInfo ||
                    msg.videoMessage?.contextInfo ||
                    msg.contactMessage?.contextInfo ||
                    msg.documentMessage?.contextInfo || null;

        // في القروبات: participant أحياناً @lid والمقتبَسة participant @s.whatsapp.net
        if (ctx) {
            const quoted = ctx.participant;
            if (quoted) {
                // البوت أحياناً يعرف الرقم من إشارة داخل contextInfo نفسها
                if (ctx.mentionedJid) {
                    for (const mj of ctx.mentionedJid) {
                        if (!String(mj).endsWith('@lid')) {
                            // المنشن برقم + مشارك بـ lid = ربط محتمل (نفس الشخص لما يرد على منشنه)
                            if (String(quoted).endsWith('@lid') && ctx.mentionedJid.length === 1) {
                                rememberLink(quoted, mj);
                            }
                            break;
                        }
                    }
                }
                // الرسائل المقتبسة كثير منها تحمل stubMsg / mediaKey ما يفيد، نتجاهل
            }
        }

        // رسائل contactMessage: sender ممكن lid، والـ vcard فيها رقم — ما نربطهم
        // إلا إذا جهة الاتصال هي للمرسل نفسه (شائع: الناس ترسل بطاقتها)
        const cm = msg.contactMessage;
        if (cm && cm.vcard) {
            const sender = m.key.participant || m.key.remoteJid;
            const vn = numberFromVcard(cm.vcard);
            if (vn && String(sender).endsWith('@lid')) rememberLink(sender, vn + '@s.whatsapp.net');
        }

        // الفائدة الأكبر: Baileys الحديث يضيف senderPn/senderLid في بعض الستَبّات
        const pn = m.key?.senderPn || m.senderPn || null;
        const lid = m.key?.senderLid || m.senderLid || (String(m.key.participant || '').endsWith('@lid') ? defaultGetNum(m.key.participant) : null);
        if (pn && lid) rememberLink(lid + '@lid', pn + '@s.whatsapp.net');
    } catch (e) {}
}

// نادِها من مستمع group-participants-update في index.js:
//   sock.ev.on('group-participants-update', (u) => require('./kashf').harvestGroupUpdate(u));
function harvestGroupUpdate(update) {
    try {
        // الأكشن promote/demote أحياناً يحمل jid بنوعين، نتجاهل إذا ما فيه
        const j = update.jids && update.jids[0];
        if (j && typeof j === 'object') {
            rememberLink(j.lid, j.pn);
        }
    } catch (e) {}
}

// ============ تحويل أي JID إلى رقم حقيقي ============
async function resolveRealNumber(sock, jid, groupJid, h) {
    const getNum = h.getNum || defaultGetNum;
    if (!jid) return { number: '', hidden: true };
    if (!String(jid).endsWith('@lid')) return { number: getNum(jid), hidden: false };

    const lidNum = getNum(jid);
    const lidJid = lidNum + '@lid';

    // 1) خريطتنا المحصودة (الأقوى)
    if (lidMap[lidNum]) return { number: lidMap[lidNum], hidden: false };

    // 2) lidMapping الداخلية في Baileys
    try {
        const lm = sock.signalRepository?.lidMapping;
        if (lm?.getPNForLID) {
            const pn = await lm.getPNForLID(lidJid);
            if (pn && getNum(pn) !== lidNum) {
                rememberLink(lidJid, pn);
                return { number: getNum(pn), hidden: false };
            }
        }
        // بعض الإصدارات: store مباشر
        if (lm?.lidToPN) {
            const pn = lm.lidToPN.get?.(lidJid) || lm.lidToPN[lidJid];
            if (pn) { rememberLink(lidJid, pn); return { number: getNum(pn), hidden: false }; }
        }
    } catch (e) {}

    // 3) أعضاء القروب — نفحص كل الحقول الممكنة لكل مشارك
    if (groupJid && String(groupJid).endsWith('@g.us')) {
        try {
            const meta = await sock.groupMetadata(groupJid);
            const p = (meta.participants || []).find(
                (x) => getNum(x.lid) === lidNum || getNum(x.id) === lidNum
            );
            if (p) {
                const cands = [p.phoneNumber, p.pn, p.jid, p.id, p.contact];
                for (const c of cands) {
                    if (c && String(c).endsWith('@s.whatsapp.net')) {
                        rememberLink(lidJid, c);
                        return { number: getNum(c), hidden: false };
                    }
                }
            }
        } catch (e) {}
    }

    // 4) إذا كان @lid رقمه الصريح مرة كان رقماً حقيقياً (واتساب يعيد استخدام الليد القديم)
    // تجربة onWhatsApp بالرقم نفسه كآخر محاولة
    try {
        const [res] = await sock.onWhatsApp(lidNum + '@s.whatsapp.net');
        if (res?.exists) {
            rememberLink(lidJid, res.jid);
            return { number: getNum(res.jid), hidden: false };
        }
    } catch (e) {}

    return { number: lidNum, hidden: true };
}

function getContextInfo(msg) {
    const m = msg.message || {};
    return m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo ||
           m.videoMessage?.contextInfo || null;
}

function numberFromVcard(vcard) {
    if (!vcard) return '';
    const mt = vcard.match(/waid=(\d+)/) || vcard.match(/TEL[^:]*:\s*\+?([\d\s-]+)/);
    return mt ? mt[1].replace(/[^\d]/g, '') : '';
}

// ============ أمر .كشف ============
async function kashfCommand(sock, m, helpers) {
    const h = helpers || {};
    try {
        const raw =
            m.message?.conversation ||
            m.message?.extendedTextMessage?.text ||
            m.message?.imageMessage?.caption ||
            m.message?.videoMessage?.caption || '';
        const body = String(raw).replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim();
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

        if (ctx?.mentionedJid?.length > 0) {
            targetJid = ctx.mentionedJid[0];
            source = 'المنشن';
        }
        if (!targetJid && ctx?.participant) {
            targetJid = ctx.participant;
            source = 'الرد على رسالته';
        }
        if (!targetJid) {
            const cm = m.message?.contactMessage || m.message?.contactsArrayMessage;
            if (cm) {
                const vcard = cm.vcard || cm.contacts?.[0]?.vcard;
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
        const lidOriginal = String(targetJid).endsWith('@lid') ? getNum(targetJid) : '';
        const { number, hidden } = await resolveRealNumber(sock, targetJid, chat, h);

        // الاسم
        let name = '';
        try { if (h.nameOf) name = h.nameOf([number, lidOriginal]) || ''; } catch (e) {}
        if (!name) {
            try {
                const meta = await sock.groupMetadata(chat);
                const p = (meta.participants || []).find(
                    (x) => getNum(x.id) === getNum(targetJid) || (lidOriginal && getNum(x.lid) === lidOriginal)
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
            ? '⚠️ واتساب ما أعطى البوت الربط بين هذا المعرّف ورقمه بعد. البوت يصيد الروابط تلقائياً — أول ما يتفاعل هذا الشخص بأي طريقة تنكشف، جرّب ثانية.'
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
        if (msg.contactMessage?.vcard) vcards.push(msg.contactMessage.vcard);
        if (msg.contactsArrayMessage?.contacts) {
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

module.exports = { kashfCommand, autoContactReveal, harvestLid, harvestGroupUpdate, resolveRealNumber };
