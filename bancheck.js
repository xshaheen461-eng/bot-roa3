// bancheck.js — v10.0
const fs = require('fs');
const crypto = require('crypto');
const CH_FILE = 'channels_tracked.json';
const SUB_Q = '6388546374527196';
const TTL = 4 * 60 * 1000;

const FALLBACK_META_CACHE = {};
const FALLBACK_LID_MAP = {};
const _cache = new Map();
let HOOKS = {};
let USER_CHANNELS = {};
let SELF_CHANNELS = new Set();
let dirty = false;
let _selfIdsCache = null;
const LOCAL_LID_TO_PN = {};
const LOCAL_PN_TO_LID = {};

try {
  const r = JSON.parse(fs.readFileSync(CH_FILE, 'utf8'));
  for (const k in r) {
    if (k === '__self__') {
      if (Array.isArray(r[k])) for (const x of r[k]) SELF_CHANNELS.add(String(x));
    } else if (Array.isArray(r[k])) {
      USER_CHANNELS[k] = new Set(r[k].map(String));
    }
  }
} catch (e) {}

setInterval(() => {
  if (!dirty) return;
  try {
    const o = {};
    for (const k in USER_CHANNELS) o[k] = [...USER_CHANNELS[k]];
    o.__self__ = [...SELF_CHANNELS];
    fs.writeFileSync(CH_FILE, JSON.stringify(o));
    dirty = false;
  } catch (e) {}
}, 20000).unref();

function init(h) { if (h && typeof h === 'object') Object.assign(HOOKS, h); }

