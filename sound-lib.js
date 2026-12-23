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
// قارئ protobuf بسيط: يرجّع الحقول المرمّزة بطول (wire type 2) داخل مقطع من البايتات
function _rv(b, p) { let r = 0, s = 0, x; do { x = b[p++]; r += (x & 0x7f) * Math.pow(2, s); s += 7; } while ((x & 0x80) && p < b.length); return [r, p]; }
function _fields(b, start, end) {
  const out = []; let p = start;
  while (p < end) {
    let t; [t, p] = _rv(b, p); const f = Math.floor(t / 8), w = t % 8;
    if (w === 0) { [, p] = _rv(b, p); } else if (w === 1) p += 8; else if (w === 5) p += 4;
    else if (w === 2) { let l; [l, p] = _rv(b, p); out.push({ f, s: p, e: p + l }); p += l; } else break;
  }
  return out;
}
// تعليم المكتبة كيف تقرأ الملصق الصوتي المستلم (حقل 134 ثم حقل 26 داخل الستيكر) - يظهر في message.audioStickerMessage
function installSoundStickerDecoder(proto) {
  const M = proto && proto.Message;
  if (!M || M.__soundStickerDecodePatched) return !!(M && M.__soundStickerDecodePatched);
  const decM = M.decode;
  M.decode = function (r, l) {
    let buf = null, start = 0, end = 0;
    try {
      if (r && r.buf && typeof r.pos === 'number') { buf = r.buf; start = r.pos; end = l === undefined ? r.len : r.pos + l; }
      else if (r && r.length !== undefined) { buf = r; start = 0; end = l === undefined ? r.length : l; }
    } catch (e) { buf = null; }
    const msg = decM.apply(this, arguments);
    try {
      if (buf && msg) {
        for (const fp of _fields(buf, start, end)) {
          if (fp.f !== 134) continue;
          for (const f2 of _fields(buf, fp.s, fp.e)) {
            if (f2.f !== 1) continue;
            const inner = decM.call(this, buf.subarray(f2.s, f2.e));
            if (inner && inner.stickerMessage) {
              for (const f3 of _fields(buf, f2.s, f2.e)) {
                if (f3.f !== 26) continue;
                for (const f4 of _fields(buf, f3.s, f3.e)) if (f4.f === 26) inner.stickerMessage.audioMessage = M.AudioMessage.decode(buf.subarray(f4.s, f4.e));
              }
            }
            msg.audioStickerMessage = { message: inner };
            try {
              const sm0 = inner && inner.stickerMessage;
              if (sm0 && sm0.fileSha256 && sm0.fileSha256.length && sm0.audioMessage) {
                AUDIO_BY_SHA.set(Buffer.from(sm0.fileSha256).toString('hex'), sm0.audioMessage);
                if (AUDIO_BY_SHA.size > 400) AUDIO_BY_SHA.delete(AUDIO_BY_SHA.keys().next().value);
              }
            } catch (e) {}
          }
        }
      }
    } catch (e) {}
    try {
      if (buf && msg && !(r && r.buf) && Object.keys(msg).length === 0 && end - start > 20) {
        UNKNOWN_LOG.push(describeRaw(Buffer.from(buf.subarray(start, end))).slice(0, 400)); if (UNKNOWN_LOG.length > 6) UNKNOWN_LOG.shift();
      }
    } catch (e) {}
    try {
      if (buf && msg && (msg.stickerMessage || msg.audioStickerMessage)) {
        Object.defineProperty(msg, '__raw', { value: Buffer.from(buf.subarray(start, end)), enumerable: false, configurable: true });
      }
    } catch (e) {}
    return msg;
  };
  try {
    const C = proto.ContextInfo;
    if (C && !C.__qrawPatched) {
      const decC = C.decode;
      C.decode = function (r, l) {
        let buf = null, start = 0, end = 0;
        try {
          if (r && r.buf && typeof r.pos === 'number') { buf = r.buf; start = r.pos; end = l === undefined ? r.len : r.pos + l; }
          else if (r && r.length !== undefined) { buf = r; start = 0; end = l === undefined ? r.length : l; }
        } catch (e) { buf = null; }
        const ci = decC.apply(this, arguments);
        try {
          if (buf && ci && ci.stanzaId && ci.quotedMessage) {
            for (const f of _fields(buf, start, end)) if (f.f === 3) {
              QRAW.set(ci.stanzaId, Buffer.from(buf.subarray(f.s, f.e)));
              if (QRAW.size > 500) QRAW.delete(QRAW.keys().next().value);
            }
          }
        } catch (e) {}
        return ci;
      };
      C.__qrawPatched = true;
    }
  } catch (e) {}
  try {
    const SM = M.StickerMessage;
    if (SM && !SM.__rawCtxPatched) {
      const encS = SM.encode;
      SM.encode = function (m, w) { const wr = encS.call(this, m, w); try { if (m && m.__rawContext && !m.contextInfo) wr.uint32(138).bytes(m.__rawContext); } catch (e) {} return wr; };
      SM.__rawCtxPatched = true;
    }
  } catch (e) {}
  M.__soundStickerDecodePatched = true;
  return true;
}

