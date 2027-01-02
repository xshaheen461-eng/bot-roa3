// Bot Roa3 - v33.2 FULL - ملصق بصوت بـ ffmpeg فقط - يخدم في Render
let makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, fetchLatestWaWebVersion, downloadMediaMessage, baileysProto; let usedVersion = null;
let SOUND_LIB = null; let baileysLoaded = false;
async function loadBaileys(){
  if (baileysLoaded) return;
  const b = await import('@whiskeysockets/baileys');
  const d = b.default;
  makeWASocket = (typeof d === 'function') ? d : (b.makeWASocket || (d && (d.default || d.makeWASocket)));
  const pick = (n) => b[n] || (d && d[n]);
  useMultiFileAuthState = pick('useMultiFileAuthState'); DisconnectReason = pick('DisconnectReason');
  fetchLatestBaileysVersion = pick('fetchLatestBaileysVersion'); fetchLatestWaWebVersion = pick('fetchLatestWaWebVersion'); downloadMediaMessage = pick('downloadMediaMessage'); baileysProto = pick('proto');
  baileysLoaded = true;
  try {
    const m = await import('./sound-lib.js');
    SOUND_LIB = (m.default && !m.sendSoundSticker) ? m.default : m;
    if (SOUND_LIB.installSoundStickerCodec && baileysProto) SOUND_LIB.installSoundStickerCodec(baileysProto);
    console.log('sound-lib جاهزة ✅');
  } catch (e) { SOUND_LIB = null; console.log('sound-lib مو متوفرة (البوت يشتغل بالحل البديل):', e.message); }
}
const express = require('express');
const qrcode = require('qrcode');
const fs = require('fs');
const pino = require('pino');
const { exec } = require('child_process');
// ==== kashf.js: كشف الرقم المخفي ====
let __kashfFull = false;
let kashfCommand = async () => {}, autoContactReveal = async () => {}, harvestLid = () => {}, harvestGroupUpdate = () => {};
try {
  // إصلاح تلقائي: \b ما تشتغل مع الحروف العربية فكان .كشف ما يرد أبداً
  try {
    const kp = require.resolve('./kashf.js');
    const src = fs.readFileSync(kp, 'utf8');
    const fixed = src.replace(/if \(!\/\^\[[^\n]*كشف\\b\/i\.test\(body\)\) return false;/, () => "if (!/^[.．]\\s*كشف(?=\\s|$)/.test(body.replace(/@\\S+/g, '').trim())) return false;");
    if (fixed !== src) { fs.writeFileSync(kp, fixed); console.log('✅ تم إصلاح أمر .كشف في kashf.js'); }
  } catch (e) { console.log('تعذر إصلاح kashf.js:', e.message); }
  const _k = require('./kashf.js');
  if (typeof _k.kashfCommand === 'function') kashfCommand = _k.kashfCommand;
  if (typeof _k.autoContactReveal === 'function') { autoContactReveal = _k.autoContactReveal; __kashfFull = true; }
  if (typeof _k.harvestLid === 'function') harvestLid = _k.harvestLid;
  if (typeof _k.harvestGroupUpdate === 'function') harvestGroupUpdate = _k.harvestGroupUpdate;
  // يربط خريطة kashf بخريطة البوت الرئيسية (lidMap) - الدوال أدناه تتعرّف وقت الاستدعاء
  if (typeof _k.setHooks === 'function') _k.setHooks({
    link: (l, p) => linkLidToPhone(l, p),
    lookup: (l) => lidMap[l] || '',
    usernameLookup: (un) => {
      const clean = String(un).replace(/^@/, '').toLowerCase();
      for (const id in USERNAMES) {
        if (String(USERNAMES[id]).replace(/^@/, '').toLowerCase() !== clean) continue;
        const ph = lidMap[id] || (isHiddenNum(id) ? '' : id); // لا نرجّع LID على انه رقم
        if (ph) return ph;
      }
      return '';
    },
    reverseUsername: (num) => USERNAMES[getNum(num)] || ''
  });
} catch (e) { console.log('kashf.js مو موجود - ميزة الكشف متوقفة:', e.message); }
// ===== v36.0: استيراد bancheck =====
let bancheck = null;
try {
  bancheck = require('./bancheck.js');
  console.log('bancheck.js جاهز ✅');
} catch (e) {
  console.log('bancheck.js غير موجود — ميزة فحص الحساب متوقفة:', e.message);
}
let groupappeal = null;
try { groupappeal = require('./groupappeal.js'); } catch (e) { console.log('groupappeal.js:', e.message); }
const __kashfSeen = new Set();
function ownerMsgCheck(mm) { const _s = mm.key.participant || mm.key.remoteJid; const _p = mm.key.participantPn || _s; return !!(mm.key.fromMe || isOwner(getNum(_s)) || isOwner(resolvePhone(_s, _p))); }
// ===== كشف جهات الاتصال (kashf v5 مدموج داخل index) - للمالك فقط والنتيجة تروح قروب التحكم =====
function extractNumberFromVcard(vcard) {
  if (!vcard) return '';
  const w = String(vcard).match(/waid=(\d+)/i); if (w && w[1]) return w[1];
  const t = String(vcard).match(/TEL[^:]*:\s*(\+?[\d\s-]+)/i); if (t && t[1]) return t[1].replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '');
  return '';
}
function extractNameFromVcard(vcard) {
  if (!vcard) return 'غير معروف';
  const f = String(vcard).match(/FN:(.+)/i); return (f && f[1] && f[1].trim()) || 'غير معروف';
}
async function contactRevealInline(m) {
  try {
    const chat = m.key.remoteJid; if (!chat || !chat.endsWith('@g.us')) return false;
    const s0 = m.key.participant || chat; const p0 = m.key.participantPn || s0;
    if (!(m.key.fromMe || isOwner(getNum(s0)) || isOwner(resolvePhone(s0, p0)))) return false; // ONLY_OWNER
    const msg = unwrapMsg(m.message) || {}; const vcards = [];
    if (msg.contactMessage && msg.contactMessage.vcard) vcards.push(msg.contactMessage.vcard);
    if (msg.contactsArrayMessage && msg.contactsArrayMessage.contacts) for (const c of msg.contactsArrayMessage.contacts) if (c.vcard) vcards.push(c.vcard);
    if (!vcards.length) return false;
    const gn = chat === CONTROL_GROUP ? '' : '\n🏷️ من قروب: ' + (await getGroupName(chat));
    for (const vcard of vcards.slice(0, 10)) {
      const number = extractNumberFromVcard(vcard), name = extractNameFromVcard(vcard);
      if (number) {
        let pfp = null; try { pfp = await sock.profilePictureUrl(number + '@s.whatsapp.net', 'image'); } catch (e) {}
        const info = '📇 كشف تلقائي لجهة الاتصال\n\n👤 الاسم: ' + name + '\n📱 الرقم: +' + number + '\n🔗 wa.me/' + number + gn + '\n\nللفحص: رد على البطاقة بـ .فحص';
        if (pfp) await sock.sendMessage(CONTROL_GROUP, { image: { url: pfp }, caption: info }).catch(() => sock.sendMessage(CONTROL_GROUP, { text: info }));
        else await sock.sendMessage(CONTROL_GROUP, { text: info });
      } else {
        await sock.sendMessage(CONTROL_GROUP, { text: '📇 جهة الاتصال: ' + name + '\n⚠️ الرقم مخفي عن البوت (واتساب لا يرسله).' + gn });
      }
    }
    return true;
  } catch (err) { console.error('خطأ contactRevealInline:', err && err.message); return false; }
}
// تم حذف open-wa - يبي متصفح وما يخدمش في Render
let ffmpegPath = 'ffmpeg';
try { ffmpegPath = require('ffmpeg-static') || 'ffmpeg'; } catch(e) { ffmpegPath = 'ffmpeg'; }
try { const pth = require('path'); let extra = []; if (ffmpegPath !== 'ffmpeg') extra.push(pth.dirname(ffmpegPath)); try { extra.push(pth.dirname(require('@ffprobe-installer/ffprobe').path)); } catch(e){} if (extra.length) process.env.PATH = extra.join(pth.delimiter) + pth.delimiter + (process.env.PATH || ''); } catch(e){}
const BOT_VERSION = 'v35.8-KASHF6';
const OWNER_NUMBER = (process.env.OWNER_NUMBER || '218920972444').replace(/[^0-9]/g,'');
const CONTROL_GROUP = '120363430679974162@g.us';
const QR_SECRET = process.env.QR_SECRET || 'فتاك1234';
const KICK_DELAY_MS = Number(process.env.KICK_DELAY_MS || 0); // تأخير الطرد بالملي ثانية (0 = فوري)
const app = express();
let qrCode = ''; let sock = null; let lastClose = null; let lastStartError = '';
function wipeSession(){ try { fs.rmSync('./session', { recursive: true, force: true }); console.log('session wiped'); } catch(e) { console.log('wipe failed:', e.message); } }
let whiteList = []; let blackList = []; let mutedList = []; let exemptGroups = [];
let knownBots = ['201155325652','159769176309794','131289315287150','167611182633170','212704208045','212751387401','201140282360'];
let lockLinks = true; let RAID_MODE = false; let raidTimer = null; let contactTimes = [];
let ACCEPT_MODE = false;
let knownMembers = {}; let ANTI_LINKED = true; let seenMsgIds = new Set();
let joinWatch = {}; let AMAN_MODE = {}; let AMAN_SNAPSHOT = {}; let AMAN_START = {};
let STRICT_ADMIN = true;
let AUTO_KICK_BOT = true; // طرد تلقائي لكل من يربط جهاز/بوت (غير مبيض وغير مشرف) مع تقرير السبب
let INSTANT_KICK_LINKED = false; // true = يطرد مباشرة لما حد يربط جهاز، بدل ما يقفل القروب وينتظر تأكيد

let CONFIG = { protectLinks:true, protectContacts:true, protectDevices:true, protectFlood:true, safeMode:false, maintenance:false };
try { let c = JSON.parse(fs.readFileSync('config_toka.json')); CONFIG = Object.assign(CONFIG, c); } catch(e){}
let STATS = { kicked:0, deleted:0, banned:0, linksBlocked:0, contactsBlocked:0, startTime: Date.now() };
try { STATS = Object.assign(STATS, JSON.parse(fs.readFileSync('stats.json'))); } catch(e){}
let LOGS = []; try { LOGS = JSON.parse(fs.readFileSync('logs.json')); } catch(e){}
const saveConfig = () => { try { fs.writeFileSync('config_toka.json', JSON.stringify(CONFIG)); fs.writeFileSync('stats.json', JSON.stringify(STATS)); fs.writeFileSync('logs.json', JSON.stringify(LOGS.slice(-100))); } catch(e){} };
try { whiteList = JSON.parse(fs.readFileSync('whitelist.json')); } catch(e) { whiteList = []; }
try { blackList = JSON.parse(fs.readFileSync('blacklist.json')); } catch(e) { blackList = []; }
try { mutedList = JSON.parse(fs.readFileSync('muted.json')); } catch(e) { mutedList = []; }
try { exemptGroups = JSON.parse(fs.readFileSync('exempt.json')); } catch(e) { exemptGroups = []; }
try { knownBots = JSON.parse(fs.readFileSync('knownbots.json')); } catch(e) {}
try { let s = JSON.parse(fs.readFileSync('settings.json')); lockLinks = true; ANTI_LINKED = s.ANTI_LINKED !== false; STRICT_ADMIN = s.STRICT_ADMIN !== false; INSTANT_KICK_LINKED = !!s.INSTANT_KICK_LINKED; AUTO_KICK_BOT = s.AUTO_KICK_BOT !== false; } catch(e) {}
let lidMap = {}; try { lidMap = JSON.parse(fs.readFileSync('lidmap.json')) || {}; } catch(e) { lidMap = {}; }
let BAN_REASONS = {}; try { BAN_REASONS = JSON.parse(fs.readFileSync('banreasons.json')) || {}; } catch(e) { BAN_REASONS = {}; }
const saveBanReasons = () => { try { fs.writeFileSync('banreasons.json', JSON.stringify(BAN_REASONS)); } catch(e){} };
let lidMapDirty = false; let lastLidSave = 0;
function saveLidMapFast(){ lidMapDirty = true; let now = Date.now(); if(now - lastLidSave > 30000){ try{ fs.writeFileSync('lidmap.json', JSON.stringify(lidMap)); lastLidSave = now; lidMapDirty = false; }catch(e){} } }
setInterval(()=>{ if(lidMapDirty){ try{ fs.writeFileSync('lidmap.json', JSON.stringify(lidMap)); lastLidSave = Date.now(); lidMapDirty = false; }catch(e){} } }, 30000);
const saveLists = () => { try { fs.writeFileSync('whitelist.json', JSON.stringify(whiteList)); fs.writeFileSync('blacklist.json', JSON.stringify(blackList)); fs.writeFileSync('muted.json', JSON.stringify(mutedList)); fs.writeFileSync('exempt.json', JSON.stringify(exemptGroups)); fs.writeFileSync('knownbots.json', JSON.stringify(knownBots)); fs.writeFileSync('settings.json', JSON.stringify({ lockLinks, ANTI_LINKED, STRICT_ADMIN, INSTANT_KICK_LINKED, AUTO_KICK_BOT })); saveLidMapFast(); saveBanReasons(); } catch(e) {} };
const isExempt = (jid) => exemptGroups.indexOf(jid) !== -1;
const norm = (s) => (s || '').replace(/[^0-9]/g,'');
const getNum = (id) => norm((id || '').split(':')[0].split('@')[0]);
const extractAllNumbers = (text) => { if (!text) return []; let raw = String(text).replace(/@/g,' ').replace(/:/g,' ').replace(/;/g,' ').replace(/,/g,' '); raw = raw.replace(/https?:\/\/\S+/g,' ').replace(/chat\.whatsapp\.com\/\S+/g,' '); let lines = raw.split('\n'); let out = []; for (let line of lines) { line = line.trim(); if (!line) continue; let clean = line.replace(/\+/g,' ').replace(/-/g,' '); clean = clean.replace(/(\d)\s+(\d)/g, '$1$2'); clean = clean.replace(/(\d)\s+(\d)/g, '$1$2'); clean = clean.replace(/(\d)\s+(\d)/g, '$1$2'); let matches = clean.match(/[0-9]{9,15}/g) || []; for (let n of matches) { if (n.indexOf('12036') === 0) continue; if (out.indexOf(n) === -1) out.push(n); } } return out; };
const isOwner = (n) => { const x = norm(n); if (!x) return false; if (x === OWNER_NUMBER) return true; try { return !!(sock && sock.user && getMyIds().indexOf(x) !== -1); } catch(e) { return false; } };
const isSelfTarget = (u) => { try { if (!sock || !sock.user) return false; const x = norm(String(u || '').split('@')[0].split(':')[0]); return !!x && (x === OWNER_NUMBER || getMyIds().indexOf(x) !== -1); } catch(e) { return false; } };
const isWhite = (n) => whiteList.indexOf(norm(n)) !== -1;
const isBlack = (n) => blackList.indexOf(norm(n)) !== -1;
const isMuted = (n) => mutedList.indexOf(norm(n)) !== -1;
const isKnownBotNum = (n) => knownBots.indexOf(norm(n)) !== -1;
// Meta: الجهاز رقم 99 (@hosted) مستضاف عند ميتا - ما ينحسب تهديد
const META_DEVICE = '99';
const META_AI_IDS = ['867051314767696', '13135550002'];
function isMetaAI(x){ const id = String((x && typeof x === 'object') ? (x.id || '') : (x || '')); return META_AI_IDS.indexOf(id.split('@')[0].split(':')[0]) !== -1; }
function isMetaHosted(x){ const id = String((x && typeof x === 'object') ? (x.id || '') : (x || '')); return /@hosted(\.lid)?$/.test(id) || (id.includes(':') && id.split(':')[1].split('@')[0] === META_DEVICE); }
function getDeviceNum(idStr){ if(!idStr||!idStr.includes(':')) return '0'; return idStr.split(':')[1].split('@')[0]||'0'; }
function isLinkedDevice(p){ let idStr = typeof p==='string'?p:(p&&p.id?p.id:''); if(!idStr) return false; const dv = getDeviceNum(idStr); if(idStr.includes(':') && dv!=='0' && dv!==META_DEVICE) return true; return false; }
function countDevicesForPhone(meta, target){ if(!meta || !meta.participants) return 1; let t = getNum(target); let sameLid = meta.participants.filter(p => getNum(p.lid || p.id) === t || getNum(p.id) === t); let samePhone = meta.participants.filter(p => p.phoneNumber && getNum(p.phoneNumber) === t); let linked = meta.participants.filter(p => { let idStr = p.id || ''; if (!idStr.includes(':')) return false; if (getNum(idStr) !== t) return false; return getDeviceNum(idStr) !== META_DEVICE; }); let all = new Set([...sameLid, ...samePhone, ...linked].map(p => p.id)); return all.size; }
function getRealDevices(meta, target){ let t = getNum(target); let list = meta.participants.filter(p => { return getNum(p.lid || p.id) === t || getNum(p.id) === t || (p.phoneNumber && getNum(p.phoneNumber) === t); }); return list; }
function detectMultiDeviceBots(meta){ let map = {}; for(let p of meta.participants){ let phone = p.phoneNumber ? getNum(p.phoneNumber) : getNum(p.lid || p.id); let jid = p.id; if(!map[phone]) map[phone]={devices:new Set(), parts:[]}; map[phone].devices.add(jid); map[phone].parts.push(p); if(p.phoneNumber) linkLidToPhone(p.id, p.phoneNumber); } let bots=[]; for(let phone in map){ if(isWhite(phone)) continue; if(isOwner(phone) || isMetaAI(phone)) continue; if(map[phone].devices.size > 1) bots.push({phone, parts: map[phone].parts, reason: 'نفس الرقم عنده '+map[phone].devices.size+' اجهزة في القروب', isOwner:false}); else if(isKnownBotNum(phone)) bots.push({phone, parts: map[phone].parts, reason: 'في قايمة البوتات', isOwner:false}); else if(map[phone].parts.some(x=>isLinkedDevice(x))) bots.push({phone, parts: map[phone].parts, reason: 'جهاز مرتبط - ID فيه :', isOwner:false}); } return bots; }
// ===== كشف الأجهزة المرتبطة (من سيرفر واتساب) =====
async function getLinkedCounts(jids){
  const list = await sock.getUSyncDevices(jids, false, false); // false = بدون كاش
  const map = {};
  for (const d of list) {
    const u = String(d.user);
    if (!map[u]) map[u] = { primary: false, linked: new Set() };
    if (!d.device) map[u].primary = true; else if (String(d.device) === META_DEVICE) map[u].meta = true; else map[u].linked.add(d.device);
  }
  return map;
}
async function deviceReport(from, targetJid){
  if (targetJid) {
    if (isMetaAI(targetJid)) return { text: '🤖 هذا حساب Meta AI الرسمي (مو شخص) - لا يُعتبر تهديد', mentions: [] };
    const u = getNum(targetJid);
    const _m = await getLinkedCounts([targetJid]); const _k = Object.keys(_m);
    const x = _m[u] || (_k.length === 1 ? _m[_k[0]] : null); // احتياط: لو السيرفر رجّع المعرف بشكل مختلف
    if (!x) return { text: '❓ تعذر جلب أجهزة العضو', mentions: [] };
    const n = x.linked.size;
    return { text: '👤 العضو: @' + u + '\n📱 الجهاز الأساسي: ' + (x.primary ? 'موجود' : 'غير ظاهر') + '\n🔗 الأجهزة الإضافية: ' + n + '\n\n🛡️ الحالة:\n' + (n ? '⚠️ يوجد ' + n + ' جهاز/جلسة إضافية' : '✅ لا توجد أجهزة إضافية'), mentions: [targetJid] };
  }
  const meta = await getMetaFast(from);
  const ids = meta.participants.map(p => p.id);
  const map = await getLinkedCounts(ids);
  const found = ids.filter(id => map[getNum(id)] && map[getNum(id)].linked.size && !isMetaAI(id) && !isMetaHosted(id));
  const unknown = ids.filter(id => !map[getNum(id)]).length;
  let text = '🔍 الأعضاء: ' + ids.length + '\n🔗 عندهم أجهزة مرتبطة: ' + found.length + '\n';
  const mentions = []; let hidden = 0;
  for (const id of found) {
    if (isMetaAI(id) || isMetaHosted(id)) continue;
    const p = meta.participants.find((x) => x.id === id) || {}; const lidN = getNum(id); let phone = '';
    if (p.phoneNumber) phone = getNum(p.phoneNumber); else if (lidMap[lidN]) phone = lidMap[lidN];
    if (!phone || phone === lidN) { try { const pn = await sock.signalRepository.lidMapping.getPNForLID(id.includes('@') ? id : lidN + '@lid'); if (pn) phone = getNum(pn); } catch(e) {} }
    const nm = nameOfAny([lidN, phone, p.phoneNumber ? getNum(p.phoneNumber) : '']) || (p.name || p.notify || '');
    if (phone && phone !== lidN) { try { linkLidToPhone(lidN, phone); } catch(e) {} }
    else hidden++;
    mentions.push(id); // منشن: واتساب يعرض اسم الحساب (~الاسم) جنب الرقم تلقائياً
    text += '\n• @' + getNum(id) + (nm ? ' — ' + nm : '') + ((phone && phone !== lidN) ? ' (+' + phone + ')' : ' (الرقم مخفي)') + ' : ' + map[lidN].linked.size;
  }
  if (unknown) text += '\n\n❓ تعذر فحص: ' + unknown;
  if (hidden) text += '\n\n🙈 ' + hidden + ' رقم مخفي: واتساب ما يعطي البوت رقمهم (خصوصية). تقدر تضغط على المنشن لتشوف الرقم من الهاتف.';
  text += '\n\nملاحظة: الجهاز المرتبط ممكن يكون واتساب ويب عادي، مش بالضرورة بوت.';
  return { text, mentions };
}

// ============================================================
// فحص جهة اتصال (رد على البطاقة بـ .فحص): رقم / LID / JID / يوزرنيم
// ============================================================
function extractVcardFull(vcard) {
  const out = { name: '', phone: '', lid: '', jid: '', username: '', raw: '' };
  if (!vcard) return out;
  const str = String(vcard).replace(/\r?\n[ \t]/g, ''); // فك طي السطور
  out.raw = str;

  const fn = str.match(/FN[^:\r\n]*:\s*(.+)/i);
  if (fn && fn[1]) out.name = fn[1].trim().replace(/\r/g, '');

  const waid = str.match(/waid=([^;\r\n:]+)/i);
  if (waid && waid[1]) {
    const raw = waid[1].trim();
    const d = raw.replace(/[^0-9]/g, '');
    if (/lid/i.test(raw) || d.length >= 15) out.lid = out.lid || d;
    else if (d.length >= 9 && d.length <= 14) out.phone = out.phone || d;
  }

  const tel = str.match(/TEL[^:\r\n]*:\s*(.+)/i);
  if (tel && tel[1]) {
    const raw = tel[1].trim();
    const d = raw.replace(/[^0-9]/g, '');
    if (/lid/i.test(raw) || d.length >= 15) out.lid = out.lid || d;
    else if (!out.phone && d.length >= 9 && d.length <= 14) out.phone = d;
  }

  const jid = str.match(/jid=([^;\r\n]+)/i);
  if (jid && jid[1]) {
    const raw = jid[1].trim();
    out.jid = raw;
    const d = raw.replace(/[^0-9]/g, '');
    if (/@lid/i.test(raw)) out.lid = out.lid || d;
    else if (/@s\.whatsapp\.net/i.test(raw)) out.phone = out.phone || d;
  }

  const um = str.match(/X-WA-USERNAME[^:\r\n]*:\s*(@?[a-zA-Z0-9._-]+)/i) ||
             str.match(/(?:username|user)[^:\r\n]*:\s*(@?[a-zA-Z0-9._-]+)/i);
  if (um && um[1]) out.username = um[1].replace(/^@/, '').trim();

  return out;
}

// محاولة تحويل اليوزرنيم إلى JID (best effort - واتساب غالبا ما يدعم هذا)
async function resolveUsernameToId(username) {
  if (!username) return null;
  const clean = String(username).replace(/^@/, '').trim();
  const candidates = [clean, '@' + clean, clean + '@s.whatsapp.net'];
  try {
    if (sock && typeof sock.onWhatsApp === 'function') {
      for (const c of candidates) {
        try {
          const res = await sock.onWhatsApp(c);
          if (Array.isArray(res) && res[0] && res[0].exists && res[0].jid) return res[0].jid;
        } catch (e) {}
      }
    }
  } catch (e) {}
  return null;
}

// معالج .فحص عند الرد على جهة اتصال - يرجع true إذا عالج الأمر
async function handleFahsContactCardV2(from, ctx, r) {
  try {
    const qm = ctx && ctx.quotedMessage ? unwrapMsg(ctx.quotedMessage) : null;
    if (!qm) return false;

    const vcards = [];
    if (qm.contactMessage && qm.contactMessage.vcard) vcards.push(qm.contactMessage.vcard);
    if (qm.contactsArrayMessage && Array.isArray(qm.contactsArrayMessage.contacts)) {
      for (const c of qm.contactsArrayMessage.contacts) if (c && c.vcard) vcards.push(c.vcard);
    }
    if (!vcards.length) return false;

    for (const vc of vcards.slice(0, 5)) {
      const info = extractVcardFull(vc);
      let idJid = null;

      if (info.phone) {
        const chk = await sock.onWhatsApp(info.phone + '@s.whatsapp.net').catch(() => null);
        if (chk && chk.length && chk[0].exists) idJid = chk[0].jid;
        else { await r('❌ الرقم +' + info.phone + ' مو على واتساب'); continue; }
      } else if (info.lid) idJid = info.lid + '@lid';
      else if (info.jid && String(info.jid).includes('@')) idJid = info.jid;

      if (!idJid && info.username) {
        const resolved = await resolveUsernameToId(info.username);
        if (resolved) idJid = resolved;
      }

      let msg = '『 📇 تحليل جهة الاتصال 』\n\n';
      msg += '👤 الاسم: ' + (info.name || 'غير معروف') + '\n';
      if (info.username) msg += '🪪 اليوزرنيم: @' + info.username + '\n';
      if (info.phone) msg += '📱 الرقم: +' + info.phone + '\n';
      if (info.lid) msg += '🆔 LID: ' + info.lid + '\n';
      if (info.jid) msg += '🔗 JID: ' + info.jid + '\n';
      if (idJid) msg += '✅ ID للفحص: ' + idJid + '\n';

      if (idJid) {
        try {
          const rep = await deviceReport(from, idJid);
          await sock.sendMessage(CONTROL_GROUP, { text: msg + '\n━━━━━━━━━━━━━━\n' + rep.text, mentions: rep.mentions || [] });
        } catch (e) { await r(msg + '\n❌ خطأ في الفحص: ' + e.message); }
      } else {
        msg += '\n⚠️ البطاقة ما فيها رقم ولا LID، واليوزرنيم ما قدرنا نحوّله لـ ID (واتساب ما يعطي البوت هذي المعلومة).\n';
        msg += '💡 البديل: لو الشخص في قروب مشترك استخدم .فحص بالمنشن أو بالرد على رسالته.';
        await r(msg);
      }
    }
    return true;
  } catch (e) {
    console.error('handleFahsContactCardV2:', e && e.message);
    return false;
  }
}