function jidNum(x) {
  return String(x || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}
function getNumH(x) {
  if (typeof HOOKS.getNum === 'function') { try { return HOOKS.getNum(x); } catch (e) {} }
  return jidNum(x);
}
function getSock(o) {
  if (o && o.sock) { try { return typeof o.sock === 'function' ? o.sock() : o.sock; } catch (e) {} }
  let s = HOOKS.getSock || HOOKS.sock;
  if (typeof s === 'function') { try { s = s(); } catch (e) { s = null; } }
  return s || null;
}
function valFnVal(fnKey, valKey, fallback) {
  let v = HOOKS[fnKey];
  if (typeof v === 'function') { try { v = v(); } catch (e) { v = undefined; } }
  if (v === undefined || v === null) v = HOOKS[valKey];
  if (typeof v === 'function') { try { v = v(); } catch (e) { v = undefined; } }
  return v === undefined || v === null ? fallback : v;
}
function getOwnerNumber() { return String(valFnVal('getOwnerNumber', 'OWNER_NUMBER', '218920972444')); }
function getControlGroup() { return String(valFnVal('getControlGroup', 'CONTROL_GROUP', '') || ''); }
function getBanReasons() { return valFnVal('getBanReasons', 'BAN_REASONS', {}) || {}; }
function getBlackList() { const v = valFnVal('getBlackList', 'blackList', []); return Array.isArray(v) ? v : []; }
function getWhiteList() { const v = valFnVal('getWhiteList', 'whiteList', []); return Array.isArray(v) ? v : []; }
function getKnownBots() { const v = valFnVal('getKnownBots', 'knownBots', []); return Array.isArray(v) ? v : []; }
function getNames() { const v = valFnVal('getNames', 'NAMES', {}); return (v && typeof v === 'object') ? v : {}; }
function getLidMap() { const v = valFnVal('getLidMap', 'lidMap', FALLBACK_LID_MAP); return (v && typeof v === 'object') ? v : FALLBACK_LID_MAP; }
function getMetaCache() { const v = valFnVal('getMetaCache', 'META_CACHE', FALLBACK_META_CACHE); return (v && typeof v === 'object') ? v : FALLBACK_META_CACHE; }
function unwrapH(msg) { if (typeof HOOKS.unwrapMsg === 'function') { try { return HOOKS.unwrapMsg(msg); } catch (e) {} } return msg; }
function extractNumsH(text) {
  if (typeof HOOKS.extractAllNumbers === 'function') { try { return HOOKS.extractAllNumbers(text) || []; } catch (e) {} }
  const out = [];
  const str = String(text || '');
  const rx = /[0-9]{9,15}/g;
  let m;
  while ((m = rx.exec(str)) !== null) { if (!out.includes(m[0])) out.push(m[0]); }
  return out;
}
function linkLid(lid, phone) {
  const fn = HOOKS.linkLidToPhone || HOOKS.link;
  if (typeof fn === 'function') { try { fn(lid, phone); } catch (e) {} }
}
function hasNum(list, n) {
  if (!Array.isArray(list) || !n) return false;
  return list.some(x => jidNum(x) === jidNum(n));
}
function getMeIds(sock) {
  const ids = [];
  if (sock && sock.user) {
    if (sock.user.id) ids.push(jidNum(sock.user.id));
    if (sock.user.lid) ids.push(jidNum(sock.user.lid));
  }
  const owner = jidNum(getOwnerNumber());
  if (owner) ids.push(owner);
  return ids;
}

function linkIdsFromText(str) {
  const out = [];
  const rx = /(?:https?:\/\/)?(?:www\.)?(?:whatsapp\.com\/channel\/|wa\.me\/channel\/)([A-Za-z0-9_-]+)/gi;
  const s = String(str || '');
  let m;
  while ((m = rx.exec(s)) !== null) out.push('link:' + m[1]);
  return out;
}
function extractBioChannels(text) { return new Set(linkIdsFromText(text)); }

function collectChannelsFromObj(obj, out, depth, seen) {
  depth = depth || 0;
  seen = seen || new WeakSet();
  if (!obj || depth > 6) return;
  if (typeof obj === 'string') { for (const id of linkIdsFromText(obj)) out.add(id); return; }
  if (typeof obj !== 'object') return;
  if (Buffer.isBuffer(obj) || obj instanceof Uint8Array) return;
  if (seen.has(obj)) return;
  seen.add(obj);
  if (Array.isArray(obj)) { for (let i = 0; i < obj.length; i++) collectChannelsFromObj(obj[i], out, depth + 1, seen); return; }
  if (obj.forwardedNewsletterMessageInfo) {
    const f = obj.forwardedNewsletterMessageInfo;
    const id = f.newsletterJid || f.newsletter_jid || f.serverId || f.newsletterServerId;
    if (id) out.add(String(id));
  }
  if (obj.newsletterJid) out.add(String(obj.newsletterJid));
  if (obj.newsletter_jid) out.add(String(obj.newsletter_jid));
  const keys = Object.keys(obj);
  for (let i = 0; i < keys.length; i++) {
    const v = obj[keys[i]];
    if (typeof v === 'string') { for (const id of linkIdsFromText(v)) out.add(id); }
    else if (v && typeof v === 'object') collectChannelsFromObj(v, out, depth + 1, seen);
  }
}

function addTrackedChannelRaw(key, id) {
  const k = jidNum(key);
  if (!k || !id) return;
  const s = USER_CHANNELS[k] || (USER_CHANNELS[k] = new Set());
  const v = String(id);
  if (!s.has(v)) { s.add(v); dirty = true; }
}
function addTrackedChannel(num, id) {
  const n = jidNum(num);
  if (!n || !id) return;
  addTrackedChannelRaw(n, id);
  const lm = getLidMap();
  if (lm[n]) addTrackedChannelRaw(lm[n], id);
  if (LOCAL_PN_TO_LID[n]) addTrackedChannelRaw(LOCAL_PN_TO_LID[n], id);
  if (LOCAL_LID_TO_PN[n]) addTrackedChannelRaw(LOCAL_LID_TO_PN[n], id);
  for (const lid in lm) {
    if (jidNum(lm[lid]) === n) addTrackedChannelRaw(lid, id);
  }
}

function trackNewsletterJid(jid) {
  const s = String(jid || '');
  if (!s.endsWith('@newsletter')) return;
  if (!SELF_CHANNELS.has(s)) { SELF_CHANNELS.add(s); dirty = true; }
}
function trackChannelsFromMessage(sender, msg, remoteJid) {
  try {
    const remote = String(remoteJid || '');
    if (remote.endsWith('@newsletter')) { trackNewsletterJid(remote); return; }
    const n = jidNum(sender);
    if (!n || !msg) return;
    const found = new Set();
    collectChannelsFromObj(msg, found, 0, new WeakSet());
    try { const u = unwrapH(msg); if (u && u !== msg) collectChannelsFromObj(u, found, 0, new WeakSet()); } catch (e) {}
    if (!found.size) return;
    for (const id of found) addTrackedChannel(n, id);
  } catch (e) {}
}

async function refreshGroupsLive(sock) {
  if (!sock || typeof sock.groupFetchAllParticipating !== 'function') return;
  try {
    const all = await sock.groupFetchAllParticipating();
    const mc = getMetaCache();
    for (const jid in all) {
      const g = all[jid];
      if (!g) continue;
      mc[jid] = { m: g, t: Date.now() };
      const parts = g.participants || [];
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i] || {};
        const pn = p.phoneNumber ? jidNum(p.phoneNumber) : (p.id && !String(p.id).endsWith('@lid') ? jidNum(p.id) : '');
        const lid = p.lid ? jidNum(p.lid) : (p.id && String(p.id).endsWith('@lid') ? jidNum(p.id) : '');
        if (pn && lid && pn !== lid) {
          LOCAL_LID_TO_PN[lid] = pn;
          LOCAL_PN_TO_LID[pn] = lid;
          linkLid(lid, pn);
        }
      }
    }
  } catch (e) {}
}

