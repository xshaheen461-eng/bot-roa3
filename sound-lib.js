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
  execFile(FFMPEG, args, { timeout: 120000, maxBuffer: 1 << 24 }, (e, so, se) =>
    e ? rej(new Error(String(se || e.message).slice(-300))) : res()));

function probe(file) {
  return new Promise((res) => execFile(FFMPEG, ['-hide_banner', '-i', file], { timeout: 30000 }, (e, so, se) => {
    const s = String(se || '');
    const m = s.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    res({ hasAudio: /Stream #[^\n]*Audio:/.test(s), duration: m ? (+m[1] * 3600 + +m[2] * 60 + +m[3]) : 0 });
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

async function toOpus(input, out) {
  const mid = out + '.s1.ogg';
  try {
    await run(['-y', '-v', 'error', '-i', input, '-vn', '-t', '10', '-c:a', 'libopus', '-b:a', '64k', mid]);
    await run(['-y', '-v', 'error', '-i', mid, '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', out]);
  } finally { try { fs.unlinkSync(mid); } catch (e) {} }
}

async function toAnimWebp(input, out, { loopImage, seconds, cover }) {
  const pre = loopImage ? ['-loop', '1', '-t', String(seconds), '-i', input] : ['-t', '10', '-i', input];
  const fit = cover
    ? 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512'
    : 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';
  for (const [fps, q] of [[15, 60], [12, 45], [10, 35], [8, 25], [6, 15]]) {
    await run(['-y', '-v', 'error', ...pre, '-an', '-vf', `fps=${fps},${fit}`, '-c:v', 'libwebp_anim', '-loop', '0', '-q:v', String(q), out]);
    const b = fs.readFileSync(out);
    if (b.length <= 900000) return b;
  }
  throw new Error('حجم الملصق كبير حتى بأقل جودة');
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
  if (!(await probe(audioSrc)).hasAudio) throw new Error('الملف ما فيه صوت');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snd-'));
  try {
    const ogg = path.join(dir, 'a.ogg'), webpPath = path.join(dir, 's.webp');
    await toOpus(audioSrc, ogg);
    const seconds = Math.max(1, Math.min(10, Math.round((await probe(ogg)).duration) || 10));
    const ext = path.extname(input).toLowerCase();
    let webp;
    if (ext === '.webp') webp = fs.readFileSync(input);
    else webp = await toAnimWebp(input, webpPath, { loopImage: ['.jpg', '.jpeg', '.png'].includes(ext), seconds, cover: opts.fit === 'cover' });

    const up = { upload: sock.waUploadToServer };
    const { stickerMessage } = await prepare({ sticker: webp }, up);
    const { audioMessage } = await prepare({ audio: fs.readFileSync(ogg), mimetype: 'audio/ogg; codecs=opus', seconds }, up);
    stickerMessage.isAnimated = webp.includes(Buffer.from('ANIM'));
    stickerMessage.width = 512; stickerMessage.height = 512;
    stickerMessage.audioMessage = audioMessage;

    await sock.relayMessage(jid, { audioStickerMessage: { message: { stickerMessage } } }, { messageId: genId(sock.user.id) });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

module.exports = { installSoundStickerCodec, sendSoundSticker };