async function doFahsNew(from){
  let linked = (sock && sock.user && sock.user.id) ? sock.user.id : 'غير معروف';
  let report = `\n╔═══〔 فحص واتساب 〕═══╗\n\n📱 الحساب: ${linked}\n\n🛡️ حالة الاتصال: متصل\n\n🔗 معلومات الجلسات:\n`;
  if (from && from.endsWith('@g.us')) {
    try {
      let meta = await sock.groupMetadata(from);
      let bots = detectMultiDeviceBots(meta);
      if (!bots.length) { report += `لا توجد أجهزة مرتبطة مشبوهة في هذا القروب ✅\nالأعضاء: ${meta.participants.length}`; }
      else { report += `⚠️ أجهزة مرتبطة مشبوهة: ${bots.length}\n`; for (let b of bots) report += `• +${b.phone} - ${b.reason}\n`; }
      let extra = [];
      for (let p of meta.participants) { let c = countDevicesForPhone(meta, p.lid || p.id); if (c > 1) extra.push(getParticipantNum(p) + ' -> ' + c + ' اجهزة'); }
      if (extra.length) report += `\n📱 أجهزة إضافية:\n` + extra.join('\n');
    } catch(e) { report += `لا تتوفر معلومات جلسات\nالأجهزة الأخرى عبر واجهة البوت.`; }
  } else { report += `لا تتوفر معلومات جلسات\nالأجهزة الأخرى عبر واجهة البوت.`; }
  report += `\n\n╚══════════════════════╝`;
  return report;
}
function runFfmpeg(cmd, timeoutMs){ return new Promise((res, rej)=>{ exec(cmd, { timeout: timeoutMs || 30000, maxBuffer: 1 << 24 }, (e, stdout, stderr)=>{ if(e) { let clean = String(stderr || '').split(/[\r\n]+/).filter(l => l.trim() && !/size=|time=|bitrate=|speed=/.test(l)).slice(-3).join(' ').slice(-300); rej(new Error(e.killed ? 'انتهت مهلة الترميز (السيرفر بطيء)' : (clean || e.message))); } else res(stdout); }); }); }
// ===== v33.2: ملصق بصوت حقيقي - ffmpeg فقط - webp + opus =====
async function makeSoundStickerAsSticker(videoBuffer){
  let id = Date.now() + '_' + Math.floor(Math.random()*9999);
  let inPath = '/tmp/in_'+id+'.mp4';
  let outPath = '/tmp/sound_'+id+'.webp';
  fs.writeFileSync(inPath, videoBuffer);
  // الطريقة الصح لملصق الصوت في واتساب: webp متحرك + صوت opus
  let cmd = `"${ffmpegPath}" -y -i "${inPath}" -vf "scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,fps=15" -c:v libwebp_anim -loop 0 -c:a libopus -b:a 64k -shortest "${outPath}"`;
  try { await runFfmpeg(cmd); } catch(e){
    // لو جهازك ما يدعمش opus في webp، جرب الطريقة الثانية: webp + aac
    let cmd2 = `"${ffmpegPath}" -y -i "${inPath}" -vf "scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,fps=15" -c:v libwebp_anim -loop 0 -c:a aac -b:a 64k -shortest "${outPath}"`;
    try { await runFfmpeg(cmd2); } catch(e2){
      // اخر حل: ملصق متحرك من غير صوت، باش ما يوقفش
      let cmd3 = `"${ffmpegPath}" -y -i "${inPath}" -vf "scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,fps=15" -c:v libwebp_anim -loop 0 -an "${outPath}"`;
      await runFfmpeg(cmd3);
    }
  }
  let out = fs.readFileSync(outPath);
  try{ fs.unlinkSync(inPath); fs.unlinkSync(outPath); }catch(e){}
  return stampSticker(out);
}
async function makeNormalSticker(mediaBuffer, isVideo){
  let id = Date.now() + '_' + Math.floor(Math.random()*9999);
  let ext = isVideo ? 'mp4' : 'jpg';
  let inPath = '/tmp/nin_'+id+'.'+ext;
  let outPath = '/tmp/nout_'+id+'.webp';
  fs.writeFileSync(inPath, mediaBuffer);
  if (isVideo && SOUND_LIB && SOUND_LIB.toAnimWebp) { try { let wb = await SOUND_LIB.toAnimWebp(inPath, outPath, { loopImage: false, seconds: 0, cover: false, maxSeconds: 900 }); try{ fs.unlinkSync(inPath); fs.unlinkSync(outPath); }catch(e){} return stampSticker(wb); } catch(e) { console.log('toAnimWebp failed, fallback:', e.message); } }
  let cmd = isVideo ? `"${ffmpegPath}" -y -i "${inPath}" -vf "scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000" -c:v libwebp_anim -loop 0 -an "${outPath}"` : `"${ffmpegPath}" -y -i "${inPath}" -vf "scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000" -c:v libwebp "${outPath}"`;
  try { await runFfmpeg(cmd); } catch(e){ if(ffmpegPath !== 'ffmpeg') await runFfmpeg(cmd.replace(`"${ffmpegPath}"`, 'ffmpeg')); else throw e; }
  let out = fs.readFileSync(outPath);
  try{ fs.unlinkSync(inPath); fs.unlinkSync(outPath); }catch(e){}
  return stampSticker(out);
}
function recordBan(num, jid, reason){
  let gname = groupNameCache[jid] || jid;
  if (sock && gname === jid) { sock.groupMetadata(jid).then(meta => { groupNameCache[jid] = meta.subject || jid; BAN_REASONS[num] = { group: meta.subject || jid, groupJid: jid, reason, time: Date.now() }; saveBanReasons(); }).catch(()=>{}); }
  BAN_REASONS[num] = { group: gname, groupJid: jid, reason, time: Date.now() };
  saveBanReasons();
}
function getBanInfo(num){ let info = BAN_REASONS[num] || BAN_REASONS[getNum(num)]; if (!info) return null; return info; }
async function reportBotSilent(jid, phone, reason, score){ try{ let gname = groupNameCache[jid] || jid; if (sock && gname === jid) { try { let meta = await sock.groupMetadata(jid); gname = meta.subject || jid; groupNameCache[jid] = gname; } catch(e){} } await sock.sendMessage(CONTROL_GROUP, { text: '🕵️ كشف بوت محتمل - احترز\n\n📱 الرقم: +'+phone+'\n🏷️ القروب: '+gname+'\n📊 النسبة: '+score+'%\n📌 السبب: '+reason+'\n\n⚠️ ما انطرد - القرار لك\nللـ طرد: .تأكيد +'+phone+'\nللـ تجاهل: .تجاهل +'+phone }); pendingBotConfirm[phone] = { jid, senderJid: phone+'@s.whatsapp.net', score, reasons: reason, time: Date.now() }; }catch(e){} }
function checkBotFiles(){ let files = []; try{ files = fs.readdirSync('.').filter(f=>f.endsWith('.js')||f.endsWith('.json')); }catch(e){ files=['index.js']; } let issues = []; let total = files.length; try{ let code = fs.readFileSync('index.js','utf8'); let cmds = ['.فحص','.طرد','.حظر','.ابيض','.امان','.ادوات','.صيانة','.منشن','.حذف','.ملصق','.الغاء حظر']; for(let c of cmds){ if(!code.includes(c)) issues.push(c+' - مش موجود'); } }catch(e){ issues.push('index.js - مش لاقيه'); } for(let f of ['whitelist.json','blacklist.json','knownbots.json']){ if(!fs.existsSync(f)) issues.push(f+' - مش موجود'); } return { total, issues }; }
function isNewAfterAman(jid, num, lid) { if (!AMAN_MODE[jid]) return false; if (!AMAN_SNAPSHOT[jid]) return false; if (AMAN_SNAPSHOT[jid].has(num)) return false; if (lid && AMAN_SNAPSHOT[jid].has(lid)) return false; if (lidMap[num] && AMAN_SNAPSHOT[jid].has(lidMap[num])) return false; return true; }
function getMyIds() { if (!sock || !sock.user) return [OWNER_NUMBER]; let ids = []; if (sock.user.id) ids.push(getNum(sock.user.id)); if (sock.user.lid) ids.push(getNum(sock.user.lid)); ids.push(OWNER_NUMBER); return ids; }
function isMe(p) { let myIds = getMyIds(); let pid = getNum(p.id); let pPhone = p.phoneNumber ? getNum(p.phoneNumber) : ''; let pLid = p.lid ? getNum(p.lid) : ''; return myIds.indexOf(pid) !== -1 || (pPhone && myIds.indexOf(pPhone) !== -1) || (pLid && myIds.indexOf(pLid) !== -1) || p.id === sock.user.id || p.id === sock.user.lid; }
function getParticipantNum(p) { if (typeof p === 'string') return getNum(p); if (p.phoneNumber) return getNum(p.phoneNumber); return getNum(p.lid || p.id); }
function isWhiteParticipant(p) { if (!p) return false; let nums = []; if (typeof p === 'string') nums.push(getNum(p)); else { if (p.id) nums.push(getNum(p.id)); if (p.phoneNumber) nums.push(getNum(p.phoneNumber)); if (p.lid) nums.push(getNum(p.lid)); } for (let n of nums) if (isWhite(n)) return true; return false; }
function isBlackParticipant(p) { if (!p) return false; let nums = []; if (typeof p === 'string') nums.push(getNum(p)); else { if (p.id) nums.push(getNum(p.id)); if (p.phoneNumber) nums.push(getNum(p.phoneNumber)); if (p.lid) nums.push(getNum(p.lid)); } for (let n of nums) { if (isBlack(n)) return true; if (lidMap[n] && isBlack(lidMap[n])) return true; } return false; }
function isMutedParticipant(p) { if (!p) return false; let nums = []; if (typeof p === 'string') nums.push(getNum(p)); else { if (p.id) nums.push(getNum(p.id)); if (p.phoneNumber) nums.push(getNum(p.phoneNumber)); if (p.lid) nums.push(getNum(p.lid)); } for (let n of nums) { if (isMuted(n)) return true; if (lidMap[n] && isMuted(lidMap[n])) return true; } return false; }
function isGlobalBlack(p) { return isBlackParticipant(p); }
function linkLidToPhone(lid, phone) { if (!lid || !phone) return; lid = getNum(lid); phone = getNum(phone); if (lid === phone) return; if (lidMap[lid] !== phone) { lidMap[lid] = phone; saveLidMapFast(); } }
function resolvePhone(lid, pn) { let lidN = getNum(lid); let pnN = pn ? getNum(pn) : ''; if (pnN && pnN !== lidN) return pnN; if (lidMap[lidN]) return lidMap[lidN]; return lidN; }
const WRAP_KEYS = ['viewOnceMessage','viewOnceMessageV2','viewOnceMessageV2Extension','ephemeralMessage','documentWithCaptionMessage','editedMessage','botInvokeMessage','groupMentionedMessage','statusMentionMessage','associatedChildMessage','lottieStickerMessage','botForwardedMessage','questionMessage','pollCreationOptionImageMessage'];
function unwrapMsg(msg) { if (!msg) return {}; let m = msg; for (let i=0;i<8;i++) { let nxt = null; for (const k of WRAP_KEYS) { if (m[k] && m[k].message) { nxt = m[k].message; break; } } if (!nxt && m.protocolMessage && m.protocolMessage.editedMessage) nxt = m.protocolMessage.editedMessage; if (!nxt) break; m = nxt; } return m; }
// ===== v34.8: كشف الرسائل الملغمة (بطاقات قنوات / ازرار / منشن ضخم ...) =====
const TRAP_TYPES = ['interactiveMessage', 'buttonsMessage', 'listMessage', 'templateMessage', 'productMessage', 'orderMessage', 'paymentInviteMessage', 'requestPaymentMessage', 'newsletterAdminInviteMessage', 'groupInviteMessage', 'interactiveResponseMessage', 'buttonsResponseMessage', 'listResponseMessage', 'templateButtonReplyMessage', 'botInvokeMessage', 'statusMentionMessage', 'groupStatusMentionMessage', 'highlyStructuredMessage', 'sendPaymentMessage', 'scheduledCallCreationMessage', 'callLogMesssage'];
function trapReason(msg){
  try {
    const u = unwrapMsg(msg); if (!u) return '';
    for (const t of TRAP_TYPES) if (u[t]) return t === 'groupInviteMessage' ? 'دعوة قروب' : 'رسالة خاصة (' + t + ')';
    const k = Object.keys(u).find((x) => u[x] && typeof u[x] === 'object' && u[x].contextInfo); const ci = k ? u[k].contextInfo : null;
    const text = String(u.conversation || (u.extendedTextMessage && u.extendedTextMessage.text) || (k && u[k].caption) || '');
    const mt = String((u.extendedTextMessage && (u.extendedTextMessage.matchedText || u.extendedTextMessage.canonicalUrl)) || '');
    if (/whatsapp\.com\/channel\//i.test(text) || /whatsapp\.com\/channel\//i.test(mt)) return 'رابط قناة';
    if (ci) {
      if (ci.forwardedNewsletterMessageInfo) return 'محوّلة من قناة';
      if (ci.externalAdReply) return 'بطاقة اعلان خارجية';
      if (ci.mentionedJid && ci.mentionedJid.length > 30) return 'منشن جماعي';
    }
    if (text.length > 8000) return 'نص ضخم';
  } catch(e) {}
  return '';
}
function trapDump(msg){ try { const u = unwrapMsg(msg); const k = Object.keys(u).find((x) => u[x] && typeof u[x] === 'object' && u[x].contextInfo); const ci = k ? u[k].contextInfo : null; const t = String(u.conversation || (u.extendedTextMessage && u.extendedTextMessage.text) || '').slice(0, 100); return 'النوع: ' + Object.keys(u).join(',') + (ci ? '\nحقول: ' + Object.keys(ci).join(',') : '') + (t ? '\nالنص: ' + t : ''); } catch(e) { return ''; } }
function isContactMsg(msg) { let u = unwrapMsg(msg); return !!(u.contactMessage || u.contactsArrayMessage || u.contactMessageV2); }
function isMediaMsg(m) { if (!m || !m.message) return false; let mm = unwrapMsg(m.message); return !!(mm.stickerMessage || mm.videoMessage || mm.imageMessage || mm.audioMessage || mm.documentMessage); }
function getTargets(text, ctx, quotedParticipant) { let nums = []; let add = (n) => { n = getNum(n); if (n && nums.indexOf(n) === -1) nums.push(n); }; if (quotedParticipant) add(quotedParticipant); if (ctx && ctx.mentionedJid) for (let j of ctx.mentionedJid) add(j); for (let n of extractAllNumbers(text)) add(n); return nums; }
async function expandTargets(nums, from) { let out = []; let add = (n) => { n = getNum(n); if (n && out.indexOf(n) === -1) out.push(n); }; for (let n of nums) add(n); for (let n of [...out]) { if (lidMap[n]) add(lidMap[n]); for (let k in lidMap) { if (lidMap[k] === n) add(k); } } try { if (from && from.endsWith('@g.us')) { let meta = await sock.groupMetadata(from); for (let n of [...out]) { let p = meta.participants.find(x => getNum(x.id) === n || (x.phoneNumber && getNum(x.phoneNumber) === n) || (lidMap[n] && x.phoneNumber && getNum(x.phoneNumber) === lidMap[n])); if (p) { if (p.phoneNumber) { add(getNum(p.phoneNumber)); linkLidToPhone(p.id, p.phoneNumber); } add(getNum(p.id)); if (p.lid) add(getNum(p.lid)); } } } } catch(e) {} return out; }
async function revealPhone(target, ctx, quotedParticipant) { let tLid = getNum(target.lid || target.id); let tNum = getParticipantNum(target); let tPhone = target.phoneNumber ? getNum(target.phoneNumber) : ''; if (!tPhone || tPhone === tLid) { if (lidMap[tLid]) tPhone = lidMap[tLid]; if (lidMap[tNum]) tPhone = lidMap[tNum]; } if ((!tPhone || tPhone === tLid) && ctx && ctx.participantPn) tPhone = getNum(ctx.participantPn); if ((!tPhone || tPhone === tLid) && quotedParticipant && quotedParticipant.includes('@s.whatsapp.net')) tPhone = getNum(quotedParticipant); try { const all = await sock.groupFetchAllParticipating(); for (let gjid in all) { let gm = all[gjid]; let pp = gm.participants.find(x => getNum(x.id) === tLid || getNum(x.id) === tNum); if (pp && pp.phoneNumber) { tPhone = getNum(pp.phoneNumber); linkLidToPhone(tLid, tPhone); linkLidToPhone(tNum, tPhone); break; } } } catch(e) {} if (tPhone && tPhone !== tLid) return { phone: tPhone, lid: tLid, hidden: false }; return { phone: tLid, lid: tLid, hidden: true }; }
// ===== v34.4: كاش بسيط لإعادة فك التشفير (بدون مكتبات اضافية) =====
function makeSimpleCache(){ const m = new Map(); return { get: (k) => { const e = m.get(k); if (!e) return undefined; if (e.x && e.x < Date.now()) { m.delete(k); return undefined; } return e.v; }, set: (k, v, ttl) => { m.set(k, { v, x: ttl ? Date.now() + ttl * 1000 : Date.now() + 600000 }); if (m.size > 5000) m.delete(m.keys().next().value); }, del: (k) => { m.delete(k); }, flushAll: () => { m.clear(); } }; }
const RETRY_CACHE = makeSimpleCache(); const PLACEHOLDER_CACHE = makeSimpleCache();
// كاش بيانات القروب (سرعة): يتجدد كل 60 ثانية ويتفرغ عند اي تغيير بالاعضاء
const META_CACHE = {};
async function getMetaFast(jid){ const c = META_CACHE[jid]; if (c && Date.now() - c.t < 60000) return c.m; const m = await sock.groupMetadata(jid); META_CACHE[jid] = { m, t: Date.now() }; if (m && m.subject) groupNameCache[jid] = m.subject; return m; }
function primeAdminCache(groups){ try { for (const jid in groups) { const g = groups[jid]; groupNameCache[jid] = g.subject || jid; META_CACHE[jid] = { m: g, t: Date.now() }; for (const p of g.participants) { try { if (p.lid && p.phoneNumber) linkLidToPhone(p.lid, p.phoneNumber); else if (p.id && String(p.id).endsWith('@lid') && p.phoneNumber) linkLidToPhone(p.id, p.phoneNumber); noteLid(p.id); noteLid(p.lid); if (p.username) { USERNAMES[getNum(p.id)] = p.username; if (p.lid) USERNAMES[getNum(p.lid)] = p.username; if (p.phoneNumber) USERNAMES[getNum(p.phoneNumber)] = p.username; } const nn = p.name || p.notify; if (nn) { setName(p.id, nn); if (p.phoneNumber) setName(p.phoneNumber, nn); } } catch(_) {} } for (const p of g.participants) { const a = p.admin ? { isAdmin: true, isSuper: p.admin === 'superadmin', time: Date.now() } : null; if (!a) continue; const ids = new Set([getNum(p.id)]); if (p.lid) ids.add(getNum(p.lid)); if (p.phoneNumber) ids.add(getNum(p.phoneNumber)); for (const x of ids) adminCache[jid + '-' + x] = a; } } } catch(e) {} }
async function refreshAdminCache(){ try { if (!sock) return; primeAdminCache(await sock.groupFetchAllParticipating()); } catch(e) {} }
// ===== v34.4: انذار الاجهزة المرتبطة / البوتات عند دخول عضو =====
let LINK_ALERT = true; try { if (fs.existsSync('linkalert.json')) LINK_ALERT = JSON.parse(fs.readFileSync('linkalert.json','utf8')).on !== false; } catch(e) {}
const saveLinkAlert = () => { try { fs.writeFileSync('linkalert.json', JSON.stringify({ on: LINK_ALERT })); } catch(e) {} };
async function alertLinkedOnJoin(jid, participants){
  if (!LINK_ALERT || !sock || jid === CONTROL_GROUP || isExempt(jid)) return;
  try {
    const list = participants.map((p) => (typeof p === 'string' ? { id: p } : p));
    const ids = list.map((p) => p.id).filter(Boolean); if (!ids.length) return;
    let map = {}; try { map = await getLinkedCounts(ids); for (const k in map) DEV_SNAP[k] = new Set([...map[k].linked].map(String)); } catch(e) { map = {}; }
    const gn = await getGroupName(jid);
    for (const p of list) {
      const phone = phoneOfParticipant(p); const lidN = getNum(p.id);
      if (isMe(p) || isOwner(phone) || isWhiteParticipant(p) || isMetaAI(p.id)) continue;
      const x = map[lidN] || map[getNum(p.phoneNumber || '')] || null;
      const linkedN = x ? x.linked.size : 0; const isBotNum = isKnownBotNum(phone) || isKnownBotNum(lidN);
      if (!linkedN && !isBotNum) continue;
      const kicked = await safeKick(jid, p.id);
      if (kicked) { STATS.kicked++; saveConfig(); try { recordBan(phone, jid, isBotNum ? 'بوت معروف' : 'دخل بجهاز مرتبط'); } catch(e) {} }
      else pendingBotConfirm[phone] = { jid, senderJid: p.id, score: isBotNum ? 95 : 70, reasons: isBotNum ? 'بوت معروف' : 'جهاز مرتبط', time: Date.now() };
      await sock.sendMessage(CONTROL_GROUP, { text: '🚨 تحذير - عضو جديد ' + (isBotNum ? 'بوت معروف 🤖' : 'عنده جهاز مرتبط 🔗') + '\n🏷️ القروب: ' + gn + '\n📱 الرقم: +' + phone + (linkedN ? '\n🔗 اجهزة مرتبطة: ' + linkedN : '') + (kicked ? '\n\n🦵 طردته تلقائياً\nللسماح له: .ابيض +' + phone + ' ثم أضفه من جديد' : '\n\n⚠️ ما قدرت اطرده (تأكد ان البوت أدمن)\nللمحاولة: .تأكيد +' + phone) }).catch(() => {});
    }
  } catch(e) { console.log('alertLinkedOnJoin:', e.message); }
}
// ===== v35.0: اسماء الاعضاء (من رسائلهم وجهات الاتصال) =====
let NAMES = {}; try { if (fs.existsSync('names.json')) NAMES = JSON.parse(fs.readFileSync('names.json', 'utf8')); } catch(e) { NAMES = {}; }
let _namesDirty = false; setInterval(() => { if (_namesDirty) { _namesDirty = false; try { fs.writeFileSync('names.json', JSON.stringify(NAMES)); } catch(e) {} } }, 30000);
function setName(num, name){ num = getNum(num || ''); name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40); if (!num || !name || NAMES[num] === name) return; NAMES[num] = name; _namesDirty = true; }
function nameOfAny(nums){ for (const n of nums) if (n && NAMES[n]) return NAMES[n]; return ''; }
// ===== هوية الاعضاء ذوي الرقم المخفي (LID): نحاول نجيب الرقم، وان ما قدرنا نعرض الاسم/اليوزر ومنشن يظهر الاسم عندك =====
const USERNAMES = {}; const KNOWN_LIDS = new Set();
function noteLid(x){ try { const s0 = String(x || ''); if (s0.endsWith('@lid')) KNOWN_LIDS.add(getNum(s0)); } catch(e) {} }
function isHiddenNum(n){ n = getNum(n); if (!n || lidMap[n]) return false; return KNOWN_LIDS.has(n) || n.length >= 14; }
async function resolveIdentity(n){
  n = getNum(n); const out = { lid: n, phone: lidMap[n] || '', name: '', username: USERNAMES[n] || '', groups: [] };
  if (!out.phone) { try { const pn = await sock.signalRepository.lidMapping.getPNForLID(n + '@lid'); if (pn) { out.phone = getNum(pn); if (out.phone && out.phone !== n) linkLidToPhone(n, out.phone); else out.phone = ''; } } catch(e) {} }
  for (const jid in META_CACHE) {
    const g = META_CACHE[jid] && META_CACHE[jid].m; if (!g || !g.participants) continue;
    const p = g.participants.find((x) => getNum(x.id) === n || (x.lid && getNum(x.lid) === n) || (out.phone && x.phoneNumber && getNum(x.phoneNumber) === out.phone));
    if (!p) continue;
    out.groups.push((g.subject || jid) + (p.admin ? ' 👑' : ''));
    if (!out.phone && p.phoneNumber) { out.phone = getNum(p.phoneNumber); linkLidToPhone(n, out.phone); }
    const nn = p.name || p.notify; if (nn && !out.name) out.name = nn; if (p.username && !out.username) out.username = p.username;
  }
  if (!out.name) out.name = nameOfAny([n, out.phone]);
  return out;
}
// كشف الأعضاء اللي عندهم يوزرنيم بدال الرقم
async function usernameReport(jid){
  const meta = await sock.groupMetadata(jid);
  const lines = [], mentions = [];
  for (const p of meta.participants) {
    if (isMe(p) || isMetaAI(p.id)) continue;
    const info = await resolveIdentity(getNum(p.id));
    const user = p.username || info.username || '';
    const phone = p.phoneNumber ? getNum(p.phoneNumber) : info.phone;
    const hidden = !phone || phone === getNum(p.id) && String(p.id).endsWith('@lid');
    if (!user && !hidden) continue;
    mentions.push(p.id);
    lines.push('• @' + getNum(p.id) + (user ? '\n🔖 اليوزر: @' + user : '\n🔖 اليوزر: غير ظاهر') + '\n📞 ' + (hidden ? 'الرقم مخفي' : '+' + phone));
  }
  return { text: lines.length ? '🪪 يوزرنيم / رقم مخفي في ' + (meta.subject || jid) + ': ' + lines.length + '\n\n' + lines.join('\n\n') : '✅ ما فيه أعضاء بيوزرنيم أو رقم مخفي', mentions };
}
// تحويل @يوزرنيم إلى JID: دالة kashf.js أولاً ثم اليوزرنيمات المحفوظة
async function findByUsername(username, from){
  try { const k = require('./kashf.js'); if (typeof k.resolveUsernameToJid === 'function') { const j = await k.resolveUsernameToJid(sock, username, from); if (j) return j; } } catch(e) {}
  const clean = String(username).toLowerCase();
  const meta = await getMetaFast(from);
  const p = meta.participants.find((x) => String(x.username || USERNAMES[getNum(x.id)] || '').replace(/^@/, '').toLowerCase() === clean);
  return p ? p.id : null;
}
async function enrichHidden(text){
  const mentions = [], notes = [], seen = new Set();
  for (const mm of String(text).matchAll(/\+(\d{11,16})/g)) {
    const n = mm[1]; if (seen.has(n)) continue; seen.add(n);
    if (!isHiddenNum(n)) continue;
    const info = await resolveIdentity(n);
    if (info.phone && info.phone !== n) { notes.push('📞 الرقم الحقيقي لـ ' + n + ': +' + info.phone + (info.name ? ' — ' + info.name : '')); continue; }
    mentions.push(n + '@lid');
    notes.push('🙈 @' + n + ' رقمه مخفي (واتساب يعطي معرّف داخلي بدل الرقم)\n   👤 الاسم: ' + (info.name || 'غير معروف (ما كتب بالقروب) - اضغط على المنشن يظهر لك اسمه') + (info.username ? '\n   🔖 اليوزر: @' + info.username : '') + (info.groups.length ? '\n   📂 القروبات: ' + info.groups.slice(0, 5).join(' ، ') : ''));
  }
  return { text: notes.length ? text + '\n\n' + notes.join('\n') : text, mentions };
}
function onContactsEv(cs){ try { for (const c of (cs || [])) { const nm = c.name || c.notify || c.verifiedName || ''; const ids = [c.id, c.lid, c.phoneNumber].filter(Boolean); for (const i of ids) if (nm) setName(i, nm); if (c.lid && c.id && String(c.id).endsWith('@s.whatsapp.net')) linkLidToPhone(c.lid, c.id); if (c.id && String(c.id).endsWith('@lid') && c.phoneNumber) linkLidToPhone(c.id, c.phoneNumber); } } catch(e) {} }
// ===== v34.7: كشف ربط جهاز جديد فوراً + قفل القروب =====
const DEV_SNAP = {}; const DEV_LAST = {}; const DEV_LOCKED = {};
const SWEEP_ON = process.env.DEV_SWEEP !== '0'; const SWEEP_BATCH = Number(process.env.SWEEP_BATCH || 40); const SWEEP_EVERY = Number(process.env.SWEEP_EVERY_MS || 20000);
let SWEEP_CUR = 0, SWEEP_BUSY = false;
function devEligible(num){ return !!num && !isMetaAI(num) && !isOwner(num) && !isWhite(num) && getMyIds().indexOf(num) === -1; }
function groupsOfUser(num){ const out = []; for (const jid in META_CACHE) { if (jid === CONTROL_GROUP || isExempt(jid)) continue; const g = META_CACHE[jid].m; if (!g || !g.participants) continue; const p = g.participants.find((x) => getNum(x.id) === num || (x.lid && getNum(x.lid) === num) || (x.phoneNumber && getNum(x.phoneNumber) === num)); if (p) out.push({ jid, name: g.subject || jid, p }); } return out; }
async function onDeviceAdded(num, why){
  if (!devEligible(num)) return;
  const now = Date.now(); if (DEV_LAST[num] && now - DEV_LAST[num] < 60000) return; DEV_LAST[num] = now;
  let gs = groupsOfUser(num);
  if (!gs.length) { try { primeAdminCache(await sock.groupFetchAllParticipating()); gs = groupsOfUser(num); } catch(e) {} }
  const phone = lidMap[num] || num;
  if (!gs.length) { notifyOwner('🚨🔗 ربط جهاز جديد: +' + phone + '\n(ما لقيته في قروباتي)'); return; }
  if (AUTO_KICK_BOT || INSTANT_KICK_LINKED) {
    if (isOwner(num) || isOwner(phone) || isWhite(phone)) return;
    const nm = nameOfAny([num, phone]);
    const resK = await Promise.all(gs.map(async (x) => {
      if (x.p.admin) return { x, st: 'admin' };                       // مشرف: ما ينطرد
      const ok = await safeKick(x.jid, x.p.id);
      return { x, st: ok ? 'kicked' : 'fail' };
    }));
    const kicked = resK.filter((z) => z.st === 'kicked').length;
    if (kicked) { STATS.kicked += kicked; saveConfig(); }
    try { for (const z of resK) if (z.st === 'kicked') recordBan(phone, z.x.jid, 'ربط جهاز/بوت'); } catch(e) {}
    const lines = resK.map((z) => (z.st === 'kicked' ? '🦵 طردته من: ' : z.st === 'admin' ? '🛡️ مشرف - تركته في: ' : '⚠️ ما قدرت اطرده (البوت مو أدمن او هو مشرف اعلى) في: ') + z.x.name);
    notifyOwner('🚨🤖 ربط جهاز/بوت - طرد تلقائي\n📱 الرقم: +' + phone + (nm ? ' (' + nm + ')' : '') + '\n📌 السبب: ربط جهاز جديد وهو مو بالقائمة البيضاء ومو مشرف\n\n' + lines.join('\n') + '\n\n(ممكن يكون واتساب ويب عادي - للتسامح: .ابيض +' + phone + ')');
    return;
  }
  const res = await Promise.all(gs.map(async (x) => { let ok = !!isLocked[x.jid]; if (!ok) { try { await sock.groupSettingUpdate(x.jid, 'announcement'); ok = true; isLocked[x.jid] = true; clearTimeout(lockTimer[x.jid]); } catch(e) {} } if (ok) DEV_LOCKED[x.jid] = { user: phone, time: Date.now() }; return { x, ok }; }));
  try { if (!GROUP_LIST.length) await refreshGroupList(); } catch(e) {}
  pendingBotConfirm[phone] = { jid: gs[0].jid, senderJid: gs[0].p.id, score: 90, reasons: 'ربط جهاز جديد', time: Date.now() };
  const lines = res.map((z) => { const i = GROUP_LIST.findIndex((g) => g.jid === z.x.jid) + 1; return (z.ok ? '🔒 ' : '⚠️ (ما قدرت اقفل) ') + (i ? '[' + i + '] ' : '') + z.x.name; });
  notifyOwner('🚨🔗 احد ربط جهاز جديد!\n📱 الرقم: +' + phone + '\n\n' + lines.join('\n') + '\n\nللفتح: رقم القروب ثم .فتح (مثال: 4 .فتح)\nلفتح الكل: .فتح الكل\nللطرد: .تأكيد +' + phone + '\n(ممكن يكون واتساب ويب عادي)');
}
function devCompare(num, linkedSet){
  const cur = new Set([...linkedSet].map(String)); const prev = DEV_SNAP[num]; DEV_SNAP[num] = cur;
  if (!prev) return false; for (const d of cur) if (!prev.has(d)) { onDeviceAdded(num, 'new-device').catch(() => {}); return true; } return false;
}
function devNotifSummary(node){
  const out = { user: getNum((node.attrs && node.attrs.from) || ''), added: [], removed: [], tags: [], hasAdd: false, hasRemove: false };
  const walk = (n, mode) => { if (!n || !Array.isArray(n.content)) return; for (const c of n.content) { if (!c || !c.tag) continue; out.tags.push(c.tag); let md = mode; if (c.tag === 'add') { md = 'add'; out.hasAdd = true; } else if (c.tag === 'remove') { md = 'remove'; out.hasRemove = true; } if (c.tag === 'device' && c.attrs && c.attrs.jid) { const id = String(c.attrs.jid).split('@')[0].split(':')[1] || '0'; if (id === META_DEVICE) { if (md === 'add') out.meta = true; } else if (id !== '0') { if (md === 'add') out.added.push(id); else if (md === 'remove') out.removed.push(id); } } walk(c, md); } };
  walk(node, ''); return out;
}
async function onDevNotif(node){
  try {
    const s = devNotifSummary(node); if (!s.user) return;
    if (process.env.DEV_DEBUG) console.log('[devices-notif]', JSON.stringify({ user: s.user, tags: s.tags, added: s.added, removed: s.removed }));
    if ((s.hasAdd && !s.meta) || s.added.length) { await onDeviceAdded(s.user, 'notification'); return; }
    if (!s.hasRemove) { const mp = await getLinkedCounts([node.attrs.from]); const x = mp[s.user] || (Object.keys(mp).length === 1 ? mp[Object.keys(mp)[0]] : null); if (x) devCompare(s.user, x.linked); }
  } catch(e) {}
}
async function devSweepTick(){
  if (!SWEEP_ON || SWEEP_BUSY || !sock || waState !== 'open') return; SWEEP_BUSY = true;
  try {
    const ids = []; const seen = new Set();
    for (const jid in META_CACHE) { if (jid === CONTROL_GROUP || isExempt(jid)) continue; const g = META_CACHE[jid].m; if (!g || !g.participants) continue; for (const p of g.participants) { const n = getNum(p.id); if (seen.has(n) || !devEligible(n)) continue; seen.add(n); ids.push(p.id); } }
    if (!ids.length) return; if (SWEEP_CUR >= ids.length) SWEEP_CUR = 0;
    const batch = ids.slice(SWEEP_CUR, SWEEP_CUR + SWEEP_BATCH); SWEEP_CUR += SWEEP_BATCH;
    const mp = await getLinkedCounts(batch); for (const k in mp) devCompare(k, mp[k].linked);
  } catch(e) {} finally { SWEEP_BUSY = false; }
}
// ===== v34.5: مؤقت طرد (.5 مينت) - يبدأ من لحظة قراءة الشخص للرسالة =====
const KT = []; const TIMER_MAX = 30; const TIMER_SEEN_WAIT = 60 * 60 * 1000;
const TIMER_RE = /^\.\s*(\d{1,3})?\s*(مينت|مينيت|دقيقه|دقيقة|دقايق|دقائق|min|mins|minute|minutes)$/;
function parseTimerCmd(text){ const t = normCmdText(String(text || '').replace(/@\d+/g, ' ')); const m = t.match(TIMER_RE); if (!m) return null; return m[1] ? parseInt(m[1], 10) : 1; }
function ktRemove(e){ clearTimeout(e.t); clearTimeout(e.expire); const i = KT.indexOf(e); if (i !== -1) KT.splice(i, 1); }
function ktStart(e, why){
  if (e.started) return; e.started = Date.now(); clearTimeout(e.expire);
  e.t = setTimeout(() => { ktFire(e).catch(() => {}); }, e.minutes * 60000);
  notifyOwner('⏳ بدأ المؤقت - +' + e.shown + ' (' + why + ')\n🏷️ القروب: ' + e.gname + '\n⏱️ يتطرد بعد ' + e.minutes + ' دقيقة');
}
async function ktFire(e){
  ktRemove(e);
  try {
    const meta = await sock.groupMetadata(e.jid);
    const p = meta.participants.find((x) => e.nums.has(getNum(x.id)) || (x.phoneNumber && e.nums.has(getNum(x.phoneNumber))) || (x.lid && e.nums.has(getNum(x.lid))));
    if (!p) { notifyOwner('ℹ️ انتهى مؤقت +' + e.shown + ' بس ما لقيته بالقروب (ممكن طلع)\n🏷️ ' + e.gname); return; }
    if (isOwner(getParticipantNum(p)) || isMe(p)) return;
    const ok = await safeKick(e.jid, p.id);
    if (ok) { STATS.kicked++; saveConfig(); }
    notifyOwner((ok ? '🦵 انتهى المؤقت وطردته: +' : '⚠️ انتهى المؤقت وما قدرت اطرده: +') + e.shown + '\n🏷️ القروب: ' + e.gname + (ok ? '' : '\n(غالباً البوت مو أدمن او هو مشرف اعلى)'));
  } catch(err) { notifyOwner('⚠️ خطأ بالمؤقت: ' + err.message); }
}
function timerSeenHook(from, senderNum, senderLid){ for (const e of KT) if (!e.started && e.jid === from && (e.nums.has(senderNum) || e.nums.has(senderLid))) ktStart(e, 'ارسل رسالة بالقروب'); }
// يطابق هوية القارئ مع هدف المؤقت حتى لو وصل الاشعار برقم/LID مختلف عن اللي خزناه (حالة الرقم المخفي)
function ktMatchesUser(e, un){
  if (!un) return false;
  if (e.nums.has(un)) return true;
  if (lidMap[un] && e.nums.has(lidMap[un])) return true;
  try {
    const g = META_CACHE[e.jid] && META_CACHE[e.jid].m;
    if (g && g.participants) {
      const p = g.participants.find((x) => getNum(x.id) === un || (x.lid && getNum(x.lid) === un) || (x.phoneNumber && getNum(x.phoneNumber) === un));
      if (p) {
        const ids = [getNum(p.id), p.lid && getNum(p.lid), p.phoneNumber && getNum(p.phoneNumber)].filter(Boolean);
        if (ids.some((x) => e.nums.has(x))) return true;
      }
    }
  } catch(_) {}
  return false;
}
async function handleKickTimer(from, m, ctx, quotedParticipant, minutes, r){
  let mins = minutes; let note = '';
  if (mins > TIMER_MAX) { mins = TIMER_MAX; note = '\n(الحد الاقصى ' + TIMER_MAX + ' دقيقة)'; }
  if (mins < 1) { await r('❌ اكتب رقم من 1 الى ' + TIMER_MAX); return; }
  let jids = (ctx && ctx.mentionedJid && ctx.mentionedJid.length) ? ctx.mentionedJid.slice() : (quotedParticipant ? [quotedParticipant] : []);
  jids = jids.filter((j) => !isSelfTarget(j) && !isOwner(getNum(j)));
  if (!jids.length) { await r('❌ منشن الشخص او رد على رسالته واكتب مثلا: .5 مينت'); return; }
  const gname = await getGroupName(from); let started = [];
  for (const j of jids) {
    const base = getNum(j); const nums = new Set(await expandTargets([base], from)); nums.add(base);
    if (KT.some((x) => x.jid === from && x.nums.has(base))) continue;
    const e = { jid: from, msgId: m.key.id, nums, minutes: mins, shown: (lidMap[base] || base), gname, started: 0, t: null, expire: null };
    e.expire = setTimeout(() => { ktRemove(e); notifyOwner('⌛ الغيت مؤقت +' + e.shown + ' - ما تأكدت انه شاف الرسالة خلال ساعة (يمكن مطفي علامة القراءة)\n🏷️ ' + e.gname); }, TIMER_SEEN_WAIT);
    KT.push(e); started.push(e.shown);
  }
  if (!started.length) { await r('ℹ️ فيه مؤقت شغال عليه بالفعل'); return; }
  await r('⏳ تم - ' + started.map((x) => '+' + x).join(' , ') + '\n🏷️ ' + gname + '\n⏱️ ' + mins + ' دقيقة تبدأ لما يقرأ رسالتك ثم ينطرد' + note);
}
// ===== v34.4: قبول كل طلبات الانضمام =====
async function acceptJoinRequests(jid){
  let list = []; try { list = await sock.groupRequestParticipantsList(jid); } catch(e) { return { err: e.message, ok: 0, rejected: 0, total: 0 }; }
  if (!list || !list.length) return { ok: 0, rejected: 0, total: 0 };
  const good = [], bad = [];
  for (const x of list) { const j = x.jid || x.phone_number; if (!j) continue; const pn = x.phone_number || ''; if (isBlackParticipant({ id: j, phoneNumber: pn }) && !isWhiteParticipant({ id: j, phoneNumber: pn })) bad.push(j); else good.push(j); }
  let ok = 0, rejected = 0;
  for (let i = 0; i < good.length; i += 30) { try { const r = await sock.groupRequestParticipantsUpdate(jid, good.slice(i, i + 30), 'approve'); ok += (r || []).filter((z) => !z.status || String(z.status) === '200').length || 0; } catch(e) {} await new Promise((res) => setTimeout(res, 300)); }
  for (let i = 0; i < bad.length; i += 30) { try { await sock.groupRequestParticipantsUpdate(jid, bad.slice(i, i + 30), 'reject'); rejected += Math.min(30, bad.length - i); } catch(e) {} }
  return { ok, rejected, total: list.length };
}
async function acceptAllGroups(r){
  const arr = await refreshGroupList(); let tot = 0, rej = 0, lines = [];
  for (let i = 0; i < arr.length; i++) { if (!arr[i].botAdmin || isExempt(arr[i].jid)) continue; const x = await acceptJoinRequests(arr[i].jid); if (x.total) { tot += x.ok; rej += x.rejected; lines.push('[' + (i + 1) + '] ' + arr[i].name + ': قبلت ' + x.ok + (x.rejected ? ' | رفضت (بلاك) ' + x.rejected : '')); } }
  await r('✅ قبول الطلبات في كل القروبات\nقبلت: ' + tot + ' | رفضت (بلاك): ' + rej + (lines.length ? '\n\n' + lines.join('\n') : '\nما فيه طلبات معلقة'));
}
// ===== v34.4: قراءة الاوامر بالارقام بشكل مرن (18 فحص | 18 .فحص | .18 فحص | 18 فحص. | فحص 18) =====