async function resolveLid(sock, n, jid, rOnWa) {
  let lid = '';
  if (rOnWa && rOnWa.lid) lid = jidNum(rOnWa.lid);
  if (!lid) lid = LOCAL_PN_TO_LID[n] || '';
  if (!lid) {
    const lm = getLidMap();
    for (const k in lm) if (jidNum(lm[k]) === n) { lid = jidNum(k); break; }
  }
  if (!lid && sock) {
    try {
      const repo = sock.signalRepository && sock.signalRepository.lidMapping;
      if (repo && typeof repo.getLIDForPN === 'function') {
        const l = await repo.getLIDForPN(jid);
        if (l) lid = jidNum(l);
      }
    } catch (e) {}
  }
  if (lid && n && lid !== n) {
    LOCAL_LID_TO_PN[lid] = n;
    LOCAL_PN_TO_LID[n] = lid;
    linkLid(lid, n);
  }
  return lid;
}
async function resolvePnFromLid(sock, lidNum) {
  const lid = jidNum(lidNum);
  if (!lid) return '';
  if (LOCAL_LID_TO_PN[lid]) return LOCAL_LID_TO_PN[lid];
  const lm = getLidMap();
  if (lm[lid]) return jidNum(lm[lid]);
  if (sock) {
    try {
      const repo = sock.signalRepository && sock.signalRepository.lidMapping;
      if (repo && typeof repo.getPNForLID === 'function') {
        const pn = await repo.getPNForLID(lid + '@lid');
        if (pn) return jidNum(pn);
      }
    } catch (e) {}
  }
  return '';
}

async function querySubscribedChannels(sock, variables) {
  if (!sock || typeof sock.query !== 'function') return null;
  const tos = ['@s.whatsapp.net', 's.whatsapp.net'];
  for (let ti = 0; ti < tos.length; ti++) {
    try {
      const id = (typeof sock.generateMessageTag === 'function') ? sock.generateMessageTag() : crypto.randomBytes(8).toString('hex');
      const res = await sock.query({
        tag: 'iq',
        attrs: { id, type: 'get', to: tos[ti], xmlns: 'w:mex' },
        content: [{ tag: 'query', attrs: { query_id: SUB_Q }, content: Buffer.from(JSON.stringify({ variables: variables || {} })) }]
      }, 9000);
      if (!res || !Array.isArray(res.content)) continue;
      const node = res.content.find(c => c && c.tag === 'result');
      if (!node) continue;
      let raw = '';
      if (Buffer.isBuffer(node.content)) raw = node.content.toString('utf8');
      else if (typeof node.content === 'string') raw = node.content;
      else if (node.content) raw = JSON.stringify(node.content);
      if (!raw) continue;
      const body = JSON.parse(raw);
      const d = body && body.data;
      let list = d && (d.xwa2_newsletter_subscribed || d.xwa2_newsletter_subscribed_list);
      if (list && !Array.isArray(list) && Array.isArray(list.edges)) list = list.edges.map(e => (e && e.node) ? e.node : e);
      if (!Array.isArray(list)) continue;
      return list.map(it => String((it && (it.id || it.jid || it.newsletterJid || it.newsletter_jid)) || JSON.stringify(it)));
    } catch (e) {}
  }
  return null;
}
async function getSelfChannelIds(sock, force) {
  if (_selfIdsCache && !force && Date.now() - _selfIdsCache.t < 60000) return _selfIdsCache.ids;
  const ids = await querySubscribedChannels(sock, {});
  if (ids) _selfIdsCache = { ids, t: Date.now() };
  return ids || [];
}
async function queryTargetChannels(sock, n, targetLid, isSelf, isLidOnly, rawLid) {
  if (isSelf) {
    const ids = await getSelfChannelIds(sock, true);
    return { ok: ids !== null, count: ids ? ids.length : null, source: 'مباشر من واتساب (رقم البوت)' };
  }
  const selfIds = await getSelfChannelIds(sock, false);
  const selfKey = selfIds.slice().sort().join('|');
  const tries = [];
  const jid = n ? n + '@s.whatsapp.net' : '';
  if (jid) {
    tries.push({ jid });
    tries.push({ phone_number: '+' + n });
    tries.push({ user_jid: jid });
    tries.push({ contact_id: jid });
    tries.push({ user_id: jid });
    tries.push({ user: n });
    tries.push({ id: n });
  }
  if (targetLid) {
    tries.push({ lid: targetLid + '@lid' });
    tries.push({ jid: targetLid + '@lid' });
    tries.push({ user_jid: targetLid + '@lid' });
    tries.push({ contact_id: targetLid + '@lid' });
  }
  if (rawLid) tries.push({ lid: rawLid + '@lid' });
  if (isLidOnly && n) { tries.push({ jid: n + '@lid' }); tries.push({ lid: n + '@lid' }); }
  for (let i = 0; i < tries.length; i++) {
    const variables = tries[i];
    const ids = await querySubscribedChannels(sock, variables);
    if (!ids) continue;
    const key = ids.slice().sort().join('|');
    if (ids.length > 0 && key === selfKey) continue;
    return { ok: true, count: ids.length, source: 'استعلام مباشر للرقم (' + Object.keys(variables)[0] + ')' };
  }
  return { ok: false, count: null, source: '' };
}

