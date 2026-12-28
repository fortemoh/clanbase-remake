// Shared by the endpoints: errors, input checks, the database and the archive.

export const DAY = 86400;
export const now = () => Math.floor(Date.now() / 1000);

export class Fail extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export const fail = (message, status) => { throw new Fail(message, status); };

// ---------- tokens
const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const token = () => b64(crypto.getRandomValues(new Uint8Array(24)));
// Encrypts a short text so it can pass through someone else's hands, and back; null when it isn't ours or over an hour old
const sealKey = async (secret) => {
  if (!secret) fail('Server secret is not configured.', 500);
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`seal ${secret}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);
};
export const seal = async (secret, s) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const box = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealKey(secret), new TextEncoder().encode(`${now()} ${s}`));
  return b64(new Uint8Array([...iv, ...new Uint8Array(box)]));
};
export const unseal = async (secret, sealed) => {
  if (!secret || !sealed) return null;
  try {
    const bytes = Uint8Array.from(atob(sealed.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0));
    const [, at, s] = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await sealKey(secret), bytes.slice(12))).match(/^(\d+) (.*)$/);
    return now() - at < 3600 ? s : null;
  } catch { return null; }
};
export const hash = async (s) => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)))));

// ---------- input
// Control characters and the invisible ones that can reverse or hide text
const HIDDEN = /[\p{Cc}\p{Zl}\p{Zp}​-‏‪-‮⁠-⁩﻿]/gu;
export const text = (v, label, max, min = 1) => {
  const s = typeof v === 'string' ? v.replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim() : '';
  if (s.length < min) fail(s ? `${label} is too short.` : `${label} is missing.`);
  if (s.length > max) fail(`${label} can have at most ${max} characters.`);
  return s;
};
// The same, but it may have several lines
export const lines = (v, label, max) => {
  const s = typeof v === 'string' ? v.split(/\r\n?|\n/).map((x) => x.replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim() : '';
  if (!s) fail(`${label} is empty.`);
  if (s.length > max) fail(`${label} can have at most ${max} characters.`);
  return s;
};
export const optional = (v, label, max) => (v == null || v === '' ? null : text(v, label, max, 0) || null);
// A web address, whole: https:// goes before one without; '' for none
export const address = (v, label, max = 200) => {
  const s = optional(v, label, max);
  if (!s) return '';
  let u;
  try { u = new URL(/^[a-z][a-z\d+.-]*:/i.test(s) && !/^[^/:]+:\d/.test(s) ? s : `https://${s}`); } catch { /* below */ }
  if (/\s/.test(s) || !u || !/^https?:$/.test(u.protocol) || !/^[^.]+(\.[^.]+)*\.[a-z][a-z\d-]+$/i.test(u.hostname) || u.username || u.password) fail(`${label} is not a web address, like https://example.com or https://discord.gg/abc.`);
  return u.href;
};
const at = (host, what) => (v) => {
  const u = address(v, `The ${what} link`);
  if (u && (!host.test(new URL(u).hostname) || new URL(u).pathname === '/')) fail(`This is not a link to a ${what === 'Discord' ? 'Discord server, like https://discord.gg/abc' : 'YouTube channel, like https://www.youtube.com/@name'}.`);
  return u;
};
const youtube = at(/^((www|m)\.)?youtube\.com$|^youtu\.be$/i, 'YouTube');
// What a leader can put on the clan's page or take off it (table facts): the check of each
export const FACTS = {
  discord: at(/^((www|ptb|canary)\.)?(discord\.gg|discord(app)?\.com)$/i, 'Discord'),
  youtube: (v) => youtube(typeof v === 'string' && /^\s*@[\w.-]+\s*$/.test(v) ? `https://www.youtube.com/${v.trim()}` : v),
  site: (v) => address(v, 'The website'),
  irc: (v) => optional(v, 'The IRC channel', 60) || '',
};
export const country = (v) => {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !/^[A-Z][A-Za-z ,.]{1,39}$/.test(v)) fail('Unknown country.');
  return v;
};
export const int = (v, label, min, max) => {
  if (!Number.isInteger(v) || v < min || v > max) fail(`${label} is not right.`);
  return v;
};