function withTimeout(p, ms, msg){ let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg || 'انتهت المهلة')), ms); })]).finally(() => clearTimeout(t)); }
function normCmdText(t){ let x = String(t || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\u061c\u00a0\u200b]/g, ' ').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[أإآ]/g, 'ا').replace(/[\u064b-\u0652\u0640]/g, '').replace(/[_]/g, ' ').replace(/[。．]/g, '.').toLowerCase(); return x.replace(/\s+/g, ' ').trim(); }
const NUM_CMDS = { 'فحص': '.فحص', 'فحص عميق': '.فحص عميق', 'فحص الكل': '.فحص عميق', 'استثناء': '.استثناء', 'الغاء استثناء': '.الغاء استثناء', 'امان': '.امان', 'الغاء امان': '.الغاء امان', 'حماية ادمن': '.حماية ادمن', 'حماية المشرفين': '.حماية ادمن', 'الغاء حماية ادمن': '.الغاء حماية ادمن', 'الغاء حماية المشرفين': '.الغاء حماية ادمن', 'معلومات': '.معلومات', 'قبول': '.قبول', 'قبول الكل': '.قبول', 'فتح': '.فتح', 'قفل': '.قفل', 'منشن': '.منشن', 'منشن الكل': '.منشن', 'تاج': '.منشن' };
function parseNumbered(text){
  let t = normCmdText(text); if (!t) return null;
  let m = t.match(/^(?:قروب\s*(?:رقم)?\s*[:：]?\s*)?[.\s]*(\d{1,3})(?!\d)[\s:：\-.]*(.*?)[\s.]*$/);
  let idx, rest;
  if (m) { idx = parseInt(m[1], 10); rest = (m[2] || '').replace(/^[.\s]+/, '').replace(/[.\s]+$/, ''); }
  else { let m2 = t.match(/^[.\s]*([^\d]+?)[\s:：\-.]*(\d{1,3})(?!\d)[\s.]*$/); if (!m2) return null; idx = parseInt(m2[2], 10); rest = m2[1].replace(/^[.\s]+/, '').replace(/[.\s]+$/, ''); }
  if (!rest) rest = 'فحص';
  const cmd = NUM_CMDS[rest]; if (!cmd) return null;
  return { idx, cmd };
}
let lastKickNotify = {}; let lastActionPerUser = {}; let adminCache = {}; let joinTimeMap = {}; let oldMembersCache = new Set(); let isLocked = {}; let lockTimer = {};
let lastMsgMap = {}; let trapActive = {}; let trapResponses = {}; let pendingBotConfirm = {};
const SPAM_LIMIT = 8; const REPEAT_LIMIT = 3;
let hunterHistory = {}; let hunterPending = new Set();
function hunterIsAdminFast(jid, senderLid){ let key = jid + '-' + senderLid; if (adminCache[key] && Date.now() - adminCache[key].time < 600000) return adminCache[key].isAdmin; return false; }
async function hunterReport(jid, senderJid, senderNum, reason){ let key = jid + '|' + senderNum; if (hunterPending.has(key)) return; hunterPending.add(key); let gname = groupNameCache[jid] || jid; await sock.sendMessage(CONTROL_GROUP, { text: '🕵️ Hunter - سبام محتمل\n📱 +'+senderNum+'\n📌 السبب: '+reason+'\n🏷️ القروب: '+gname+'\n\nلطرد: .تأكيد +'+senderNum }); pendingBotConfirm[senderNum] = { jid, senderJid, score: 85, reasons: reason, time: Date.now() }; setTimeout(()=>{ hunterPending.delete(key); }, 15000); }
function hunterCheckFast(jid, senderJid, senderNum, senderLid, text){ if (!text || isOwner(senderNum) || isWhite(senderNum)) return; if (hunterIsAdminFast(jid, senderLid)) return; let key = jid + '|' + senderNum; if (hunterPending.has(key)) return; if (!hunterHistory[key]) hunterHistory[key] = { messages:[], texts:[] }; let data = hunterHistory[key]; let now = Date.now()/1000; let low = text.trim().toLowerCase(); data.messages.push(now); data.texts.push([now, low]); data.messages = data.messages.filter(t=>now - t <= 10); data.texts = data.texts.filter(([t])=>now - t <= 30); if (data.messages.length >= SPAM_LIMIT){ hunterReport(jid, senderJid, senderNum, 'إرسال عدد كبير من الرسائل خلال وقت قصير'); return; } let repeated = data.texts.filter(([t,txt])=>txt===low).length; if (repeated >= REPEAT_LIMIT){ hunterReport(jid, senderJid, senderNum, 'تكرار الرسائل بشكل غير طبيعي'); return; } }
async function lockGroup5Min(jid) { if (isLocked[jid]) return; isLocked[jid] = true; try { await sock.groupSettingUpdate(jid, 'announcement'); } catch(e) {} clearTimeout(lockTimer[jid]); lockTimer[jid] = setTimeout(async () => { try { await sock.groupSettingUpdate(jid, 'not_announcement'); } catch(e) {} isLocked[jid] = false; }, 5*60*1000); }
function canActOnUser(key) { let now = Date.now(); if (lastActionPerUser[key] && now - lastActionPerUser[key] < 200) return false; lastActionPerUser[key] = now; return true; }
// الحذف يعيد المحاولة اذا فشل، ويبلّغ المالك بالسبب بدل ما يسكت
// ===== الرد الفوري: طرد + قفل + حذف بنفس اللحظة =====
const BURST_LOCK = {};
async function deleteNow(jid, key) {
  for (const wait of [0, 200, 600, 1200]) {
    if (wait) await new Promise((res) => setTimeout(res, wait));
    try { await sock.sendMessage(jid, { delete: key }); return true; } catch (e) {}
  }
  return false;
}
function strikeNow(jid, key, user, kick) {
  if (kick) fastKick(jid, user); // الطرد أول لأنه الأهم
  const g = META_CACHE[jid] && META_CACHE[jid].m;
  if (BURST_LOCK[jid] || (!isLocked[jid] && !(g && g.announce))) {
    clearTimeout(BURST_LOCK[jid]); BURST_LOCK[jid] = setTimeout(() => {}, 0);
    sock.groupSettingUpdate(jid, 'announcement').catch(() => {});
  }
  deleteNow(jid, key).then((ok) => {
    if (!ok) { notifyOnce('delfail-' + jid, '⚠️ ما قدرت احذف الرسالة، خليت القروب مقفل', 60000); clearTimeout(BURST_LOCK[jid]); delete BURST_LOCK[jid]; return; }
    if (!BURST_LOCK[jid]) return;
    clearTimeout(BURST_LOCK[jid]);
    BURST_LOCK[jid] = setTimeout(() => { delete BURST_LOCK[jid]; if (!isLocked[jid]) fastUnlock(jid); }, 3000);
  });
}
function fastDelete(jid, key, attempt) {
  const n = attempt || 1;
  Promise.resolve().then(() => sock.sendMessage(jid, { delete: key })).catch((e) => {
    if (n < 4) { setTimeout(() => fastDelete(jid, key, n + 1), n * 2000); return; }
    try { notifyOnce('delfail-' + jid, '⚠️ ما قدرت احذف رسالة بعد 4 محاولات\n📌 السبب: ' + String((e && e.message) || e).slice(0, 120), 600000); } catch (_) {}
  });
}
// ===== سجل رسائل الاعضاء (في الذاكرة) + حذف آخر N رسالة لشخص =====
const MSG_LOG = {}; let MSG_SEQ = 0; const DEL_CURSOR = {};
function logGroupMsg(m) {
  const k = m && m.key; if (!k || !k.id || !k.remoteJid || !k.remoteJid.endsWith('@g.us')) return;
  const mm = m.message; if (mm && (mm.protocolMessage || mm.reactionMessage || mm.senderKeyDistributionMessage)) return;
  const _tx = mm ? (mm.conversation || (mm.extendedTextMessage && mm.extendedTextMessage.text) || '') : ''; if (/^\s*\.?\s*حذف\s*[0-9٠-٩]{1,3}\s*$/.test(_tx)) return; // رسالة الامر نفسها ما تنحسب
  if (k.fromMe) { (MSG_LOG[k.remoteJid] || (MSG_LOG[k.remoteJid] = [])).push({ seq: ++MSG_SEQ, key: { remoteJid: k.remoteJid, id: k.id, fromMe: true }, ids: new Set(['__me__']) }); return; }
  if (!k.participant) return;
  const arr = MSG_LOG[k.remoteJid] || (MSG_LOG[k.remoteJid] = []);
  arr.push({ seq: ++MSG_SEQ, key: { remoteJid: k.remoteJid, id: k.id, fromMe: false, participant: k.participant }, ids: userIds(k.participant, k.participantPn || k.participantAlt) });
  if (arr.length > 6000) arr.splice(0, 1500);
}
function userIds(jid, pn) {
  const set = new Set(); for (const j of [jid, pn]) { if (!j) continue; const n = getNum(j); if (n) { set.add(n); if (lidMap[n]) set.add(lidMap[n]); } }
  try { const c = resolvePhone(jid || pn, pn); if (c) set.add(c); } catch (e) {}
  return set;
}
// يحذف اخر n رسالة للشخص، واذا نفس الشخص انحذف له قبل كذا يكمل من قبل آخر رسالة انحذفت
function purgeUserMessages(group, jids, n, anchorSeq) {
  const T = new Set(); for (const j of jids) { if (!j) continue; for (const x of userIds(j, null)) T.add(x); }
  try { const me = [getNum(sock.user && sock.user.id), getNum(sock.user && sock.user.lid)].filter(Boolean); for (const x of T) if (me.indexOf(x) !== -1) { T.add('__me__'); break; } } catch (e) {}
  if (!T.size) return { deleted: 0, left: 0, who: '' };
  const who = resolvePhone(jids[0], jids[1] || null); const ck = group + '|' + who;
  const cursor = anchorSeq !== undefined ? anchorSeq + 1 : (DEL_CURSOR[ck] === undefined ? Infinity : DEL_CURSOR[ck]); // مع رسالة مردود عليها: نبدأ منها ونرجع لورا
  const arr = MSG_LOG[group] || []; const picked = []; let left = 0;
  for (let i = arr.length - 1; i >= 0; i--) {
    const e = arr[i]; if (e.seq >= cursor) continue;
    let hit = false; for (const x of e.ids) if (T.has(x)) { hit = true; break; }
    if (!hit) continue;
    if (picked.length < n) picked.push(e); else left++;
  }
  for (const e of picked) fastDelete(group, e.key);
  if (picked.length) DEL_CURSOR[ck] = Math.min.apply(null, picked.map((e) => e.seq));
  return { deleted: picked.length, left, who };
}
function fastKick(jid, user) { if (isSelfTarget(user)) return; sock.groupParticipantsUpdate(jid, [user], 'remove').catch(async (e) => { try { const gn = await getGroupName(jid); notifyOnce('kickfail-' + jid + '-' + getNum(user), '⚠️ ما قدرت اطرد +' + getNum(user) + '\n🏷️ القروب: ' + gn + '\n📌 السبب: ' + String((e && e.message) || e).slice(0, 80) + '\n(غالباً البوت مو أدمن، او المستهدف مشرف اعلى/منشئ القروب)', 600000); } catch(_) {} }); }
async function safeKick(jid, user) { if (isSelfTarget(user)) return false; try { await sock.groupParticipantsUpdate(jid, [user], 'remove'); return true; } catch(e) { return false; } }
async function safeDemote(jid, user) { if (isSelfTarget(user)) return false; try { await sock.groupParticipantsUpdate(jid, [user], 'demote'); return true; } catch(e) { return false; } }
async function safeLock(jid, minutes) { try { await sock.groupSettingUpdate(jid, 'announcement'); } catch(e) {} if (minutes) setTimeout(() => { fastUnlock(jid); }, minutes*60*1000); }
function fastUnlock(jid) { sock.groupSettingUpdate(jid, 'not_announcement').catch(()=>{}); }
function tripleStrikeSilent(jid, m, sender){ fastDelete(jid, m.key); setTimeout(()=>{ fastKick(jid, sender); }, KICK_DELAY_MS); }
function tripleStrike(jid, m, sender) { tripleStrikeSilent(jid, m, sender); }
async function punishAdminStrict(jid, senderJid, senderNum, reason, m) { try { await sock.sendMessage(jid, { delete: m.key }).catch(()=>{}); } catch(e) {} try { await sock.groupParticipantsUpdate(jid, [senderJid], 'demote').catch(()=>{}); } catch(e) {} await new Promise(r => setTimeout(r, 400)); let ok = await safeKick(jid, senderJid); if (blackList.indexOf(senderNum) === -1) { blackList.push(senderNum); saveLists(); } recordBan(senderNum, jid, reason); STATS.kicked++; STATS.banned++; saveConfig(); let gname = groupNameCache[jid] || jid; notifyOwner('🚨 طردت ادمن - وضع صارم\n📱 الرقم: +'+senderNum+'\n🏷️ القروب: '+gname+'\n📌 السبب: '+reason); return ok; }
function isMaliciousLink(t, m) { if (!t && !m) return false; if (m && m.message && m.message.reactionMessage) return false; if (m && m.message && m.message.protocolMessage) return false; if (m && m.message && m.message.pollUpdateMessage) return false; if (isMediaMsg(m)) return false; let full = (t || ''); if (!full) return false; if (full.length > 700) return true; let enc = full.match(/%[0-9A-Fa-f]{2}/g); if (enc && enc.length > 25) return true; if (full.includes('wa.me') && full.length > 150) return true; if (full.includes('chat.whatsapp.com') && full.length > 150) return true; if (/(.)\1{150,}/.test(full)) return true; return false; }
async function handleMalicious(jid, m, sender, senderNum) { fastDelete(jid, m.key); setTimeout(()=>{ fastKick(jid, sender); }, KICK_DELAY_MS); if (blackList.indexOf(senderNum) === -1) { blackList.push(senderNum); saveLists(); } recordBan(senderNum, jid, 'رابط ملغم'); STATS.kicked++; saveConfig(); let gname = groupNameCache[jid] || jid; notifyOwner('🚨 رابط ملغم من +'+senderNum+'\n🏷️ القروب: '+gname+'\n📌 السبب: رابط ملغم'); }
// ===== v36.1: قفل تلقائي عند تكرار المخالفات (3 خلال 5 دقائق = قفل 10 دقائق) =====
const shieldHits = {};
async function shieldStrike(jid) {
  const now = Date.now();
  shieldHits[jid] = (shieldHits[jid] || []).filter((t) => now - t < 5 * 60 * 1000);
  shieldHits[jid].push(now);
  if (shieldHits[jid].length < 3) return;
  shieldHits[jid] = [];
  await safeLock(jid, 10);
  notifyOwner('🔒 قفل تلقائي 10 دقائق - تكرار مخالفات\n🏷️ القروب: ' + (await getGroupName(jid)));
}
let groupNameCache = {}; let forwardedLocked = {}; let joinTimes = {};
async function getGroupName(jid) { if (!jid) return jid; if (groupNameCache[jid] && groupNameCache[jid] !== jid) return groupNameCache[jid]; if (sock) { try { let meta = await sock.groupMetadata(jid); groupNameCache[jid] = meta.subject || jid; return groupNameCache[jid]; } catch(e){} } return jid; }
async function notifyOwner(text) { if (!sock) return; try { let key = text.split('\n')[0].substring(0,30); let now = Date.now(); if (lastKickNotify[key] && now - lastKickNotify[key] < 3000) return; lastKickNotify[key] = now; let payload = { text }; try { const e2 = await enrichHidden(text); payload = { text: e2.text }; if (e2.mentions.length) payload.mentions = e2.mentions; } catch(_) {} sock.sendMessage(CONTROL_GROUP, payload).catch(()=>{}); } catch(e) {} }
async function reply(jid, text) { text = String(text); for (let i = 0; i < text.length || i === 0; i += 3500) { await sendRetry(jid, { text: text.slice(i, i + 3500) }); } }
async function replyControl(text) { await reply(CONTROL_GROUP, text); }
function hideOwnerCommand(from, m) { if (from && from !== CONTROL_GROUP) fastDelete(from, m.key); }
async function kickAndRename(jid, user) { let ok = await safeKick(jid, user); if(ok){ STATS.kicked++; saveConfig(); } return ok; }
async function sendSessionReport(jid, participant, isClean) { try { let d = new Date(); let time = d.toLocaleTimeString('en-GB') + ',' + d.toLocaleDateString('en-GB'); let groupName = await getGroupName(jid); let num = getNum(typeof participant === 'string' ? participant : (participant.id || participant)); let phone = ''; if (typeof participant === 'object' && participant.phoneNumber) phone = getNum(participant.phoneNumber); if (phone && phone !== num) num = phone + ' / LID:' + num; let report = '🪶 اسم الجروب: ' + groupName + '\n📌 الحالة: رصد طلب انضمام جديد\n📱 الرقم: ' + num + '\n' + (isClean ? '✅ حساب نظيف' : '⚠️ حساب مشبوه') + '\n🕐 ' + time; await sock.sendMessage(CONTROL_GROUP, { text: report }); } catch(e) {} }
async function enableAman(jid) { try { let meta = await sock.groupMetadata(jid); groupNameCache[jid] = meta.subject; let snap = new Set(); for (let p of meta.participants) { snap.add(getNum(p.id)); if (p.phoneNumber) snap.add(getNum(p.phoneNumber)); if (p.lid) snap.add(getNum(p.lid)); } AMAN_SNAPSHOT[jid] = snap; AMAN_MODE[jid] = true; AMAN_START[jid] = Date.now(); contactTimes = []; await sock.sendMessage(CONTROL_GROUP, { text: '🛡️ تم تفعيل الامان في ' + meta.subject }); } catch(e) {} }
async function disableAman(jid) { delete AMAN_MODE[jid]; delete AMAN_SNAPSHOT[jid]; delete AMAN_START[jid]; await replyControl('🛡️ تم الغاء الامان'); }
async function kickBlacklistedFromAllGroups() { if (!sock) return 0; let kicked = 0; try { const groups = await sock.groupFetchAllParticipating(); for (let jid in groups) { if (jid === CONTROL_GROUP) continue; if (isExempt(jid)) continue; try { const meta = groups[jid]; groupNameCache[jid] = meta.subject || jid; let me = null; for (let p of meta.participants) { if (isMe(p)) me = p; } if (!me || !me.admin) continue; for (let p of meta.participants) { let n = getParticipantNum(p); if (p.phoneNumber) linkLidToPhone(p.id, p.phoneNumber); if (isWhiteParticipant(p)) continue; if (isSuperAdmin(p)) continue; if (STRICT_ADMIN && p.admin) { if (isGlobalBlack(p) && !isOwner(n)) { await safeDemote(jid, p.id); await new Promise(r => setTimeout(r, 300)); let ok = await kickAndRename(jid, p.id); if (ok) kicked++; continue; } if (isBotAccount(p) && !isOwner(n)) { await safeDemote(jid, p.id); await new Promise(r => setTimeout(r, 300)); let ok = await kickAndRename(jid, p.id); if (ok) kicked++; continue; } continue; } if (p.admin) continue; if (isGlobalBlack(p) && !isOwner(n)) { let ok = await kickAndRename(jid, p.id); if (ok) kicked++; } } } catch(e) {} } } catch(e) {} if (kicked > 0) saveLists(); return kicked; }
const hasLink = (t) => { if (!t) return false; let clean = t.toLowerCase().replace(/\s+/g,'').replace(/[:;]/g,':'); return /(https?:\/\/|www\.|t\.me\/|wa\.me\/|chat\.whatsapp\.com|discord\.gg\/|instagram\.com\/|facebook\.com\/|youtube\.com\/|tiktok\.com\/|\.com|\.net|\.org|\.ly|\.io)/.test(clean); };
function isBotAccount(p) { if (!p) return false; let idStr = typeof p === 'string' ? p : (p.id || ''); let n = getNum(idStr); if (isOwner(n) || isMetaAI(idStr)) return false; if (n && knownBots.indexOf(n) !== -1) return true; if (typeof p === 'object' && p.isBot) return true; if (idStr.includes('@bot')) return true; return false; }
async function calcBotPercentNew(p, qText, qId, metaParticipant, meta){ let score = 0; let reasons = []; let linked = false; let linkedCertain = false; let isBotNum = false; let n = ''; if (typeof p === 'string') n = getNum(p); else if (p.phoneNumber) n = getNum(p.phoneNumber); else if (p.lid) n = getNum(p.lid); else if (p.id) n = getNum(p.id); if (isMetaAI(n) || isMetaAI(p) || (metaParticipant && (isMetaAI(metaParticipant.id) || isMetaHosted(metaParticipant)))) { return { percent: 0, reasons: ['Meta AI رسمي - مو بوت'], linked: false, linkedCertain: false, isBotNum: false, strong: false }; } if (meta && n) { let devCount = countDevicesForPhone(meta, n); if (devCount > 1) { linked = true; linkedCertain = true; score += 50; reasons.push('نفس الرقم عنده '+devCount+' اجهزة في القروب - مؤكد'); } } if (metaParticipant && isLinkedDevice(metaParticipant)) { linked = true; linkedCertain = true; score += 45; reasons.push('ID فيه جهاز مرتبط :'); } if (isKnownBotNum(n)) { isBotNum = true; score += 50; reasons.push('في قايمة البوتات'); } let ql = (qText || '').toLowerCase(); if (qId && qId.startsWith('3EB0') && (!ql || ql.length < 10)) { score += 20; reasons.push('ID 3EB0 - رسالة بوت'); } if (ql.includes('william') || ql.includes('bot studio') || ql.includes('baileys')) { score += 40; reasons.push('بصمة بوت في الرسالة'); } if (ql.includes('by |') || ql.includes('makima') || ql.includes('امر غير معروف') || ql.includes('unknown command')) { score += 30; reasons.push('رسالة بوت جاهزة'); } if (score > 100) score = 100; return { percent: score, reasons, linked, linkedCertain, isBotNum, strong: score >= 80 }; }
async function deepCheckUser(p, jid) { if (isMetaAI(p) || isMetaAI(typeof p === 'string' ? p : p.id)) { return { isBot: false, score: 0, reason: 'Meta AI رسمي' }; } let r = await calcBotPercentNew(p, '', '', p, null); if (r.strong) return { isBot: true, score: r.percent, reason: r.reasons.join(' + ') }; if (r.percent >= 40) return { isBot: false, score: r.percent, reason: r.reasons.join(' + '), needsConfirm: true }; return { isBot: false, score: r.percent, reason: r.reasons.join(' + ') }; }
function isSuperAdmin(p) { return p && p.admin === 'superadmin'; }
function cleanCmd(s) { let x = (s || '').toLowerCase().trim().split('_').join(' '); x = x.split('.أ').join('.ا'); x = x.split('.إ').join('.ا'); return x; }
async function checkBotLikeTelegram(jid, participant){ let pObj = typeof participant === 'string' ? { id: participant } : participant; let phone = getParticipantNum(pObj); if (isOwner(phone) || isWhite(phone)) return false; let r = await calcBotPercentNew(pObj, lastMsgMap[phone]||'', '', pObj, null); if (!r.strong && r.percent < 60) return false; await reportBotSilent(jid, phone, r.reasons.join(' + '), r.percent); return true; }
function isBotReplyText(t){ let l = (t||'').toLowerCase(); return l.includes('امر غير معروف') || l.includes('unknown command') || l.includes('by |') || l.includes('makima') || l.includes('aura') || l.includes('قائمة الاوامر') || l.includes('command list') || (l.includes('.فحص') && l.includes('.طرد') && l.includes('.حظر')); }
async function runAutoTrapCheck(from){ let probe = '.فحص_وهمي_' + Math.floor(Math.random()*99999); trapActive[from] = { time: Date.now(), probe, msgId: '' }; trapResponses[from] = []; let sent = await sock.sendMessage(from, { text: probe }); trapActive[from].msgId = sent.key.id; await replyControl('🪤 بعت فخ: '+probe+' في '+from+'، نستنى 10 ثواني...'); setTimeout(async ()=>{ try{ let meta = await sock.groupMetadata(from); let bots = detectMultiDeviceBots(meta); let responders = trapResponses[from] || []; for(let rn of responders){ if (isMetaAI(rn)) continue; let p = meta.participants.find(x=>getParticipantNum(x)===rn || getNum(x.id)===rn); if(p && !bots.some(b=>b.phone===rn) && !isOwner(rn) && !isWhite(rn)){ bots.push({ phone: rn, parts:[p], reason:'رد على الفخ ببصمة بوت', isOwner:false }); } } trapActive[from] = null; trapResponses[from] = []; if(!bots.length){ await sock.sendMessage(CONTROL_GROUP, { text: '🔍 فحص حقيقي v33.2 🔍\n🤖 بوتات في القروب: 0\nنظيف 🤍' }); } else { for(let b of bots) await reportBotSilent(from, b.phone, b.reason, 85); } }catch(e){ await replyControl('خطأ في الفحص: '+e.message); } }, 10000); }

