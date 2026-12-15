'use strict';
// ملصق بصوت حقيقي لـ Baileys 7.0.0-rc14 - بدون مكتبات خارجية وبدون تعديل node_modules
// البنية: Message(134) -> FutureProofMessage(1) -> Message(stickerMessage) -> StickerMessage(26: audioMessage)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

let FFMPEG = 'ffmpeg';
try { FFMPEG = require('ffmpeg-static') || 'ffmpeg'; } catch (e) {}

const run = (args) => new Promise((res, rej) =>
  execFile(FFMPEG, ['-nostats', ...args], { timeout: 180000, maxBuffer: 1 << 24 }, (e, so, se) => {
    if (!e) return res();
    const msg = String(se || '').split(/[\r\n]+/).filter((l) => l.trim() && !/frame=|bitrate=|speed=/.test(l)).slice(-3).join(' ').slice(-250);
    rej(new Error(e.killed ? 'انتهت مهلة الترميز (السيرفر بطيء)' : (msg || e.message)));
  }));

function probe(file) {
  return new Promise((res) => execFile(FFMPEG, ['-hide_banner', '-i', file], { timeout: 30000 }, (e, so, se) => {
    const s = String(se || '');
    const m = s.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    const f = s.match(/,\s*(\d+(?:\.\d+)?)\s*fps/);
    res({ hasAudio: /Stream #[^\n]*Audio:/.test(s), duration: m ? (+m[1] * 3600 + +m[2] * 60 + +m[3]) : 0, fps: f ? +f[1] : 0 });
  }));
}

// تعليم المكتبة كيف ترمّز النوع الجديد (إرسال فقط)
function installSoundStickerCodec(proto) {
  const M = proto && proto.Message;
  if (!M) return false;
  if (!M.__soundStickerPatched) {
    const encM = M.encode, encS = M.StickerMessage.encode;
    M.encode = function (m, w) {
      w = encM.call(this, m, w);
      if (m && m.audioStickerMessage != null) M.FutureProofMessage.encode(m.audioStickerMessage, w.uint32(1074).fork()).ldelim();
      return w;
    };
    M.StickerMessage.encode = function (m, w) {
      w = encS.call(this, m, w);
      if (m && m.audioMessage != null) M.AudioMessage.encode(m.audioMessage, w.uint32(210).fork()).ldelim();
      return w;
    };
    M.__soundStickerPatched = true;
  }
  // فحص ذاتي: لازم يظهر الحقل 134 (البايتات B2 08) والحقل 26 داخل الستيكر
  try {
    const b = Buffer.from(M.encode({ audioStickerMessage: { message: { stickerMessage: { audioMessage: { seconds: 1 } } } } }).finish());
    return b[0] === 0xb2 && b[1] === 0x08 && b.includes(Buffer.from([0xd2, 0x01]));
  } catch (e) { return false; }
}

async function toOpus(input, out, maxSec) {
  const lim = maxSec > 0 ? ['-t', String(maxSec)] : [];
  if (maxSec > 10) { // صوت طويل: ترميز واحد سريع (بدل مرحلتين) عشان السيرفر ما يتأخر
    await run(['-y', '-v', 'error', '-i', input, '-vn', ...lim, '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', '-compression_level', '5', out]);
    return;
  }
  const mid = out + '.s1.ogg';
  try {
    await run(['-y', '-v', 'error', '-i', input, '-vn', ...lim, '-c:a', 'libopus', '-b:a', '64k', mid]);
    await run(['-y', '-v', 'error', '-i', mid, '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', out]);
  } finally { try { fs.unlinkSync(mid); } catch (e) {} }
}

async function toAnimWebp(input, out, { loopImage, seconds, cover, maxSeconds }) {
  // الفيديو يتحوّل كامل (بدون حد 10 ثواني). maxSeconds اختياري: 0 = كل الفيديو
  const pre = loopImage
    ? ['-loop', '1', '-t', String(seconds), '-i', input]
    : [...(maxSeconds > 0 ? ['-t', String(maxSeconds)] : []), '-i', input];
  const info = loopImage ? { duration: seconds, fps: 0 } : await probe(input);
  const dur = loopImage ? seconds : (maxSeconds > 0 && info.duration ? Math.min(info.duration, maxSeconds) : (info.duration || 0));
  const fitFor = (px) => cover
    ? `scale=${px}:${px}:flags=lanczos:force_original_aspect_ratio=increase,crop=${px}:${px},format=rgba` // format=rgba يصلح تشوه الألوان (BT.709 → BT.601)
    : `scale=${px}:${px}:flags=lanczos:force_original_aspect_ratio=decrease,format=rgba,pad=${px}:${px}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
  // لو الحجم تعدّى الحد نقفز مباشرة لخطوة مناسبة (حسب نسبة الحجم) بدل ما نجرب كل الخطوات
  const LIMIT = 900000;
  // الأولوية: نفس فريمات الفيديو الاصلي. اذا الحجم كبير نخفّض الجودة ثم الدقة اولاً، والفريمات آخر حل
  const srcFps = Math.min(30, info.fps || 15);
  const steps = [[512, 78], [512, 66], [512, 54], [512, 44], [512, 34], [384, 52], [384, 40], [384, 30], [320, 36], [320, 26], [256, 32], [256, 22]];
  const tiers = [1, 0.8, 0.65, 0.5].map((k) => Math.max(5, Math.round(srcFps * k * 100) / 100));
  let tries = [];
  for (const f of tiers) for (const [p, q] of steps) tries.push([f, q, p]);
  // خطوات طوارئ للفيديوهات الطويلة/الكثيرة الحركة: نقلل الفريمات والدقة والجودة اكثر (آخر حل بدل ما يفشل)
  const rescue = [];
  for (const f of [8, 6, 5, 4, 3, 2]) for (const [p, q] of [[256, 24], [224, 20], [192, 18], [160, 15], [128, 12]]) rescue.push([f, q, p]);
  tries = tries.concat(rescue);
  const seen = new Set(); tries = tries.filter((t) => { const k = t.join('/'); if (seen.has(k)) return false; seen.add(k); return true; });
  const qf = (q) => (q >= 85 ? 1.5 : q >= 74 ? 1 : q >= 63 ? 0.84 : q >= 52 ? 0.73 : q >= 45 ? 0.65 : q >= 38 ? 0.58 : q >= 30 ? 0.5 : 0.45);
  let lastErr = null, slowFps = 999, ref = null;
  for (let i = 0; i < tries.length; i++) {
    const [fps, q, px] = tries[i];
    if (fps >= slowFps && px >= (ref ? ref.px : 0) && i < tries.length - 1) continue;
    if (ref && i < tries.length - 1) {
      const est = ref.size * (fps / ref.fps) * (qf(q) / qf(ref.q)) * Math.pow(px / ref.px, 2);
      if (est > LIMIT * 1.2) continue;
    }
    const t0 = Date.now();
    try {
      await run(['-y', '-v', 'error', ...pre, '-an', '-vf', `fps=${fps},${fitFor(px)}`, '-c:v', 'libwebp_anim', '-loop', '0', '-q:v', String(q), '-compression_level', (px <= 256 && fps <= 8 ? '6' : '4'), out]);
      const b = fs.readFileSync(out);
      if (b.length <= LIMIT) return b;
      ref = { size: b.length, fps, q, px };
      if (Date.now() - t0 > 50000) slowFps = fps;
    } catch (e) { lastErr = e; if (/مهلة/.test(e.message)) slowFps = fps; }
  }
  if (lastErr) throw lastErr;
  throw new Error('حجم الملصق كبير حتى بأقل جودة (الفيديو طويل وكله حركة وتفاصيل، جرّب مقطع أقصر أو أهدأ)');
}


// ===== حقوق الملصق: كتابة اسم الحزمة والناشر داخل EXIF =====
function addStickerExif(webp, packName, publisher) {
  try {
    if (!Buffer.isBuffer(webp) || webp.length < 20 || webp.toString('ascii', 0, 4) !== 'RIFF' || webp.toString('ascii', 8, 12) !== 'WEBP') return webp;
    const json = Buffer.from(JSON.stringify({ 'sticker-pack-id': 'roa3.' + Date.now(), 'sticker-pack-name': packName || '', 'sticker-pack-publisher': publisher || '', emojis: [''] }), 'utf8');
    const head = Buffer.from([0x49,0x49,0x2A,0x00,0x08,0x00,0x00,0x00,0x01,0x00,0x41,0x57,0x07,0x00,0x00,0x00,0x00,0x00,0x16,0x00,0x00,0x00]);
    const exif = Buffer.concat([head, json]); exif.writeUInt32LE(json.length, 14);
    const chunk = (name, data) => { const h = Buffer.alloc(8); h.write(name, 0, 'ascii'); h.writeUInt32LE(data.length, 4); return Buffer.concat([h, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]); };
    // اقرأ الـ chunks وأزل أي EXIF قديم
    let pos = 12, chunks = [];
    while (pos + 8 <= webp.length) {
      const name = webp.toString('ascii', pos, pos + 4), size = webp.readUInt32LE(pos + 4);
      const data = webp.slice(pos + 8, pos + 8 + size);
      if (name !== 'EXIF') chunks.push({ name, data });
      pos += 8 + size + (size % 2);
    }
    if (!chunks.length) return webp;
    if (chunks[0].name === 'VP8X') { const d = Buffer.from(chunks[0].data); d[0] |= 0x08; chunks[0].data = d; }
    else {
      let w = 512, h = 512; const c = chunks[0];
      if (c.name === 'VP8 ' && c.data.length >= 10) { w = c.data.readUInt16LE(6) & 0x3fff; h = c.data.readUInt16LE(8) & 0x3fff; }
      else if (c.name === 'VP8L' && c.data.length >= 5) { const b = c.data.readUInt32LE(1); w = (b & 0x3fff) + 1; h = ((b >> 14) & 0x3fff) + 1; }
      const v = Buffer.alloc(10); v[0] = 0x08 | (c.name === 'VP8L' ? 0x10 : 0); v.writeUIntLE(w - 1, 4, 3); v.writeUIntLE(h - 1, 7, 3);
      chunks.unshift({ name: 'VP8X', data: v });
    }
    const body = Buffer.concat([Buffer.from('WEBP', 'ascii'), ...chunks.map((c) => chunk(c.name, c.data)), chunk('EXIF', exif)]);
    const riff = Buffer.alloc(8); riff.write('RIFF', 0, 'ascii'); riff.writeUInt32LE(body.length, 4);
    return Buffer.concat([riff, body]);
  } catch (e) { return webp; }
}

async function sendSoundSticker(sock, jid, opts) {
  const B = await import('@whiskeysockets/baileys');
  const d = B.default;
  const pick = (n) => B[n] || (d && d[n]);
  const proto = pick('proto'), prepare = pick('prepareWAMessageMedia'), genId = pick('generateMessageIDV2');
  if (!installSoundStickerCodec(proto)) throw new Error('فشل الفحص الذاتي لترميز الملصق الصوتي');

  const input = opts.filePath;
  const audioSrc = opts.audioPath || (opts.useVideoAudio ? input : null);
  if (!audioSrc) throw new Error('ما فيه مصدر صوت');
  const hasAudio = (await probe(audioSrc)).hasAudio;
  const inExt = path.extname(input).toLowerCase();
  // فيديو بدون صوت: نرسله ملصق متحرك عادي بطول الفيديو كامل بدل ما نرمي خطأ
  if (!hasAudio && !(opts.useVideoAudio && !opts.audioPath && inExt !== '.webp' && !['.jpg', '.jpeg', '.png'].includes(inExt))) throw new Error('الملف ما فيه صوت');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snd-'));
  try {
    const ogg = path.join(dir, 'a.ogg'), webpPath = path.join(dir, 's.webp');
    const maxSec = opts.maxSeconds > 0 ? Math.min(opts.maxSeconds, 900) : 900; // بدون حد 10 ثواني: يطلع بطول الفيديو/الصوت كامل (سقف أمان 15 دقيقة)
    const ext = inExt;
    if (!hasAudio) {
      const wsil = addStickerExif(await toAnimWebp(input, webpPath, { loopImage: false, seconds: 0, cover: opts.fit === 'cover', maxSeconds: maxSec }), opts.packName, opts.publisher);
      await sock.sendMessage(jid, { sticker: wsil });
      return;
    }
    await toOpus(audioSrc, ogg, maxSec);
    const seconds = Math.max(1, Math.min(maxSec, Math.round((await probe(ogg)).duration) || 10));
    let webp;
    if (ext === '.webp') webp = fs.readFileSync(input);
    else webp = await toAnimWebp(input, webpPath, { loopImage: ['.jpg', '.jpeg', '.png'].includes(ext), seconds: Math.min(seconds, 4), cover: opts.fit === 'cover', maxSeconds: maxSec });

    if (opts.packName || opts.publisher) webp = addStickerExif(webp, opts.packName, opts.publisher);
    const up = { upload: sock.waUploadToServer };
    const { stickerMessage } = await prepare({ sticker: webp }, up);
    const { audioMessage } = await prepare({ audio: fs.readFileSync(ogg), mimetype: 'audio/ogg; codecs=opus', seconds }, up);
    stickerMessage.isAnimated = webp.includes(Buffer.from('ANIM'));
    stickerMessage.width = 512; stickerMessage.height = 512;
    stickerMessage.audioMessage = audioMessage;

    await sock.relayMessage(jid, { audioStickerMessage: { message: { stickerMessage } } }, { messageId: genId(sock.user.id) });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

module.exports = { installSoundStickerCodec, sendSoundSticker, addStickerExif, toAnimWebp };