// ---------- database
export const db = (env) => {
  const st = (sql, args) => env.DB.prepare(sql).bind(...args);
  return {
    one: (sql, ...args) => st(sql, args).first(),
    all: async (sql, ...args) => (await st(sql, args).all()).results,
    run: async (sql, ...args) => (await st(sql, args).run()).meta.changes, // rows changed
    batch: (list) => env.DB.batch(list.map(([sql, ...args]) => st(sql, args))), // all or nothing
  };
};

// ---------- the archive: the same files the pages read (shard sizes as in tools/export_archive.py)
export const archiveData = async (c, path, dir = '/data/') => {
  const r = await c.env.ASSETS.fetch(new Request(new URL(dir + path, c.url || 'https://assets.local')));
  return r.ok ? r.json() : null;
};
export const PLAYER_ID = /^(hid|pid):\d{1,12}$/;
export const archivePlayer = async (c, id) => {
  if (!PLAYER_ID.test(id || '')) return null;
  const P = (await archiveData(c, `p/${Number(id.slice(4)) % 200}.json`))?.[id];
  if (!P) return null;
  return P.moved ? archivePlayer(c, P.moved) : { ...P, id }; // moved: the page turned out to be another player's
};
export const archiveClan = async (c, id) => {
  const C = (await archiveData(c, `c/${id % 500}.json`))?.[id];
  if (!C) return null;
  return C.merged_into ? archiveClan(c, C.merged_into) : { ...C, id };
};
// An old player's nick: the one the admin gave the page, else ClanBase's
export const nickOf = async (c, P) => (await c.db.one('SELECT nick FROM renames WHERE player = ?', P.id))?.nick || P.nick || 'player';
// And their country, the same way
export const landOf = async (c, P) => { const own = await c.db.one('SELECT country FROM flags WHERE player = ?', P.id); return (own ? own.country : P.country) || null; };
// The rating and record an old clan carries on with in a ladder: as in its "All clans" ranking, else as on
// the clan's own page (a hibernating clan). Null for a ladder the clan never played.
export const archiveStanding = async (c, C, lid) => {
  const r = (await archiveData(c, 'old-standings.json', '/'))?.[lid]?.[C.id];
  const s = (C.ladders || []).find((x) => x[0] === lid);
  const played = (C.matches || []).filter((m) => m[2] === lid); // [match, date, ladder, ..., 7: w, l or d]
  if (!r && !s && !played.length) return null;
  const known = r?.[1] != null ? r.slice(1, 4) : s?.[5] != null ? s.slice(5, 8) : ['w', 'l', 'd'].map((x) => played.filter((m) => m[7] === x).length);
  const [w, l, d] = known.map((n) => n || 0);
  return { rating: r?.[0] ?? s?.[4] ?? 1000, w, l, d, streak: r?.[4] || 0 };
};

// ---------- the league
export const FIRST_CLAN = 10000000; // new clans' ids start here, above every archive id
export const FIRST_WAR = 100000000;

const MAPS = ['The Bridge', 'The Hunt', 'V2 Rocket Facility', 'VSUK Abbey', 'Harbor', 'St. Renan', 'Church Final', 'Pipeline']; // open AA ladder map pool
// Open ladders, with the team sizes of their last saved ClanBase rules
export const LADDERS = {
  595: { name: 'Objective Realism', min: 4, max: 12, maps: MAPS },
  560: { name: 'Objective Default', min: 4, max: 12, maps: MAPS },
  588: { name: 'Objective Default 2on2 & 3on3', min: 2, max: 3, maps: MAPS },
  898: { name: 'Objective Realism 2on2 & 3on3', min: 2, max: 3, maps: MAPS }, // merged by tools/merge_ladders.py, as 588
};
export const ladder = (lid) => (Number.isInteger(lid) && Object.hasOwn(LADDERS, lid) ? LADDERS[lid] : fail('This ladder is not open.'));