let _PROTO = null;
const QRAW = new Map();
const AUDIO_BY_SHA = new Map();
const UNKNOWN_LOG = [];
function getAudioBySha(sha) { try { return sha && sha.length ? (AUDIO_BY_SHA.get(Buffer.from(sha).toString('hex')) || null) : null; } catch (e) { return null; } }
function getUnknownLog() { return UNKNOWN_LOG.slice(); }
function getQuotedRaw(id) { return id ? (QRAW.get(id) || null) : null; }
// يدور في كل مستويات الرسالة الخام على رسالة صوت (AudioMessage) سليمة: mimetype صوتي + mediaKey + directPath
function findAudioMessage(raw, depth) {
  depth = depth || 0;
  try {
    const M = _PROTO && _PROTO.Message; if (!M || !raw || depth > 5) return null;
    for (const fl of _fields(raw, 0, raw.length)) {
      const sub = raw.subarray(fl.s, fl.e); if (sub.length < 20) continue;
      try {
        const a = M.AudioMessage.decode(sub);
        if (a && a.mediaKey && a.mediaKey.length === 32 && a.directPath && /^audio\//.test(String(a.mimetype || ''))) return a;
      } catch (e) {}
      const deeper = findAudioMessage(sub, depth + 1); if (deeper) return deeper;
    }
  } catch (e) {}
  return null;
}
function _strictFields(b) { // يرجّع الحقول فقط اذا الرسالة بروتوبف سليمة تماما
  const out = []; let p = 0;
  try {
    while (p < b.length) {
      let t; [t, p] = _rv(b, p); const f = Math.floor(t / 8), w = t % 8; if (f < 1 || f > 5000) return null;
      if (w === 0) { [, p] = _rv(b, p); out.push({ f, v: 1 }); } else if (w === 1) { p += 8; out.push({ f, v: 1 }); } else if (w === 5) { p += 4; out.push({ f, v: 1 }); }
      else if (w === 2) { let l; [l, p] = _rv(b, p); if (p + l > b.length) return null; out.push({ f, s: p, e: p + l }); p += l; } else return null;
    }
  } catch (e) { return null; }
  return p === b.length ? out : null;
}
function describeRaw(raw, depth) {
  depth = depth || 0; if (!raw || depth > 4) return '';
  const fl = _strictFields(raw); if (!fl) return '';
  return fl.map((f) => {
    if (f.s === undefined) return f.f + ':n';
    const sub = raw.subarray(f.s, f.e); const inner = (sub.length > 2 && _strictFields(sub)) ? describeRaw(sub, depth + 1) : '';
    return f.f + '(' + (f.e - f.s) + ')' + (inner ? '{' + inner + '}' : '');
  }).join(',');
}
// contextInfo الخام (حقل 17) داخل ملصق (حقل 26) من الرسالة المقتبسة الخام
function getStickerContextRaw(raw) {
  try {
    for (const f of _fields(raw, 0, raw.length)) if (f.f === 26) {
      const st = raw.subarray(f.s, f.e);
      for (const g of _fields(st, 0, st.length)) if (g.f === 17) return Buffer.from(st.subarray(g.s, g.e));
    }
  } catch (e) {}
  return null;
}
function webpChunks(buf) {
  try { let pos = 12; const o = []; while (pos + 8 <= buf.length) { const n = buf.toString('ascii', pos, pos + 4), z = buf.readUInt32LE(pos + 4); o.push(n.trim() + ':' + z); pos += 8 + z + (z % 2); } return o.join(' '); } catch (e) { return '?'; }
}

function installSoundStickerCodec(proto) {
  const M = proto && proto.Message;
  if (!M) return false;
  _PROTO = proto;
  try { installSoundStickerDecoder(proto); } catch (e) {}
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

// أعلى مستوى صوت بالملف (dB)، عشان ننبّه اذا المصدر صامت
function maxVolume(file) {
  return new Promise((res) => execFile(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { timeout: 60000, maxBuffer: 1 << 24 }, (e, so, se) => {
    const m = String(se || '').match(/max_volume:\s*(-?[\d.]+) dB/);
    res(m ? +m[1] : null);
  }));
}

async function toOpus(input, out, maxSec, start) {
  const lim = maxSec > 0 ? ['-t', String(maxSec)] : [];
  const ss = start > 0 ? ['-ss', String(start)] : [];
  if (maxSec > 10) { // صوت طويل: ترميز واحد سريع (بدل مرحلتين) عشان السيرفر ما يتأخر
    await run(['-y', '-v', 'error', ...ss, '-i', input, '-vn', ...lim, '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', '-compression_level', '5', out]);
    return;
  }
  const mid = out + '.s1.ogg';
  try {
    await run(['-y', '-v', 'error', ...ss, '-i', input, '-vn', ...lim, '-c:a', 'libopus', '-b:a', '64k', mid]);
    await run(['-y', '-v', 'error', '-i', mid, '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', out]);
  } finally { try { fs.unlinkSync(mid); } catch (e) {} }
}

function fitFilter(px, cover) {
  return cover
    ? `scale=${px}:${px}:flags=lanczos:force_original_aspect_ratio=increase,crop=${px}:${px},format=rgba`
    : `scale=${px}:${px}:flags=lanczos:force_original_aspect_ratio=decrease,format=rgba,pad=${px}:${px}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
}
async function toAnimWebp(input, out, { loopImage, seconds, cover, maxSeconds, start, length }) {
  // الفيديو يتحوّل كامل (بدون حد 10 ثواني). maxSeconds اختياري: 0 = كل الفيديو
  const st0 = start > 0 ? start : 0;
  const lim0 = length > 0 ? length : (maxSeconds > 0 ? maxSeconds : 0);
  const pre = loopImage
    ? ['-loop', '1', '-t', String(seconds), '-i', input]
    : [...(st0 ? ['-ss', String(st0)] : []), ...(lim0 > 0 ? ['-t', String(lim0)] : []), '-i', input];
  const info = loopImage ? { duration: seconds, fps: 0 } : await probe(input);
  const total0 = Math.max(0, (info.duration || 0) - st0);
  const dur = loopImage ? seconds : (lim0 > 0 && total0 ? Math.min(total0, lim0) : total0);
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
  // معايرة سريعة: نرمّز عينة 3 ثواني من وسط الفيديو ونقدّر حجم الملف الكامل، فنبدأ مباشرة من اعدادات مناسبة
  if (!loopImage && dur > 6) {
    const sl = 3, rf = Math.min(12, srcFps), rq = 40, rp = 384, smp = out + '.smp.webp';
    try {
      await run(['-y', '-v', 'error', '-ss', String(st0 + Math.max(0, (dur - sl) / 2)), '-t', String(sl), '-i', input, '-an', '-vf', `fps=${rf},${fitFor(rp)}`, '-c:v', 'libwebp_anim', '-loop', '0', '-q:v', String(rq), '-compression_level', '4', smp]);
      ref = { size: (fs.statSync(smp).size / sl) * dur, fps: rf, q: rq, px: rp, fromSample: true };
    } catch (e) {} finally { try { fs.unlinkSync(smp); } catch (e) {} }
  }
  for (let i = 0; i < tries.length; i++) {
    const [fps, q, px] = tries[i];
    if (fps >= slowFps && px >= (ref ? ref.px : 0) && i < tries.length - 1) continue;
    if (ref && i < tries.length - 1) {
      const est = ref.size * (fps / ref.fps) * (qf(q) / qf(ref.q)) * Math.pow(px / ref.px, 2);
      if (est > LIMIT * (ref.fromSample ? 1.05 : 1.2)) continue;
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
function readExifJson(webp) {
  try {
    let pos = 12;
    while (pos + 8 <= webp.length) {
      const name = webp.toString('ascii', pos, pos + 4), size = webp.readUInt32LE(pos + 4);
      if (name === 'EXIF') { const d = webp.slice(pos + 8, pos + 8 + size); let i = d.indexOf(Buffer.from('{"')); if (i < 0) i = d.indexOf(0x7b, 22); return i >= 0 ? d.slice(i).toString('utf8') : null; }
      pos += 8 + size + (size % 2);
    }
  } catch (e) {}
  return null;
}
function addStickerExif(webp, packName, publisher) {
  try {
    if (!Buffer.isBuffer(webp) || webp.length < 20 || webp.toString('ascii', 0, 4) !== 'RIFF' || webp.toString('ascii', 8, 12) !== 'WEBP') return webp;
    let base = { emojis: [''] };
    try { const oj = readExifJson(webp); if (oj) { const o = JSON.parse(oj); if (o && typeof o === 'object') base = o; } } catch (e) {}
    base['sticker-pack-id'] = 'roa3.' + Date.now(); base['sticker-pack-name'] = packName || ''; base['sticker-pack-publisher'] = publisher || '';
    const json = Buffer.from(JSON.stringify(base), 'utf8');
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

// تقدير كم ثانية تنحشر في ملصق واحد بجودة معقولة (384px / 12 فريم / جودة 38) من عينات في بداية ووسط ونهاية الفيديو
async function planParts(input, total, srcFps, cover, tmpDir) {
  const BUDGET = 820000, sl = 3, rf = Math.min(12, srcFps || 12);
  let worst = 0;
  for (const frac of [0.12, 0.5, 0.88]) {
    const smp = path.join(tmpDir, 'plan_' + frac + '.webp');
    try {
      await run(['-y', '-v', 'error', '-ss', String(Math.max(0, total * frac - sl / 2)), '-t', String(sl), '-i', input, '-an', '-vf', `fps=${rf},${fitFilter(384, cover)}`, '-c:v', 'libwebp_anim', '-loop', '0', '-q:v', '38', '-compression_level', '4', smp]);
      worst = Math.max(worst, fs.statSync(smp).size / sl);
    } catch (e) {} finally { try { fs.unlinkSync(smp); } catch (e) {} }
  }
  if (!worst) return { n: 1, len: total };
  const maxLen = Math.max(4, BUDGET / (worst * 1.1));
  if (total <= maxLen) return { n: 1, len: total };
  const n = Math.min(20, Math.ceil(total / maxLen));
  return { n, len: total / n };
}

async function sendSoundSticker(sock, jid, opts) {
  const B = await import('@whiskeysockets/baileys');
  const d = B.default;
  const pick = (n) => B[n] || (d && d[n]);
  const proto = pick('proto'), prepare = pick('prepareWAMessageMedia'), genId = pick('generateMessageIDV2');
  if (!installSoundStickerCodec(proto)) throw new Error('فشل الفحص الذاتي لترميز الملصق الصوتي');

  const input = opts.filePath;
  const reuse = opts.audioMessage || null; // صوت جاهز من ملصق صوتي موجود (لتغيير الحقوق بدون اعادة ترميز)
  const audioSrc = opts.audioPath || (opts.useVideoAudio ? input : null);
  if (!audioSrc && !reuse) throw new Error('ما فيه مصدر صوت');
  const hasAudio = reuse ? true : (await probe(audioSrc)).hasAudio;
  const inExt = path.extname(input).toLowerCase();
  // فيديو بدون صوت: نرسله ملصق متحرك عادي بطول الفيديو كامل بدل ما نرمي خطأ
  if (!hasAudio && !(opts.useVideoAudio && !opts.audioPath && inExt !== '.webp' && !['.jpg', '.jpeg', '.png'].includes(inExt))) throw new Error('الملف ما فيه صوت');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snd-'));
  try {
    const ogg = path.join(dir, 'a.ogg'), webpPath = path.join(dir, 's.webp');
    const maxSec = opts.maxSeconds > 0 ? Math.min(opts.maxSeconds, 900) : 900; // سقف أمان 15 دقيقة
    const ext = inExt;
    const isVideoSrc = ext !== '.webp' && !['.jpg', '.jpeg', '.png'].includes(ext);
    const cover = opts.fit === 'cover';
    const credit = (w) => ((opts.packName || opts.publisher) ? addStickerExif(w, opts.packName, opts.publisher) : w);
    const up = { upload: sock.waUploadToServer };
    const say = (t) => { try { if (typeof opts.onInfo === 'function') opts.onInfo(t); } catch (e) {} };

    // الفيديو الطويل: يتقسم لعدة ملصقات متتالية، كل واحد بجودة سليمة (بدل ملصق واحد مشوّه بمربعات)
    let plan = { n: 1, len: 0 }, vInfo = null;
    if (isVideoSrc && !reuse) {
      vInfo = await probe(input);
      const total = Math.min(vInfo.duration || 0, maxSec);
      plan = { n: 1, len: total }; // ملصق واحد دايماً: toAnimWebp بينزّل الجودة حسب الحاجة
    }
    if (plan.n > 1) {
      say('📏 الفيديو طويل (' + Math.round(Math.min(vInfo.duration, maxSec)) + ' ثانية): بنقسمه ' + plan.n + ' ملصقات متتالية عشان تبقى الجودة سليمة');
      for (let k = 0; k < plan.n; k++) {
        const start = k * plan.len;
        const w = credit(await toAnimWebp(input, webpPath, { loopImage: false, seconds: 0, cover, start, length: plan.len }));
        if (hasAudio) {
          await toOpus(audioSrc, ogg, plan.len, audioSrc === input ? start : 0);
          const secs = Math.max(1, Math.round((await probe(ogg)).duration) || Math.round(plan.len));
          await relayAudioSticker(sock, jid, w, ogg, null, secs, up, prepare, genId);
        } else {
          await sock.sendMessage(jid, { sticker: w });
        }
        if (k < plan.n - 1) await new Promise((r0) => setTimeout(r0, 800));
      }
      return { parts: plan.n };
    }

    if (!hasAudio) {
      say('🔇 هذا الفيديو ما فيه مسار صوت، فأرسلته ملصق بدون صوت');
      const wsil = credit(await toAnimWebp(input, webpPath, { loopImage: false, seconds: 0, cover, maxSeconds: maxSec }));
      await sock.sendMessage(jid, { sticker: wsil });
      return { parts: 1 };
    }
    if (!reuse) {
      await toOpus(audioSrc, ogg, maxSec);
      const vol = await maxVolume(ogg);
      if (vol !== null && vol < -60) say('🔇 تنبيه: الصوت بالملف الأصلي صامت تقريباً');
    }
    const seconds = reuse ? (Number(reuse.seconds) || 10) : Math.max(1, Math.min(maxSec, Math.round((await probe(ogg)).duration) || 10));
    let webp;
    if (ext === '.webp') webp = fs.readFileSync(input);
    else webp = await toAnimWebp(input, webpPath, { loopImage: ['.jpg', '.jpeg', '.png'].includes(ext), seconds: Math.min(seconds, 4), cover, maxSeconds: maxSec });
    webp = credit(webp);
    await relayAudioSticker(sock, jid, webp, ogg, reuse, seconds, up, prepare, genId);
    return { parts: 1 };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function relayAudioSticker(sock, jid, webp, oggPath, reuse, seconds, up, prepare, genId) {
  const { stickerMessage } = await prepare({ sticker: webp }, up);
  const audioMessage = reuse ? reuse : (await prepare({ audio: fs.readFileSync(oggPath), mimetype: 'audio/ogg; codecs=opus', seconds }, up)).audioMessage;
  stickerMessage.isAnimated = webp.includes(Buffer.from('ANIM'));
  stickerMessage.width = 512; stickerMessage.height = 512;
  stickerMessage.audioMessage = audioMessage;
  await sock.relayMessage(jid, { audioStickerMessage: { message: { stickerMessage } } }, { messageId: genId(sock.user.id) });
}

async function sendStickerKeepCtx(sock, jid, webp, ctxRaw) {
  const B = await import('@whiskeysockets/baileys'); const d = B.default; const pick = (n) => B[n] || (d && d[n]);
  const proto = pick('proto'), prepare = pick('prepareWAMessageMedia'), genId = pick('generateMessageIDV2');
  installSoundStickerCodec(proto);
  const { stickerMessage } = await prepare({ sticker: webp }, { upload: sock.waUploadToServer });
  stickerMessage.isAnimated = webp.includes(Buffer.from('ANIM'));
  if (ctxRaw) Object.defineProperty(stickerMessage, '__rawContext', { value: ctxRaw, enumerable: false, configurable: true });
  await sock.relayMessage(jid, { stickerMessage }, { messageId: genId(sock.user.id) });
}

module.exports = { getAudioBySha, getUnknownLog, readExifJson, sendStickerKeepCtx, getStickerContextRaw, webpChunks, getQuotedRaw, findAudioMessage, describeRaw, installSoundStickerCodec, installSoundStickerDecoder, sendSoundSticker, addStickerExif, toAnimWebp };