// ===== v33.3: مراقبة الاجهزة المرتبطة برقم البوت =====
let MY_DEVICES = null; let myDevPoll = null; let myDevBusy = false;
function myUserNum(){ try { return getNum(sock.user.id); } catch(e){ return ''; } }
async function fetchMyDevices(){
  let me = sock && sock.user && sock.user.id ? sock.user.id : '';
  if (!me) return null;
  let jid = me.split(':')[0].split('@')[0] + '@s.whatsapp.net';
  let list = await sock.getUSyncDevices([jid], false, false);
  return (list || []).map(d => String(d.device || 0)).sort();
}
async function checkMyDevices(reason){
  if (myDevBusy) return; myDevBusy = true;
  try {
    let now = await fetchMyDevices();
    if (!now) return;
    if (MY_DEVICES === null) { MY_DEVICES = now; return; }
    let added = now.filter(x => MY_DEVICES.indexOf(x) === -1);
    let removed = MY_DEVICES.filter(x => now.indexOf(x) === -1);
    if (added.length || removed.length) {
      let txt = '🚨 تغيير في الاجهزة المرتبطة برقم البوت\n';
      if (added.length) txt += '➕ جهاز جديد انربط: ' + added.join(', ') + '\n';
      if (removed.length) txt += '➖ جهاز انفصل: ' + removed.join(', ') + '\n';
      txt += '📱 اجمالي الاجهزة الحين: ' + now.length + '\n⚠️ لو مو انت اللي ربطته: افتح واتساب الرقم > الاجهزة المرتبطة > سجّل خروج منه فوراً';
      await sock.sendMessage(CONTROL_GROUP, { text: txt }).catch(()=>{});
      MY_DEVICES = now;
    }
  } catch(e) { console.log('checkMyDevices:', e.message); }
  finally { myDevBusy = false; }
}
function startMyDeviceWatch(){
  MY_DEVICES = null; clearInterval(myDevPoll);
  setTimeout(() => checkMyDevices('init'), 5000);
  myDevPoll = setInterval(() => checkMyDevices('poll'), 3*60*1000);
  try { sock.ws.on('CB:notification,type:devices', () => { setTimeout(() => checkMyDevices('notif'), 1500); }); } catch(e){}
}

// ===== v33.4: اتصال وردود اسرع واضمن =====
let _kickIv = null; let _reconnecting = false; let waState = 'close'; let waStateAt = Date.now(); let failedPings = 0;
function scheduleReconnect(delayMs){
  if (_reconnecting) return; _reconnecting = true;
  setTimeout(() => { _reconnecting = false; startBot().catch(e => { lastStartError = e.message; console.log('reconnect failed:', e.message); scheduleReconnect(); }); }, delayMs || 1000);
}
function forceReconnect(why){
  console.log('forceReconnect:', why); failedPings = 0; waState = 'close'; waStateAt = Date.now();
  try { sock.end(new Error('health check')); } catch(e){}
  setTimeout(() => { if (waState === 'close' && !_reconnecting) scheduleReconnect(); }, 5000);
}
async function waHealth(){
  if (!sock) return 'no-socket';
  if (waState !== 'open') { if (Date.now() - waStateAt > 90000) forceReconnect('stuck in ' + waState); return waState; }
  try {
    await sock.query({ tag: 'iq', attrs: { to: 's.whatsapp.net', type: 'get', xmlns: 'w:p' }, content: [{ tag: 'ping', attrs: {} }] }, 8000);
    failedPings = 0; return 'alive';
  } catch(e) {
    failedPings++;
    if (failedPings >= 2) forceReconnect('ping failed x' + failedPings + ': ' + e.message);
    return 'wa-not-responding';
  }
}
async function sendRetry(jid, content){
  for (let i = 0; i < 3; i++) { try { return await sock.sendMessage(jid, content); } catch(e) { await new Promise(r => setTimeout(r, 300 * (i + 1))); } }
  return null;
}
process.on('unhandledRejection', (e) => { console.log('unhandledRejection:', e && e.message ? e.message : e); });
process.on('uncaughtException', (e) => { console.log('uncaughtException:', e && e.message ? e.message : e); });

// ===== v34.1: ستيكر صوت (رد على ستيكر ثم رد على صوت) =====
const SS_PENDING = {};
function ssClear(key){ let p = SS_PENDING[key]; if (p) { clearTimeout(p.timer); try { fs.unlinkSync(p.path); } catch(e){} delete SS_PENDING[key]; } }
function ssParseMeta(text){
  let rest = String(text || '').replace(/^\.(ستيكر[_ ]صوت|st)\s*/i, '').trim();
  let parts = rest.split('|'); let name = (parts[0] || '').trim(); let pub = (parts[1] || '').trim();
  return { name: name || STICKER_CREDIT.name, publisher: pub || STICKER_CREDIT.publisher };
}
const SS_MAX_AUDIO = 600; // اقصى طول للصوت بالثواني (10 دقايق) - لو واتساب رفض الطويل نزّله
async function ssExtractAudio(srcPath, outPath, maxSec){
  await runFfmpeg(`"${ffmpegPath}" -nostats -v error -y -i "${srcPath}" -t ${maxSec || 30} -vn -map 0:a:0 -c:a libopus -b:a 48k -compression_level 5 -ar 48000 -ac 1 "${outPath}"`, 150000);
}
async function handleSoundStickerCmd(from, senderNum, text, ctx, quotedParticipant, r){
  let q = ctx && ctx.quotedMessage ? ctx.quotedMessage : null;
  if (!q) { await r('🔊 الطريقة:\n1) رد على ستيكر أو صورة واكتب .ستيكر_صوت\n2) خلال 90 ثانية رد على صوت / فويس / فيديو واكتب نفس الأمر\nلتغيير الاسم: .st اسم | ناشر'); return; }
  let mk = () => ({ key: { remoteJid: from, id: ctx.stanzaId, participant: quotedParticipant }, message: q });
  let key = from + '|' + senderNum; let meta = ssParseMeta(text);
  let id = Date.now() + '_' + Math.floor(Math.random() * 9999);
  let isStk = !!q.stickerMessage, isImg = !!q.imageMessage, isAud = !!q.audioMessage, isVidQ = !!q.videoMessage;
  let pend = SS_PENDING[key];
  if (pend && Date.now() - pend.time > 90000) { ssClear(key); pend = null; }

  // الخطوة 1: حفظ الستيكر / الصورة
  if ((isStk || isImg) && !isAud) {
    ssClear(key);
    let buf = await downloadMediaMessage(mk(), 'buffer', {});
    let ext = isStk ? 'webp' : ((q.imageMessage.mimetype || '').indexOf('png') !== -1 ? 'png' : 'jpg');
    let p = '/tmp/ssv_' + id + '.' + ext; fs.writeFileSync(p, buf);
    SS_PENDING[key] = { path: p, kind: isStk ? 'sticker' : 'image', time: Date.now(), timer: setTimeout(() => ssClear(key), 90000) };
    await r('✅ تم حفظ الستيكر\n🎧 دلوقتي رد على صوت أو فويس أو فيديو بنفس الأمر\n⏳ عندك 90 ثانية');
    return;
  }
  // فيديو بدون ستيكر محفوظ = ستيكر بصوت الفيديو نفسه
  if (isVidQ && !pend) {
    let buf = await downloadMediaMessage(mk(), 'buffer', {});
    let vp = '/tmp/ssvid_' + id + '.mp4'; fs.writeFileSync(vp, buf);
    try {
      let okSound = false;
      if (SOUND_LIB && SOUND_LIB.sendSoundSticker) {
        try { await SOUND_LIB.sendSoundSticker(sock, from, { filePath: vp, useVideoAudio: true, onInfo: (t) => { r(t).catch(() => {}); }, fit: 'cover', packName: meta.name, publisher: meta.publisher }); okSound = true; }
        catch(e) { console.log('sound sticker failed:', e.message); await r('⚠️ الملصق الصوتي فشل: ' + e.message); }
      }
      if (!okSound) {
        let webp = await makeNormalSticker(buf, true); await sendRetry(from, { sticker: webp });
        let ogg = '/tmp/ssf_' + id + '.ogg';
        try { await ssExtractAudio(vp, ogg); await sendRetry(from, { audio: fs.readFileSync(ogg), mimetype: 'audio/ogg; codecs=opus', ptt: true }); } catch(e) {} finally { try { fs.unlinkSync(ogg); } catch(e){} }
      }
    } finally { try { fs.unlinkSync(vp); } catch(e){} }
    return;
  }
  // الخطوة 2: صوت / فويس / فيديو (مع ستيكر محفوظ)
  if (isAud || isVidQ) {
    if (!pend) { await r('رد أول على ستيكر أو صورة واكتب .ستيكر_صوت'); return; }
    let buf = await downloadMediaMessage(mk(), 'buffer', {});
    let src = '/tmp/ssa_' + id + '.media'; let ogg = '/tmp/ssa_' + id + '.ogg'; fs.writeFileSync(src, buf);
    try {
      let okSound = false;
      if (SOUND_LIB && SOUND_LIB.sendSoundSticker) {
        try { await SOUND_LIB.sendSoundSticker(sock, from, { filePath: pend.path, audioPath: src, onInfo: (t) => { r(t).catch(() => {}); }, maxSeconds: SS_MAX_AUDIO, packName: meta.name, publisher: meta.publisher }); okSound = true; }
        catch(e) { console.log('sound sticker failed:', e.message); await r('⚠️ الملصق الصوتي فشل: ' + e.message); }
      }
      if (!okSound) {
        try { await ssExtractAudio(src, ogg, SS_MAX_AUDIO); }
        catch (e) { const info = await new Promise((res) => require('child_process').execFile(ffmpegPath, ['-hide_banner', '-i', src], { timeout: 30000 }, (er, so, se) => res(String(se || (er && er.message) || '').split('\n').filter((l) => /Stream|Duration|rror|Invalid|moov/.test(l)).join('\n').slice(0, 900)))); await r('❌ ما قدرت أطلع الصوت\nالحجم: ' + buf.length + ' بايت\n\n🔎 محتوى الملف:\n' + info + '\n\n⚠️ الخطأ: ' + String(e.message).slice(0, 300)); return; }
        let vis = fs.readFileSync(pend.path); let webp = pend.kind === 'sticker' ? vis : await makeNormalSticker(vis, false);
        await sendRetry(from, { sticker: webp }); await sendRetry(from, { audio: fs.readFileSync(ogg), mimetype: 'audio/ogg; codecs=opus', ptt: true });
      }
      ssClear(key);
    } finally { try { fs.unlinkSync(src); fs.unlinkSync(ogg); } catch(e){} }
    return;
  }
  await r('رد على ستيكر / صورة / صوت / فيديو واكتب .ستيكر_صوت');
}

// ===== v34: قائمة القروبات المرقمة + تشخيص البلاك =====
let fahsList = { jids: [], names: [], time: 0 };
async function buildGroupList(){
  const groups = await sock.groupFetchAllParticipating();
  const arr = Object.values(groups).filter(g => g.id !== CONTROL_GROUP).sort((a,b) => (a.subject||'').localeCompare(b.subject||''));
  fahsList = { jids: arr.map(g => g.id), names: arr.map(g => g.subject || g.id), time: Date.now() };
  return arr;
}
async function sendGroupList(r){
  await buildGroupList();
  if (!fahsList.jids.length) { await r('ما لقيت قروبات'); return; }
  let lines = fahsList.names.map((n,i) => (i+1) + ') ' + n);
  for (let i = 0; i < lines.length; i += 50) await r((i === 0 ? '📋 قروباتك (' + lines.length + ')\nاكتب رقم القروب فقط (مثال: 1) او (1 فحص)\n\n' : '') + lines.slice(i, i+50).join('\n'));
}
async function fahsGroupByNumber(n, r){
  const g = fahsList.jids[n-1];
  if (!g) { await r('❌ رقم غير موجود، اكتب .فحص لعرض القائمة'); return; }
  const name = fahsList.names[n-1];
  await r('⏳ أفحص: ' + name);
  let rep = await deviceReport(g);
  let extra = '';
  try { const meta = await sock.groupMetadata(g); const bots = detectMultiDeviceBots(meta); extra = bots.length ? '\n\n⚠️ بوتات مشتبهة: ' + bots.length + '\n' + bots.map(b => '• +' + b.phone + ' - ' + b.reason).join('\n') : '\n\n✅ لا بوتات مشتبهة'; } catch(e) {}
  rep.text = '📍 [' + n + '] ' + name + '\n' + rep.text + extra;
  await sock.sendMessage(CONTROL_GROUP, rep);
  fahsList.time = Date.now();
}
async function tashkheesAll(r){
  const arr = await buildGroupList();
  let hits = []; let total = 0;
  for (let i = 0; i < arr.length; i++) {
    const bl = (arr[i].participants || []).filter(p => isBlackParticipant(p));
    if (bl.length) { total += bl.length; hits.push((i+1) + ') ' + (arr[i].subject || arr[i].id) + '\n   🚫 ' + bl.map(p => '+' + getParticipantNum(p)).join(' , ')); }
  }
  let head = '🔍 تشخيص\nقروبات: ' + arr.length + '\nبيضاء: ' + whiteList.length + '\nبلاك: ' + blackList.length + '\nبوتات: ' + knownBots.length + '\n\n';
  if (!hits.length) { await r(head + '✅ ما في اي شخص من البلاك داخل قروباتك'); return; }
  await r(head + '⚠️ اشخاص من البلاك موجودين: ' + total + ' في ' + hits.length + ' قروب\n\n' + hits.join('\n\n'));
}


// ===== v34: نسخة احتياطية + حماية المشرفين =====
let PROTECT_ADMINS = true;
try { if (fs.existsSync('protect.json')) PROTECT_ADMINS = JSON.parse(fs.readFileSync('protect.json','utf8')).on !== false; } catch(e) {}
const savePROTECT = () => { try { fs.writeFileSync('protect.json', JSON.stringify({ on: PROTECT_ADMINS })); } catch(e) {} };
const resolveNumJ = (j, pn) => pn ? getNum(pn) : (lidMap[getNum(j)] || getNum(j));