async function tryZervonexBan(number) {
  try {
    const mod = require('@zervonex/baileys');
    if (mod && typeof mod.checkStatusWA === 'function') {
      const r = await Promise.race([
        mod.checkStatusWA(number),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))
      ]);
      if (r) {
        const st = String(r.status || '').toLowerCase();
        const banned = r.isBanned === true || r.banned === true || st === 'banned';
        const restricted = r.isRestricted === true || r.restricted === true || st === 'restricted' || st === 'blocked' || st === 'rate_limited' || /temp/i.test(st);
        if (banned || restricted) return { ok: true, banned: banned, restricted: restricted, status: st || (banned ? 'banned' : 'restricted'), banInfo: r.banInfo || r.ban_info || null };
        if (r.isBanned === false || r.banned === false || st === 'active' || st === 'ok') return { ok: true, banned: false, restricted: false, status: 'active', banInfo: null };
        return { ok: true, banned: false, restricted: false, status: st || 'unknown', banInfo: null };
      }
    }
  } catch (e) {}
  return null;
}

function splitCC(num) {
  const n = jidNum(num);
  const codes = ['218','966','971','20','212','213','216','249','965','974','973','968','967','962','961','964','963','98','92','91','90','86','48','49','44','33','39','34','31','32','41','43','46','47','7','1'];
  for (let i = 0; i < codes.length; i++) {
    const c = codes[i];
    if (n.startsWith(c) && n.length > c.length + 5) return { cc: c, inNum: n.slice(c.length) };
  }
  return { cc: n.slice(0, 3), inNum: n.slice(3) };
}
async function checkV2(num) {
  const n = jidNum(num);
  if (!n || n.length < 8) return { ok: false, error: 'رقم صالح' };
  try {
    const { cc, inNum } = splitCC(n);
    if (!cc || !inNum) return { ok: false, error: 'cc' };
    const p = {
      cc, in: inNum, lg: 'en', lc: 'GB', id: crypto.randomBytes(16).toString('hex'),
      mistyped: '6', network_radio_type: '1', simnum: '1', simros_str: '',
      smoke_auth_key: '', type: 'android', pid: '', af: '', fdid: '', fid: '', hasp: '',
      account_type: '1', extexist: '1', external_source: 'WhatsApp'
    };
    const res = await fetch('https://v.whatsapp.net/v2/exist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'WhatsApp/2.24.10.79 Android/30', 'Accept': '*/*' },
      body: new URLSearchParams(p).toString(),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return { ok: false, error: 'HTTP ' + res.status };
    const d = await res.json().catch(() => null);
    if (!d) return { ok: false, error: 'bad-json' };
    const st = String(d.status || '').toLowerCase();
    if (st === 'ok') {
      const banned = d.banned === true || String(d.banned) === 'true';
      const registered = !(d.registered === false || String(d.registered) === 'false');
      return { ok: true, banned: banned, registered: registered, status: banned ? 'banned' : (registered ? 'active' : 'not_registered'), reason: d.reason || d.ban_reason || '' };
    }
    return { ok: false, error: d.reason || st || 'fail' };
  } catch (e) { return { ok: false, error: e.message || 'err' }; }
}

async function getDevices(sock, n, isLidOnly, lid) {
  let primary = false, linked = 0, err = '';
  if (!sock) return { primary: primary, linked: linked, err: 'no-sock' };
  const jids = [];
  if (!isLidOnly && n) jids.push(n + '@s.whatsapp.net');
  if (lid) jids.push(lid + '@lid');
  if (isLidOnly && n) jids.push(n + '@lid');
  if (!jids.length) return { primary: primary, linked: linked, err: '' };
  try {
    const list = await sock.getUSyncDevices(jids, false, false);
    const mine = (list || []).filter(d => {
      if (!d) return false;
      const u = jidNum(d.user || d.jid || d.id);
      return u === jidNum(n) || (lid && u === jidNum(lid));
    });
    const set = new Set();
    for (let i = 0; i < mine.length; i++) {
      const dev = String(mine[i].device === undefined || mine[i].device === null ? '0' : mine[i].device);
      if (dev === '0' || dev === '' || dev === 'undefined') primary = true;
      else if (dev !== '99') set.add(dev);
    }
    linked = set.size;
  } catch (e) { err = e.message || 'usync-error'; }
  return { primary: primary, linked: linked, err: err };
}

async function resolveTargets(opts) {
  const from = opts.from;
  const text = opts.text || '';
  const ctx = opts.ctx || {};
  const quotedParticipant = opts.quotedParticipant;
  const msg = opts.msg;
  const sock = getSock(opts);
  const out = [];
  function addRaw(j) { const n = jidNum(j); if (n && !out.includes(n)) out.push(n); }
  function addMapped(j) {
    let n = jidNum(j);
    if (!n) return;
    const lm = getLidMap();
    if (lm[n]) n = jidNum(lm[n]);
    else if (LOCAL_LID_TO_PN[n]) n = LOCAL_LID_TO_PN[n];
    if (n && !out.includes(n)) out.push(n);
  }
  if (ctx.mentionedJid && Array.isArray(ctx.mentionedJid)) {
    for (let i = 0; i < ctx.mentionedJid.length; i++) addMapped(ctx.mentionedJid[i]);
  }
  if (quotedParticipant) addMapped(quotedParticipant);
  const typed = extractNumsH(text);
  for (let i = 0; i < typed.length; i++) addMapped(typed[i]);
  if (!out.length && from && !String(from).endsWith('@g.us')) {
    const alt = msg && msg.key && (msg.key.remoteJidAlt || msg.key.senderPn || msg.key.participantAlt || msg.key.participantPn);
    if (alt) addMapped(alt);
    if (!out.length) {
      const n = jidNum(from);
      if (n) {
        const pn = await resolvePnFromLid(sock, n);
        if (pn) addRaw(pn); else addRaw(n);
      }
    }
  }
  if (!out.length && msg && msg.key) {
    const alt = msg.key.participantAlt || msg.key.participantPn || msg.key.participant;
    if (alt) addMapped(alt);
  }
  const resolved = [];
  for (let i = 0; i < out.length; i++) {
    let n = out[i];
    const lm = getLidMap();
    if (lm[n]) n = jidNum(lm[n]);
    else if (LOCAL_LID_TO_PN[n]) n = LOCAL_LID_TO_PN[n];
    else if (n.length >= 14) { const pn = await resolvePnFromLid(sock, n); if (pn) n = pn; }
    if (n && n.length >= 9 && !resolved.includes(n)) resolved.push(n);
  }
  return resolved;
}

async function checkFullProfile(number, opts) {
  opts = opts || {};
  const sock = getSock(opts);
  const rawN = jidNum(number);
  if (!rawN || rawN.length < 9) return { ok: false, error: 'رقم غير صالح' };
  const c = _cache.get(rawN);
  if (c && Date.now() - c.t < TTL && !opts.force) return Object.assign({}, c.data, { cached: true });

  let n = rawN, preLid = '', isLidOnly = false;
  const lm0 = getLidMap();
  if (lm0[rawN]) { preLid = rawN; n = jidNum(lm0[rawN]); }
  else if (LOCAL_LID_TO_PN[rawN]) { preLid = rawN; n = LOCAL_LID_TO_PN[rawN]; }
  else if (rawN.length >= 14) {
    const pn = await resolvePnFromLid(sock, rawN);
    if (pn) { preLid = rawN; n = pn; } else { isLidOnly = true; preLid = rawN; }
  }
  if (!n) n = rawN;
  const me = getMeIds(sock);
  const isSelf = me.includes(n) || (preLid && me.includes(preLid)) || me.includes(rawN);
  const queryJid = isLidOnly ? (preLid || n) + '@lid' : n + '@s.whatsapp.net';

  let registered = null, rOnWa = null, waErr = '';
  try {
    const r = await sock.onWhatsApp(queryJid);
    if (Array.isArray(r) && r[0]) { rOnWa = r[0]; registered = !!r[0].exists; }
  } catch (e) { waErr = e.message || ''; }

  const targetLid = preLid || await resolveLid(sock, n, n + '@s.whatsapp.net', rOnWa);
  if (targetLid && n && targetLid !== n) {
    LOCAL_LID_TO_PN[targetLid] = n;
    LOCAL_PN_TO_LID[n] = targetLid;
    linkLid(targetLid, n);
  }

  let v2 = { ok: false };
  if (!isLidOnly && !isSelf) v2 = await checkV2(n);
  if (v2.ok) {
    if (v2.registered === false) registered = false;
    if (v2.registered === true && registered === null) registered = true;
  }

  const zban = (!isSelf && !isLidOnly) ? await tryZervonexBan(n) : null;
  const dev = await getDevices(sock, n, isLidOnly, targetLid);

  let lock = null;
  if (isSelf && sock && typeof sock.fetchAccountReachoutTimelock === 'function') {
    try { lock = await sock.fetchAccountReachoutTimelock(); } catch (e) {}
  }

  let pfp = false, about = false, business = false, aboutText = '', bizText = '', username = '';
  try { pfp = !!(await sock.profilePictureUrl(queryJid, 'image').catch(() => null)); } catch (e) {}
  try { const s = await sock.fetchStatus(queryJid).catch(() => null); aboutText = (s && (s.status || String(s))) || ''; about = !!aboutText.trim(); } catch (e) {}
  try {
    if (typeof sock.getBusinessProfile === 'function') {
      const b = await sock.getBusinessProfile(queryJid).catch(() => null);
      if (b) { business = !!(b.description || b.category || b.email || b.website); bizText = [b.description, b.category, b.email, b.website].filter(Boolean).join(' '); }
    }
  } catch (e) {}

  if (opts.force) await refreshGroupsLive(sock);

  const bioSet = new Set();
  for (const id of linkIdsFromText(aboutText)) bioSet.add(id);
  for (const id of linkIdsFromText(bizText)) bioSet.add(id);
  for (const id of bioSet) {
    addTrackedChannel(n, id);
    if (targetLid) addTrackedChannel(targetLid, id);
    if (preLid) addTrackedChannel(preLid, id);
  }

  let groupsCount = 0, isAdmin = false;
  const mc = getMetaCache();
  for (const g in mc) {
    const gm = mc[g] && mc[g].m;
    if (!gm || !gm.participants) continue;
    const parts = gm.participants;
    let foundP = null;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i] || {};
      const vals = [jidNum(p.id), jidNum(p.phoneNumber), jidNum(p.lid)].filter(Boolean);
      if (vals.includes(n)) { foundP = p; break; }
      if (targetLid && vals.includes(jidNum(targetLid))) { foundP = p; break; }
      if (preLid && vals.includes(jidNum(preLid))) { foundP = p; break; }
      if (p.id && String(p.id).endsWith('@lid')) {
        const lidN = jidNum(p.id);
        const lm = getLidMap();
        if (lm[lidN] && jidNum(lm[lidN]) === n) { foundP = p; break; }
        if (LOCAL_LID_TO_PN[lidN] && LOCAL_LID_TO_PN[lidN] === n) { foundP = p; break; }
      }
    }
    if (foundP) {
      groupsCount++;
      if (foundP.admin) isAdmin = true;
      if (foundP.username) username = foundP.username;
    }
  }

  const br = getBanReasons(), bl = getBlackList(), wl = getWhiteList(), kb = getKnownBots(), names = getNames();
  const banRec = br[n] || (preLid ? br[preLid] : null) || (targetLid ? br[targetLid] : null) || br[rawN] || null;
  const inBlack = hasNum(bl, n) || (preLid && hasNum(bl, preLid)) || (targetLid && hasNum(bl, targetLid)) || hasNum(bl, rawN);
  const inWhite = hasNum(wl, n) || (preLid && hasNum(wl, preLid)) || hasNum(wl, rawN);
  const isKnownBot = hasNum(kb, n) || (preLid && hasNum(kb, preLid)) || hasNum(kb, rawN);
  const savedName = names[n] || (preLid ? names[preLid] : '') || names[rawN] || '';

  const trackedKeys = [n, rawN, preLid, targetLid].filter(Boolean);
  const trackedSet = new Set();
  for (let i = 0; i < trackedKeys.length; i++) {
    const k = jidNum(trackedKeys[i]);
    const s = USER_CHANNELS[k];
    if (s) for (const id of s) trackedSet.add(id);
  }
  for (const id of bioSet) trackedSet.add(id);

  let chCount = trackedSet.size, chSource = 'مرصود بالبوت';
  const tq = await queryTargetChannels(sock, n, targetLid, isSelf, isLidOnly, preLid);
  if (isSelf) {
    const directCount = (tq.ok && tq.count !== null) ? tq.count : null;
    if (directCount !== null) chCount = Math.max(directCount, SELF_CHANNELS.size, trackedSet.size);
    else chCount = Math.max(SELF_CHANNELS.size, trackedSet.size);
    chSource = directCount !== null ? 'مباشر من واتساب' : 'مرصود بالبوت';
  } else {
    if (tq.ok && tq.count !== null && tq.count > 0) {
      chCount = Math.max(tq.count, trackedSet.size);
      chSource = tq.source || 'استعلام مباشر للرقم';
    } else {
      chCount = trackedSet.size;
      chSource = 'مرصود بالبوت';
    }
  }

  let statusKey = 'active', statusLabel = '✅ مسجل ونشط على واتساب';
  let banType = '', violationReason = '', canAppeal = null;
  if (isSelf) {
    statusLabel = '✅ غير محظور (البوت متصل به الآن)';
    if (lock && lock.isActive) { statusKey = 'restricted'; statusLabel = '⚠️ مقيد من بدء محادثات جديدة'; }
  } else if (isLidOnly) {
    statusKey = 'lid_only';
    statusLabel = '🆔 حساب معروف بـ LID (لم نتمكن من استخراج الرقم)';
  } else if ((v2.ok && v2.banned) || (zban && zban.ok && zban.banned)) {
    statusKey = 'banned'; statusLabel = '🚫 محظور (حسب واتساب)';
    if (zban && zban.banInfo) {
      banType = zban.banInfo.banType || zban.banInfo.ban_type || '';
      violationReason = zban.banInfo.violationReason || zban.banInfo.violation_reason || zban.banInfo.reason || '';
      canAppeal = zban.banInfo.canAppeal !== undefined ? zban.banInfo.canAppeal : zban.banInfo.can_appeal;
    }
  } else if ((v2.ok && v2.status === 'not_registered') || registered === false) {
    statusKey = 'not_registered'; statusLabel = '🚫 غير مسجل / محظور على واتساب';
  } else if ((v2.ok && (v2.restricted || v2.status === 'restricted')) || (zban && zban.ok && zban.restricted)) {
    statusKey = 'restricted'; statusLabel = '⚠️ مقيد حالياً (Restricted)';
  } else if (banRec) {
    statusKey = 'flagged'; statusLabel = '⚠️ نشط لكن عليه سجل طرد/بلاغ بالبوت';
  }

  let score = 0;
  if (statusKey === 'banned' || statusKey === 'not_registered') score += 90;
  if (statusKey === 'restricted') score += 70;
  if (banRec) score += 35;
  if (inBlack) score += 35;
  if (isKnownBot) score += 30;
  if (inWhite) score -= 20;
  if (dev.linked === 1) score += 5;
  else if (dev.linked === 2) score += 15;
  else if (dev.linked >= 3) score += 25;
  if (isSelf && chCount >= 30) score += 35;
  else if (chCount >= 30) score += 20;
  else if (chCount >= 10) score += 10;
  else if (chCount >= 1) score += 5;
  if (groupsCount >= 10) score += 10;
  else if (groupsCount >= 3) score += 5;
  if (isAdmin) score += 5;
  if (business) score += 5;
  if (username) score += 3;
  if (pfp && about) score += 3;
  score = Math.max(0, Math.min(100, score));

  let label = '✅ طبيعي / خفيف', reports = '10+ بلاغات';
  if (score >= 80) { label = '🔥 مفنش / خطر عالي جداً'; reports = '2 إلى 3 بلاغات'; }
  else if (score >= 50) { label = '⚡ قوي / مؤثر'; reports = '3 إلى 5 بلاغات'; }
  else if (score >= 25) { label = '📱 نشط متوسط'; reports = '6 إلى 9 بلاغات'; }

  const data = {
    ok: true, number: n, rawNumber: rawN, isSelf: isSelf, isLidOnly: isLidOnly, registered: registered,
    statusKey: statusKey, statusLabel: statusLabel, banType: banType, violationReason: violationReason, canAppeal: canAppeal,
    lock: lock, devices: dev, profile: { pfp: pfp, about: about, business: business, username: username },
    channels: { count: chCount, source: chSource, tracked: trackedSet.size, directTried: tq.ok, directCount: tq.count },
    groupsCount: groupsCount, isAdmin: isAdmin, name: savedName, inBlack: inBlack, inWhite: inWhite, isKnownBot: isKnownBot,
    banRec: banRec, lidMapped: targetLid || preLid || '', score: score, label: label, reports: reports, waErr: waErr
  };
  _cache.set(rawN, { data: data, t: Date.now() });
  if (n !== rawN) _cache.set(n, { data: data, t: Date.now() });
  return data;
}

function formatProfile(p) {
  const L = ['『 🔎 فحص الحساب 』', ''];
  if (p.isLidOnly) {
    L.push('📱 الرقم: غير معروف');
    L.push('🆔 LID: ' + p.number);
  } else {
    L.push('📱 الرقم: +' + p.number + (p.isSelf ? ' (رقم البوت)' : ''));
    if (p.lidMapped && jidNum(p.lidMapped) !== jidNum(p.number)) L.push('🆔 LID: ' + p.lidMapped);
  }
  if (p.name) L.push('👤 الاسم: ' + p.name);
  L.push('📊 الحالة: ' + p.statusLabel);
  if (p.isSelf) {
    L.push('🛡️ الحظر: ✅ غير محظور');
    L.push(p.lock && p.lock.isActive ? '⚠️ التقييد: مقيد حالياً من بدء المحادثات' : '⚠️ التقييد: لا يوجد تقييد على بدء المحادثات');
  } else {
    if (p.isLidOnly) L.push('📲 مسجل في واتساب: تعذر تأكيده (LID)');
    else L.push('📲 مسجل في واتساب: ' + (p.registered === true ? 'نعم' : p.registered === false ? 'لا (محذوف/محظور/غير مسجل)' : 'تعذر'));
    const directBan = p.statusKey === 'banned' || p.statusKey === 'not_registered';
    L.push('🚫 حظر/تقييد مباشر: ' + (directBan ? 'نعم' : p.statusKey === 'restricted' ? 'مقيد' : 'لا توجد إشارة مباشرة'));
    if (p.banType) L.push('📌 نوع الحظر: ' + p.banType);
    if (p.violationReason) L.push('📌 سبب المخالفة: ' + p.violationReason);
    if (p.canAppeal === true) L.push('✅ يمكن الاستئناف');
    else if (p.canAppeal === false) L.push('⛔ لا يمكن الاستئناف');
  }
  L.push('📱 الأجهزة المرتبطة: ' + p.devices.linked + ' إضافية | الأساسي: ' + (p.devices.primary ? 'موجود' : 'غير ظاهر'));
  L.push('👤 البروفايل: صورة ' + (p.profile.pfp ? 'نعم' : 'لا') + ' | نبذة ' + (p.profile.about ? 'نعم' : 'لا') + ' | أعمال ' + (p.profile.business ? 'نعم' : 'لا') + (p.profile.username ? ' | @' + p.profile.username : ''));
  L.push('📡 القنوات المتابعة: ' + p.channels.count + ' (' + p.channels.source + ')');
  L.push('🏷️ القروبات المشترك بها: ' + p.groupsCount + (p.isAdmin ? ' (مشرف 👑)' : ''));
  L.push('', '📋 سجل البوت:');
  L.push(p.banRec ? '• طرد/بلاغ سابق: ' + (p.banRec.reason || '-') + ' (' + (p.banRec.group || '-') + ')' : '• طرد/بلاغ سابق: لا يوجد');
  L.push('• أسود: ' + (p.inBlack ? 'نعم 🚫' : 'لا') + ' | أبيض: ' + (p.inWhite ? 'نعم ✅' : 'لا') + ' | بوت: ' + (p.isKnownBot ? 'نعم 🤖' : 'لا'));
  L.push('', '🧮 التصنيف: ' + p.label + ' | قوة الرقم: ' + p.score + '/100 | تبنيد القروب: ' + p.reports);
  return L.join('\n');
}

async function getChannelCount(num, sock, isSelf) {
  const p = await checkFullProfile(num, { sock: sock, force: false });
  return p.ok ? { count: p.channels.count, source: p.channels.source } : { count: 0, source: 'error' };
}

async function isDangerous(number, opts) {
  const sock = getSock(opts);
  const rawN = jidNum(number);
  let n = rawN;
  const lm = getLidMap();
  if (lm[n]) n = jidNum(lm[n]);
  else if (LOCAL_LID_TO_PN[n]) n = LOCAL_LID_TO_PN[n];
  else if (n.length >= 14) { const pn = await resolvePnFromLid(sock, n); if (pn) n = pn; }
  const br = getBanReasons();
  if (br[n] || br[rawN] || hasNum(getBlackList(), n) || hasNum(getBlackList(), rawN)) {
    return { dangerous: true, info: { label: 'سجل/بلاك' } };
  }
  if (sock && n.length < 14) {
    const v2 = await checkV2(n);
    if (v2.ok && (v2.banned || v2.registered === false)) return { dangerous: true, info: { label: v2.banned ? 'محظور' : 'غير مسجل' } };
    const d = await getDevices(sock, n, false, '');
    if (d.linked >= 2) return { dangerous: true, info: { label: 'أجهزة متعددة' } };
  }
  return { dangerous: false, info: { label: 'طبيعي' } };
}

async function handleCommand(opts) {
  const from = opts.from;
  const reply = opts.reply;
  const sock = getSock(opts);
  const send = async (t) => { try { await reply(from, t); } catch (e) {} };
  const targets = await resolveTargets(opts);
  if (!targets.length) {
    await send('❌ منشن الشخص أو رد عليه أو اكتب رقمه، أو أرسل الأمر بالخاص.');
    return true;
  }
  const control = getControlGroup();
  const list = targets.slice(0, 3);
  for (let i = 0; i < list.length; i++) {
    const num = list[i];
    await send('⏳ جاري الفحص عن ' + num + ' ...');
    const p = await checkFullProfile(num, { sock: sock, force: true });
    if (!p.ok) { await send('❌ فشل: ' + p.error); continue; }
    const txt = formatProfile(p);
    await send(txt);
    if (control && from !== control && sock && typeof sock.sendMessage === 'function') {
      try { await sock.sendMessage(control, { text: '📋 نتيجة فحص من ' + from + ':\n\n' + txt }); } catch (e) {}
    }
  }
  return true;
}

module.exports = {
  init: init,
  trackNewsletterJid: trackNewsletterJid,
  trackChannelsFromMessage: trackChannelsFromMessage,
  isDangerous: isDangerous,
  checkFullProfile: checkFullProfile,
  formatProfile: formatProfile,
  handleCommand: handleCommand,
  getChannelCount: getChannelCount,
  querySubscribedChannels: querySubscribedChannels,
  getSelfChannelIds: getSelfChannelIds
};