async function doBackup(r){
  await r('⏳ جاري عمل النسخة الاحتياطية...');
  const groups = await sock.groupFetchAllParticipating();
  const gl = Object.values(groups).map(g => ({
    id: g.id, subject: g.subject || '', desc: g.desc || '', owner: g.owner || '',
    announce: !!g.announce, restrict: !!g.restrict, size: (g.participants || []).length,
    participants: (g.participants || []).map(p => ({ id: p.id, phone: p.phoneNumber || '', lid: p.lid || '', admin: p.admin || null }))
  }));
  const data = {
    type: 'bot-roa3-backup', version: BOT_VERSION, date: new Date().toISOString(),
    lists: { whiteList, blackList, mutedList, exemptGroups, knownBots },
    config: CONFIG, banReasons: BAN_REASONS, threat: { on: THREAT_ON, words: THREAT_CUSTOM }, groups: gl
  };
  const buf = Buffer.from(JSON.stringify(data));
  const fname = 'backup-' + new Date().toISOString().slice(0,10) + '.json';
  try { fs.writeFileSync('backup_latest.json', buf); } catch(e) {}
  await sendRetry(CONTROL_GROUP, { document: buf, mimetype: 'application/json', fileName: fname, caption: '💾 نسخة احتياطية\nقروبات: ' + gl.length + '\nبيضاء: ' + whiteList.length + '\nبلاك: ' + blackList.length + '\nبوتات: ' + knownBots.length + '\nكلمات التهديد: ' + THREAT_CUSTOM.length + '\n\nللاسترجاع: رد على الملف بـ .استرجاع' });
}
async function doRestore(from, ctx, quotedParticipant, r){
  if (!ctx || !ctx.quotedMessage || !ctx.quotedMessage.documentMessage) { await r('❌ رد على ملف النسخة الاحتياطية بـ .استرجاع'); return; }
  const qm = { key: { remoteJid: from, id: ctx.stanzaId, participant: quotedParticipant }, message: ctx.quotedMessage };
  const buf = await downloadMediaMessage(qm, 'buffer', {});
  const data = JSON.parse(buf.toString('utf8'));
  if (!data || data.type !== 'bot-roa3-backup' || !data.lists) { await r('❌ هذا ليس ملف نسخة احتياطية صالح'); return; }
  const merge = (target, src) => { let add = 0; (src || []).forEach(x => { if (target.indexOf(x) === -1) { target.push(x); add++; } }); return add; };
  const a1 = merge(whiteList, data.lists.whiteList), a2 = merge(blackList, data.lists.blackList), a3 = merge(mutedList, data.lists.mutedList), a4 = merge(exemptGroups, data.lists.exemptGroups), a5 = merge(knownBots, data.lists.knownBots);
  if (data.banReasons) Object.keys(data.banReasons).forEach(k => { if (!BAN_REASONS[k]) BAN_REASONS[k] = data.banReasons[k]; });
  saveLists();
  let a6 = 0;
  if (data.threat && Array.isArray(data.threat.words)) { for (const w of data.threat.words) if (typeof w === 'string' && w && THREAT_CUSTOM.indexOf(w) === -1) { THREAT_CUSTOM.push(w); a6++; } if (typeof data.threat.on === 'boolean') THREAT_ON = data.threat.on; saveThreat(); }
  await r('✅ تم الاسترجاع (دمج بدون حذف)\nأضيف: بيضاء ' + a1 + ' | بلاك ' + a2 + ' | مكتومين ' + a3 + ' | مستثنى ' + a4 + ' | بوتات ' + a5 + ' | كلمات تهديد ' + a6);
}


// ===== v34: حقوق الملصق + حماية كلمات التهديد =====
let STICKER_CREDIT = { name: 'Rawad.Abudhir:لا تسرق يا نجس', publisher: 'Rawad.Abudhir' };
try { if (fs.existsSync('credit.json')) { const c = JSON.parse(fs.readFileSync('credit.json','utf8')); if (c && c.name) STICKER_CREDIT = c; } } catch(e) {}
const saveCredit = () => { try { fs.writeFileSync('credit.json', JSON.stringify(STICKER_CREDIT)); } catch(e) {} };
function stampSticker(buf){ try { if (SOUND_LIB && SOUND_LIB.addStickerExif) return SOUND_LIB.addStickerExif(buf, STICKER_CREDIT.name, STICKER_CREDIT.publisher); } catch(e) {} return buf; }

let THREAT_ON = true; let THREAT_CUSTOM = [];
try { if (fs.existsSync('threat.json')) { const t = JSON.parse(fs.readFileSync('threat.json','utf8')); THREAT_ON = t.on !== false; THREAT_CUSTOM = t.words || []; } } catch(e) {}
const saveThreat = () => { try { fs.writeFileSync('threat.json', JSON.stringify({ on: THREAT_ON, words: THREAT_CUSTOM })); } catch(e) {} };
// قوي: حذف + طرد | ضعيف: حذف فقط
const THREAT_STRONG = [
  /\b(i|we|im|i'm|ill|i'll|gonna|will|going to|wanna)\b.{0,15}\b(kill|murder|shoot|stab|rape|behead|hurt|hack|dox+|blow up|burn down)\b/,
  /\bkill\s+(you|yourself|u|ur\s?self|them|him|her|everyone|all of you)\b/,
  /\b(go|please)\s+(die|kill\s+your\s?self)\b/, /\bkys\b/,
  /\bi\s*know\s+where\s+(you|u)\s+live\b/, /\bi('ll|\s+will)\s+(find|track|hunt)\s+(you|u|down)\b/,
  /\b(death|bomb)\s+threats?\b/, /\b(child|kid|kids)\s*(porn|abuse|sex)\b/, /\bchildporn\b/, /\bpedo(phile)?s?\b/,
  /\b(mass|school)\s+shooting\b/, /\bsuicide\s+bomb(er|ing)?\b/
];
const THREAT_WEAK = [
  /\b(bomb(ing|s)?|terror(ist|ists|ism)?|massacre|jihad|isis)\b/,
  /\b(mass\s+report(ing)?|report(ing|ed)?\s+(this|the|ur|your)\s+(group|gc))\b/,
  /\b(swatting|doxx?(ing)?)\b/
];
function normThreat(t){ let a = String(t || '').normalize('NFKD').replace(/[\u0300-\u036f\u200b-\u200f\u202a-\u202e\u2060]/g, '').toLowerCase(); let b = a.replace(/0/g,'o').replace(/1/g,'i').replace(/3/g,'e').replace(/4/g,'a').replace(/5/g,'s').replace(/\$/g,'s').replace(/@/g,'a').replace(/(.)\1{2,}/g,'$1$1'); return [a, b]; }
function threatLevel(text){
  if (!text || text.length < 3 || text.length > 4000) return 0;
  const forms = normThreat(text);
  for (const f of forms) { for (const re of THREAT_STRONG) if (re.test(f)) return 2; }
  for (const f of forms) { for (const w of THREAT_CUSTOM) { if (w && f.indexOf(w) !== -1) return 2; } }
  for (const f of forms) { for (const re of THREAT_WEAK) if (re.test(f)) return 1; }
  return 0;
}

// ===== v34.3: قروبات مرقمة + أوامر موجّهة + فحص كل القروبات + حماية ادمن لكل قروب =====
const NOTIF_ONCE = {};
function notifyOnce(key, text, windowMs) {
  const now = Date.now(); const e = NOTIF_ONCE[key];
  if (e && now - e.t < windowMs) { e.n++; return; }
  const extra = (e && e.n) ? '\n🔁 تكرر ' + e.n + ' مرة قبل' : '';
  NOTIF_ONCE[key] = { t: now, n: 0 };
  notifyOwner(text + extra);
}
function oneEdit(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; }
  }
  d += (a.length - i) + (b.length - j);
  return d <= 1;
}
function similarBlack(n) {
  return blackList.filter((x) => x !== n && (x.startsWith(n) || n.startsWith(x) || oneEdit(x, n))).slice(0, 3);
}
let PROTECT_GROUPS = {};
try { if (fs.existsSync('protect_groups.json')) { for (const g of JSON.parse(fs.readFileSync('protect_groups.json', 'utf8'))) PROTECT_GROUPS[g] = true; } } catch (e) {}
function savePROTECT_GROUPS() { try { fs.writeFileSync('protect_groups.json', JSON.stringify(Object.keys(PROTECT_GROUPS))); } catch (e) {} }
const BOT_SENT = new Set();
let GROUP_LIST = []; let SCAN_RUNNING = false; const RECV = {};
async function refreshGroupList() {
  const groups = await sock.groupFetchAllParticipating();
  const arr = [];
  for (const jid in groups) {
    if (jid === CONTROL_GROUP) continue;
    const g = groups[jid]; groupNameCache[jid] = g.subject || jid;
    let me = null; for (const p of g.participants) { if (isMe(p)) { me = p; break; } }
    arr.push({ jid, name: g.subject || jid, size: g.participants.length, botAdmin: !!(me && me.admin) });
  }
  arr.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : (a.jid < b.jid ? -1 : 1)));
  GROUP_LIST = arr; if (groupappeal && groupappeal.remember) groupappeal.remember(); return arr;
}
function phoneOfParticipant(p) { return p.phoneNumber ? getNum(p.phoneNumber) : (lidMap[getNum(p.id)] || getNum(p.id)); }
async function sendGroupsList(r) {
  const arr = await refreshGroupList();
  if (!arr.length) { await r('ما لقيت قروبات'); return; }
  let t = '📂 قروباتي (' + arr.length + ')\n';
  arr.forEach((g, i) => { t += '\n' + (i + 1) + ') ' + g.name + ' — ' + g.size + ' عضو ' + (g.botAdmin ? '👑' : '⚠️مو أدمن') + (isExempt(g.jid) ? ' 🛡️مستثنى' : '') + (PROTECT_GROUPS[g.jid] ? ' 🔒' : ''); });
  t += '\n\n👑 البوت أدمن | 🛡️ مستثنى | 🔒 حماية ادمن\n\nاكتب رقم القروب قبل الامر:\n4 .فحص\n4 .فحص عميق\n4 .استثناء | 4 .الغاء استثناء\n4 .امان | 4 .الغاء امان\n4 .حماية ادمن | 4 .الغاء حماية ادمن\n4 .معلومات\n4 .قبول (قبول كل طلبات الانضمام)\n\n.فحص (لحاله) = فحص كل القروبات\n.قبول (لحاله) = قبول الطلبات في كل القروبات';
  const _mt = groupappeal && groupappeal.missingText ? groupappeal.missingText() : '';
  if (_mt) t += '\n\n' + _mt;
  await r(t);
}
async function scanAllGroups(r) {
  if (SCAN_RUNNING) { await r('⏳ فيه فحص شغال، استنى يخلص'); return; }
  SCAN_RUNNING = true;
  try {
    const arr = await refreshGroupList();
    await r('🔍 جاري فحص ' + arr.length + ' قروب... (ممكن ياخذ دقيقة او اكثر)');
    const groups = await sock.groupFetchAllParticipating();
    let blocks = [], clean = 0, failed = 0, totalBots = 0, totalLinked = 0;
    for (let i = 0; i < arr.length; i++) {
      const meta = groups[arr[i].jid]; if (!meta) continue;
      const found = {};
      const add = (phone, tag, why) => { if (!found[phone]) found[phone] = { tag, whys: [] }; if (tag === '🤖') found[phone].tag = '🤖'; found[phone].whys.push(why); };
      try { for (const b of detectMultiDeviceBots(meta)) add(b.phone, '🤖', b.reason); } catch (e) {}
      try {
        const map = await getLinkedCounts(meta.participants.map((p) => p.id));
        for (const p of meta.participants) {
          const phone = phoneOfParticipant(p);
          if (isMe(p) || isOwner(phone) || isWhite(phone)) continue;
          const x = map[getNum(p.id)];
          if (x && x.linked.size) add(phone, isKnownBotNum(phone) ? '🤖' : '🔗', x.linked.size + ' جهاز مرتبط');
        }
      } catch (e) { failed++; }
      const keys = Object.keys(found);
      if (!keys.length) { clean++; } else {
        let b = '📂 [' + (i + 1) + '] ' + arr[i].name + (isExempt(arr[i].jid) ? ' 🛡️' : '') + '\n';
        for (const ph of keys) { b += found[ph].tag + ' +' + ph + ' — ' + [...new Set(found[ph].whys)].join(' + ') + '\n'; if (found[ph].tag === '🤖') totalBots++; else totalLinked++; }
        blocks.push(b);
      }
      await new Promise((res) => setTimeout(res, 300));
    }
    let t = '🔍 نتيجة فحص ' + arr.length + ' قروب\n🤖 بوتات: ' + totalBots + ' | 🔗 اجهزة مرتبطة: ' + totalLinked + ' | ✅ نظيفة: ' + clean + (failed ? ' | ⚠️ تعذر فحص ' + failed : '') + '\n\n' + (blocks.length ? blocks.join('\n') : 'ما لقيت شي ✅') + '\n🤖 = بوت معروف/مشتبه | 🔗 = جهاز مرتبط (ممكن واتساب ويب عادي)';
    await r(t);
  } catch (e) { await r('❌ خطأ فحص القروبات: ' + e.message); }
  finally { SCAN_RUNNING = false; }
}
async function setAdminProtect(jid, on) { if (on) PROTECT_GROUPS[jid] = true; else delete PROTECT_GROUPS[jid]; savePROTECT_GROUPS(); }
async function handleTargetedCmd(idx, cmd, r) {
  cmd = String(cmd).replace(/[أإ]/g, 'ا').replace(/\s+/g, ' ').trim();
  if (!GROUP_LIST.length) await refreshGroupList();
  const g = GROUP_LIST[idx - 1];
  if (!g) { await r('❌ ما فيه قروب برقم ' + idx + '\nاكتب .قروبات عشان تشوف الارقام'); return; }
  const head = '📂 [' + idx + '] ' + g.name + '\n';
  try {
    if (cmd === '.منشن') {
      const meta = await sock.groupMetadata(g.jid); const ps = meta.participants || [];
      const CH = 200; let n = 0;
      for (let i = 0; i < ps.length; i += CH) {
        const part = ps.slice(i, i + CH);
        await sock.sendMessage(g.jid, { text: '📢 منشن الكل\n' + part.map((p) => '@' + getNum(p.id)).join(' '), mentions: part.map((p) => p.id) });
        n += part.length; if (i + CH < ps.length) await new Promise((res) => setTimeout(res, 1500));
      }
      await r(head + '✅ تم منشن ' + n + ' عضو');
      return;
    }
    if (cmd === '.فحص') { const rep = await deviceReport(g.jid, null); await r(head + rep.text); return; }
    if (cmd === '.فحص عميق' || cmd === '.فحص الكل') { await r(head + '🔍 بدأ الفحص العميق...'); await runAutoTrapCheck(g.jid); return; }
    if (cmd === '.استثناء') { if (!isExempt(g.jid)) { exemptGroups.push(g.jid); saveLists(); } await r(head + '🛡️ تم استثناء القروب'); return; }
    if (cmd === '.الغاء استثناء') { exemptGroups = exemptGroups.filter((x) => x !== g.jid); saveLists(); await r(head + '✅ لغيت الاستثناء'); return; }
    if (cmd === '.امان') { await enableAman(g.jid); return; }
    if (cmd === '.الغاء امان') { await disableAman(g.jid); await r(head + '✅ تم الغاء الامان'); return; }
    if (cmd === '.حماية ادمن') { await setAdminProtect(g.jid, true); await r(head + '🔒 تم تفعيل حماية الادمن لهذا القروب'); return; }
    if (cmd === '.الغاء حماية ادمن') { await setAdminProtect(g.jid, false); await r(head + '🔓 تم ايقاف حماية الادمن لهذا القروب'); return; }
    if (cmd === '.فتح') { isLocked[g.jid] = false; clearTimeout(lockTimer[g.jid]); delete DEV_LOCKED[g.jid]; await sock.groupSettingUpdate(g.jid, 'not_announcement'); await r(head + '🔓 فتحت القروب'); return; }
    if (cmd === '.قفل') { isLocked[g.jid] = true; clearTimeout(lockTimer[g.jid]); await sock.groupSettingUpdate(g.jid, 'announcement'); await r(head + '🔒 قفلت القروب'); return; }
    if (cmd === '.قبول') { const x = await acceptJoinRequests(g.jid); await r(head + (x.err ? '❌ ' + x.err : (x.total ? '✅ قبلت ' + x.ok + ' من ' + x.total + (x.rejected ? ' | رفضت (بلاك) ' + x.rejected : '') : 'ما فيه طلبات انضمام معلقة'))); return; }
    if (cmd === '.معلومات') { const meta = await sock.groupMetadata(g.jid); const admins = meta.participants.filter((p) => p.admin).length; await r(head + '👥 الاعضاء: ' + meta.participants.length + '\n👑 المشرفين: ' + admins + '\n🤖 البوت أدمن: ' + (g.botAdmin ? 'ايه' : 'لا') + '\n🛡️ مستثنى: ' + (isExempt(g.jid) ? 'ايه' : 'لا') + '\n🔒 حماية ادمن: ' + (PROTECT_GROUPS[g.jid] ? 'مفعلة' : 'متوقفة') + (PROTECT_ADMINS ? ' (+ الحماية العامة شغالة)' : '')); return; }
  } catch (e) { await r(head + '❌ خطأ: ' + e.message); return; }
  await r(head + '❌ الامر ' + cmd + ' ما يدعم التوجيه لقروب\nالمدعوم: .منشن .قبول .فحص .فحص عميق .استثناء .الغاء استثناء .امان .الغاء امان .حماية ادمن .الغاء حماية ادمن .معلومات');
}

// ===== v36: درع الحماية من هجمات البوتات والتبليغ والإغراق (بدون تقليل سرعة) =====
const ATTACK_LOG = {}; // سجل الرسائل لكل مرسل
const ATTACK_BLOCKED = new Set(); // المحظورين تلقائيًا من الهجوم
const ANTI_ATTACK_ON = true;
const ATTACK_BLOCK_SENT = {}; // يمنع تكرار طلب الحظر لنفس الرقم (مرة كل دقيقة)

// أرقام/معرفات ممنوع الرد عليها (رقم Abood + أي أرقام أخرى)
const ENEMY_NUMS = new Set([
  '972569196000', // +972 56-919-6... (Abood)
]);

function attackBlock(jid) {
  try {
    if (!sock || !jid) return;
    const now = Date.now();
    if (ATTACK_BLOCK_SENT[jid] && now - ATTACK_BLOCK_SENT[jid] < 60000) return;
    ATTACK_BLOCK_SENT[jid] = now;
    sock.updateBlockStatus(jid, 'block').catch(() => {});
  } catch (e) {}
}
// تنظيف السجل كل دقيقة عشان ما يكبر الميموري
setInterval(() => {
  const now = Date.now();
  for (const k in ATTACK_LOG) { ATTACK_LOG[k] = ATTACK_LOG[k].filter((t) => now - t <= 10000); if (!ATTACK_LOG[k].length) delete ATTACK_LOG[k]; }
  for (const k in ATTACK_BLOCK_SENT) if (now - ATTACK_BLOCK_SENT[k] > 600000) delete ATTACK_BLOCK_SENT[k];
}, 60000);

function antiAttackGuard(from, senderJid, senderNum, text, rawMsg) {
  if (!ANTI_ATTACK_ON) return false;
  senderNum = getNum(senderNum || senderJid);
  if (!senderNum) return false;
  if (isOwner(senderNum)) return false; // المالك مستثنى
  if (isWhite(senderNum)) return false; // البيضاء مستثناة

  // تجاهل الريأكشن ورسائل النظام/البروتوكول حتى ما تتحسب سبام
  try {
    const mm = rawMsg && rawMsg.message ? rawMsg.message : rawMsg;
    if (mm && (mm.reactionMessage || mm.protocolMessage || mm.senderKeyDistributionMessage || mm.pollUpdateMessage)) return false;
  } catch (e) {}

  // دعم الرقم المخفي LID
  const realNum = (typeof lidMap !== 'undefined' && lidMap[senderNum]) ? lidMap[senderNum] : senderNum;
  if (isOwner(realNum) || isWhite(realNum)) return false;

  // 1. إذا كان من الأعداء المعروفين أو المحظورين بالهجوم
  if (ENEMY_NUMS.has(senderNum) || ENEMY_NUMS.has(realNum) || ATTACK_BLOCKED.has(senderNum) || ATTACK_BLOCKED.has(realNum)) {
    attackBlock(senderJid || (senderNum + '@s.whatsapp.net'));
    return true; // تجاهل الرسالة تمامًا بدون رد (يمنع التبليغ/السبام)
  }

  // 2. كشف الإغراق السريع (Flood) في الخاص أو القروبات
  const now = Date.now();
  const key = realNum || senderNum;
  if (!ATTACK_LOG[key]) ATTACK_LOG[key] = [];
  ATTACK_LOG[key].push(now);
  ATTACK_LOG[key] = ATTACK_LOG[key].filter((t) => now - t <= 10000); // آخر 10 ثواني

  // إذا أرسل 15 رسالة أو أكثر خلال 10 ثواني = هجوم إغراق (أعلى من أي استخدام طبيعي)
  if (ATTACK_LOG[key].length >= 15) {
    ATTACK_BLOCKED.add(key);
    if (blackList.indexOf(key) === -1) {
      blackList.push(key);
      saveLists();
    }
    attackBlock(senderJid || (key + '@s.whatsapp.net'));
    notifyOwner('🛡️ درع الحماية: تم حظر +' + key + ' تلقائيًا بسبب إغراق رسائل (لتجنب الباند)');
    return true;
  }

  // 3. منع الردود التلقائية على الروابط/البطاقات الملغمة في الخاص فقط
  if (from && !from.endsWith('@g.us')) {
    const l = String(text || '').toLowerCase();
    if (
      /chat\.whatsapp\.com|wa\.me|t\.me|bit\.ly|tinyurl|discord\.gg/.test(l) ||
      String(text || '').length > 2000
    ) {
      return true;
    }
  }

  return false; // الرسالة طبيعية، كمل بدون أي تأخير
}

// ===== تهيئة bancheck =====
function initBancheck() {
  if (bancheck && typeof bancheck.init === 'function') bancheck.init({
    get sock() { return sock; },
    get OWNER_NUMBER() { return OWNER_NUMBER; },
    get CONTROL_GROUP() { return CONTROL_GROUP; },
    get extractAllNumbers() { return extractAllNumbers; },
    get unwrapMsg() { return unwrapMsg; },
    get BAN_REASONS() { return BAN_REASONS; },
    get blackList() { return blackList; },
    get whiteList() { return whiteList; },
    get knownBots() { return knownBots; },
    get NAMES() { return NAMES; },
    get lidMap() { return lidMap; },
    get META_CACHE() { return META_CACHE; },
    getNum, linkLidToPhone
  });
}
async function startBot() {
  await loadBaileys();
  const { state, saveCreds } = await useMultiFileAuthState('./session');
  // v34.2: واتساب يرفض نسخة Baileys القديمة (405) من 1 ديسمبر 2026 → نجيب النسخة الحية من web.whatsapp.com
  let version;
  try { if (fetchLatestWaWebVersion) { const r0 = await fetchLatestWaWebVersion(); if (r0 && r0.version && !r0.error) version = r0.version; } } catch(e) { console.log('fetchLatestWaWebVersion failed:', e.message); }
  if (!version) { try { const t = await (await fetch('https://web.whatsapp.com/sw.js', { headers: { 'user-agent': 'Mozilla/5.0' } })).text(); const m = t.match(/\\?"client_revision\\?":\s*(\d+)/); if (m) version = [2, 3000, Number(m[1])]; } catch(e) { console.log('sw.js fetch failed:', e.message); } }
  if (!version) { version = [2, 3000, 1056665813]; console.log('using hardcoded WA version fallback'); }
  usedVersion = version.join('.'); console.log('WA version:', usedVersion);
  sock = makeWASocket({ cachedGroupMetadata: async (jid) => { const c = META_CACHE[jid]; if (c && Date.now() - c.t < 60000) return c.m; return undefined; }, version, auth: state, logger: pino({ level: 'silent' }), printQRInTerminal: true, syncFullHistory: false, keepAliveIntervalMs: 10000, markOnlineOnConnect: false, generateHighQualityLinkPreview: false, shouldSyncHistoryMessage: () => false, shouldIgnoreJid: (jid) => !!(jid && jid.endsWith('@broadcast')), defaultQueryTimeoutMs: 20000, msgRetryCounterCache: RETRY_CACHE, placeholderResendCache: PLACEHOLDER_CACHE, getMessage: async () => undefined, retryRequestDelayMs: 150, maxMsgRetryCount: 6 });
  try { const _sm0 = sock.sendMessage.bind(sock); sock.sendMessage = async (...a) => { const res = await _sm0(a[0], a[1], a[2] || {}); /* مكتبة antiban تنهار لو ما وصلها وسيط ثالث */ try { if (res && res.key && res.key.id) { BOT_SENT.add(res.key.id); if (BOT_SENT.size > 3000) BOT_SENT.clear(); } } catch(_) {} return res; }; } catch(_) {} // حارس: رسائل البوت نفسه ما تتعالج كأوامر (يمنع حلقة الرد على النفس)
  initBancheck(); if (bancheck) console.log('bancheck.init ✅');
  if (groupappeal && typeof groupappeal.init === 'function') {
    groupappeal.init({
      sock: () => sock,
      CONTROL_GROUP: () => CONTROL_GROUP,
      GROUP_LIST: () => GROUP_LIST,
      fahsList: () => fahsList,
      groupNameCache: () => groupNameCache,
      reply
    });
  }
  sock.ev.on('creds.update', saveCreds);
  if (global.__warmCtl) clearInterval(global.__warmCtl); global.__warmCtl = setInterval(() => { if (CONTROL_GROUP && waState === 'open') sock.groupMetadata(CONTROL_GROUP).then((m) => { META_CACHE[CONTROL_GROUP] = { m, t: Date.now() }; }).catch(() => {}); }, 45000);
  try { sock.ev.on('lid-mapping.update', (u) => { try { const arr = Array.isArray(u) ? u : [u]; for (const x of arr) { if (x && x.lid && x.pn) linkLidToPhone(x.lid, x.pn); } } catch(_) {} }); } catch(_) {}
  sock.ev.on('contacts.upsert', onContactsEv); sock.ev.on('contacts.update', onContactsEv);
  try { sock.ws.on('CB:notification,type:devices', (n) => { onDevNotif(n); }); } catch(e) { console.log('devices hook:', e.message); }
  sock.ev.on('message-receipt.update', (ups) => { try { for (const u of ups) { const id = u.key && u.key.id; const rc = u.receipt || {}; if (!id) continue; const un = getNum(rc.userJid || rc.userJidAlt || ''); const isRead = !!(rc.readTimestamp || rc.playedTimestamp); for (const e of KT) { if (e.started || e.msgId !== id) continue; if (isRead && ktMatchesUser(e, un)) { ktStart(e, 'قرأ الرسالة'); continue; } if (!isRead) continue; } } } catch(_) {} });
  sock.ev.on('connection.update', (u) => { if (u.connection) { waState = u.connection; waStateAt = Date.now(); if (u.connection === 'open') failedPings = 0; } if (u.qr) { qrCode = u.qr; console.log('QR READY'); } if (u.connection === 'open') { qrCode = ''; console.log('Bot connected'); startMyDeviceWatch(); notifyOwner('✅ البوت متصل - ' + BOT_VERSION); setTimeout(() => { kickBlacklistedFromAllGroups(); }, 8000); refreshAdminCache(); clearInterval(globalThis.__sw); globalThis.__sw = setInterval(() => { devSweepTick().catch(() => {}); }, SWEEP_EVERY); clearInterval(globalThis.__adm); globalThis.__adm = setInterval(refreshAdminCache, 8*60*1000); clearInterval(_kickIv); _kickIv = setInterval(() => { kickBlacklistedFromAllGroups(); }, 30*60*1000); } if (u.connection === 'close') { const err = u.lastDisconnect && u.lastDisconnect.error; const code = err && err.output && err.output.statusCode; lastClose = { code: code || 0, msg: err ? String(err.message || err).slice(0, 120) : '', at: Date.now() }; console.log('connection closed, code:', code, lastClose.msg); if (code === DisconnectReason.loggedOut) { console.log('LOGGED OUT (401) - wiping session to get a fresh QR'); wipeSession(); } scheduleReconnect(code === 405 ? 15000 : (code === 440 ? 45000 : 1000)); } });
  sock.ev.on('group-participants.update', async (u) => { try { try { harvestGroupUpdate(u); } catch(_) {} delete META_CACHE[u.id]; if (u.action === 'promote' || u.action === 'demote') { for (const k of Object.keys(adminCache)) if (k.indexOf(u.id + '-') === 0) delete adminCache[k]; setTimeout(() => { sock.groupMetadata(u.id).then((g) => { const o = {}; o[u.id] = g; primeAdminCache(o); }).catch(() => {}); }, 1500); } if ((u.action === 'add' || u.action === 'join') && u.id !== CONTROL_GROUP && !isExempt(u.id)) { alertLinkedOnJoin(u.id, u.participants); for (let p of u.participants) { await checkBotLikeTelegram(u.id, p); } } if (u.id && isExempt(u.id)) return; if (u.action === 'add' || u.action === 'invite' || u.action === 'join') { const jid = u.id; if (jid === CONTROL_GROUP) return; for (let p of u.participants) { let pNumTmp = getNum(typeof p === 'string' ? p : (p.id || p)); let pPhoneTmp = (typeof p === 'object' && p.phoneNumber) ? getNum(p.phoneNumber) : ''; let realTmp = pPhoneTmp || lidMap[pNumTmp] || pNumTmp; if (isWhite(realTmp) || isOwner(realTmp) || isWhiteParticipant(p)) continue; if (AMAN_MODE[jid] && !isNewAfterAman(jid, realTmp, pNumTmp)) continue; let deep = await deepCheckUser(p, jid); if (deep.isBot || deep.needsConfirm) { await reportBotSilent(jid, realTmp, deep.reason, deep.score); continue; } joinWatch[pNumTmp] = Date.now(); } let now = Date.now(); for (let p of u.participants) joinTimeMap[getNum(p)] = now; if (ACCEPT_MODE) { for (let p of u.participants) sendSessionReport(jid, p, !!(typeof p === 'object' && p.phoneNumber)); return; } if (!joinTimes[jid]) joinTimes[jid] = []; joinTimes[jid] = joinTimes[jid].filter((t) => now - t < 60000); u.participants.forEach(() => joinTimes[jid].push(now)); if (joinTimes[jid].length >= 10) { RAID_MODE = true; await safeLock(jid, 10); for (const p of u.participants) { if (isWhiteParticipant(p)) continue; if (!isOwner(getNum(p))) { kickAndRename(jid, p); if (blackList.indexOf(getNum(p)) === -1) blackList.push(getNum(p)); } } saveLists(); let gnameRaid = await getGroupName(jid); notifyOwner('🚨 هجوم منسق على ' + gnameRaid); joinTimes[jid] = []; clearTimeout(raidTimer); raidTimer = setTimeout(()=>{ RAID_MODE = false; }, 10*60*1000); return; } for (let p of u.participants) { let n = getNum(p); sendSessionReport(jid, p, !!(typeof p === 'object' && p.phoneNumber)); if (isGlobalBlack(p) && !isWhiteParticipant(p) && !isOwner(n)) { fastKick(jid, p); } } return; } if (u.action === 'remove') { for (let p of u.participants) { let n = getNum(p); if (knownMembers[u.id]) knownMembers[u.id].delete(n); } 
      // ===== v36.0: فحص تلقائي عند مغادرة عضو =====
      if (bancheck && (u.action === 'remove' || u.action === 'leave')) {
        for (const p of u.participants) {
          const num = getParticipantNum(p);
          if (!num || isOwner(num) || isWhite(num)) continue;

          bancheck.isDangerous(num).then(async (r) => {
            if (r.dangerous) {
              await notifyOwner(
                `🚨 عضو خطير غادر القروب\n` +
                `📱 +${num}\n` +
                `📊 الحالة: ${r.info.label}\n` +
                `🏷️ القروب: ${groupNameCache[u.id] || u.id}\n` +
                `⚠️ هذا الرقم لديه سجل حظر/تقييد — قد تكون بلاغاته قوية`
              );
            }
          }).catch(() => {});
        }
      }
    } } catch(e) {} });
  sock.ev.on('group-participants.update', async (u) => { try {
    if (u.action !== 'demote' || !(PROTECT_ADMINS || PROTECT_GROUPS[u.id]) || !u.id || u.id === CONTROL_GROUP || isExempt(u.id)) return;
    const authorJid = u.author || u.authorPn || ''; if (!authorJid) return;
    const authorPn = u.authorPn || '';
    if (isMe({ id: authorJid, phoneNumber: authorPn })) return;
    const aNum = resolveNumJ(authorJid, authorPn);
    if (isOwner(aNum) || isWhite(aNum)) return;
    let victims = [];
    for (const p of u.participants) { const pid = typeof p === 'string' ? p : p.id; const pph = (typeof p === 'object' && p.phoneNumber) ? p.phoneNumber : ''; const vn = resolveNumJ(pid, pph); if (isMe({ id: pid, phoneNumber: pph }) || isOwner(vn) || isWhite(vn)) victims.push(pid); }
    if (!victims.length) return;
    const gname = await getGroupName(u.id);
    let demoted = false, restored = false;
    try { await sock.groupParticipantsUpdate(u.id, [authorJid], 'demote'); demoted = true; } catch(e) {}
    try { await sock.groupParticipantsUpdate(u.id, victims, 'promote'); restored = true; } catch(e) {}
    notifyOwner('🛡️ حماية المشرفين - ' + gname + '\nالمشرف +' + aNum + ' نزّل إشراف مشرف محمي\n' + (demoted ? '✅ نزعت إشرافه (بدون طرد)' : '⚠️ ما قدرت انزع إشرافه (غالباً الإشراف سُحب مني او هو منشئ القروب)') + '\n' + (restored ? '✅ أرجعت الإشراف للمحمي' : '⚠️ ما قدرت ارجع الإشراف'));
  } catch(e) {} });
  sock.ev.on('messages.upsert', async (up) => {
    const _fd = new Set();
    // ===== v36.5: تهيئة bancheck + تسجيل القنوات (قبل الفلتر السريع) =====
    if (bancheck) for (const m of up.messages) { try {
      if (!m.key) continue;
      const jid = String(m.key.remoteJid || '');
      if (jid.endsWith('@newsletter')) { bancheck.trackNewsletterJid?.(jid); continue; }
      const who = m.key.participant || (!jid.endsWith('@g.us') && !m.key.fromMe ? jid : '');
      if (who) bancheck.trackChannelsFromMessage?.(resolvePhone(who, m.key.participantPn || m.key.participantAlt), m.message, jid);
    } catch (e) { console.log('bancheck track:', e.message); } }
    for (const m of up.messages) { try { if (!m.key) continue; try { harvestLid(sock, m); } catch(_) {} const k = m.key; const who = k.participant || k.remoteJid; const alt = k.participantPn || k.participantAlt || k.remoteJidAlt || ''; if (m.pushName && !k.fromMe && who && !String(who).endsWith('@g.us') && !String(who).endsWith('@broadcast')) { setName(who, m.pushName); if (alt) setName(alt, m.pushName); } if (who && alt && String(who).endsWith('@lid') && String(alt).endsWith('@s.whatsapp.net')) linkLidToPhone(who, alt); else if (who && alt && String(alt).endsWith('@lid') && String(who).endsWith('@s.whatsapp.net')) linkLidToPhone(alt, who); } catch(_) {} }
    for (const m of up.messages) { try {
      if (!m.message || m.key.fromMe) continue;
      const f = m.key.remoteJid; if (!f || !f.endsWith('@g.us') || f === CONTROL_GROUP || isExempt(f)) continue;
      const u = unwrapMsg(m.message);
      const isC = isContactMsg(m.message);
      let why = isC ? 'جهة اتصال' : trapReason(m.message);
      const hard = !!why; // جهات الاتصال والملغمة: المشرف بعد ينطرد
      if (!why) {
        const body = String(u.conversation || (u.extendedTextMessage && u.extendedTextMessage.text) || (u.imageMessage && u.imageMessage.caption) || (u.videoMessage && u.videoMessage.caption) || (u.documentMessage && u.documentMessage.caption) || '');
        const fwd = Object.keys(u).some((k) => u[k] && u[k].contextInfo && u[k].contextInfo.isForwarded);
        if (CONFIG.protectLinks && hasLink(body)) why = 'رابط';
        else if (fwd) why = 'إعادة توجيه';
      }
      if (!why) continue;
      const sd = m.key.participant || f; const pn = m.key.participantPn || sd; const sl = getNum(sd); const sn = resolvePhone(sd, pn);
      if (sn === OWNER_NUMBER || sl === OWNER_NUMBER || isWhite(sn) || isWhite(sl)) continue;
      const g = META_CACHE[f] && META_CACHE[f].m;
      const p = g && g.participants && g.participants.find((x) => getNum(x.id) === sl || (x.lid && getNum(x.lid) === sl));
      const cached = adminCache[f + '-' + sl] || adminCache[f + '-' + sn];
      const isAdm = !!((p && p.admin) || (cached && cached.isAdmin));
      const isSup = !!((p && p.admin === 'superadmin') || (cached && cached.isSuper));
      _fd.add(m.key.id);
      strikeNow(f, m.key, sd, !isAdm);
      if (isAdm && hard && !isSup) safeDemote(f, sd).then(() => safeKick(f, sd)).catch(() => {});
      if (!isAdm || (hard && !isSup)) { if (blackList.indexOf(sn) === -1) { blackList.push(sn); saveLists(); } recordBan(sn, f, why); }
      getGroupName(f).then((gn) => notifyOwner('🚨 ' + why + ' من +' + sn + '\n🏷️ القروب: ' + gn + (isAdm ? '\n⚠️ المرسل مشرف' : ''))).catch(() => {});
    } catch (_) {} }
    // ===== سجل الرسائل (لأمر حذفN) =====
    for (const m of up.messages) { try { logGroupMsg(m); } catch (_) {} }
    // ===== كتم: حذف فوري لأي رسالة من مكتوم (نص / ملصق / ملصق صوتي / صورة ...) قبل اي معالجة ثانية =====
    if (mutedList.length) for (const m of up.messages) { try {
      const k = m.key; if (!k || k.fromMe || !k.remoteJid || !k.remoteJid.endsWith('@g.us') || k.remoteJid === CONTROL_GROUP) continue;
      if (m.messageTimestamp && (Date.now() / 1000 - Number(m.messageTimestamp) > 600)) continue;
      if (m.message && (m.message.protocolMessage || m.message.reactionMessage || m.message.senderKeyDistributionMessage)) continue;
      const sd = k.participant || k.remoteJid; const pn = k.participantPn || k.participantAlt || sd; const sl = getNum(sd); const sn = resolvePhone(sd, pn);
      if (!(isMuted(sn) || isMuted(sl) || (lidMap[sl] && isMuted(lidMap[sl])))) continue;
      if (isOwner(sn) || isOwner(sl) || isWhite(sn) || isWhite(sl) || (lidMap[sl] && isWhite(lidMap[sl]))) continue;
      fastDelete(k.remoteJid, k); _fd.add(k.id);
    } catch (_) {} }
    // ===== امر المالك: رد/منشن على شخص واكتب حذف20 => يحذف اخر 20 رسالة له (والمرة الجاية يكمل للي قبلها) =====
    for (const m of up.messages) { try {
      const k = m.key; if (!k || !k.remoteJid || !k.remoteJid.endsWith('@g.us') || !m.message) continue;
      const tx = (m.message.conversation || (m.message.extendedTextMessage && m.message.extendedTextMessage.text) || '').replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim();
      const dm = tx.match(/^\.?\s*حذف\s*([0-9٠-٩]{1,3})$/); if (!dm) continue;
      const sd = k.participant || k.remoteJid; const pn = k.participantPn || k.participantAlt || sd; const sl = getNum(sd); const sn = resolvePhone(sd, pn);
      if (!(k.fromMe || isOwner(sn) || isOwner(sl))) continue;
      _fd.add(k.id); fastDelete(k.remoteJid, k); // نحذف رسالة الامر نفسها
      const cnt = Math.min(300, parseInt(dm[1].replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)), 10) || 0); if (!cnt) continue;
      const cx = m.message.extendedTextMessage && m.message.extendedTextMessage.contextInfo;
      let tj = []; if (cx && cx.participant) tj = [cx.participant, cx.participantPn]; else if (cx && cx.mentionedJid && cx.mentionedJid.length) tj = [cx.mentionedJid[0]];
      tj = tj.filter(Boolean);
      if (!tj.length) { replyControl('رد على رسالة الشخص (او منشنه) واكتب مثلا: حذف20').catch(() => {}); continue; }
      // رد على رسالة: نحذفها هي وما قبلها (لنفس الشخص) حسب العدد
      let anchor;
      if (cx && cx.stanzaId && cx.participant) {
        const ent = (MSG_LOG[k.remoteJid] || []).find((e) => e.key.id === cx.stanzaId);
        if (ent) anchor = ent.seq;
        else { // البوت ما كان يسجّل هذي الرسالة (قبل تشغيله): نحذفها بس
          const _isMe = [getNum(sock.user && sock.user.id), getNum(sock.user && sock.user.lid)].filter(Boolean).indexOf(getNum(cx.participant)) !== -1;
          fastDelete(k.remoteJid, _isMe ? { remoteJid: k.remoteJid, id: cx.stanzaId, fromMe: true } : { remoteJid: k.remoteJid, id: cx.stanzaId, fromMe: false, participant: cx.participant });
          replyControl('🗑️ حذفت الرسالة المردود عليها فقط - البوت ما كان يسجّل الرسائل اللي قبلها (قبل آخر تشغيل له)').catch(() => {}); continue;
        }
      }
      const res = purgeUserMessages(k.remoteJid, tj, cnt, anchor);
      replyControl('🗑️ حذفت ' + res.deleted + ' رسالة لـ +' + res.who + (res.left ? ' (باقي ' + res.left + ' اقدم منها)' : (res.deleted < cnt ? ' (البوت يسجل الرسائل من آخر تشغيل له فقط - ما شاف اكثر من كذا)' : ''))).catch(() => {});
    } catch (_) {} }
    for (const m of up.messages) { if (m.key && _fd.has(m.key.id)) continue; if (m.key && m.key.fromMe && BOT_SENT.has(m.key.id)) continue; const _t0 = process.hrtime.bigint(); try {
      if (String(m.key?.remoteJid || '').endsWith('@newsletter')) continue; // رسالة قناة: ما تتعالج كأمر

        // ===== ميزة كشف الرقم المخفي (kashf.js) =====
        try { if (m.message && m.key && m.key.id && !__kashfSeen.has(m.key.id) && !(m.messageTimestamp && (Date.now()/1000 - m.messageTimestamp > 30))) { __kashfSeen.add(m.key.id); if (__kashfSeen.size > 1000) __kashfSeen.clear();
          const _kh = await kashfCommand(sock, { key: m.key, message: unwrapMsg(m.message), messageTimestamp: m.messageTimestamp }, {
            getNum: getNum,
            lookupLid: (n) => lidMap[n] || '',
            linkLid: linkLidToPhone,
            nameOf: (arr) => nameOfAny(arr),
            isOwnerMsg: (mm) => { const _s = mm.key.participant || mm.key.remoteJid; const _p = mm.key.participantPn || _s; return !!(mm.key.fromMe || isOwner(getNum(_s)) || isOwner(resolvePhone(_s, _p))); }
          });          // .كشف عند المنشن / جهة الاتصال / الرد
          if (_kh) continue; // kashf عالج الأمر .كشف
          if (__kashfFull) await autoContactReveal(sock, m, { ownerOnly: true, isOwnerMsg: ownerMsgCheck, replyTo: CONTROL_GROUP, groupName: getGroupName }); else await contactRevealInline(m);     // كشف تلقائي لجهة اتصال المالك - النتيجة في قروب التحكم
        } } catch (e) { console.error('خطأ kashf:', e && e.message); }
        // =============================================
        try { const _rj = m.key && m.key.remoteJid; if (_rj && _rj.endsWith('@g.us') && _rj !== CONTROL_GROUP) { const _e = RECV[_rj] || (RECV[_rj] = { last: 0, n: 0, cipher: 0 }); if (m.message) { _e.last = Date.now(); _e.n++; } else if (m.messageStubType === 2) { _e.cipher++; } } } catch(_) {}
        if (m.message && isContactMsg(m.message)) { const _from = m.key.remoteJid; const _sender = m.key.participant || m.key.remoteJid; const _senderPn = m.key.participantPn || _sender; const _senderLidFast = getNum(_sender); const _senderNumFast = resolvePhone(_sender, _senderPn); const _isGroupFast = _from && _from.endsWith('@g.us'); if (_isGroupFast && _from !== CONTROL_GROUP) { const _isOwnerFast = _senderNumFast === OWNER_NUMBER || _senderLidFast === OWNER_NUMBER || m.key.fromMe; const _isWhiteFast = whiteList.indexOf(_senderNumFast) !== -1 || whiteList.indexOf(_senderLidFast) !== -1; if (!_isOwnerFast && !_isWhiteFast) { fastDelete(_from, m.key); setTimeout(()=>{ fastKick(_from, _sender); }, KICK_DELAY_MS); if (blackList.indexOf(_senderNumFast) === -1) { blackList.push(_senderNumFast); saveLists(); } recordBan(_senderNumFast, _from, 'جهة اتصال'); let gnameC = await getGroupName(_from); notifyOwner('📞 جهة اتصال من +'+_senderNumFast+'\n🏷️ القروب: '+gnameC+'\n📌 السبب: جهة اتصال'); continue; } } }
        if (m.key && m.key.id) { if (seenMsgIds.has(m.key.id)) continue; seenMsgIds.add(m.key.id); if (seenMsgIds.size > 1000) seenMsgIds.clear(); } if (m.message && m.message.reactionMessage) continue; if (m.message && m.message.protocolMessage) continue; if (m.message && m.message.pollUpdateMessage) continue; if (m.message && m.message.senderKeyDistributionMessage) continue; if (m.messageStubType) continue; if (!m.message) continue; if (m.messageTimestamp && (Date.now()/1000 - m.messageTimestamp > ((m.key && m.key.remoteJid === CONTROL_GROUP) ? 120 : 30))) continue;
        const from = m.key.remoteJid; const isGroup = from && from.endsWith('@g.us'); const sender = m.key.participant || m.key.remoteJid; const senderPn = m.key.participantPn || sender; noteLid(sender); const senderLid = getNum(sender); if (senderPn && sender && senderPn !== sender) linkLidToPhone(sender, senderPn); const senderNum = resolvePhone(sender, senderPn);
        const text = m.message.conversation || (m.message.extendedTextMessage && m.message.extendedTextMessage.text) || (m.message.imageMessage && m.message.imageMessage.caption) || (m.message.videoMessage && m.message.videoMessage.caption) || '';
        lastMsgMap[senderNum] = text; try { if (m.pushName && !m.key.fromMe) { setName(senderLid, m.pushName); setName(senderNum, m.pushName); } } catch(_) {} try { timerSeenHook(from, senderNum, senderLid); } catch(_) {}
        const isImage = !!(m.message.imageMessage); const isVideo = !!(m.message.videoMessage);
        if (isGroup && from !== CONTROL_GROUP) oldMembersCache.add(senderNum);
        const isOwnerSender = isOwner(senderNum) || isOwner(senderLid) || m.key.fromMe; const isWhiteSender = isWhite(senderNum) || isWhite(senderLid) || (lidMap[senderLid] && isWhite(lidMap[senderLid])); const isBlackSender = isBlack(senderNum) || isBlack(senderLid); const isMutedSender = isMuted(senderNum) || isMuted(senderLid) || (lidMap[senderLid] && isMuted(lidMap[senderLid]));
        // v36: درع الحماية من الاغراق/التبليغ (قبل اي معالجة ثانية) - المالك والبيضاء والبوت نفسه مستثنون
        if (from !== CONTROL_GROUP && !isOwnerSender && !isWhiteSender && !m.key.fromMe) { try { if (antiAttackGuard(from, sender, senderNum, text, m)) continue; } catch (_) {} }
        if (isGroup && from !== CONTROL_GROUP && THREAT_ON && text && !isOwnerSender && !isWhiteSender && !isExempt(from)) { const _tl = threatLevel(text); if (_tl) { fastDelete(from, m.key); shieldStrike(from).catch(() => {}); if (_tl === 2 && canActOnUser('threat-' + senderNum)) { fastKick(from, sender); try { recordBan(senderNum, from, 'تهديد'); } catch(e) {} getGroupName(from).then((gn) => notifyOwner('⚠️ كلمات تهديد من +' + senderNum + ' - حذف وطرد\n🏷️ القروب: ' + gn + '\n💬 ' + String(text).slice(0, 80))).catch(() => {}); } else if (_tl === 1) { getGroupName(from).then((gn) => notifyOwner('⚠️ كلمة تهديد/إبلاغ من +' + senderNum + ' - حذف فقط\n🏷️ القروب: ' + gn + '\n💬 ' + String(text).slice(0, 80))).catch(() => {}); } continue; } }
        let lower = cleanCmd(text);
        if (isOwnerSender && (lower === '.سرعة' || lower === '.سرعه')) { let sentTime = m.messageTimestamp ? m.messageTimestamp * 1000 : Date.now(); let latency = Date.now() - sentTime; let procMs = Number(process.hrtime.bigint() - _t0) / 1e6; const _ping = global.__lastPing >= 0 ? global.__lastPing : -1; const _p0 = Date.now(); sock.query({ tag: 'iq', attrs: { to: 's.whatsapp.net', type: 'get', xmlns: 'w:p' }, content: [{ tag: 'ping', attrs: {} }] }, 8000).then(() => { global.__lastPing = Date.now() - _p0; }).catch(() => {});
 let _spd = '⚡ سرعة البوت\n🧠 معالجة داخل البوت: ' + procMs.toFixed(1) + ' ms\n🏓 ping مع واتساب (سيرفرك ↔ واتساب): ' + (_ping >= 0 ? _ping + ' ms' : 'يتقاس، اكتب .سرعة مرة ثانية') + '\n📡 وصول الرسالة: ' + (latency / 1000).toFixed(2) + ' ثانية (±1 ث دقة، لأن واتساب يرسل الوقت بالثواني الكاملة + فرق ساعة الجوال)\n' + BOT_VERSION; if (from !== CONTROL_GROUP) { hideOwnerCommand(from, m); await replyControl(_spd); } else { await sock.sendMessage(from, { text: _spd }); } continue; }
        if (isOwnerSender && lower === '.ping') { if (from !== CONTROL_GROUP) { hideOwnerCommand(from, m); await replyControl('✅ Bot online - ' + BOT_VERSION); } else { await sock.sendMessage(from, { text: '✅ Bot online - ' + BOT_VERSION }); } continue; }
        if (isGroup && from !== CONTROL_GROUP && !isOwnerSender && !isWhiteSender && hasLink(text) && CONFIG.protectLinks) { if (canActOnUser('link-'+senderNum)) { shieldStrike(from).catch(() => {}); let ck = from + '-' + senderLid; let isAdm = adminCache[ck] ? adminCache[ck].isAdmin : false; if (isAdm && STRICT_ADMIN) { fastDelete(from, m.key); continue; } tripleStrikeSilent(from, m, sender); if (blackList.indexOf(senderNum) === -1) { blackList.push(senderNum); saveLists(); } recordBan(senderNum, from, 'رابط'); STATS.linksBlocked++; STATS.kicked++; saveConfig(); let gnameL = await getGroupName(from); notifyOwner('🔗 رابط من +'+senderNum+' - طرد هادي\n🏷️ القروب: '+gnameL+'\n📌 السبب: رابط'); } continue; }
        if (isGroup && from !== CONTROL_GROUP && !isOwnerSender && !isWhiteSender && text) { hunterCheckFast(from, sender, senderNum, senderLid, text); }
        if (isOwnerSender && isGroup && from !== CONTROL_GROUP) {
          const _tmin = parseTimerCmd(text);
          if (_tmin !== null) { const _c0 = m.message.extendedTextMessage ? m.message.extendedTextMessage.contextInfo : null; const _qp0 = _c0 ? (_c0.participantPn || _c0.participant) : null; try { await handleKickTimer(from, m, _c0, _qp0, _tmin, replyControl); } catch(e) { await replyControl('❌ خطأ المؤقت: ' + e.message); } continue; }
          const _qc = normCmdText(text).replace(/^\./, '');
          if (_qc === 'الغاء مؤقت' || _qc === 'الغاء مينت') { let n = 0; for (const e of KT.slice()) if (e.jid === from) { ktRemove(e); n++; } hideOwnerCommand(from, m); await replyControl('🛑 الغيت ' + n + ' مؤقت في: ' + (await getGroupName(from))); continue; }
        }
        if (isOwnerSender && isGroup && from !== CONTROL_GROUP && !lower.startsWith('.') && !text.trim().startsWith('.')) { continue; }
        if (CONFIG.maintenance && !isOwnerSender) continue;
        if (isGroup && trapActive[from] && !isOwnerSender && !m.key.fromMe) { let trap = trapActive[from]; if (Date.now() - trap.time < 15000) { let ctxTrap = m.message.extendedTextMessage ? m.message.extendedTextMessage.contextInfo : null; let isReplyToTrap = ctxTrap && ctxTrap.stanzaId === trap.msgId; if (isReplyToTrap && isBotReplyText(text)) { if (!trapResponses[from]) trapResponses[from] = []; if (trapResponses[from].indexOf(senderNum) === -1) trapResponses[from].push(senderNum); notifyOwner('🪤 وقع في الفخ الصح: ' + senderNum + ' - رد: ' + text.slice(0,80)); } } }
        const isExemptGroup = isGroup && isExempt(from) && from !== CONTROL_GROUP; if (isExemptGroup) { let allow = isOwnerSender && (lower.includes('.الغاء استثناء') || lower === '.استثناءات' || lower === '.ping' || lower === '.سرعة'); if (!allow) continue; }
        if (isGroup && from !== CONTROL_GROUP && isMutedSender && !isOwnerSender && !isWhiteSender) { fastDelete(from, m.key); continue; }
        const ctx = m.message.extendedTextMessage ? m.message.extendedTextMessage.contextInfo : null; const quotedParticipant = ctx ? (ctx.participantPn || ctx.participant) : null; const quotedKey = (ctx && ctx.stanzaId) ? { remoteJid: from, id: ctx.stanzaId, participant: quotedParticipant, fromMe: false } : null;
        const isForward = (m.message.extendedTextMessage && m.message.extendedTextMessage.contextInfo && m.message.extendedTextMessage.contextInfo.isForwarded) || (m.message.imageMessage && m.message.imageMessage.contextInfo && m.message.imageMessage.contextInfo.isForwarded) || (m.message.videoMessage && m.message.videoMessage.contextInfo && m.message.videoMessage.contextInfo.isForwarded) || (m.message.stickerMessage && m.message.stickerMessage.contextInfo && m.message.stickerMessage.contextInfo.isForwarded) || (m.message.documentMessage && m.message.documentMessage.contextInfo && m.message.documentMessage.contextInfo.isForwarded);
        let isAdminSender = false; let isSuperAdminSender = false; if (isGroup && !isOwnerSender) { let cacheKey = from + '-' + senderLid; if (adminCache[cacheKey] !== undefined && Date.now() - adminCache[cacheKey].time < 600000) { isAdminSender = adminCache[cacheKey].isAdmin; isSuperAdminSender = adminCache[cacheKey].isSuper || false; } else { try { let meta = await getMetaFast(from); groupNameCache[from] = meta.subject; let p = meta.participants.find((x) => getNum(x.id) === senderLid || (x.phoneNumber && getNum(x.phoneNumber) === senderNum)); if (p && p.admin) { isAdminSender = true; if (p.admin === 'superadmin') isSuperAdminSender = true; } adminCache[cacheKey] = { isAdmin: isAdminSender, isSuper: isSuperAdminSender, time: Date.now() }; } catch(e) {} } }
        let isRealAdmin = isAdminSender; if (STRICT_ADMIN) isAdminSender = isSuperAdminSender ? true : false;
        if (isOwnerSender) {
          // ===== فحص جهة اتصال بالرد (اول شي قبل اي فحص ثاني) =====
          if (lower === '.فحصخام') {
            try {
              const _q = ctx && ctx.quotedMessage ? unwrapMsg(ctx.quotedMessage) : null;
              if (!_q) { await r('رد على بطاقة جهة اتصال واكتب .فحصخام'); continue; }
              const _cs = _q.contactMessage ? [_q.contactMessage] : (_q.contactsArrayMessage && _q.contactsArrayMessage.contacts ? _q.contactsArrayMessage.contacts : []);
              let _o = '🧪 QUOTED KEYS: ' + Object.keys(_q).join(', ') + '\n';
              if (!_cs.length) _o += '\n(مو بطاقة جهة اتصال)\n' + JSON.stringify(_q, null, 1).slice(0, 2500);
              for (const c of _cs.slice(0, 3)) { const inf = extractVcardFull(c.vcard); _o += '\n📄 vCard:\n' + String(c.vcard || '').slice(0, 1200) + '\n\n🔎 المستخرج: ' + JSON.stringify({ name: inf.name, phone: inf.phone, lid: inf.lid, jid: inf.jid, username: inf.username }) + '\n'; }
              await r(_o);
            } catch (e) { await r('خطأ فحصخام: ' + e.message); }
            continue;
          }
          if (lower === '.فحص' && ctx && ctx.quotedMessage) {
            const _handledCard = await handleFahsContactCardV2(from, ctx, r);
            if (_handledCard) continue;
          }
          if (from !== CONTROL_GROUP && lower.startsWith('.')) hideOwnerCommand(from, m);
          let r = async (txt) => { if (from !== CONTROL_GROUP) { await replyControl(txt); } else { await reply(from, txt); } };
          // ===== v36.1: .درع تشغيل|ايقاف = دخول القروب بموافقة المشرفين فقط =====
          const _shield = normCmdText(text).match(/^\.\s*درع (تشغيل|ايقاف)$/);
          if (_shield) {
            if (!isGroup || from === CONTROL_GROUP) { await r('اكتب الامر داخل القروب المطلوب'); continue; }
            const _on = _shield[1] === 'تشغيل';
            try {
              await sock.groupJoinApprovalMode(from, _on ? 'on' : 'off');
              await r((_on ? '🛡️ موافقة الانضمام مفعلة في: ' : '🔓 موافقة الانضمام متوقفة في: ') + (await getGroupName(from)));
            } catch (e) { await r('❌ ما قدرت (تأكد ان البوت مشرف): ' + e.message); }
            continue;
          }
          // ===== أمر .استرجاع [رقم] =====
          if (groupappeal && /^[.．]?\s*(استرجاع|بلاغ)\s+(\d{1,3}|\d{10,}@g\.us)(\s+.*)?$/i.test(normCmdText(String(text || '')))) {
            try {
              await groupappeal.handleAppealCommand({
                sock,
                from,
                text: String(text || ''),
                reply: async (jid, t) => { await reply(jid, t); }
              });
            } catch (e) { await r('❌ خطأ الاسترجاع: ' + e.message); }
            continue;
          }
          // ===== v36.3: لو bancheck.js فيه handleCommand نستخدمه، وإلا يشتغل الكود اللي تحت =====
          if (bancheck && typeof bancheck.handleCommand === 'function' && /^\.?\s*فحص\s*حساب(?=\s|$)/.test(normCmdText(text))) {
            try {
              initBancheck(); // القوائم ممكن تتغير بعد أوامر الحذف
              // الرد دايماً لقروب التحكم، عشان التقرير ما يوصل للشخص المفحوص
              await bancheck.handleCommand({ sock, from, msg: m, text, ctx, quotedParticipant, reply: async (jid, t) => { await r(t); } });
            } catch (e) { await r('❌ خطأ فحص الحساب: ' + e.message); }
            continue;
          }
          // ===== v36.2: .فحص حساب (منشن / رد / رقم / داخل الخاص) =====
          if (/^[.．]\s*فحص[_\s]*حساب(?=\s|$)/i.test(String(text || '').trim())) {
            try {
              const _tagged = (ctx && ctx.mentionedJid && ctx.mentionedJid[0]) || (ctx && ctx.quotedMessage && quotedParticipant) || '';
              let _id = _tagged ? getNum(_tagged) : (extractAllNumbers(text)[0] || '');
              if (!_id && !isGroup) _id = getNum(m.key.remoteJidAlt || m.key.senderPn || from);
              if (!_id) { await r('منشن الشخص او رد عليه، او اكتب رقمه، او اكتب الامر داخل الخاص معه'); continue; }
              let _num = lidMap[_id] || _id;
              if (isHiddenNum(_num)) { const _idn = await resolveIdentity(_num); if (_idn.phone) _num = _idn.phone; }
              const _hidden = isHiddenNum(_num);
              const _ban = getBanInfo(_num) || getBanInfo(_id);
              let _o = '『 🔎 فحص حساب 』\n\n📱 ' + (_hidden ? 'الرقم مخفي (المعرف: ' + _num + ')' : 'الرقم: +' + _num);
              if (!_hidden) {
                const _wa = await sock.onWhatsApp(_num + '@s.whatsapp.net').catch(() => null);
                if (_wa) _o += '\n📲 مسجل في واتساب: ' + (_wa.length && _wa[0].exists ? 'نعم' : 'لا');
                if (bancheck) {
                  const _res = await bancheck.checkStatus(_num);
                  const _info = _res.ok ? bancheck.interpret(_res.raw) : null;
                  if (_info && _info.verdict !== 'unknown') _o += '\n📊 الحالة: ' + _info.label;
                }
              }
              _o += '\n\n📂 سجله عند البوت:';
              _o += _ban ? '\n🏷️ انطرد من: ' + _ban.group + '\n📌 السبب: ' + _ban.reason + '\n🕒 ' + new Date(_ban.time).toISOString().slice(0, 10) : '\n✅ ما عنده طرد مسجل';
              _o += '\n🚫 القائمة السوداء: ' + (isBlack(_num) || isBlack(_id) ? 'نعم' : 'لا');
              _o += '\n🤖 قائمة البوتات: ' + (isKnownBotNum(_num) || isKnownBotNum(_id) ? 'نعم' : 'لا');
              _o += '\n\nℹ️ التقييد وعدد البلاغات لا يظهرها واتساب لاي طرف';
              await r(_o);
            } catch (e) { await r('❌ خطأ فحص الحساب: ' + e.message); }
            continue;
          }
          if (from === CONTROL_GROUP) {
            if (lower === '.قروبات') { try { await sendGroupsList(r); } catch(e) { await r('❌ خطأ: ' + e.message); } continue; }
            const _pn = parseNumbered(text);
            if (_pn) { await handleTargetedCmd(_pn.idx, _pn.cmd, r); continue; }
            if (lower === '.فحص' && !(ctx && ((ctx.mentionedJid && ctx.mentionedJid.length) || ctx.quotedMessage))) { scanAllGroups(r).catch(() => {}); continue; }
            if (normCmdText(text).replace(/^\./, '') === 'قبول' || normCmdText(text).replace(/^\./, '') === 'قبول الكل') { acceptAllGroups(r).catch((e) => r('❌ خطأ قبول: ' + e.message)); continue; }
          }
          if (isGroup && from !== CONTROL_GROUP) { const _lo = lower.replace(/[أإ]/g, 'ا'); if (_lo === '.حماية ادمن' || _lo === '.الغاء حماية ادمن') { const _on = _lo === '.حماية ادمن'; await setAdminProtect(from, _on); await r((_on ? '🔒 تم تفعيل حماية الادمن في: ' : '🔓 تم ايقاف حماية الادمن في: ') + (await getGroupName(from))); continue; } }
          if (lower === '.ستيكر صوت' || lower.startsWith('.ستيكر صوت ') || lower === '.st' || lower.startsWith('.st ')) { try { await handleSoundStickerCmd(from, senderNum, text, ctx, quotedParticipant, r); } catch(e) { await r('❌ خطأ ستيكر صوت: ' + e.message); } continue; }
          if (lower === '.ملصق' || lower === '.sticker' || lower === '.ملصق صوتي') {
            try{
              let targetMsg = null; let isVid = false; let isImg = false;
              if (ctx && ctx.quotedMessage) { let q = ctx.quotedMessage; if (q.videoMessage) { targetMsg = { key: { remoteJid: from, id: ctx.stanzaId, participant: quotedParticipant }, message: q }; isVid = true; } else if (q.imageMessage) { targetMsg = { key: { remoteJid: from, id: ctx.stanzaId, participant: quotedParticipant }, message: q }; isImg = true; } }
              if (!targetMsg && (isVideo || isImage)) { targetMsg = m; isVid = isVideo; isImg = isImage; }
              if (!targetMsg) { await r('رد على فيديو واكتب .ملصق\nولا ابعت فيديو ومعاه .ملصق'); continue; }
              await r('🔊 نصمم الملصق بطول الفيديو كامل... ثواني');
              let buf = await downloadMediaMessage(targetMsg, 'buffer', {});
              if (isVid) {
                let vp = '/tmp/vid_' + Date.now() + '.mp4'; fs.writeFileSync(vp, buf);
                try {
                  if (SOUND_LIB && SOUND_LIB.sendSoundSticker) { await withTimeout(SOUND_LIB.sendSoundSticker(sock, from, { filePath: vp, useVideoAudio: true, fit: 'cover', packName: STICKER_CREDIT.name, publisher: STICKER_CREDIT.publisher }), 600000, 'السيرفر بطيء والملصق احتاج اكثر من 10 دقايق - جرّب مقطع اقصر'); }
                  else { let stickerBytes = await makeSoundStickerAsSticker(buf); await sock.sendMessage(from, { sticker: stickerBytes }); }
                } finally { try { fs.unlinkSync(vp); } catch(e){} }
              } else { let webp = await makeNormalSticker(buf, false); await sock.sendMessage(from, { sticker: webp }); }
              await r('✅ تم - الملصق بطول الفيديو كامل 🔊');
            }catch(e){ await r('❌ خطأ في التصميم: ' + e.message); }
            continue;
          }
          if (lower === '.ملصق عادي') { try{ let targetMsg = null; let isVid = false; if (ctx && ctx.quotedMessage) { let q = ctx.quotedMessage; if (q.videoMessage) { targetMsg = { key: { remoteJid: from, id: ctx.stanzaId, participant: quotedParticipant }, message: q }; isVid = true; } else if (q.imageMessage) { targetMsg = { key: { remoteJid: from, id: ctx.stanzaId, participant: quotedParticipant }, message: q }; } } if (!targetMsg && (isVideo || isImage)) { targetMsg = m; isVid = isVideo; } if (!targetMsg) { await r('رد على فيديو / صورة واكتب .ملصق عادي'); continue; } let buf = await downloadMediaMessage(targetMsg, 'buffer', {}); let webp = await makeNormalSticker(buf, isVid); await sock.sendMessage(from, { sticker: webp }); }catch(e){ await r('خطأ: '+e.message); } continue; }
          if (from === CONTROL_GROUP) {
            let _d = lower.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
            if (_d === '.فحص كلي' || _d === '.فحص القروبات') { try { await sendGroupsList(r); } catch(e) { await r('خطأ: ' + e.message); } continue; }
            let _pm = _d.match(/^\.?(?:فحص\s*)?(\d{1,3})(?:\s*فحص)?$/);
            if (false && _pm) { try { await fahsGroupByNumber(parseInt(_pm[1]), r); } catch(e) { await r('خطأ فحص: ' + e.message); } continue; }
          }
          { let _numD = lower.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\u061c\u00a0]/g, ' ').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
            let _numM = _numD.match(/^\s*\.?\s*فحص\s*(\+?[\d][\d\s\-()]{5,24})\s*$/);
            if (_numM && _numM[1].replace(/\D/g, '').length >= 7 && _numM[1].replace(/\D/g, '').length <= 15) {
              try {
                let num = _numM[1].replace(/\D/g, '').replace(/^0+(?=\d)/, '');
                let jid = num + '@s.whatsapp.net';
                let chk = await sock.onWhatsApp(jid).catch(() => null);
                if (!chk || !chk.length || !chk[0].exists) { await r('❌ هذا الرقم +' + num + ' غير موجود على واتساب'); } else {
                  let rep = await deviceReport(from, chk[0].jid);
                  await sock.sendMessage(from !== CONTROL_GROUP ? CONTROL_GROUP : from, rep);
                }
              } catch (e) { await r('❌ خطأ فحص الرقم: ' + e.message); }
              continue;
            }
          }
          if (lower === '.يوزر') { try { if (!isGroup) { await r('في القروب بس'); continue; } await sock.sendMessage(CONTROL_GROUP, await usernameReport(from)); } catch(e) { await r('خطأ فحص اليوزر: ' + e.message); } continue; }
          if (lower === '.فحص' || lower.startsWith('.فحص @')) { try { if (!isGroup) { await r(await doFahsNew(from)); continue; } let target = (ctx && ctx.mentionedJid && ctx.mentionedJid[0]) || (ctx && ctx.quotedMessage && ctx.participant) || null; const um = !target && text.match(/@([A-Za-z0-9._]*[A-Za-z][A-Za-z0-9._]*)/); if (um) { target = await findByUsername(um[1], from); if (!target) { await r('❓ ما قدرت أعرف صاحب اليوزر @' + um[1]); continue; } } let rep = await deviceReport(from, target); await sock.sendMessage(from !== CONTROL_GROUP ? CONTROL_GROUP : from, rep); } catch(e) { await r('خطأ فحص: '+e.message); } continue; }
          if (lower === '.فحص عميق' || lower === '.فحص الكل') { if (!isGroup) { await r('في القروب بس'); continue; } await runAutoTrapCheck(from); continue; }
          if (lower === '.طرد البوتات تشغيل' || lower === '.طرد البوتات ايقاف' || lower === '.طرد البوتات') { if (/تشغيل/.test(lower)) { AUTO_KICK_BOT = true; saveLists(); } else if (/ايقاف/.test(lower)) { AUTO_KICK_BOT = false; saveLists(); } await r('🤖 الطرد التلقائي لمن يربط بوت/جهاز (غير مبيض وغير مشرف): ' + (AUTO_KICK_BOT ? 'ON ✅' : 'OFF ⛔') + '\n(.طرد البوتات تشغيل / ايقاف)'); continue; }
          if (lower === '.طرد فوري تشغيل') { INSTANT_KICK_LINKED = true; saveLists(); await r('⚡ الطرد الفوري عند ربط جهاز: ON (بدون قفل او تأكيد)'); continue; }
          if (lower === '.طرد فوري ايقاف') { INSTANT_KICK_LINKED = false; saveLists(); await r('🔒 رجعنا وضع القفل + التأكيد اليدوي'); continue; }
          if (lower === '.وضع صارم') { STRICT_ADMIN = true; saveLists(); adminCache = {}; await r('👑 الوضع الصارم ON'); continue; }
          if (lower === '.وضع عادي') { STRICT_ADMIN = false; saveLists(); adminCache = {}; await r('👑 الوضع العادي'); continue; }
          if (lower === '.وضع استقبال') { ACCEPT_MODE = true; await r('🍷 استقبال ON'); continue; }
          if (lower === '.الغاء استقبال') { ACCEPT_MODE = false; await r('🍷 استقبال OFF'); continue; }
          if (normCmdText(text).replace(/^\./, '') === 'اسماء') { await r('📇 اسماء محفوظة: ' + Object.keys(NAMES).length + '\n🔗 ارقام مربوطة بمعرفاتها: ' + Object.keys(lidMap).length + '\n(تزيد كل ما كتب الاعضاء في القروبات)'); continue; }
          if (normCmdText(text).replace(/^\./, '') === 'فتح الكل') { let _n = 0; for (const jid of Object.keys(DEV_LOCKED)) { try { isLocked[jid] = false; clearTimeout(lockTimer[jid]); await sock.groupSettingUpdate(jid, 'not_announcement'); delete DEV_LOCKED[jid]; _n++; } catch(e) {} } await r('🔓 فتحت ' + _n + ' قروب'); continue; }
          if (isGroup && from !== CONTROL_GROUP && (normCmdText(text).replace(/^\./, '') === 'قبول' || normCmdText(text).replace(/^\./, '') === 'قبول الكل')) { try { const x = await acceptJoinRequests(from); await r('📂 ' + (await getGroupName(from)) + '\n' + (x.err ? '❌ ' + x.err : (x.total ? '✅ قبلت ' + x.ok + ' من ' + x.total + (x.rejected ? ' | رفضت (بلاك) ' + x.rejected : '') : 'ما فيه طلبات انضمام معلقة'))); } catch(e) { await r('❌ خطأ قبول: ' + e.message); } continue; }
          if (normCmdText(text).indexOf('.انذار الاجهزة') === 0) { const _q = normCmdText(text); if (_q.indexOf('ايقاف') !== -1) LINK_ALERT = false; else if (_q.indexOf('تشغيل') !== -1) LINK_ALERT = true; saveLinkAlert(); await r('🚨 انذار الاجهزة المرتبطة عند الدخول: ' + (LINK_ALERT ? 'مفعّل ✅' : 'متوقف ⛔') + '\n(.انذار الاجهزة تشغيل / ايقاف)'); continue; }
          if (lower === '.منشن') { if (!isGroup) { await r('في القروب بس'); continue; } try { let meta = await sock.groupMetadata(from); groupNameCache[from] = meta.subject; let mentions = meta.participants.map(p => p.id); await sock.sendMessage(from, { text: '📢 منشن الكل\n' + meta.participants.map(p => '@' + getNum(p.id)).join(' '), mentions: mentions }); /* مهم: رقم النص = نفس رقم المعرّف (lid او رقم) عشان واتساب يعرضه اسم اخضر */ } catch(e) { await r('خطأ'); } continue; }
          if (lower === '.معلومات') { if (!isGroup) { await r('في القروب بس'); continue; } let meta = await sock.groupMetadata(from); groupNameCache[from] = meta.subject; await r('🏷️ الاسم: ' + meta.subject + '\n👥 العدد: ' + meta.participants.length + '\n👑 الادمن: ' + meta.participants.filter(p => p.admin).length); continue; }
          if (lower === '.صيانة') { let chk = checkBotFiles(); let msg = '🔧 فحص الأوامر - .صيانة\n\n✅ تم فحص البوت\n📁 إجمالي الملفات: '+chk.total+'\n⚠️ تم العثور على '+chk.issues.length+' مشكلة\n\n'; if(chk.issues.length) msg += chk.issues.map((x,i)=>(i+1)+'. '+x+'\n').join(''); else msg += 'مافيش مشاكل ✅\n'; await r(msg); continue; }
          if (lower.startsWith('.صيانة')) { CONFIG.maintenance = lower.includes('تشغيل'); saveConfig(); await r('🛠️ الصيانة: '+(CONFIG.maintenance?'تشغيل ✅':'ايقاف ❌')); continue; }
          if (lower === '.احصائيات') { let up = ((Date.now()-STATS.startTime)/3600000).toFixed(1); await r('📊 الاحصائيات 📊\n🦵 طرد: '+STATS.kicked+'\n🚫 حظر: '+STATS.banned+'\n🔗 روابط: '+STATS.linksBlocked+'\n📞 جهات: '+STATS.contactsBlocked+'\n⏰ شغال: '+up+' ساعة'); continue; }
          if (lower === '.حالة' || lower === '.status') { await r('🛡 Anti-Bot Hunter v33.2\n\n✅ .فحص جديد - حساب + اجهزة مرتبطة\n✅ .الغاء حظر يخدم - مع اسم القروب + السبب\n✅ ملصق بطول الفيديو كامل - .ملصق\n✅ روابط - طرد هادي\n\nالحالة: يعمل - ' + BOT_VERSION); continue; }
          if (lower === '.ايدي') { await r('🆔 ID:\n' + from); continue; }
          if (lower === '.امان') { if (!isGroup) { await r('في القروب بس'); continue; } await enableAman(from); continue; }
          if (lower === '.الغاء امان') { if (!isGroup) { await r('في القروب بس'); continue; } await disableAman(from); continue; }
          if (lower.startsWith('.تأكيد')) { let nums = getTargets(text, ctx, quotedParticipant); let expanded = await expandTargets(nums, from); for (let n of expanded) { let pend = pendingBotConfirm[n]; if (!pend) continue; let ok = await kickAndRename(pend.jid, pend.senderJid); if (ok) { if (blackList.indexOf(n) === -1) blackList.push(n); recordBan(n, pend.jid, pend.reasons || 'بوت محتمل'); if (knownBots.indexOf(n) === -1) knownBots.push(n); saveLists(); delete pendingBotConfirm[n]; await r('✅ طردت ' + n); } } continue; }
          if (lower.startsWith('.تجاهل')) { let nums = getTargets(text, ctx, quotedParticipant); let expanded = await expandTargets(nums, from); for (let n of expanded) { delete pendingBotConfirm[n]; if (whiteList.indexOf(n) === -1) whiteList.push(n); } saveLists(); await r('🤍 تجاهلته'); continue; }
          if (lower === '.فخ') { if (!isGroup) { await r('في القروب بس'); continue; } let trapText = '.فحص_وهمي_' + Math.floor(Math.random()*9999); let sentTrap = await sock.sendMessage(from, { text: trapText }); trapActive[from] = { time: Date.now(), probe: trapText, msgId: sentTrap.key.id }; trapResponses[from] = []; await replyControl('🪤 فخ صح: ' + trapText + ' في ' + from); continue; }
          if (/^\.هوي[هة](\s|$)/.test(lower)) {
            try {
              let nums = getTargets(text, ctx, quotedParticipant).slice(0, 5);
              if (!nums.length) { await r('رد على رسالته او منشنه او اكتب الرقم: .هوية'); continue; }
              const done = new Set(); const mentions = []; let out = [];
              for (let n of nums) {
                let lid = n; for (const k in lidMap) if (lidMap[k] === n) lid = k;
                if (done.has(lid)) continue; done.add(lid);
                const info = await resolveIdentity(lid); const hid = !info.phone;
                if (hid) mentions.push(lid + '@lid');
                const ph = info.phone || '';
                out.push('🪪 هوية ' + (hid ? '@' + lid : '+' + ph) + '\n🆔 المعرّف الداخلي: ' + lid + (hid ? ' (مو رقم هاتف)' : '') + '\n📞 الرقم: ' + (ph ? '+' + ph : 'مخفي (واتساب ما يعطيه للبوت)') + '\n👤 الاسم: ' + (info.name || 'غير معروف - اضغط المنشن يظهر لك') + (info.username ? '\n🔖 اليوزر: @' + info.username : '') + '\n📂 القروبات: ' + (info.groups.length ? info.groups.slice(0, 8).join(' ، ') : 'ما لقيته في قروباتي') + '\n🚫 بلاك: ' + ((isBlack(lid) || (ph && isBlack(ph))) ? 'ايه' : 'لا') + ' | 🤍 بيضاء: ' + ((isWhite(lid) || (ph && isWhite(ph))) ? 'ايه' : 'لا') + ' | 🤖 بوت معروف: ' + ((isKnownBotNum(lid) || (ph && isKnownBotNum(ph))) ? 'ايه' : 'لا'));
              }
              await sock.sendMessage(CONTROL_GROUP, { text: out.join('\n\n'), mentions });
            } catch(e) { await r('❌ خطأ هوية: ' + e.message); }
            continue;
          }
          if (lower === '.سجل') { let nums = getTargets(text, ctx, quotedParticipant); let expanded = await expandTargets(nums, from); if (!expanded.length) { await r('رد عليه واكتب .سجل'); continue; } let info = getBanInfo(expanded[0]); await r('🔍 كشف ' + expanded[0] + '\nبوت: ' + (knownBots.includes(expanded[0]) ? 'ايه 🤖' : 'لا 🤍') + (info ? '\n🏷️ انطرد من: '+info.group+'\n📌 السبب: '+info.reason : '\n📌 ما انطردش قبل')); continue; }
          if (lower === '.قائمة بوتات' || lower === '.بوتات') { await r('🤖 بوتات:\n' + (knownBots.length ? knownBots.join('\n') : 'فاضية')); continue; }
          if (lower.includes('.بوت اضافة')) { let nums = getTargets(text, ctx, quotedParticipant); let expanded = await expandTargets(nums, from); for (let n of expanded) { if (knownBots.indexOf(n) === -1) knownBots.push(n); } saveLists(); await r('✅ ضفت للبوتات'); continue; }
          if (lower.includes('.بوت حذف')) { let nums = getTargets(text, ctx, quotedParticipant); let expanded = await expandTargets(nums, from); for (let n of expanded) knownBots = knownBots.filter(x => x !== n); saveLists(); await r('✅ نحيت'); continue; }
          if (lower === '.داتا') { try { if (!isGroup) { await r('في القروب بس'); continue; } let meta = await sock.groupMetadata(from); let target = null; if (quotedParticipant) target = meta.participants.find(x => getNum(x.id) === getNum(quotedParticipant)); if (!target) { await r('رد عليه واكتب .داتا'); continue; } await r('📊 DATA:\n' + JSON.stringify(target, null, 2).slice(0, 3000)); let rev = await revealPhone(target, ctx, quotedParticipant); await r('📞 الرقم: ' + (rev.hidden ? 'مخفي 🕵️' : rev.phone)); } catch(e) { await r('خطأ: ' + e.message); } continue; }
          if (lower === '.بصمة') { try{ if (!isGroup) { await r('في القروب بس'); continue; } if (!ctx || !ctx.stanzaId) { await r('رد عليه واكتب .بصمة'); continue; } let meta = await sock.groupMetadata(from); let target = meta.participants.find(x => getNum(x.id) === getNum(quotedParticipant) || (x.phoneNumber && getNum(x.phoneNumber) === getNum(quotedParticipant))); if (!target) { await r('ما لقيتاش في القروب'); continue; } let qId = ctx.stanzaId || ''; let qText = (ctx.quotedMessage && ctx.quotedMessage.conversation) || (ctx.quotedMessage && ctx.quotedMessage.extendedTextMessage && ctx.quotedMessage.extendedTextMessage.text) || ''; let calc = await calcBotPercentNew(target, qText, qId, target, meta); let rev = await revealPhone(target, ctx, quotedParticipant); let devCount = countDevicesForPhone(meta, target.lid || target.id); let devices = getRealDevices(meta, target.lid || target.id); let hasLinked = devices.some(p => (p.id||'').includes(':')) || devCount > 1; let linkedTxt = hasLinked ? 'ايه ✅ - مؤكد - '+devCount+' اجهزة' : 'لا ❌ - ما فيش دليل'; if (!hasLinked && devCount === 1) linkedTxt = 'مش معروف 🤷 - بروحه في القروب، واتساب يخفي الجهاز'; let verdict = isOwner(rev.hidden ? getNum(target.id) : rev.phone) ? '👑 هذا انت' : (hasLinked ? '⚠️ بوت محتمل - احترز منه - '+devCount+' اجهزة' : calc.percent >= 80 ? '⚠️ بوت محتمل' : calc.percent >= 40 ? '👀 مشبوه - راقبه' : '🤍 بنادم - نظيف'); await r('👣 بصمة: +'+(rev.hidden ? getNum(target.id) : rev.phone)+'\n🆔 LID: '+getNum(target.lid || target.id)+'\n📱 اجهزة في القروب: '+devCount+'\n📱 جهاز مرتبط: '+linkedTxt+'\n🤖 في قايمة البوتات: '+(calc.isBotNum ? 'ايه ✅' : 'لا ❌')+'\n📊 نسبة البوت: '+(hasLinked ? 85 : calc.percent)+'%\n📌 السبب: '+(calc.reasons.join(' + ')|| (hasLinked ? 'جهاز مرتبط مؤكد' : 'مافيش دليل'))+'\n\n'+verdict); if ((hasLinked || calc.percent >= 60)) { let ph = rev.hidden ? getNum(target.id) : rev.phone; pendingBotConfirm[ph] = { jid: from, senderJid: target.id, score: hasLinked ? 85 : calc.percent, reasons: calc.reasons.join(' + '), time: Date.now() }; } }catch(e){ await r('خطأ بصمة: '+e.message); } continue; }
          if (lower.startsWith('.') && lower.includes('كتم') && /الغاء|إلغاء|الغي|إلغي|فك|شيل/.test(lower)) {
            const showMuted = () => mutedList.length ? '\n\n🔇 المكتومين:\n' + mutedList.map(n => '• ' + n).join('\n') : '\n\nما فيه مكتومين';
            if (/كتم\s+(الكل|الجميع)/.test(lower)) { const c = mutedList.length; mutedList = []; saveLists(); await r('✅ لغيت الكتم عن الكل (' + c + ')'); continue; }
            let nums = getTargets(normCmdText(text), ctx, quotedParticipant); let expanded = await expandTargets(nums, from);
            if (!expanded.length) { await r('منشن الشخص او حط رقمه: .الغاء كتم 9627xxxxxxxx\n(او .الغاء كتم الكل)' + showMuted()); continue; }
            // رقم محلي يبدأ بصفر (07...) نطابقه مع نهاية الرقم المكتوم
            const local = expanded.filter(n => n.startsWith('0')).map(n => n.replace(/^0+/, '')).filter(n => n.length >= 8);
            const found = mutedList.filter(x => expanded.includes(x) || local.some(n => x.endsWith(n)));
            if (!found.length) { await r('⚠️ هذا الشخص مش موجود بالمكتومين' + showMuted()); continue; }
            const all = await expandTargets(found, from);
            mutedList = mutedList.filter(x => !expanded.includes(x) && !all.includes(x)); saveLists();
            await r('✅ تم الغاء الكتم'); continue;
          }
          if (lower.startsWith('.') && lower.includes('كتم')) { let nums = getTargets(text, ctx, quotedParticipant); let expanded = await expandTargets(nums, from); if (!expanded.length) { await r('رد على الشخص او منشنه او حط رقمه: .كتم'); continue; } for (let n of expanded) { if (mutedList.indexOf(n) === -1) mutedList.push(n); } saveLists(); await r('📡 تم كتم'); continue; }
          if (lower === '.استثناء') { if (!isGroup) { await r('في القروب بس'); continue; } if (!isExempt(from)) { exemptGroups.push(from); saveLists(); } await r('🛡️ تم استثناء'); continue; }
          if (lower === '.الغاء استثناء') { exemptGroups = exemptGroups.filter(x => x !== from); saveLists(); await r('✅ لغيت استثناء'); continue; }
          if (lower === '.استثناءات') { await r('🛡️ المستثناة:\n' + (exemptGroups.length ? exemptGroups.join('\n') : 'فاضية')); continue; }
          if (lower === '.تشخيص') { try { await tashkheesAll(r); } catch(e) { await r('خطأ تشخيص: ' + e.message); } continue; }
          if (lower === '.ادوات') { await r([
            '🍷 ادوات البوت 🍷','',
            '🔍 الفحص:',
            '.قروبات ثم 4 .فحص (او 4 فحص) - .فحص لحاله = كل القروبات','.منشن 4 (او 4 .منشن) = يمنشن كل اعضاء القروب رقم 4','.فحص 9647xxxxxxx (فحص رقم مباشرة بدون منشن)','.قبول (قبول كل طلبات الانضمام: في القروب او 4 .قبول او .قبول لكل القروبات)','.انذار الاجهزة تشغيل|ايقاف','.فتح الكل (يفتح القروبات اللي انقفلت بسبب ربط جهاز) / 4 .فتح / 4 .قفل','.5 مينت (منشن او رد على شخص: يبدأ المؤقت لما يقرأ ويطرده - اقصى 30) / .الغاء مؤقت','.فحص عميق','.فحص كلي / .فحص القروبات (في لوحة التحكم)','.فحصخام (رد على جهة اتصال)','4 .امان / 4 .الغاء امان / 4 .معلومات / 4 .الغاء استثناء','.فحص @شخص','.فحص الكل','.تشخيص (بلاك داخل قروباتك)','.هوية (رد/منشن/رقم: يجيب الرقم او الاسم واليوزر حتى لو مخفي)','.كشف (kashf: منشن/رد/بطاقة -> رقمه الحقيقي)','.سجل (رد: هل انطرد قبل وليش)','.فخ','.بصمة','.داتا','',
            '🛡️ الحماية:',
            '.امان / .الغاء امان','.وضع صارم / .وضع عادي','.وضع استقبال / .الغاء استقبال','.حماية المشرفين تشغيل|ايقاف','.حماية التهديد تشغيل|ايقاف','.تهديد اضف|حذف|قائمة','.قفل الروابط / .فتح الروابط','.قفل / .فتح / .سكر','.تأكيد / .تجاهل','.طرد البوتات تشغيل|ايقاف','.طرد فوري تشغيل|ايقاف','.حماية ادمن / .الغاء حماية ادمن','',
            '📋 القوائم:',
            '.ابيض / .الغاء ابيض','.حظر / .الغاء حظر','.بيضاء','.بلاك','.بوتات / .قائمة بوتات','.قروبات = قائمة القروبات | 4 .فحص | 4 .استثناء | 4 .حماية ادمن (من لوحة التحكم)','.فحص (في لوحة التحكم) = كل البوتات في كل القروبات','.بوت اضافة / .بوت حذف','.كتم (رد/منشن/رقم)','.الغاء كتم / .فك كتم (منشن او رقم) / .الغاء كتم الكل','.استثناء / .الغاء استثناء / .استثناءات','.حذف ابيض / .حذف بلاك / .حذف القوائم','.قائمة','',
            '👥 الاعضاء:',
            '.طرد','.منشن','.ايدي','.معلومات','.اسماء (عدد الاسماء والارقام المحفوظة)','حذف20 (رد/منشن: يحذف اخر 20 رسالة له)','',
            '🎨 الملصقات:',
            '.ملصق (رد على فيديو: ملصق بطول الفيديو كامل)','.ملصق عادي','.ملصق صوتي / .sticker','.ستيكر صوت / .st اسم | ناشر','.حقوق (رد على ملصق: يرجع لك بحقوقك) / .حقوق الاسم | الناشر','',
            '💾 النظام:',
            '.نسخة احتياطية / .استرجاع (رد على الملف)','.احصائيات','.حالة','.صيانة','.صيانة تشغيل|ايقاف','.ادوات','.سرعة','.ping','.حذف'
          ].join('\n')); continue; }
          if (lower === '.بيضاء') { await r('🤍 البيضاء 🤍\n' + (whiteList.length ? whiteList.map(n => '• +' + n).join('\n') : 'فاضية')); continue; }
          if (lower === '.نسخة احتياطية' || lower === '.نسخه احتياطيه' || lower === '.backup') { try { await doBackup(r); } catch(e) { await r('❌ خطأ نسخ: ' + e.message); } continue; }
          if (lower === '.استرجاع') { try { await doRestore(from, ctx, quotedParticipant, r); } catch(e) { await r('❌ خطأ استرجاع: ' + e.message); } continue; }
          if (lower.startsWith('.حماية المشرفين')) { if (lower.indexOf('ايقاف') !== -1 || lower.indexOf('إيقاف') !== -1) PROTECT_ADMINS = false; else if (lower.indexOf('تشغيل') !== -1) PROTECT_ADMINS = true; savePROTECT(); await r('🛡️ حماية المشرفين: ' + (PROTECT_ADMINS ? 'مفعّلة ✅' : 'متوقفة ⛔') + '\n(.حماية المشرفين تشغيل / ايقاف)'); continue; }
          if (lower.startsWith('.حماية التهديد')) { if (lower.indexOf('ايقاف') !== -1 || lower.indexOf('إيقاف') !== -1) THREAT_ON = false; else if (lower.indexOf('تشغيل') !== -1) THREAT_ON = true; saveThreat(); await r('⚠️ حماية كلمات التهديد: ' + (THREAT_ON ? 'مفعّلة ✅' : 'متوقفة ⛔') + '\nكلمات إضافية: ' + THREAT_CUSTOM.length + '\n(.حماية التهديد تشغيل / ايقاف)\n(.تهديد اضف كلمة | .تهديد حذف كلمة | .تهديد قائمة)'); continue; }
          if (lower.startsWith('.تهديد')) { let _a = text.replace(/^\s*\.?تهديد\s*/, '').trim(); if (/^(اضف|أضف|add)\s+/i.test(_a)) { let w = _a.replace(/^(اضف|أضف|add)\s+/i, '').trim().toLowerCase(); if (w && THREAT_CUSTOM.indexOf(w) === -1) THREAT_CUSTOM.push(w); saveThreat(); await r('✅ أضفت: ' + w); } else if (/^(حذف|احذف|del)\s+/i.test(_a)) { let w = _a.replace(/^(حذف|احذف|del)\s+/i, '').trim().toLowerCase(); THREAT_CUSTOM = THREAT_CUSTOM.filter((x) => x !== w); saveThreat(); await r('🗑️ حذفت: ' + w); } else { await r('⚠️ كلمات التهديد الإضافية (' + THREAT_CUSTOM.length + '):\n' + (THREAT_CUSTOM.join('\n') || 'لا يوجد') + '\n\nالكلمات الإضافية = حذف + طرد'); } continue; }
          if (lower.startsWith('.حقوق')) {
            let _c = text.replace(/^\s*\.?حقوق\s*/, '').trim();
            let _qq = ctx && ctx.quotedMessage ? ctx.quotedMessage : null;
            if (_qq) _qq = (_qq.ephemeralMessage && _qq.ephemeralMessage.message) || (_qq.viewOnceMessage && _qq.viewOnceMessage.message) || _qq;
            const _snd = _qq && _qq.audioStickerMessage && _qq.audioStickerMessage.message && _qq.audioStickerMessage.message.stickerMessage; // ملصق صوتي
            if (_qq && (_qq.stickerMessage || _snd)) {
              let _wp = '', _ap = '';
              try {
                let pr = _c ? _c.split('|') : null; let nm = pr ? pr[0].trim() : STICKER_CREDIT.name; let pb = pr ? (pr[1] || pr[0]).trim() : STICKER_CREDIT.publisher;
                const _key = { remoteJid: from, id: ctx.stanzaId, participant: quotedParticipant };
                const sm = _qq.stickerMessage || _snd;
                // نلقى الصوت: من الهيكل المعروف، او من داخل الستيكر، او نبحث في البايتات الخام (أي مكان)
                let _aud = (_snd && _snd.audioMessage) || (_qq.stickerMessage && _qq.stickerMessage.audioMessage) || null;
                const _raw = _qq.__raw || (SOUND_LIB && SOUND_LIB.getQuotedRaw ? SOUND_LIB.getQuotedRaw(ctx.stanzaId) : null);
                if (!_aud && SOUND_LIB && SOUND_LIB.findAudioMessage && _raw) _aud = SOUND_LIB.findAudioMessage(_raw);
                // الملصق المقتبس ياتي مختصر بدون صوت: نرجع للصوت اللي حفظناه وقت وصول الملصق الاصلي (بنفس بصمة الملف)
                if (!_aud && SOUND_LIB && SOUND_LIB.getAudioBySha && _qq.stickerMessage) _aud = SOUND_LIB.getAudioBySha(_qq.stickerMessage.fileSha256);
                if (!_aud) { try { const ds = (SOUND_LIB && SOUND_LIB.describeRaw && _raw) ? SOUND_LIB.describeRaw(_raw) : 'ما وصلني الملصق الخام'; console.log('حقوق: ما لقيت صوت بالملصق. البنية:', ds); replyControl('ℹ️ ما لقيت صوت لهذا الملصق (البوت يحفظ الصوت لما يوصله الملصق وهو شغّال؛ لو انرسل قبل التشغيل او ما وصل البوت ما يعرف صوته). بنيته: ' + ds + ' | رسائل مجهولة وصلت: ' + ((SOUND_LIB.getUnknownLog && SOUND_LIB.getUnknownLog().join(' || ')) || '-')).catch(() => {}); } catch (_) {} }
                let sb = await downloadMediaMessage({ key: _key, message: { stickerMessage: sm } }, 'buffer', {});
                if (_aud && SOUND_LIB && SOUND_LIB.sendSoundSticker) {
                  _wp = '/tmp/hq_' + Date.now() + '.webp'; fs.writeFileSync(_wp, sb);
                  try { await SOUND_LIB.sendSoundSticker(sock, from, { filePath: _wp, audioMessage: _aud, packName: nm, publisher: pb }); }
                  catch (e1) {
                    if (!_aud) throw e1;
                    console.log('حقوق صوتي: اعادة استخدام الصوت فشلت، ننزّله:', e1.message);
                    const ab = await downloadMediaMessage({ key: _key, message: { audioMessage: _aud } }, 'buffer', {});
                    _ap = '/tmp/hq_' + Date.now() + '.ogg'; fs.writeFileSync(_ap, ab);
                    await SOUND_LIB.sendSoundSticker(sock, from, { filePath: _wp, audioPath: _ap, packName: nm, publisher: pb });
                  }
                } else {
                  let stamped = (SOUND_LIB && SOUND_LIB.addStickerExif) ? SOUND_LIB.addStickerExif(sb, nm, pb) : sb;
                  const _cx = (SOUND_LIB && SOUND_LIB.getStickerContextRaw && _raw) ? SOUND_LIB.getStickerContextRaw(_raw) : null; // بيانات الملصق الاصلية (قد تحمل علامة الصوت)
                  try { replyControl('🔎 تشخيص ملصق | exif: ' + (SOUND_LIB.readExifJson(sb) || 'لا') + ' | ctx: ' + (_cx ? _cx.toString('hex') : 'لا')).catch(() => {}); } catch (_) {}
                  if (SOUND_LIB && SOUND_LIB.sendStickerKeepCtx) await SOUND_LIB.sendStickerKeepCtx(sock, from, stamped, _cx);
                  else await sock.sendMessage(from, { sticker: stamped });
                }
              } catch(e) { await r('❌ خطأ حقوق: ' + e.message); }
              finally { try { if (_wp) fs.unlinkSync(_wp); if (_ap) fs.unlinkSync(_ap); } catch(_) {} }
              continue;
            }
            if (_c) { let pr = _c.split('|'); STICKER_CREDIT = { name: pr[0].trim(), publisher: (pr[1] || pr[0]).trim() }; saveCredit(); }
            await r('🎨 حقوق الملصق الحالية:\nالاسم: ' + STICKER_CREDIT.name + '\nالناشر: ' + STICKER_CREDIT.publisher + '\n\nرد على ملصق بـ .حقوق ليرجع لك بحقوقك\nلتغيير النص: .حقوق الاسم | الناشر'); continue;
          }
          if (lower === '.بلاك') { if (!blackList.length) { await r('🚫 البلاك 🚫\nفاضي'); continue; } let nums = blackList.map((n) => '+' + n); await sendRetry(CONTROL_GROUP, { text: '🚫 البلاك (' + nums.length + ')\n' + nums.join('\n') }); continue; }
          if (lower === '.قائمة') { await r('بيضاء: ' + whiteList.length + '\nبلاك: ' + blackList.length + '\nمكتومين: ' + mutedList.length + '\nبوتات: ' + knownBots.length); continue; }
          if (lower === '.فتح' && isGroup) { try { isLocked[from] = false; clearTimeout(lockTimer[from]); await sock.groupSettingUpdate(from, 'not_announcement'); await r('🔓 فتحت'); } catch(e) {} continue; }
          if ((lower === '.سكر' || lower === '.قفل') && isGroup) { try { await lockGroup5Min(from); await r('🔒 سكرت 5 دقايق'); } catch(e) {} continue; }
          if (lower === '.قفل الروابط') { lockLinks = true; CONFIG.protectLinks = true; saveLists(); saveConfig(); await r('🔗 قفلت الروابط'); continue; }
          if (lower === '.فتح الروابط') { lockLinks = false; CONFIG.protectLinks = false; saveLists(); saveConfig(); await r('🔓 فتحت الروابط'); continue; }
          if (lower === '.حذف' && isGroup) { if (quotedKey) { fastDelete(from, quotedKey); } else { await r('رد على الرسالة'); } continue; }
          if (lower === '.حذف القوائم') { whiteList = []; blackList = []; mutedList = []; BAN_REASONS = {}; saveLists(); await r('🗑️ مسحت القوائم'); continue; }
          if (lower === '.حذف ابيض') { whiteList = []; saveLists(); await r('🗑️ مسحت البيضاء'); continue; }
          if (lower === '.حذف بلاك') { blackList = []; BAN_REASONS = {}; saveLists(); await r('🗑️ مسحت البلاك'); continue; }
          if (lower.includes('.طرد')) { if (!isGroup) { await r('في القروب بس'); continue; } let targetJid = null; if (quotedParticipant) targetJid = quotedParticipant; else if (ctx && ctx.mentionedJid && ctx.mentionedJid.length) targetJid = ctx.mentionedJid[0]; else { let tgs = getTargets(text, ctx, quotedParticipant); if (tgs.length) targetJid = tgs[0] + '@s.whatsapp.net'; } if (!targetJid) { await r('رد عليه'); continue; } let targetNum = getNum(targetJid); if (isWhite(targetNum)) { await r('🤍 في البيضاء'); continue; } let ok = await kickAndRename(from, targetJid); if (ok) { if (blackList.indexOf(targetNum) === -1) { blackList.push(targetNum); saveLists(); } recordBan(targetNum, from, 'طرد يدوي من المالك'); let gnameT = await getGroupName(from); await r('✅ طردت +'+targetNum+'\n🏷️ القروب: '+gnameT+'\n📌 السبب: طرد يدوي'); } else { await r('❌ فشل الطرد'); } continue; }
          if (lower.includes('.الغاء حظر')) { let nums = getTargets(text, ctx, quotedParticipant); let expanded = await expandTargets(nums, from); if (!expanded.length) { await r('اكتب الرقم: .الغاء حظر 9677711031190'); continue; } let out = []; for (let n of expanded) { let info = getBanInfo(n); let wasBlack = blackList.indexOf(n) !== -1; blackList = blackList.filter((x) => x !== n); if (info) delete BAN_REASONS[n]; if (wasBlack || info) out.push('✅ فكيت حظر +'+n + (info ? '\n🏷️ كان مطرود من: '+info.group+'\n📌 السبب كان: '+info.reason : '')); else { let _sim = similarBlack(n); out.push('ℹ️ +'+n+' ما كانش في البلاك' + (_sim.length ? '\n🔎 تقصد: ' + _sim.map((x) => '+' + x).join(' او ') + ' ؟\nاكتب: .الغاء حظر ' + _sim[0] : '')); } } saveLists(); await r(out.join('\n\n')); continue; }
          if (lower.includes('.الغاء ابيض')) { let nums = getTargets(text, ctx, quotedParticipant); let expanded = await expandTargets(nums, from); for (let n of expanded) whiteList = whiteList.filter((x) => x !== n); saveLists(); await r('✅ الغيت الابيض'); continue; }
          if (lower.includes('.حظر')) { let nums = getTargets(text, ctx, quotedParticipant); let expanded = await expandTargets(nums, from); for (let n of expanded) { if (!isWhite(n) && blackList.indexOf(n) === -1) blackList.push(n); recordBan(n, from, 'حظر يدوي من المالك'); } saveLists(); let gnameH = isGroup ? await getGroupName(from) : 'خاص'; await r('🚫 حظرت ' + expanded.length + '\n🏷️ القروب: '+gnameH+'\n📌 السبب: حظر يدوي'); let k = await kickBlacklistedFromAllGroups(); if (k > 0) await r('🦵 طردت ' + k); continue; }
          if (lower.includes('.ابيض')) { let nums = getTargets(text, ctx, quotedParticipant); let expanded = await expandTargets(nums, from); for (let n of expanded) { if (whiteList.indexOf(n) === -1) whiteList.push(n); } saveLists(); await r('🤍 ضفت للبيضاء'); continue; }
          continue;
        }
        if (isOwnerSender) continue;
        if (!isGroup) continue; if (from === CONTROL_GROUP) continue; if (isWhiteSender) continue; if (isSuperAdminSender) continue; if (isAdminSender && !STRICT_ADMIN) continue;
        if (AMAN_MODE[from] && !isNewAfterAman(from, senderNum, senderLid)) { if (isBlackSender) { if (!canActOnUser('black-'+senderNum)) continue; tripleStrike(from, m, sender); continue; } if (isMaliciousLink(text, m)) { handleMalicious(from, m, sender, senderNum); continue; } continue; }
        if (RAID_MODE) { if (canActOnUser('raid-'+senderNum)) { tripleStrike(from, m, sender); if (blackList.indexOf(senderNum) === -1) { blackList.push(senderNum); saveLists(); } recordBan(senderNum, from, 'هجوم منسق'); } continue; }
        if (isBlackSender) { if (!canActOnUser('black-'+senderNum)) continue; let infoB = getBanInfo(senderNum); let gnameB = await getGroupName(from); if (isRealAdmin && STRICT_ADMIN && !isSuperAdminSender) { await punishAdminStrict(from, sender, senderNum, infoB ? infoB.reason : 'بلاك', m); } else { tripleStrike(from, m, sender); } notifyOnce('black-'+senderNum+'-'+from, '🚨 طردت +'+senderNum+' - بلاك\n🏷️ القروب: '+gnameB+'\n📌 السبب: '+(infoB ? infoB.reason+' (انطرد قبل من '+infoB.group+')' : 'بلاك'), 600000); continue; }
        if (isForward && !isOwnerSender) { if (!canActOnUser('fwd-'+senderNum)) continue; tripleStrikeSilent(from, m, sender); if (!forwardedLocked[from]) { forwardedLocked[from] = true; let gnameF = await getGroupName(from); notifyOwner('↪️ فوروارد من +'+senderNum+'\n🏷️ القروب: '+gnameF+'\n📌 السبب: فوروارد'); setTimeout(()=>{ forwardedLocked[from] = false; }, 3*60*1000); } if (blackList.indexOf(senderNum) === -1) { blackList.push(senderNum); saveLists(); } recordBan(senderNum, from, 'فوروارد'); continue; }
      } catch(e) { console.log('Error:', e.message); try { if (m && m.key && m.key.remoteJid === CONTROL_GROUP) replyControl('⚠️ خطأ: ' + e.message); } catch(_) {} }
    }
  });
}
app.get('/', (req, res) => res.send('Bot Running - ' + BOT_VERSION));
app.get('/qr', async (req, res) => { if (req.query.key !== QR_SECRET) return res.send('ممنوع'); if (!qrCode) { const esc = (x) => String(x).replace(/</g, '&lt;'); return res.send('<meta http-equiv="refresh" content="6"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;padding:16px;direction:rtl"><h2>No QR</h2><p>نسخة واتساب المستخدمة: ' + (usedVersion || '-') + '</p><p>الحالة: ' + waState + ' (من ' + Math.round((Date.now() - waStateAt) / 1000) + ' ثانية)</p>' + (lastClose ? '<p>آخر انقطاع: ' + lastClose.code + ' ' + esc(lastClose.msg) + '</p>' : '') + (lastStartError ? '<p>خطأ التشغيل: ' + esc(lastStartError) + '</p>' : '') + '<p>' + (waState === 'open' ? 'البوت متصل أصلاً، ما يحتاج QR' : 'لو بقيت الحالة close او connecting اكثر من دقيقتين افتح /reset?key=...') + '</p></body>'); } const img = await qrcode.toDataURL(qrCode); res.send('<meta http-equiv="refresh" content="15"><img src="' + img + '"><h2>Scan QR</h2>'); });
app.get('/reset', (req, res) => { if (req.query.key !== QR_SECRET) return res.send('ممنوع'); qrCode = ''; forceReconnect('manual reset'); setTimeout(wipeSession, 400); res.send('تم مسح الجلسة. افتح /qr?key=... بعد 15 ثانية'); });
app.get('/keepalive', async (req, res) => { try { res.send(await waHealth()); } catch(e) { res.send('error'); } });
setInterval(() => { fetch('http://localhost:' + (process.env.PORT || 10000) + '/keepalive').catch(()=>{}); }, 4*60*1000);
const PORT = process.env.PORT || 10000;
app.listen(PORT, '0.0.0.0', () => console.log('Listening on ' + PORT));
// كل الحمايات تشتغل تلقائياً مع كل تشغيل للبوت
lockLinks = true; CONFIG.protectLinks = true; ANTI_LINKED = true; STRICT_ADMIN = true;
AUTO_KICK_BOT = true; INSTANT_KICK_LINKED = true; LINK_ALERT = true; PROTECT_ADMINS = true; THREAT_ON = true;
console.log('🛡️ كل الحمايات مفعلة');
startBot().catch(e => { lastStartError = e.message; console.log('start failed:', e.message); scheduleReconnect(); });
