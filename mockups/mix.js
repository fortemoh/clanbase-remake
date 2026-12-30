// Allied Assault Mix lobbies (/mix and /mix/<code>):
// Frontspawn-style slots, captains picking maps, random shuffle, player-only server details,
// mutual score confirmation, mutual cancel, room chat, Mix ELO, Clan-takes-a-Team, cheap ?v= polling, and synthesized sounds.
(() => {
  if (window.cbMoved) return;
  const app = document.getElementById('app');
  if (!app || document.body.dataset.page !== 'mix') return;
  const { cbUrl, cbCup: cup = () => '' } = window;
  const $ = (sel, el = app) => el.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const flag = (c) => (c && window.cbFlags[c] ? `<img class="f flag" src="/img/flags/${window.cbFlags[c]}.svg" alt="" title="${esc(c)}">` : '');
  const loginUrl = () => `/api/login?next=${encodeURIComponent(location.pathname + location.search)}`;
  const shortMap = (m) => ({ 'V2 Rocket Facility': 'V2', 'The Bridge': 'Bridge', 'The Hunt': 'Hunt', 'VSUK Abbey': 'Abbey', 'St. Renan': 'Renan', 'Church Final': 'Church', 'Destroyed Village': 'Village', 'Omaha Beach': 'Omaha' }[m] || m);
  const shortMode = (m) => (m === 'realism' ? 'Realism' : 'Default');
  const hhmm = (ts) => new Date(ts * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const relDay = (ts) => new Date(ts * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const namesList = (list) => (list.length <= 2 ? list.join(' and ') : `${list.slice(0, 2).join(', ')} and ${list.length === 3 ? list[2] : `${list.length - 2} more`}`);
  const ratingFmt = (n) => Number(n).toLocaleString('de-DE');
  const fmtDelta = (d) => (d == null ? '' : `<span class="mx-delta ${d >= 0 ? 'up' : 'dn'}">${d >= 0 ? '+' : '−'}${Math.abs(d)}</span>`);
  const parseLids = (v) => (Array.isArray(v) ? v : v ? String(v).split(',').map(Number) : []);
  const ladderFor = (mode, teamSize) => (teamSize < 2 || teamSize > 12 ? null : teamSize <= 3 ? (mode === 'realism' ? 898 : 588) : (mode === 'realism' ? 595 : 560));
  const validLids = (mode, size) => (size === 2 ? [] : size ? [ladderFor(mode, size / 2)].filter(Boolean) : (mode === 'realism' ? [595, 898] : [560, 588]));
  const teamName = (m, side) => (side === 'a' ? m.clan_a?.name || 'Team A' : m.clan_b?.name || 'Team B');

  const api = async (path, body) => {
    const r = await (body === undefined
      ? window.cbFetch(`/api/${path}`)
      : fetch(`/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
      .catch(() => { throw new Error('The site can’t be reached. Check your connection and try again.'); });
    if (body !== undefined) window.cbForget?.();
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Try again.'), { status: r.status });
    return j;
  };

  const copyText = async (val) => {
    if (!val) return false;
    try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(val); return true; } } catch { /* fallback */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = val; ta.readOnly = true; ta.style.cssText = 'position:fixed;left:-9999px';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch { return false; }
  };

  // ---------- synthesized Web Audio sounds (ported from MohArena match-sounds.js; zero downloads)
  const sounds = (() => {
    const bell = (hz, start, len, loud = 1) => [
      ['sine', hz, start, len, loud], ['sine', hz * 2, start, len * 0.55, loud * 0.28], ['sine', hz * 3.01, start, len * 0.3, loud * 0.12],
    ];
    const bar = (hz, start, loud = 1) => [
      ['sine', hz, start, 0.34, loud], ['sine', hz * 3.93, start, 0.08, loud * 0.35], ['sine', hz * 9.2, start, 0.03, loud * 0.1], ['knock', 1200, start, 0.012, loud * 0.4],
    ];
    const ping = (hz, start, len) => [['sine', hz, start, len, 1, 0.012]];
    const MAP = {
      nudge: [0.265, [bell(784, 0, 0.5), bell(1047, 0.16, 0.6), bell(784, 0.5, 0.5), bell(1047, 0.66, 0.9)]],
      started: [0.204, [ping(740, 0, 0.47), ping(740, 0.6, 0.47), ping(740, 1.2, 0.47), ping(1480, 1.8, 1.7)]],
      server: [0.414, [[['sine', 523, 0, 0.14, 1], ['sine', 784, 0.15, 0.14, 1], ['sine', 1047, 0.3, 0.36, 1]]]],
      allReady: [0.264, [bell(587, 0, 0.9, 0.8), bell(740, 0.05, 0.9, 0.7), bell(880, 0.1, 0.9, 0.7), bell(1175, 0.15, 1, 0.6)]],
      removed: [0.364, [bar(392, 0), bar(330, 0.12), bar(262, 0.24), bar(196, 0.36, 1.2)]],
      host: [0.264, [bell(1047, 0, 0.4, 0.8), bell(1319, 0.07, 0.4, 0.8), bell(1568, 0.14, 0.5, 0.8), bell(2093, 0.21, 0.9, 0.7)]],
      joined: [0.18, [bar(659, 0), bar(988, 0.09)]],
      left: [0.222, [bar(440, 0), bar(330, 0.1)]],
      switched: [0.353, [[['sine', 587, 0, 0.06, 1], ['sine', 740, 0.07, 0.08, 1]]]],
      chat: [0.299, [[['sine', 988, 0, 0.07, 1]]]],
    };
    let ctx = null, noise = null;
    const unlock = () => {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      if (!ctx) ctx = new C();
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    };
    ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach((ev) => document.addEventListener(ev, unlock, { passive: true }));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) unlock(); });
    unlock();
    const fire = (name) => {
      const [level, parts] = MAP[name];
      const out = ctx.createGain();
      out.gain.value = level;
      out.connect(ctx.destination);
      parts.flat().forEach(([kind, hz, start, len, loud, rise = 0.004]) => {
        const at = ctx.currentTime + 0.02 + start;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(loud, at + rise);
        env.gain.exponentialRampToValueAtTime(0.0001, at + len);
        env.connect(out);
        let src;
        if (kind === 'knock') {
          if (!noise) {
            noise = ctx.createBuffer(1, ctx.sampleRate / 10, ctx.sampleRate);
            const d = noise.getChannelData(0);
            for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
          }
          src = ctx.createBufferSource(); src.buffer = noise;
          const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7; lp.frequency.value = hz;
          src.connect(lp).connect(env);
        } else {
          src = ctx.createOscillator(); src.type = kind; src.frequency.value = hz;
          src.connect(env);
        }
        src.start(at); src.stop(at + len + 0.01);
      });
    };
    return {
      play(name) {
        if (!MAP[name]) return;
        if (!ctx) unlock();
        if (!ctx) return;
        if (ctx.state === 'running') { fire(name); return; }
        const t = Date.now();
        ctx.resume().then(() => { if (Date.now() - t < 1500) fire(name); }).catch(() => {});
      },
    };
  })();

  // ---------- icons
  const CROWN = '<svg class="mx-i" viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M1.5 12.5h13l-1-7-3 2.5L8 3 5.5 8l-3-2.5-1 7z"/></svg>';
  const SHARE = '<svg class="mx-i" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11.2" cy="3.5" r="2"/><circle cx="3.6" cy="8" r="2"/><circle cx="11.2" cy="12.5" r="2"/><path d="M5.4 7l4-2.5M5.4 9l4 2.5"/></svg>';
  const TRASH = '<svg class="mx-i" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5h11M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M4 4.5l.7 8.5a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9l.7-8.5"/></svg>';
  const COPY = '<svg class="mx-i" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="5" width="8.5" height="8.5" rx="1.5"/><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"/></svg>';
  const VOICE = '<svg class="mx-i" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 9.5v-1a5.5 5.5 0 0 1 11 0v1"/><rect x="1.5" y="9" width="2.8" height="4.5" rx="1"/><rect x="11.7" y="9" width="2.8" height="4.5" rx="1"/></svg>';
  const LOCK = '<svg class="mx-i" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2"/></svg>';
  const fmtClock = (sec) => { const s = Math.max(0, Math.floor(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  // ---------- /mix list page
  async function mixListPage(me) {
    document.title = 'ClanBase — Mix';
    const ready = !!me.user?.ready;
    const ledClans = (me.clans || []).filter((k) => k.leader).map((k) => ({ ...k, lids: parseLids(k.lids) }));
    const myClanIds = new Set((me.clans || []).map((k) => k.id));
    const createBtn = ready
      ? '<button type="button" class="btn" id="mix-new-toggle">+ Create mix</button>'
      : me.user ? '<a class="btn" href="/account">Choose your player</a>'
      : `<a class="btn" href="${esc(loginUrl())}">Log in to create a mix</a>`;

    app.innerHTML = `<nav class="crumbs"><a href="/">Home</a> › <span>Mix</span></nav>
      <div class="pagetitle">
        <div><h1><img class="gicon" src="/img/mohaa.svg" alt=""> Mix</h1><div class="pt-sub"><span>Allied Assault</span><span>Objective Default &amp; Realism</span></div></div>
        <div class="pt-actions">${createBtn}</div>
      </div>
      ${ready ? `<form class="challenge mix-create" id="mix-create" hidden>
        <fieldset>
          <legend>Mode</legend>
          <div class="pills">
            <label><input type="radio" name="mode" value="default" checked><span>Default</span></label>
            <label><input type="radio" name="mode" value="realism"><span>Realism</span></label>
          </div>
        </fieldset>
        <fieldset>
          <legend>Size</legend>
          <div class="pills">
            ${[[2, '1v1'], [4, '2v2'], [6, '3v3'], [8, '4v4'], [10, '5v5'], [12, '6v6'], [0, 'Any size']].map(([n, l]) =>
              `<label><input type="radio" name="size" value="${n}"${n === 8 ? ' checked' : ''}><span>${l}</span></label>`).join('')}
          </div>
        </fieldset>
        ${ledClans.length ? `<fieldset id="mix-clan-field" hidden>
          <legend>Play as</legend>
          <div class="pills" id="mix-clan-pills"></div>
        </fieldset>` : ''}
        <fieldset>
          <legend>Name <small>(optional)</small></legend>
          <input class="input" name="name" maxlength="60" placeholder="${esc(`${me.user.nick}’s mix`)}">
        </fieldset>
        <div class="acts"><button class="btn" type="submit">Create mix</button><button type="button" class="btn-ghost" id="mix-new-cancel">Cancel</button></div>
      </form>` : ''}
      <section class="qq-card" id="qq-box" aria-label="Quick Queue"><p class="dim loading">Loading queue…</p></section>
      <div id="mix-lists"><p class="dim loading">Loading mixes…</p></div>`;

    const createForm = $('#mix-create');
    const syncClanOptions = () => {
      const field = $('#mix-clan-field');
      const box = $('#mix-clan-pills');
      if (!createForm || !field || !box) return;
      const mode = createForm.querySelector('input[name="mode"]:checked')?.value || 'default';
      const size = Number(createForm.querySelector('input[name="size"]:checked')?.value ?? 8);
      const need = validLids(mode, size);
      const eligible = need.length ? ledClans.filter((k) => need.some((l) => k.lids.includes(l))) : [];
      const prev = createForm.querySelector('input[name="clan"]:checked')?.value || '';
      const keep = eligible.some((k) => String(k.id) === prev) ? prev : '';
      field.hidden = !eligible.length;
      box.innerHTML = `<label><input type="radio" name="clan" value=""${!keep ? ' checked' : ''}><span>Mix</span></label>`
        + eligible.map((k) => `<label><input type="radio" name="clan" value="${k.id}"${String(k.id) === keep ? ' checked' : ''}><span>${flag(k.country)}${esc(k.name)}${cup(k.id)}</span></label>`).join('');
      const nameIn = createForm.querySelector('input[name="name"]');
      const picked = eligible.find((k) => String(k.id) === keep);
      if (nameIn) nameIn.placeholder = picked ? `${picked.name} mix` : `${me.user.nick}’s mix`;
    };
    syncClanOptions();

    createForm?.addEventListener('change', (e) => {
      if (e.target.name === 'mode' || e.target.name === 'size') syncClanOptions();
      else if (e.target.name === 'clan') {
        const picked = ledClans.find((k) => String(k.id) === e.target.value);
        const nameIn = createForm.querySelector('input[name="name"]');
        if (nameIn) nameIn.placeholder = picked ? `${picked.name} mix` : `${me.user.nick}’s mix`;
      }
    });

    $('#mix-new-toggle')?.addEventListener('click', () => {
      createForm.hidden = !createForm.hidden;
      if (!createForm.hidden) { syncClanOptions(); createForm.querySelector('input[name="name"]')?.focus(); }
    });
    $('#mix-new-cancel')?.addEventListener('click', () => { createForm.hidden = true; });
    createForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (createForm.dataset.busy) return;
      createForm.dataset.busy = '1';
      const btn = createForm.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      createForm.nextElementSibling?.matches?.('.msg') && createForm.nextElementSibling.remove();
      try {
        const fd = new FormData(createForm);
        const clan = fd.get('clan') ? Number(fd.get('clan')) : undefined;
        const created = await api('mixes', { mode: fd.get('mode'), size: Number(fd.get('size')), name: String(fd.get('name') || '').trim() || undefined, clan });
        location.href = cbUrl.mix(created.code);
      } catch (err) {
        createForm.insertAdjacentHTML('afterend', `<p class="msg" role="alert">${esc(err.message)}</p>`);
        delete createForm.dataset.busy;
        if (btn) btn.disabled = false;
      }
    });

    const rowHtml = (r, kind) => {
      const mine = me.user && r.members.some((m) => m.id === me.user.id);
      const maps = [r.map_a, r.map_b, r.map_c].filter(Boolean).map(shortMap).join(' / ');
      const count = kind === 'live'
        ? `${r.members.filter((m) => m.side === 'a').length}v${r.members.filter((m) => m.side === 'b').length}`
        : kind === 'recent' ? `${r.score_a}–${r.score_b}`
        : r.size ? `${r.players}/${r.size}` : `${r.players} in`;
      const full = r.size && r.players >= r.size;
      const limit = r.size ? r.size / 2 : 10;
      const aLen = r.members.filter((m) => m.side === 'a').length;
      const bLen = r.members.filter((m) => m.side === 'b').length;
      const canQuickJoin = (aLen < limit && (!r.clan_a || myClanIds.has(r.clan_a.id)))
        || (bLen < limit && (!r.clan_b || myClanIds.has(r.clan_b.id)));
      const matchup = r.clan_a || r.clan_b
        ? `<b class="mx-vs-tag">${r.clan_a ? `${esc(r.clan_a.name)}${cup(r.clan_a.id)}` : 'Mix'} vs ${r.clan_b ? `${esc(r.clan_b.name)}${cup(r.clan_b.id)}` : 'Mix'}</b> · `
        : r.source === 'queue' ? (r.map_c ? '<b class="mx-vs-tag">Quick BO3</b> · ' : r.map_b ? '<b class="mx-vs-tag">Quick 2-map</b> · ' : '<b class="mx-vs-tag">Quick BO1</b> · ') : '';
      const sideLabel = (side, clan) => (clan
        ? `<span class="mx-host-txt">${flag(clan.country)}${esc(clan.name)}${cup(clan.id)}</span>`
        : r.members.filter((m) => m.side === side).map((m) => esc(m.nick)).join(', '));
      const people = kind === 'recent'
        ? `${sideLabel('a', r.clan_a)} <span class="dim">vs</span> ${sideLabel('b', r.clan_b)}`
        : r.members.map((m) => `<span${m.id === r.host_id ? ' class="mx-host-txt"' : ''}>${m.id === r.host_id ? CROWN : ''}${esc(m.nick)}</span>`).join(', ');
      const action = kind === 'recent'
        ? `<span class="dim mx-when">${relDay(r.updated)}</span>`
        : mine ? `<a class="btn btn-xs" href="${cbUrl.mix(r.code)}">Open</a>`
        : kind === 'open' && !full && ready && canQuickJoin ? `<button type="button" class="btn btn-xs" data-qjoin="${esc(r.code)}">Join</button>`
        : kind === 'open' && !full && !me.user ? `<a class="btn btn-xs" href="${esc(`/api/login?next=${encodeURIComponent(cbUrl.mix(r.code))}`)}">Log in</a>`
        : `<a class="btn-ghost btn-xs" href="${cbUrl.mix(r.code)}">${kind === 'open' ? 'Open' : 'Watch'}</a>`;
      return `<li class="mx-item${mine ? ' is-mine' : ''}">
        <a class="mx-item-main" href="${cbUrl.mix(r.code)}">
          <span class="mx-item-title"><strong>${esc(r.name)}</strong><small>${matchup}${esc(shortMode(r.mode))}${maps ? ` · ${esc(maps)}` : ''}</small></span>
          <span class="mx-item-people">${people || '<span class="dim">Empty</span>'}</span>
        </a>
        <span class="mx-item-count${kind === 'recent' ? ' is-score' : ''}">${esc(count)}</span>
        <span class="mx-item-act">${action}</span>
      </li>`;
    };

    let lastData = null;
    let rankMode = null;

    const rankingsHtml = (rankings) => {
      const def = rankings?.default || [], real = rankings?.realism || [];
      if (!rankMode) rankMode = def.length || !real.length ? 'default' : 'realism';
      const rows = rankMode === 'realism' ? real : def;
      const pctOf = (p) => { const n = (p.w || 0) + (p.l || 0) + (p.d || 0); return n ? `${Math.round((100 * (p.w || 0)) / n)}%` : '—'; };
      const streakOf = (s) => (s > 0 ? `<span class="streak w">${s}W</span>` : s < 0 ? `<span class="streak l">${-s}L</span>` : '<span class="dim">–</span>');
      return `<div class="mx-rank-head">
          <h3 class="sec-h">Mix player ladders</h3>
          <span class="seg">
            <button type="button" class="${rankMode === 'default' ? 'on' : ''}" data-rank-mode="default">Default</button>
            <button type="button" class="${rankMode === 'realism' ? 'on' : ''}" data-rank-mode="realism">Realism</button>
          </span>
          <a class="mx-ladder-link" href="${cbUrl.ladder(`mix-${rankMode}`)}">Full ${esc(shortMode(rankMode))} ladder »</a>
        </div>
        ${rows.length ? `<div class="tbl-wrap"><table class="tbl compact mx-ranks">
          <thead><tr><th class="c rk">Rank</th><th>Player</th><th class="num">Rating</th><th class="c">W–L–D</th><th class="num hide-sm">Win %</th><th class="num hide-xs">Streak</th></tr></thead>
          <tbody>${rows.map((p, i) => `<tr${i < 3 ? ` class="r${i + 1}"` : ''}>
            <td class="c rk"><span class="rank-n">${i + 1}</span></td>
            <td><span class="clan-cell">${flag(p.country)}<a href="${cbUrl.player(p.player)}">${esc(p.nick)}</a></span></td>
            <td class="num"><span class="rating">${ratingFmt(p.rating)}</span></td>
            <td class="c"><span class="rec">${p.w}–${p.l}–${p.d}</span></td>
            <td class="num hide-sm">${pctOf(p)}</td>
            <td class="num hide-xs">${streakOf(p.streak)}</td>
          </tr>`).join('')}</tbody>
        </table></div>` : `<p class="arch-note">No ranked ${esc(shortMode(rankMode))} mixes finished yet. <a href="${cbUrl.ladder(`mix-${rankMode}`)}">Open ${esc(shortMode(rankMode))} Mix ladder »</a></p>`}`;
    };

    const drawList = (data) => {
      lastData = data;
      const box = $('#mix-lists');
      if (!box) return;
      const parts = [];
      if (data.open.length) parts.push(`<h3 class="sec-h">Open lobbies <small class="dim">${data.open.length}</small></h3><ul class="mx-list">${data.open.map((r) => rowHtml(r, 'open')).join('')}</ul>`);
      if (data.live.length) parts.push(`<h3 class="sec-h">Playing now <small class="dim">${data.live.length}</small></h3><ul class="mx-list">${data.live.map((r) => rowHtml(r, 'live')).join('')}</ul>`);
      if (!data.open.length && !data.live.length) {
        parts.push(`<div class="mx-empty"><p>No open mixes right now.</p><p class="dim">${ready ? 'Click “Create mix” above to start a lobby and share the link.' : 'Log in with Discord to start a mix lobby.'}</p></div>`);
      }
      if (data.recent.length) parts.push(`<h3 class="sec-h">Recent mixes</h3><ul class="mx-list">${data.recent.map((r) => rowHtml(r, 'recent')).join('')}</ul>`);
      const ranks = rankingsHtml(data.rankings);
      if (ranks) parts.push(ranks);
      box.innerHTML = parts.join('');
    };

    // ---------- Quick Queue (CS-style blind matchmaking + party + Ready Check + blind Map Veto)
    const QQ_KEY = 'cb-qq-prefs';
    const loadPrefs = () => {
      try {
        const p = JSON.parse(localStorage.getItem(QQ_KEY) || '{}');
        const modes = Array.isArray(p.modes) && p.modes.length ? p.modes.filter((x) => x === 'default' || x === 'realism') : ['default'];
        const sizes = Array.isArray(p.sizes) && p.sizes.length ? p.sizes.map(Number).filter((n) => [2, 3, 4, 5].includes(n)) : [2, 3, 4];
        const rawFormats = p.v >= 2 && Array.isArray(p.formats) && p.formats.length
          ? p.formats.map(Number).filter((n) => n === 1 || n === 2 || n === 3)
          : [1, 2, 3];
        return { v: 2, modes: modes.length ? modes : ['default'], sizes: sizes.length ? sizes : [2, 3, 4], formats: rawFormats.length ? rawFormats : [1, 2, 3] };
      } catch { return { v: 2, modes: ['default'], sizes: [2, 3, 4], formats: [1, 2, 3] }; }
    };
    const savePrefs = (p) => { try { localStorage.setItem(QQ_KEY, JSON.stringify({ ...p, v: 2 })); } catch { /* ignore */ } };

    let Q = null;
    let prefs = loadPrefs();
    let clockOffset = 0;
    let qqMsg = '';
    let qqErr = false;
    let qqMsgTimer = 0;
    let partyCopiedUntil = 0;
    let lastAbortSeen = '';
    let redirecting = false;
    let inviteParty = (() => {
      const raw = (new URLSearchParams(location.search).get('party') || '').trim().toUpperCase();
      return /^[A-Z0-9]{4,12}$/.test(raw) ? raw : '';
    })();
    const srvNow = () => Math.floor(Date.now() / 1000) + clockOffset;

    const showQqNotice = (msg, isErr = false, sec = 8) => {
      qqMsg = msg || '';
      qqErr = !!isErr;
      clearTimeout(qqMsgTimer);
      if (msg && !isErr && sec) qqMsgTimer = setTimeout(() => { qqMsg = ''; drawQueue(); }, sec * 1000);
      drawQueue();
    };

    const syncTabTitle = () => {
      if (Q?.match?.status === 'ready') document.title = `MATCH FOUND! (${Q.match.accepted_count}/${Q.match.total}) · ClanBase`;
      else if (Q?.match?.status === 'veto') document.title = `${Q.match.my_turn ? 'YOUR TURN · ' : ''}Map Veto · ClanBase`;
      else if (Q?.party?.queued) document.title = `(${Q.counts.total} in queue) Mix · ClanBase`;
      else document.title = 'ClanBase — Mix';
    };

    const notifyDesktop = (title, body) => {
      if (!document.hidden || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      try { new Notification(title, { body }); } catch { /* ignore */ }
    };

    const handleQueueTransitions = (prev, next) => {
      if (!next) return;
      // Seamless redirect into the live Mix room the moment veto finishes (play MohArena started countdown on arrival)
      const finishedMatch = prev?.match && (prev.match.status === 'veto' || prev.match.status === 'ready') && !next.match && next.live_mix?.code === prev.match.code;
      const wokeIntoLive = prev && !prev.live_mix && prev.party?.queued && !next.match && next.live_mix?.mix_code;
      if (!redirecting && (finishedMatch || wokeIntoLive)) {
        redirecting = true;
        try { sessionStorage.setItem('cb-mix-sound', 'started'); } catch { /* ignore */ }
        location.href = cbUrl.mix(next.live_mix.mix_code);
        return;
      }
      // Ready Check popped!
      if (prev?.match?.status !== 'ready' && next.match?.status === 'ready') {
        sounds.play(next.match.me_accepted ? 'allReady' : 'nudge');
        if (!next.match.me_accepted) {
          notifyDesktop('ClanBase Quick Mix — Match found!', `${next.match.team_size}v${next.match.team_size} ${next.match.mode_label} — Click Accept!`);
        }
      } else if (prev?.match?.status === 'ready' && next.match?.status === 'ready' && next.match.accepted_count > prev.match.accepted_count) {
        sounds.play('switched');
      }
      // Entered Map Veto!
      if (prev?.match?.status !== 'veto' && next.match?.status === 'veto') {
        sounds.play(prev?.match?.status === 'ready' ? 'switched' : 'allReady');
        const n = next.match.turn_bans_left || 1;
        if (next.match.my_turn) notifyDesktop('ClanBase Map Veto', `Your turn — ban ${n} map${n > 1 ? 's' : ''}.`);
        else if (prev?.match?.status !== 'ready') notifyDesktop('ClanBase Quick Mix — Match found!', `${next.match.team_size}v${next.match.team_size} ${next.match.mode_label} — Map veto started!`);
      } else if (prev?.match?.status === 'veto' && next.match?.status === 'veto') {
        if ((!prev.match.my_turn && next.match.my_turn) || (prev.match.phase !== next.match.phase && next.match.my_turn)) {
          sounds.play('nudge');
          const n = next.match.turn_bans_left || 1;
          const noteTxt = next.match.phase === 'side'
            ? `Pick starting side for ${next.match.final_map}.`
            : next.match.phase === 'pick'
              ? `Your turn — pick ${next.match.final_map ? 'Map 2' : 'Map 1'}.`
              : `Your turn — ban ${n} map${n > 1 ? 's' : ''}.`;
          notifyDesktop('ClanBase Map Veto', noteTxt);
        } else if ((next.match.bans?.length || 0) > (prev.match.bans?.length || 0) || (!prev.match.final_map && next.match.final_map)) {
          sounds.play('switched');
        }
      }
      // Grace countdown ready to start!
      if (prev && !prev.grace && next.grace && !next.match) {
        sounds.play('allReady');
        notifyDesktop('ClanBase Quick Mix', `${next.grace.team_size}v${next.grace.team_size} ${shortMode(next.grace.mode)} ready — click Start now!`);
      }
      // Someone missed/declined Ready Check
      if (!next.match && next.recent_abort && next.recent_abort.code !== lastAbortSeen && prev) {
        lastAbortSeen = next.recent_abort.code;
        sounds.play('removed');
        qqMsg = next.recent_abort.you_missed
          ? 'Ready Check cancelled — you did not accept in time.'
          : next.recent_abort.requeued
            ? 'Someone didn’t accept — you’re back at the front of the queue.'
            : 'Match cancelled during Ready Check.';
        qqErr = !!next.recent_abort.you_missed;
        clearTimeout(qqMsgTimer);
        if (!qqErr) qqMsgTimer = setTimeout(() => { qqMsg = ''; drawQueue(); }, 10000);
      } else if (prev && !next.match && !prev.match) {
        // Party member join/leave & queue search join/leave sounds
        if (prev.party?.code && prev.party.code === next.party?.code) {
          const pn = prev.party.members?.length || 0, nn = next.party.members?.length || 0;
          if (nn > pn) sounds.play('joined');
          else if (nn < pn) sounds.play('left');
          else if (!prev.party.queued && next.party.queued) sounds.play('joined');
          else if (prev.party.queued && !next.party.queued) sounds.play('left');
        } else if (!prev.party?.queued && next.party?.queued) {
          sounds.play('joined');
        } else if (prev.party?.queued && !next.party?.queued) {
          sounds.play('left');
        }
      }
      // If inviteParty matched our current party, clear ?party= from URL
      if (inviteParty && next.party?.code === inviteParty) {
        inviteParty = '';
        try { history.replaceState(null, '', '/mix'); } catch { /* ignore */ }
      }
    };

    const drawQueue = () => {
      const box = $('#qq-box');
      if (!box || !Q) return;
      const now = srvNow();
      const c = Q.counts || { total: 0, by_mode: {}, by_size: {}, active_matches: 0 };
      const p = Q.party;
      const m = Q.match;
      const activeModes = p ? p.modes : prefs.modes;
      const activeSizes = p ? p.sizes : prefs.sizes;
      const activeFormats = p?.formats?.length ? p.formats : prefs.formats;
      const partyLen = p ? p.members.length : 1;
      const canEdit = ready && (!p || p.is_leader);
      const canNotify = ready && typeof Notification !== 'undefined' && Notification.permission === 'default';
      const fmtOne = (n) => (n === 3 ? 'BO3' : n === 2 ? '2 maps' : '1 map (FT13)');
      const fmtShort = (n) => (n === 3 ? 'BO3' : n === 2 ? '2 maps' : '1 map');
      const fmtLabel = (list) => (list.length === 1 ? fmtOne(list[0]) : list.map(fmtShort).join(' / '));

      const breakdown = [];
      if (c.by_mode?.default) breakdown.push(`${c.by_mode.default} Default`);
      if (c.by_mode?.realism) breakdown.push(`${c.by_mode.realism} Realism`);
      if (c.active_matches) breakdown.push(`${c.active_matches} matching`);

      const header = `<div class="qq-head">
        <div>
          <h2>Quick Queue <span class="qq-tag">1 map (FT13) · 2 maps · BO3</span></h2>
          <p class="qq-sub">Blind matchmaking — names hidden until map veto finishes. Auto-balanced by Mix ELO.</p>
        </div>
        <div class="qq-live">
          <span class="qq-count${c.total ? ' is-active' : ''}"><span class="qq-dot" aria-hidden="true"></span><strong>${c.total}</strong> in queue</span>
          ${breakdown.length ? `<small class="dim">${esc(breakdown.join(' · '))}</small>` : ''}
        </div>
      </div>`;

      const banners = [];
      if (Q.live_mix && !m) {
        const liveMaps = [Q.live_mix.map, Q.live_mix.map_b, Q.live_mix.map_c].filter(Boolean).join(' / ');
        banners.push(`<div class="mx-banner qq-live-banner">
          <span><strong>Your Quick Mix is live!</strong> ${Q.live_mix.team_size}v${Q.live_mix.team_size} · ${esc(Q.live_mix.mode_label)}${liveMaps ? ` · ${esc(liveMaps)}` : ''}</span>
          <a class="btn btn-xs" href="${cbUrl.mix(Q.live_mix.mix_code)}">Open match room »</a>
        </div>`);
      }
      if (inviteParty && p?.code !== inviteParty && !m) {
        banners.push(`<div class="mx-banner">
          <span><strong>Party invite:</strong> join party <code>${esc(inviteParty)}</code> to queue together.</span>
          <span class="acts">
            ${ready ? `<button type="button" class="btn btn-xs" data-qq="join-party" data-code="${esc(inviteParty)}">Join party</button>`
              : me.user ? '<a class="btn btn-xs" href="/account">Choose your player</a>'
              : `<a class="btn btn-xs" href="${esc(loginUrl())}">Log in to join</a>`}
            <button type="button" class="btn-ghost btn-xs" data-qq="dismiss-invite">Dismiss</button>
          </span>
        </div>`);
      }
      if (qqMsg) {
        banners.push(`<p class="mx-notice${qqErr ? ' is-err' : ''}" role="status">${esc(qqMsg)}</p>`);
      }
      if (Q.cooldown && Q.cooldown.until > now) {
        banners.push(`<div class="mx-banner is-warn">
          <span><strong>Queue cooldown</strong> (${esc(Q.cooldown.reason || 'Recent dodge')}): <strong data-cd-until="${Q.cooldown.until}" data-cd-fmt="clock">${fmtClock(Q.cooldown.until - now)}</strong> remaining.</span>
        </div>`);
      }

      let body = '';
      if (m && m.status === 'ready') {
        const rem = Math.max(0, m.deadline - now);
        const pct = Math.min(100, Math.max(0, (rem / 45) * 100));
        const dots = Array.from({ length: m.total }, (_, i) =>
          `<span class="qq-slot${i < m.accepted_count ? ' is-ok' : ''}" aria-hidden="true">${i < m.accepted_count ? '✓' : '•'}</span>`).join('');
        body = `<div class="qq-ready">
          <div class="qq-ready-top">
            <div>
              <div class="qq-ready-kicker">Match found</div>
              <h3>${m.team_size}v${m.team_size} · ${esc(m.mode_label)} · ${fmtOne(m.map_count)}</h3>
            </div>
            <div class="qq-timer" data-cd-until="${m.deadline}">${rem}s</div>
          </div>
          <div class="qq-bar"><div class="qq-bar-fill" data-cd-bar="${m.deadline}" data-cd-max="45" style="width:${pct}%"></div></div>
          <div class="qq-slots">${dots}<span class="qq-slots-lbl"><strong>${m.accepted_count}/${m.total}</strong> accepted (players hidden)</span></div>
          <div class="acts qq-ready-acts">
            ${m.me_accepted
              ? '<span class="qq-accepted">✓ Accepted — waiting for remaining players…</span>'
              : `<button type="button" class="btn qq-accept-btn" data-qq="accept" data-match="${esc(m.code)}">Accept match</button>
                 <button type="button" class="btn-ghost danger" data-qq="decline" data-match="${esc(m.code)}">Decline</button>`}
          </div>
        </div>`;
      } else if (m && m.status === 'veto') {
        const rem = Math.max(0, m.deadline - now);
        const isBo3 = m.map_count === 3;
        const isMultiMap = m.map_count >= 2;
        const maxSec = m.phase === 'side' ? 20 : 25;
        const pct = Math.min(100, Math.max(0, (rem / maxSec) * 100));
        const banByMap = new Map((m.bans || []).map((b, i) => [b.map, { ...b, step: i + 1 }]));
        const leftN = m.turn_bans_left || 1;
        const isFinalBan = !isMultiMap && m.phase === 'ban' && (m.maps_left || []).length === 2;
        const pickNum = m.final_map ? 2 : 1;
        const turnText = m.phase === 'side'
          ? (m.my_turn ? `Map decided (${m.final_map}) — pick your team’s starting side!`
            : m.turn_side === m.my_side ? `Map decided (${m.final_map}) — your captain is picking starting side…`
            : `Map decided (${m.final_map}) — opponent captain is picking starting side…`)
          : m.phase === 'pick'
            ? (m.my_turn ? (isBo3 && pickNum === 2 ? 'Your turn — pick Map 2 (other becomes Map 3 decider)' : `Your turn — pick Map ${pickNum}`)
              : m.turn_side === m.my_side ? `Your captain is picking Map ${pickNum}…`
              : `Opponent captain is picking Map ${pickNum}…`)
          : isFinalBan
            ? (m.my_turn ? 'Final ban — ban 1 map (the other will be played)'
              : m.turn_side === m.my_side ? 'Your captain is making the final ban…'
              : 'Opponent captain is making the final ban…')
            : m.my_turn ? `Your turn — ban ${leftN} map${leftN > 1 ? 's' : ''}`
            : m.turn_side === m.my_side ? `Your captain is banning (${leftN} left)…`
            : `Opponent captain is banning (${leftN} left)…`;
        const mapsGrid = (Q.maps || []).map((mp) => {
          const banned = banByMap.get(mp);
          const isPickedA = isMultiMap && m.final_map === mp;
          const isFinal = !isMultiMap && m.phase === 'side' && m.final_map === mp;
          if (banned) {
            return `<div class="qq-map is-banned"><span class="qq-map-name">${esc(mp)}</span><small>Banned · Team ${banned.side.toUpperCase()}${banned.auto ? ' (auto)' : ''}</small></div>`;
          }
          if (isPickedA) {
            return `<div class="qq-map is-final"><span class="qq-map-name">${esc(mp)}</span><small>Map 1 · Team A pick</small></div>`;
          }
          if (isFinal) {
            return `<div class="qq-map is-final"><span class="qq-map-name">${esc(mp)}</span><small>Selected map</small></div>`;
          }
          if (m.phase === 'pick' && m.my_turn) {
            return `<button type="button" class="qq-map is-choose" data-qq="pick-map" data-match="${esc(m.code)}" data-map="${esc(mp)}"><span class="qq-map-name">${esc(mp)}</span><small>Click to pick Map ${pickNum}</small></button>`;
          }
          if (m.phase === 'ban' && m.my_turn) {
            return `<button type="button" class="qq-map is-pick" data-qq="ban-map" data-match="${esc(m.code)}" data-map="${esc(mp)}"><span class="qq-map-name">${esc(mp)}</span><small>Click to ban</small></button>`;
          }
          return `<div class="qq-map"><span class="qq-map-name">${esc(mp)}</span><small>Available</small></div>`;
        }).join('');
        const oppSlots = Array.from({ length: m.opponent_count }, (_, i) =>
          `<li class="qq-opp-row">${LOCK}<span>Opponent ${i + 1}</span></li>`).join('');
        const vetoRule = isBo3
          ? 'BO3 · A ban → B ban → A pick → B pick → Decider'
          : isMultiMap
            ? '2 maps · A ban → B ban → A pick → B pick'
            : '1 map (FT13) · A 1 ban → B 2 bans → A 1 ban → B side';
        body = `<div class="qq-veto">
          <div class="qq-veto-top">
            <div>
              <div class="qq-ready-kicker">Map Veto · ${m.team_size}v${m.team_size} ${esc(m.mode_label)} · ${vetoRule}</div>
              <h3 class="${m.my_turn ? 'is-turn' : ''}">${esc(turnText)}</h3>
            </div>
            <div class="qq-timer" data-cd-until="${m.deadline}">${rem}s</div>
          </div>
          <div class="qq-bar"><div class="qq-bar-fill" data-cd-bar="${m.deadline}" data-cd-max="${maxSec}" style="width:${pct}%"></div></div>
          ${m.phase === 'side' && m.my_turn ? `<div class="qq-side-pick">
            <span><strong>${esc(m.final_map)}</strong> — choose Team ${m.my_side.toUpperCase()}’s starting side:</span>
            <span class="acts">
              <button type="button" class="btn" data-qq="pick-side" data-match="${esc(m.code)}" data-side="allies">Start Allies</button>
              <button type="button" class="btn" data-qq="pick-side" data-match="${esc(m.code)}" data-side="axis">Start Axis</button>
            </span>
          </div>` : ''}
          <div class="qq-maps">${mapsGrid}</div>
          <div class="qq-rosters">
            <div class="qq-roster">
              <h4>Your team (Team ${m.my_side.toUpperCase()})</h4>
              <ul>${(m.teammates || []).map((t) => `<li>${t.captain ? `<span class="mx-badge is-cap" title="Veto captain">${CROWN}</span>` : '<span class="mx-badge">•</span>'}${flag(t.country)}<strong>${esc(t.nick)}</strong>${t.captain ? '<small class="mx-cap-tag">Cap</small>' : ''}<span class="mx-p-elo">${ratingFmt(t.rating)}</span></li>`).join('')}</ul>
            </div>
            <div class="qq-roster is-hidden">
              <h4>Opponents (Team ${m.my_side === 'a' ? 'B' : 'A'}) <small class="dim">revealed after veto</small></h4>
              <ul>${oppSlots}</ul>
            </div>
          </div>
        </div>`;
      } else {
        // Party strip (when in a shared party)
        const partyBar = p && p.shared ? `<div class="qq-party">
          <div class="qq-party-hd">
            <strong>Party</strong> <small class="dim">${p.members.length}/5</small>
            ${p.members.length > 1 ? `<span class="qq-party-risk" title="Premade parties carry a +${(p.members.length - 1) * 50} effective ELO handicap — win less and risk losing more ELO against solo players">+${(p.members.length - 1) * 50} eff. ELO risk</span>` : ''}
            <button type="button" class="btn-ghost btn-xs" data-qq="copy-party" data-code="${esc(p.code)}">${SHARE} Copy invite link</button>
            <span class="mx-copied" id="qq-copied"${partyCopiedUntil > Date.now() ? '' : ' hidden'}>Link copied!</span>
            <button type="button" class="btn-ghost btn-xs danger" data-qq="leave-party">Leave party</button>
          </div>
          <ul class="qq-party-list">${p.members.map((pm) => `<li>
            ${pm.id === p.leader ? `<span class="mx-badge is-host" title="Party leader">${CROWN}</span>` : ''}
            ${flag(pm.country)}<span>${esc(pm.nick)}</span>
            ${p.is_leader && pm.id !== me.user?.id ? `<button type="button" class="qq-kick" data-qq="kick-party" data-u="${pm.id}" title="Remove from party">✕</button>` : ''}
          </li>`).join('')}</ul>
        </div>` : '';

        // Searching + grace countdown panel
        let searchBar = '';
        if (p?.queued) {
          const elapsed = Math.max(0, now - (p.queued_at || now));
          const g = Q.grace;
          searchBar = `<div class="qq-searching">
            <div class="qq-search-row">
              <span class="qq-pulse" aria-hidden="true"></span>
              <span><strong>Searching for match…</strong> <span class="qq-elapsed" data-elapsed-since="${p.queued_at || now}">${fmtClock(elapsed)}</span></span>
              <span class="dim">${esc(activeModes.map(shortMode).join(' / '))} · ${esc(activeSizes.map((s) => `${s}v${s}`).join(', '))} · ${esc(fmtLabel(activeFormats))}</span>
              <button type="button" class="btn-ghost btn-xs danger" data-qq="leave">Leave queue</button>
            </div>
            ${g ? `<div class="qq-grace">
              <span><strong>${g.team_size}v${g.team_size} ${esc(shortMode(g.mode))} (${fmtShort(g.map_count)})</strong> ready — waiting <strong data-cd-until="${g.until}">${Math.max(0, g.until - now)}s</strong> for more players…</span>
              <button type="button" class="${g.my_vote ? 'btn btn-xs' : 'btn-ghost btn-xs'}" data-qq="pop" data-vote="${g.my_vote ? '0' : '1'}">${g.my_vote ? `✓ Start ${g.team_size}v${g.team_size} now` : `Start ${g.team_size}v${g.team_size} now`} (${g.votes}/${g.needed})</button>
            </div>` : ''}
          </div>`;
        }

        const cooled = !!(Q.cooldown && Q.cooldown.until > now);
        const actions = p?.queued
          ? ''
          : ready
            ? `<div class="acts qq-acts">
                ${canEdit
                  ? `<button type="button" class="btn" data-qq="join"${cooled ? ' disabled' : ''}>Join queue${partyLen > 1 ? ` (${partyLen} players)` : ''}</button>`
                  : '<span class="dim">Waiting for party leader to start the queue…</span>'}
                ${!p?.shared ? '<button type="button" class="btn-ghost" data-qq="create-party">Party up</button>' : ''}
                ${canNotify ? '<button type="button" class="btn-ghost btn-xs qq-notif" data-qq="notify">Enable desktop alerts</button>' : ''}
              </div>`
            : `<div class="acts qq-acts">${me.user
                ? '<a class="btn" href="/account">Choose your player to queue</a>'
                : `<a class="btn" href="${esc(loginUrl())}">Log in with Discord to queue</a>`}</div>`;

        body = `${partyBar}
          <div class="qq-prefs">
            <fieldset>
              <legend>Modes</legend>
              <div class="pills">
                ${[['default', 'Default'], ['realism', 'Realism']].map(([val, lbl]) =>
                  `<label><input type="checkbox" data-qq-mode="${val}"${activeModes.includes(val) ? ' checked' : ''}${!canEdit ? ' disabled' : ''}><span>${lbl}</span></label>`).join('')}
              </div>
            </fieldset>
            <fieldset>
              <legend>Match sizes</legend>
              <div class="pills">
                ${[2, 3, 4, 5].map((s) => {
                  const tooSmall = s < partyLen;
                  return `<label${tooSmall ? ' title="Smaller than your current party"' : ''}><input type="checkbox" data-qq-size="${s}"${activeSizes.includes(s) && !tooSmall ? ' checked' : ''}${!canEdit || tooSmall ? ' disabled' : ''}><span>${s}v${s}</span></label>`;
                }).join('')}
              </div>
            </fieldset>
            <fieldset>
              <legend>Maps</legend>
              <div class="pills">
                <label title="1 map (BO1 · First to 13)"><input type="checkbox" data-qq-format="1"${activeFormats.includes(1) ? ' checked' : ''}${!canEdit ? ' disabled' : ''}><span>1 map <small class="qq-pill-sub">FT13</small></span></label>
                <label title="2 maps (each captain bans 1, then picks 1)"><input type="checkbox" data-qq-format="2"${activeFormats.includes(2) ? ' checked' : ''}${!canEdit ? ' disabled' : ''}><span>2 maps</span></label>
                <label title="Best of 3 maps (first to 2 map wins; remaining map is Map 3 decider)"><input type="checkbox" data-qq-format="3"${activeFormats.includes(3) ? ' checked' : ''}${!canEdit ? ' disabled' : ''}><span>BO3</span></label>
              </div>
            </fieldset>
          </div>
          ${searchBar}
          ${actions}
          ${(Q.maps || []).length ? `<div class="qq-pool"><span class="qq-pool-lbl">Competitive map pool</span>${Q.maps.map((mp) => `<span class="qq-pool-chip">${esc(mp)}</span>`).join('')}</div>` : ''}
          <p class="qq-rules"><strong>1 map (FT13):</strong> ban to 1 + side pick · <strong>2 maps:</strong> ban 1 each, pick 1 each · <strong>BO3:</strong> ban 1 each, pick 1 each + Map 3 decider</p>`;
      }

      box.innerHTML = `${header}${banners.join('')}${body}`;
      syncTabTitle();
    };

    let qGen = 0;
    const applyQueue = (next, fromAction = false) => {
      if (fromAction) qGen += 1;
      const prev = Q;
      Q = next;
      if (next?.now) clockOffset = next.now - Math.floor(Date.now() / 1000);
      handleQueueTransitions(prev, next);
      if (redirecting) return;
      drawQueue();
      if (prev && (prev.counts?.active_matches !== next?.counts?.active_matches || prev.live_mix?.mix_code !== next?.live_mix?.mix_code)) {
        refresh();
      }
      scheduleQueuePoll();
    };

    let qTimer = 0;
    let qPolling = false;
    const pollQueue = async () => {
      if (qPolling || redirecting) return;
      qPolling = true;
      const gen = qGen;
      try {
        const res = await api('queue');
        if (gen === qGen && !redirecting) applyQueue(res, false);
      } catch { /* retry next tick */ }
      finally { qPolling = false; scheduleQueuePoll(); }
    };
    const scheduleQueuePoll = () => {
      clearTimeout(qTimer);
      if (redirecting) return;
      const hot = !!(Q?.grace || (Q?.match && (Q.match.status === 'ready' || Q.match.status === 'veto')));
      const active = hot || Q?.party?.queued || Q?.party?.shared;
      if (document.hidden && !active) return;
      const ms = hot ? (document.hidden ? 2500 : 1200) : active ? (document.hidden ? 4000 : 2500) : 8000;
      qTimer = setTimeout(pollQueue, ms);
    };

    // Lightweight 500ms clock updater for countdown bars & search elapsed time (no DOM rebuild)
    let expiredKick = 0;
    setInterval(() => {
      if (!Q || redirecting) return;
      const now = srvNow();
      let needPoll = false;
      app.querySelectorAll('[data-cd-until]').forEach((el) => {
        const rem = Math.max(0, Number(el.dataset.cdUntil) - now);
        el.textContent = el.dataset.cdFmt === 'clock' ? fmtClock(rem) : `${rem}s`;
        if (rem === 0) needPoll = true;
      });
      app.querySelectorAll('[data-cd-bar]').forEach((el) => {
        const rem = Math.max(0, Number(el.dataset.cdBar) - now);
        const max = Number(el.dataset.cdMax) || 45;
        el.style.width = `${Math.min(100, Math.max(0, (rem / max) * 100))}%`;
      });
      app.querySelectorAll('[data-elapsed-since]').forEach((el) => {
        el.textContent = fmtClock(now - Number(el.dataset.elapsedSince));
      });
      if (needPoll && Date.now() - expiredKick > 1500) {
        expiredKick = Date.now();
        pollQueue();
      }
    }, 500);

    app.addEventListener('change', async (e) => {
      const el = e.target;
      if (!el.matches('[data-qq-mode], [data-qq-size], [data-qq-format]')) return;
      const modes = [...app.querySelectorAll('[data-qq-mode]:checked')].map((i) => i.dataset.qqMode);
      const sizes = [...app.querySelectorAll('[data-qq-size]:checked')].map((i) => Number(i.dataset.qqSize));
      const formats = [...app.querySelectorAll('[data-qq-format]:checked')].map((i) => Number(i.dataset.qqFormat));
      if (!modes.length || !sizes.length || !formats.length) {
        el.checked = true;
        return;
      }
      prefs = { modes, sizes, formats };
      savePrefs(prefs);
      if (Q?.party) {
        qGen += 1;
        try { applyQueue(await api('queue/party', { action: 'prefs', modes, sizes, formats }), true); }
        catch (err) { showQqNotice(err.message, true); }
      }
    });

    app.addEventListener('click', async (e) => {
      const rm = e.target.closest('[data-rank-mode]');
      if (rm && lastData) {
        rankMode = rm.dataset.rankMode;
        drawList(lastData);
        return;
      }
      const qb = e.target.closest('[data-qq]');
      if (qb) {
        const act = qb.dataset.qq;
        if (act === 'dismiss-invite') {
          inviteParty = '';
          try { history.replaceState(null, '', '/mix'); } catch { /* ignore */ }
          drawQueue();
          return;
        }
        if (act === 'copy-party') {
          const url = `${location.origin}/mix?party=${qb.dataset.code}`;
          if (await copyText(url)) {
            partyCopiedUntil = Date.now() + 3000;
            const cEl = $('#qq-copied');
            if (cEl) cEl.hidden = false;
            setTimeout(() => { partyCopiedUntil = 0; const x = $('#qq-copied'); if (x) x.hidden = true; }, 3000);
          } else showQqNotice(`Share this party link: ${url}`);
          return;
        }
        if (act === 'notify') {
          if (typeof Notification !== 'undefined') Notification.requestPermission().then(() => drawQueue()).catch(() => {});
          return;
        }
        if (qb.disabled) return;
        qb.disabled = true;
        qqMsg = '';
        qGen += 1;
        try {
          if (act === 'join') {
            const modes = [...app.querySelectorAll('[data-qq-mode]:checked')].map((i) => i.dataset.qqMode);
            const sizes = [...app.querySelectorAll('[data-qq-size]:checked')].map((i) => Number(i.dataset.qqSize));
            const formats = [...app.querySelectorAll('[data-qq-format]:checked')].map((i) => Number(i.dataset.qqFormat));
            if (modes.length && sizes.length && formats.length) { prefs = { modes, sizes, formats }; savePrefs(prefs); }
            applyQueue(await api('queue/join', { modes: prefs.modes, sizes: prefs.sizes, formats: prefs.formats }), true);
          } else if (act === 'leave') {
            applyQueue(await api('queue/leave', {}), true);
          } else if (act === 'pop') {
            applyQueue(await api('queue/pop', { vote: qb.dataset.vote === '1' }), true);
          } else if (act === 'create-party') {
            applyQueue(await api('queue/party', { action: 'create', modes: prefs.modes, sizes: prefs.sizes, formats: prefs.formats }), true);
          } else if (act === 'join-party') {
            applyQueue(await api('queue/party', { action: 'join', code: qb.dataset.code }), true);
          } else if (act === 'leave-party') {
            applyQueue(await api('queue/party', { action: 'leave' }), true);
          } else if (act === 'kick-party') {
            applyQueue(await api('queue/party', { action: 'kick', user: Number(qb.dataset.u) }), true);
          } else if (act === 'accept') {
            applyQueue(await api('queue/accept', { match: qb.dataset.match, accept: true }), true);
          } else if (act === 'decline') {
            applyQueue(await api('queue/accept', { match: qb.dataset.match, accept: false }), true);
          } else if (act === 'ban-map' || act === 'pick-map') {
            applyQueue(await api('queue/veto', { match: qb.dataset.match, map: qb.dataset.map }), true);
          } else if (act === 'pick-side') {
            applyQueue(await api('queue/veto', { match: qb.dataset.match, side: qb.dataset.side }), true);
          }
        } catch (err) {
          showQqNotice(err.message, true);
        } finally {
          if (qb.isConnected) qb.disabled = false;
        }
        return;
      }
      const b = e.target.closest('[data-qjoin]');
      if (!b) return;
      const code = b.dataset.qjoin;
      b.disabled = true; b.textContent = 'Joining…';
      try { await api(`mixes/${code}/join`, {}); } catch { /* show error in room */ }
      location.href = cbUrl.mix(code);
    });

    let loading = false;
    const refresh = async () => {
      if (loading) return;
      loading = true;
      try { drawList(await api('mixes')); } catch { /* next tick */ }
      finally { loading = false; }
    };
    await Promise.all([refresh(), pollQueue()]);
    setInterval(() => { if (!document.hidden) refresh(); }, 8000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) { refresh(); pollQueue(); }
    });
  }

  // ---------- /mix/<code> room page
  async function mixRoomPage(me, rawCode) {
    const code = rawCode.toUpperCase();
    let M;
    try {
      M = await api(`mixes/${code}`);
    } catch (e) {
      document.title = 'ClanBase — Mix not found';
      app.innerHTML = `<nav class="crumbs"><a href="/">Home</a> › <a href="/mix">Mix</a></nav>
        <div class="pagetitle"><div><h1>Mix not found</h1></div></div>
        <p class="arch-note">${esc(e.message)} It may have been closed or expired.</p>
        <div class="acts" style="margin-top:12px"><a class="btn" href="/mix">Back to Mix</a></div>`;
      return;
    }

    try {
      const pendingSfx = sessionStorage.getItem('cb-mix-sound');
      if (pendingSfx) {
        sessionStorage.removeItem('cb-mix-sound');
        sounds.play(pendingSfx);
      }
    } catch { /* ignore */ }

    let ownActionAt = 0;
    let titleAlert = '';
    let noticeTimer = 0;
    let copiedUntil = 0;
    let copiedTimer = 0;
    let serverFormOpen = false;
    let scoreFormOpen = false;
    let pollStale = false;
    let polling = false;
    let wantPoll = false;
    let pendingMsgs = [];
    let nextPendingId = 0;
    let chatChain = Promise.resolve();
    const isOwn = () => Date.now() - ownActionAt < 3000;

    const baseTitle = (m) => {
      const a = m.members.filter((x) => x.side === 'a').length;
      const b = m.members.filter((x) => x.side === 'b').length;
      const prefix = m.state === 'open'
        ? `(${m.size ? `${m.members.length}/${m.size}` : m.members.length}) `
        : m.state === 'started' ? `(${a}v${b}) ` : '';
      return `${prefix}${m.name} · ClanBase`;
    };
    const updateTitle = () => {
      const base = baseTitle(M);
      document.title = titleAlert ? `${titleAlert} · ${base}` : base;
    };
    const alertTab = (msg) => {
      if (!document.hidden) return;
      titleAlert = msg;
      updateTitle();
    };
    const signalAway = () => {
      if (!M.is_member || (M.state !== 'open' && M.state !== 'started')) return;
      fetch(`/api/mixes/${code}/away`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', keepalive: true }).catch(() => {});
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { signalAway(); schedule(); return; }
      if (titleAlert) { titleAlert = ''; updateTitle(); }
      poll();
    });
    window.addEventListener('pagehide', signalAway);

    app.innerHTML = `<nav class="crumbs"><a href="/">Home</a> › <a href="/mix">Mix</a> › <span id="mx-crumb">${esc(M.name)}</span></nav>
      <p class="mx-notice" id="mx-notice" role="status" hidden></p>
      <div id="mx-board"></div>
      <section class="mx-chat-wrap" id="mx-chat-wrap">
        <aside class="mx-people-col" id="mx-people" aria-label="Players on this page"></aside>
        <div class="mx-chat-main">
          <div class="mx-chat-log" id="mx-chat" aria-label="Mix chat"></div>
          <div id="mx-chat-foot"></div>
        </div>
      </section>`;

    const noticeEl = $('#mx-notice');
    const showNotice = (msg, isError = false, seconds = 9) => {
      noticeEl.textContent = msg || '';
      noticeEl.classList.toggle('is-err', !!isError);
      noticeEl.hidden = !msg;
      clearTimeout(noticeTimer);
      if (msg && !isError && seconds) noticeTimer = setTimeout(() => { noticeEl.hidden = true; }, seconds * 1000);
    };

    const waitsFor = (m) => {
      const a = m.members.filter((x) => x.side === 'a');
      const b = m.members.filter((x) => x.side === 'b');
      const un = m.members.filter((x) => !x.side);
      if (m.members.length < 2) return 'You need at least one more player to start';
      if ((m.clan_a || m.clan_b) && m.members.length < 4) return 'Clan matches need at least 2v2';
      if (m.members.length > m.max_players) return `${m.members.length} players are in for ${m.max_players} slots: remove someone or make the mix bigger`;
      if (un.length) return `${namesList(un.map((x) => x.nick))} still ${un.length > 1 ? 'need' : 'needs'} a team`;
      if (m.members.length % 2) return 'One more player makes the teams even';
      if (a.length !== b.length) return `Teams are uneven (${a.length}v${b.length})`;
      return '';
    };
    const allReady = (m) => m.state === 'open' && !waitsFor(m) && m.members.every((x) => x.ready || x.id === m.host_id);

    const announceChanges = (prev, next) => {
      if (!prev) return;
      const myId = next.me;
      const wasIn = prev.members.some((x) => x.id === myId);
      const isIn = next.members.some((x) => x.id === myId);
      const prevSide = prev.members.find((x) => x.id === myId)?.side;
      const nextSide = next.members.find((x) => x.id === myId)?.side;

      if (wasIn && !isIn) {
        if (!isOwn()) {
          sounds.play('removed');
          showNotice(next.banned ? 'The host banned you from this mix.' : 'You were removed from this mix.', true);
          alertTab(next.banned ? 'Banned' : 'Removed');
        } else sounds.play('left');
        return;
      }
      if (prev.state === 'open' && next.state === 'started') {
        sounds.play('started');
        showNotice('');
        alertTab('Match started!');
        return;
      }
      if (isIn && next.state === 'started' && !prev.server?.addr && next.server?.addr) {
        sounds.play('server');
        alertTab('Server ready');
        return;
      }
      if (!wasIn && isIn) {
        sounds.play('joined');
        return;
      }
      if (prev.state === 'started' && next.state === 'open') {
        sounds.play('switched');
        if (!next.is_host) showNotice('The host took the mix back to the lobby.');
        return;
      }
      if (next.state === 'cancelled' && prev.state !== 'cancelled') {
        sounds.play('removed');
        if (!isOwn()) alertTab('Cancelled');
        return;
      }
      // Ready nudge
      if (next.nudge && next.nudge.at !== prev.nudge?.at && isIn) {
        const meRow = next.members.find((x) => x.id === myId);
        if (meRow && !meRow.ready) {
          sounds.play('nudge');
          showNotice(`${next.nudge.by} wants to start — click Ready.`);
          alertTab('Ready up!');
          return;
        }
      }
      // Score / cancel prompts from the other team
      if (next.cancel && next.cancel.by !== prev.cancel?.by && next.my_side && next.cancel.side !== next.my_side) {
        sounds.play('nudge');
        alertTab('Cancel mix?');
        return;
      }
      if (next.score && !next.score.confirmed && JSON.stringify(next.score) !== JSON.stringify(prev.score) && next.my_side && next.score.side !== next.my_side) {
        sounds.play('nudge');
        alertTab('Confirm score?');
        return;
      }
      if (prev.host_id !== myId && next.host_id === myId) {
        sounds.play('host');
        showNotice('You are the host now.');
        return;
      }
      if (next.is_host && !allReady(prev) && allReady(next)) {
        sounds.play('allReady');
        alertTab('Everyone is ready');
        return;
      }
      if (wasIn && isIn && prevSide && nextSide && prevSide !== nextSide && !isOwn()) {
        showNotice(`You were moved to ${teamName(next, nextSide)}.`);
      }
      if (next.state === 'open') {
        const prevMap = new Map(prev.members.map((x) => [x.id, x]));
        const nextMap = new Map(next.members.map((x) => [x.id, x]));
        if ([...nextMap.keys()].some((id) => id !== myId && !prevMap.has(id))) sounds.play('joined');
        else if ([...prevMap.keys()].some((id) => id !== myId && !nextMap.has(id))) sounds.play('left');
        else if ([...nextMap].some(([id, x]) => id !== myId && prevMap.get(id)?.side !== x.side)) sounds.play('switched');
      }
      // Chat ping when unfocused
      const lastPrev = prev.messages.at(-1)?.id || 0;
      if (next.messages.some((msg) => msg.id > lastPrev && !msg.event && msg.user !== myId) && !document.hasFocus()) {
        sounds.play('chat');
      }
    };

    const mapSelectHtml = (side, current) => {
      const opts = (list) => list.map((m) => `<option value="${esc(m)}"${m === current ? ' selected' : ''}>${esc(m)}</option>`).join('');
      return `<select class="mx-map-sel" data-mix-map="${side}" aria-label="Map of ${esc(teamName(M, side))}">
        ${M.maps.more?.length ? `<optgroup label="Standard">${opts(M.maps.standard)}</optgroup><optgroup label="More maps">${opts(M.maps.more)}</optgroup>` : opts(M.maps.standard)}
      </select>`;
    };

    const playerRowHtml = (p, side) => {
      const open = M.state === 'open';
      const sideClan = side === 'a' ? M.clan_a : side === 'b' ? M.clan_b : null;
      const isHostRow = p.id === M.host_id;
      const isCap = side && M.captains[side] === p.id;
      const mine = p.id === M.me;
      const canMakeCap = open && side && !isCap && (M.is_host || M.captains[side] === M.me);
      const canManage = open && M.is_host;
      const menuItems = [
        `<a href="${cbUrl.player(p.player)}">View profile</a>`,
        ...(canMakeCap ? [`<button type="button" data-act="captain" data-u="${p.id}">Make captain</button>`] : []),
        ...(canManage ? ['a', 'b'].filter((s) => s !== side).map((s) => `<button type="button" data-act="move" data-u="${p.id}" data-side="${s}">Move to ${esc(teamName(M, s))}</button>`) : []),
        ...(canManage && !mine ? [
          `<button type="button" data-act="host" data-u="${p.id}">Make host</button>`,
          `<button type="button" class="is-danger" data-act="kick" data-u="${p.id}">Remove from mix</button>`,
          `<button type="button" class="is-danger" data-act="ban" data-u="${p.id}">Ban from mix</button>`,
        ] : []),
      ];
      const badge = isHostRow
        ? `<span class="mx-badge is-host" title="Host">${CROWN}</span>`
        : isCap ? `<span class="mx-badge is-cap" title="Team captain">${CROWN}</span>`
        : '<span class="mx-badge">•</span>';
      const showElo = !sideClan && M.size !== 2 && p.rating != null;
      const isAway = open && p.here === false;
      return `<li class="mx-row${mine ? ' is-mine' : ''}${isAway ? ' is-away' : ''}">
        ${badge}
        ${flag(p.country)}
        <details class="mx-menu" data-keep="p-${p.id}">
          <summary><span class="mx-nick">${esc(p.nick)}</span> <span class="mx-caret" aria-hidden="true">▾</span></summary>
          <div class="mx-menu-list">${menuItems.join('')}</div>
        </details>
        ${isCap ? `<small class="mx-cap-tag" title="Picks ${esc(teamName(M, side))}’s map">Cap</small>` : ''}
        ${p.party_size > 1 ? `<small class="mx-party-tag" title="Queued in a ${p.party_size}-player party (+${(p.party_size - 1) * 50} eff. ELO risk)">${p.party_size}P</small>` : ''}
        ${isAway ? '<small class="mx-away" title="Not on this page">away</small>' : ''}
        <span class="mx-row-end">
          ${showElo ? `<span class="mx-p-elo" title="Mix ELO (${esc(M.mode_label)})">${ratingFmt(p.rating)}</span>` : ''}
          ${open ? `<span class="mx-ready${p.ready ? ' is-ready' : ''}" title="${p.ready ? 'Ready' : 'Not ready'}">${p.ready ? '✓' : '✕'}</span>` : ''}
        </span>
      </li>`;
    };

    const emptySlotHtml = (side, myClanIds) => {
      const sideClan = side === 'a' ? M.clan_a : M.clan_b;
      if (!M.me) return `<li class="mx-row is-empty"><a href="${esc(loginUrl())}">+ Empty — Log in to join</a></li>`;
      if (!me.user?.ready) return '<li class="mx-row is-empty"><a href="/account">+ Empty — Choose your player to join</a></li>';
      if (M.banned) return '<li class="mx-row is-empty"><span>+ Empty</span></li>';
      if (sideClan && !myClanIds.has(sideClan.id)) {
        return `<li class="mx-row is-empty"><span>+ Empty (${esc(sideClan.name)} members only)</span></li>`;
      }
      if (!M.is_member) return `<li class="mx-row is-empty"><button type="button" data-act="join" data-side="${side}">+ Empty — Join ${esc(teamName(M, side))}</button></li>`;
      if (M.my_side !== side) return `<li class="mx-row is-empty"><button type="button" data-act="side" data-side="${side}">+ Empty — ${M.my_side ? 'Switch team' : 'Take this slot'}</button></li>`;
      return '<li class="mx-row is-empty"><span>+ Empty</span></li>';
    };

    const drawPeople = () => {
      const wrap = $('#mx-chat-wrap');
      const box = $('#mx-people');
      if (!box || !wrap) return;
      const active = M.state === 'open' || M.state === 'started';
      box.hidden = !active;
      wrap.classList.toggle('is-full', !active);
      if (!active) return;
      const here = M.members.filter((m) => m.here);
      const rows = here.length
        ? here.map((m) => {
          const isHost = m.id === M.host_id;
          const isCap = m.id === M.captains.a || m.id === M.captains.b;
          const cls = isHost ? ' class="is-host"' : isCap ? ' class="is-cap"' : '';
          const icon = isHost || isCap ? CROWN : '<span class="mx-dot" aria-hidden="true"></span>';
          return `<li${cls}>${icon}<span class="mx-p-nick">${esc(m.nick)}</span></li>`;
        }).join('')
        : '<li class="mx-nobody">Nobody here</li>';
      const bans = M.state === 'open' && M.bans.length
        ? `<div class="mx-people-bans"><span class="dim">Banned:</span> ${M.bans.map((x) => `<button type="button" class="btn-ghost btn-xs" data-act="unban" data-u="${x.id}" title="Unban">${esc(x.nick)} ✕</button>`).join('')}</div>`
        : '';
      box.innerHTML = `<div class="mx-people-hd">On page <small>${here.length}</small></div><ul class="mx-people">${rows}</ul>${bans}`;
    };

    const drawChat = (forceScroll = false) => {
      drawPeople();
      const log = $('#mx-chat');
      const atEnd = forceScroll || log.scrollHeight - log.scrollTop - log.clientHeight < 48;
      const shownPending = [];
      const matched = new Map();
      for (const p of pendingMsgs) {
        const key = `${p.user}\0${p.text}`;
        const used = matched.get(key) || 0;
        const confirmed = M.messages.filter((msg) => msg.id > p.afterId && !msg.event && msg.user === p.user && msg.text === p.text).length;
        if (confirmed > used) matched.set(key, used + 1);
        else shownPending.push(p);
      }
      const allMsgs = [...M.messages, ...shownPending];
      log.innerHTML = allMsgs.length
        ? allMsgs.map((msg) => `<div class="mx-msg${msg.event ? ' is-event' : ''}${msg.pending ? ' is-pending' : ''}"><time>[${hhmm(msg.sent)}]</time> ${msg.event ? '' : `<span class="mx-author">${esc(msg.nick || 'Player')}</span> `}<span class="mx-body">${esc(msg.text)}</span></div>`).join('')
        : '<div class="mx-chat-empty">No messages yet. Say hello!</div>';
      if (atEnd || !log.dataset.init) { log.scrollTop = log.scrollHeight; log.dataset.init = '1'; }

      const foot = $('#mx-chat-foot');
      const wantForm = M.is_member;
      if (wantForm && !foot.querySelector('form')) {
        foot.innerHTML = `<form class="mx-chat-form" id="mx-chat-form">
          <input class="input" type="text" name="text" maxlength="500" placeholder="Type a message…" autocomplete="off" aria-label="Chat message">
          <button class="btn" type="submit">Send</button>
        </form>`;
        const f = $('#mx-chat-form');
        f.addEventListener('submit', (e) => {
          e.preventDefault();
          const inp = f.querySelector('input');
          const txt = inp.value.replace(/\s+/g, ' ').trim();
          if (!txt) return;
          inp.value = '';
          inp.focus();
          const cid = ++nextPendingId;
          pendingMsgs.push({
            cid,
            afterId: M.messages.at(-1)?.id || 0,
            user: M.me,
            nick: me.user?.nick || 'You',
            text: txt,
            sent: Math.floor(Date.now() / 1000),
            event: false,
            pending: true,
          });
          drawChat(true);
          ownActionAt = Date.now();
          chatChain = chatChain.then(async () => {
            try {
              const res = await api(`mixes/${code}/chat`, { text: txt });
              pendingMsgs = pendingMsgs.filter((p) => p.cid !== cid);
              if (res?.message) {
                if (!M.messages.some((x) => x.id === res.message.id)) {
                  M.messages = [...M.messages, res.message].sort((a, b) => a.id - b.id).slice(-100);
                }
                if (res.rev === M.rev + 1) M.rev = res.rev;
                else if (res.rev > M.rev + 1) setTimeout(poll, 0);
                drawChat();
              } else if (res) {
                applyState(res, true);
              }
            } catch (err) {
              pendingMsgs = pendingMsgs.filter((p) => p.cid !== cid);
              if (inp.isConnected && !inp.value.trim()) { inp.value = txt; inp.focus(); }
              drawChat();
              showNotice(err.message, true);
            }
          });
        });
      } else if (!wantForm) {
        foot.innerHTML = `<p class="mx-chat-note">${M.me ? (M.state === 'open' ? 'Join the mix to chat.' : 'Only players in this mix can chat.') : `<a href="${esc(loginUrl())}">Log in</a> to join and chat.`}</p>`;
      }
    };

    const drawBoard = () => {
      const board = $('#mx-board');
      const openMenus = new Set([...board.querySelectorAll('details[open][data-keep]')].map((d) => d.dataset.keep));
      const typedScore = [...board.querySelectorAll('[data-score-in]')].map((i) => (i.value === i.defaultValue ? null : i.value));
      const open = M.state === 'open';
      const edits = M.is_host && open;
      const a = M.members.filter((m) => m.side === 'a');
      const b = M.members.filter((m) => m.side === 'b');
      const un = M.members.filter((m) => !m.side);
      const largest = Math.max(a.length, b.length);
      const slots = !open ? largest : M.size ? Math.max(M.size / 2, largest) : Math.min(10, Math.max(2, largest + 1));
      const myRow = M.members.find((m) => m.id === M.me);
      const leads = M.is_host || (M.my_side && M.captains[M.my_side] === M.me);
      const isWarAdmin = !!(M.is_war_admin || M.is_owner);
      const canDelete = M.is_host && open;
      const adminDelete = isWarAdmin && !open;
      const countText = !open ? `${a.length}v${b.length}` : M.size ? `${M.members.length}/${M.size}` : `${M.members.length} players`;
      const statusLabel = { started: 'Live', done: 'Final', cancelled: 'Cancelled' }[M.state] || '';
      const hasClan = !!(M.clan_a || M.clan_b);
      const myClans = M.my_clans || [];
      const myClanIds = new Set(myClans.map((k) => k.id));
      const myLedClanIds = new Set(myClans.filter((k) => k.leader).map((k) => k.id));
      const clanById = new Map(myClans.map((k) => [k.id, k]));
      const sideLimitVal = M.size ? M.size / 2 : 10;
      const canJoinAny = (a.length < sideLimitVal && (!M.clan_a || myClanIds.has(M.clan_a.id)))
        || (b.length < sideLimitVal && (!M.clan_b || myClanIds.has(M.clan_b.id)));

      const isQueue = M.source === 'queue';
      const canSetServer = M.can_set_server ?? (M.is_host && M.state === 'started');

      // Voice channels (Quick Queue matches, players/admin only)
      let voiceHtml = '';
      if (M.voice && M.state === 'started') {
        const linkOf = (ch, side) => {
          const href = ch.url || 'https://mohaa.org';
          const mineCls = M.my_side === side ? ' is-my-voice' : '';
          return `<a class="btn-ghost btn-xs${mineCls}" href="${esc(href)}" target="_blank" rel="noopener" title="${ch.url ? 'Open Discord voice channel' : 'Open MOHAA Discord'}">${VOICE} ${esc(ch.label)}</a>`;
        };
        voiceHtml = `<div class="mx-server-bar mx-voice-bar">
          <span class="mx-srv-lbl">Voice:</span>
          ${linkOf(M.voice.a, 'a')}
          ${linkOf(M.voice.b, 'b')}
        </div>`;
      }

      // Server block (only for players/admin when not open)
      let serverHtml = '';
      if (M.server && (M.server.addr || canSetServer)) {
        const srv = M.server;
        const connectCmd = srv.addr ? `connect ${srv.addr}${srv.pass ? `; password ${srv.pass}` : ''}` : '';
        serverHtml = `<div class="mx-server-bar">
          ${srv.addr ? `<span class="mx-srv-lbl">Server:</span>
            <button type="button" class="btn-ghost btn-xs" data-copy="${esc(srv.addr)}" title="Copy server address">${COPY} ${esc(srv.addr)}</button>
            ${srv.pass ? `<button type="button" class="btn-ghost btn-xs" data-copy="${esc(srv.pass)}" title="Copy password">${COPY} pass: ${esc(srv.pass)}</button>` : ''}
            <button type="button" class="btn-ghost btn-xs" data-copy="${esc(connectCmd)}" title="Copy console connect command">${COPY} /connect</button>` : '<span class="dim">No server set yet.</span>'}
          ${canSetServer ? `<button type="button" class="btn-ghost btn-xs" data-toggle="server">${srv.addr ? 'Edit server' : 'Set server'}</button>` : ''}
        </div>
        ${canSetServer && serverFormOpen ? `<form class="mx-inline-form" id="mx-server-form">
          <input class="input" name="addr" value="${esc(srv.addr)}" maxlength="80" placeholder="IP:port (e.g. 1.2.3.4:12203)" aria-label="Server address">
          <input class="input" name="pass" value="${esc(srv.pass)}" maxlength="64" placeholder="Password (optional)" aria-label="Server password">
          <button class="btn btn-xs" type="submit">Save</button>
          ${srv.addr ? '<button class="btn-ghost btn-xs danger" type="button" data-act="clear-server">Clear</button>' : ''}
          <button class="btn-ghost btn-xs" type="button" data-toggle="server">Close</button>
        </form>` : ''}`;
      }

      // Cancel banner
      let cancelHtml = '';
      if (M.cancel && M.state === 'started') {
        const askingSide = M.my_side === M.cancel.side;
        const otherName = teamName(M, M.cancel.side === 'a' ? 'b' : 'a');
        cancelHtml = `<div class="mx-banner is-warn">
          <span><strong>${esc(M.cancel.by_nick)} asked to cancel this mix.</strong> ${M.my_side && !askingSide ? 'Do you agree?' : `${esc(otherName)} has to agree.`}</span>
          <span class="acts">
            ${M.my_side && !askingSide ? '<button type="button" class="btn-ghost btn-xs danger" data-act="cancel" data-ans="yes">Yes, cancel</button><button type="button" class="btn-ghost btn-xs" data-act="cancel" data-ans="no">Keep playing</button>'
              : (M.me === M.cancel.by || (askingSide && leads)) ? '<button type="button" class="btn-ghost btn-xs" data-act="cancel" data-ans="no">Take it back</button>' : ''}
          </span>
        </div>`;
      }

      // Score banner (when live and viewer is a player)
      let scoreHtml = '';
      if (M.state === 'started' && M.my_side) {
        const sc = M.score;
        const isBo3 = !!M.map_c;
        const maxSc = isBo3 ? 2 : 99;
        const otherAsk = sc && !sc.confirmed && sc.side !== M.my_side;
        const otherName = teamName(M, M.my_side === 'a' ? 'b' : 'a');
        const nameA = teamName(M, 'a'), nameB = teamName(M, 'b');
        scoreHtml = `<div class="mx-banner">
          <span>${sc && !sc.confirmed
            ? `<strong>${esc(sc.by_nick)} entered ${esc(nameA)} ${sc.a} – ${sc.b} ${esc(nameB)}${isBo3 ? ' maps' : ''}.</strong> ${otherAsk ? 'Is that right?' : `One player on ${esc(otherName)} has to confirm.`}`
            : `<strong>Match over?</strong> ${isBo3 ? 'Enter maps won (2–0 or 2–1)' : 'Enter the score'} — one player on ${esc(otherName)} confirms it.`}</span>
          <span class="acts">
            ${otherAsk ? `<button type="button" class="btn btn-xs" data-act="confirm-score" data-a="${sc.a}" data-b="${sc.b}">Confirm ${sc.a} – ${sc.b}</button>` : ''}
            <button type="button" class="btn-ghost btn-xs" data-toggle="score">${sc ? 'Change score' : 'Enter score'}</button>
          </span>
          ${scoreFormOpen ? `<form class="mx-score-form" id="mx-score-form">
            <b>${esc(nameA)}</b>
            <input class="input" type="number" inputmode="numeric" min="0" max="${maxSc}" name="a" data-score-in value="${sc ? sc.a : ''}" required aria-label="${esc(nameA)} ${isBo3 ? 'maps won' : 'rounds'}">
            <span>–</span>
            <input class="input" type="number" inputmode="numeric" min="0" max="${maxSc}" name="b" data-score-in value="${sc ? sc.b : ''}" required aria-label="${esc(nameB)} ${isBo3 ? 'maps won' : 'rounds'}">
            <b>${esc(nameB)}</b>
            <button class="btn btn-xs" type="submit">Submit</button>
          </form>` : ''}
        </div>`;
      }

      // Header actions (open lobby + post-start)
      const headActs = [];
      if (open) {
        const blocked = waitsFor(M);
        const unreadyOthers = M.members.some((x) => !x.ready && x.id !== M.me);
        if (M.is_host && !hasClan) headActs.push('<button type="button" class="btn-ghost" data-act="shuffle">Shuffle teams</button>');
        if (M.is_member) {
          headActs.push(`<button type="button" class="${myRow?.ready ? 'btn-ghost' : 'btn'}" data-act="ready" data-val="${myRow?.ready ? '0' : '1'}">${myRow?.ready ? 'Not ready' : 'Ready'}</button>`);
          if (M.is_host) headActs.push(`<button type="button" class="btn mx-start${blocked || unreadyOthers ? ' is-wait' : ''}" data-act="start" data-blocked="${esc(blocked)}"${unreadyOthers && !blocked ? ' data-nudge="1"' : ''}>Start match</button>`);
          headActs.push('<button type="button" class="btn-ghost danger" data-act="leave">Leave</button>');
        } else if (M.me && me.user?.ready && !M.banned && canJoinAny) {
          headActs.push('<button type="button" class="btn" data-act="join">Join mix</button>');
        } else if (!M.me) {
          headActs.push(`<a class="btn" href="${esc(loginUrl())}">Log in to join</a>`);
        } else if (!me.user?.ready) {
          headActs.push('<a class="btn" href="/account">Choose your player</a>');
        }
      }
      if (M.is_host && !isQueue && M.state === 'started' && !M.score?.confirmed) {
        headActs.push('<button type="button" class="btn-ghost btn-xs" data-act="reopen" title="Back to lobby keeping teams and maps">Undo start</button>');
      }
      if (M.state === 'started' && leads && !M.cancel) {
        headActs.push('<button type="button" class="btn-ghost btn-xs danger" data-act="cancel" data-ans="ask">Cancel mix</button>');
      }
      if (adminDelete) {
        headActs.push(`<button type="button" class="btn-ghost btn-xs danger" data-act="delete">${M.state === 'done' ? 'Void &amp; delete' : 'Delete mix'}</button>`);
      }

      const teamCard = (side, list) => {
        const clan = side === 'a' ? M.clan_a : M.clan_b;
        const tRating = M.team_ratings?.[side];
        const pts = side === 'a' ? M.points_a : M.points_b;
        const curMap = side === 'a' ? M.map_a : M.map_b;
        const canPickMap = open && M.me && (M.is_host || M.captains[side] === M.me);
        const canClearClan = open && clan && (M.is_host || isWarAdmin || myLedClanIds.has(clan.id));
        const claimIds = open && !clan ? (M.claimable?.[side] || []) : [];
        const claimClans = claimIds.map((id) => clanById.get(id)).filter(Boolean);
        const scVal = M.score ? (side === 'a' ? M.score.a : M.score.b) : null;
        const otherVal = M.score ? (side === 'a' ? M.score.b : M.score.a) : null;
        const outcome = M.state === 'done' && scVal != null ? (scVal > otherVal ? 'win' : scVal < otherVal ? 'loss' : 'draw') : '';
        const empties = open ? Array.from({ length: Math.max(0, slots - list.length) }, () => emptySlotHtml(side, myClanIds)).join('') : '';
        const claimControl = claimClans.length === 1
          ? `<button type="button" class="btn-ghost btn-xs mx-claim-btn" data-act="claim-clan" data-side="${side}" data-clan="${claimClans[0].id}">Play as ${esc(claimClans[0].name)}${cup(claimClans[0].id)}</button>`
          : claimClans.length > 1
            ? `<select class="mx-clan-sel" data-claim-clan="${side}" aria-label="Claim Team ${side.toUpperCase()} as a clan">
                <option value="">Play as clan…</option>
                ${claimClans.map((k) => `<option value="${k.id}">${esc(k.name)}</option>`).join('')}
              </select>`
            : '';
        return `<section class="mx-team${clan ? ' is-clan' : ''}" aria-label="${esc(teamName(M, side))}">
          <header>
            <div class="mx-team-info">
              <h2>
                ${clan ? `<span class="mx-team-clan">${flag(clan.country)}<a href="${cbUrl.clan(clan.id)}">${esc(clan.name)}</a>${cup(clan.id)}</span>` : `<span>Team ${side.toUpperCase()}</span>`}
                ${tRating != null && M.size !== 2 ? `<span class="mx-elo" title="${clan ? 'Clan ladder ELO' : 'Average Mix ELO'}">${ratingFmt(tRating)}</span>` : ''}
                ${canClearClan ? `<button type="button" class="mx-clan-clear" data-act="clear-clan" data-side="${side}" title="Switch back to Mix team">✕</button>` : ''}
              </h2>
              <div class="mx-map">${isQueue && !M.map_b
                ? `Starts: <span class="mx-side-tag is-${(side === 'a' ? (M.side_a === 'axis' ? 'axis' : 'allies') : (M.side_a === 'axis' ? 'allies' : 'axis'))}">${side === 'a' ? (M.side_a === 'axis' ? 'Axis' : 'Allies') : (M.side_a === 'axis' ? 'Allies' : 'Axis')}</span>`
                : isQueue
                  ? `Pick: <span>${esc(curMap || 'No map')}</span>`
                  : `Map: ${canPickMap ? mapSelectHtml(side, curMap) : `<span>${esc(curMap || 'No map')}</span>`}`}</div>
            </div>
            ${!open
              ? `<div class="mx-team-score">${scVal != null ? `<b>${scVal}</b>${outcome ? ` <em class="is-${outcome}">${outcome === 'win' ? 'Win' : outcome === 'loss' ? 'Loss' : 'Draw'}</em>` : ' <small class="dim">pending</small>'}${M.state === 'done' && pts != null ? ` ${fmtDelta(pts)}` : ''}` : '<span class="dim">TBD</span>'}</div>`
              : claimControl ? `<div class="mx-team-claim">${claimControl}</div>` : ''}
          </header>
          <ul class="mx-rows">${list.map((p) => playerRowHtml(p, side)).join('')}${empties}</ul>
        </section>`;
      };

      const hasMixSide = !(M.clan_a && M.clan_b);
      const doneNote = M.state === 'done' && M.score
        ? `<p class="mx-subnote">Final score confirmed by ${esc(M.score.by_nick)} &amp; ${esc(M.score.confirmed_nick)}.${M.war_id ? ` <a href="${cbUrl.war(M.war_id)}">View ladder war »</a>` : ''}${hasMixSide && M.points_a != null ? ` <a href="${cbUrl.ladder(`mix-${M.mode}`)}">View ${esc(shortMode(M.mode))} Mix ladder »</a>` : ''}${!M.war_id && M.points_a == null ? ' Unranked (1v1).' : ''}</p>`
        : M.state === 'cancelled' ? '<p class="mx-subnote">Both teams cancelled this mix.</p>' : '';

      board.innerHTML = `<section class="mx-head">
        <div class="mx-head-top">
          <div class="mx-head-main">
            <h1>
              <img class="gicon" src="/img/mohaa.svg" alt="">
              ${edits ? `<input class="mx-name-in" data-setting="name" value="${esc(M.name)}" maxlength="60" size="${Math.max(8, Math.min(36, M.name.length + 1))}" aria-label="Mix name" title="Click to rename">` : `<span>${esc(M.name)}</span>`}
              <button type="button" class="mx-icon-btn" id="mx-share" title="Copy link to share">${SHARE}</button>
              ${canDelete || (isWarAdmin && open) ? `<button type="button" class="mx-icon-btn is-danger" data-act="delete" title="Delete mix">${TRASH}</button>` : ''}
              <span class="mx-copied" id="mx-copied" role="status"${copiedUntil > Date.now() ? '' : ' hidden'}>Link copied!</span>
            </h1>
            <div class="mx-chips">
              <span>${CROWN} <strong>${esc(M.host_nick)}</strong></span>
              ${edits ? `
                <span><select class="mx-chip-sel" data-setting="size" aria-label="Size">
                  ${[2, 4, 6, 8, 10, 12, 14, 16, 18, 20].map((n) => `<option value="${n}"${M.size === n ? ' selected' : ''}>${n / 2}v${n / 2}</option>`).join('')}
                  <option value="0"${M.size === 0 ? ' selected' : ''}>Any size</option>
                </select></span>
                <span><select class="mx-chip-sel" data-setting="mode" aria-label="Mode">
                  <option value="default"${M.mode === 'default' ? ' selected' : ''}>Default</option>
                  <option value="realism"${M.mode === 'realism' ? ' selected' : ''}>Realism</option>
                </select></span>`
              : `<span>${esc(countText)}</span><span>${esc(M.mode_label)}</span>`}
              ${isQueue ? (M.map_c
                ? `<span>BO3 · First to 2 maps</span><span>1: <strong>${esc(M.map_a)}</strong> · 2: <strong>${esc(M.map_b)}</strong> · Decider: <strong>${esc(M.map_c)}</strong></span>`
                : M.map_b
                  ? `<span>2 maps</span><span>Maps: <strong>${esc(M.map_a)}</strong> &amp; <strong>${esc(M.map_b)}</strong></span>`
                  : `<span>BO1 · First to 13</span><span>Map: <strong>${esc(M.map_a)}</strong></span>`) : ''}
              ${hasClan && M.ladder ? `<span>Ladder: <a href="${cbUrl.ladder(M.ladder.id)}">${esc(M.ladder.name)}</a></span>` : ''}
              ${hasMixSide && M.size !== 2 ? `<span>Mix ladder: <a href="${cbUrl.ladder(`mix-${M.mode}`)}">${esc(shortMode(M.mode))} Mix</a></span>` : ''}
              ${statusLabel ? `<span class="mx-status is-${M.state}">${statusLabel}</span>` : ''}
            </div>
          </div>
          ${headActs.length ? `<div class="acts">${headActs.join('')}</div>` : ''}
        </div>
        ${voiceHtml}
        ${serverHtml}
        ${doneNote}
      </section>
      ${M.banned && open ? '<div class="mx-banner is-warn"><span>The host banned you from this mix.</span></div>' : ''}
      ${cancelHtml}
      ${scoreHtml}
      <div class="mx-teams">${teamCard('a', a)}${teamCard('b', b)}</div>
      ${open && un.length ? `<section class="mx-unassigned"><h3>No team yet</h3><ul class="mx-rows">${un.map((p) => playerRowHtml(p, null)).join('')}</ul></section>` : ''}`;

      board.querySelectorAll('details[data-keep]').forEach((d) => { if (openMenus.has(d.dataset.keep)) d.open = true; });
      board.querySelectorAll('[data-score-in]').forEach((i, idx) => { if (typedScore[idx] != null) i.value = typedScore[idx]; });
      $('#mx-crumb').textContent = M.name;
      updateTitle();
    };

    let mGen = 0;
    const applyState = (next, force = false) => {
      if (!next || next.unchanged) return;
      if (force) mGen += 1;
      if (next.deleted) {
        if (!isOwn()) { sounds.play('removed'); showNotice('The host deleted this mix.', true); }
        setTimeout(() => { location.href = '/mix'; }, isOwn() ? 0 : 1500);
        return;
      }
      if (!force && M && next.rev < M.rev) return;
      const prev = M;
      M = next;
      announceChanges(prev, next);
      if (!force && prev.state === next.state && document.activeElement?.matches?.('[data-setting], [data-mix-map], [data-claim-clan], [data-score-in], #mx-server-form input')) {
        pollStale = true;
        drawChat();
        return;
      }
      pollStale = false;
      drawBoard();
      drawChat();
    };

    const runAction = async (btn, fn) => {
      if (btn?.disabled) return;
      if (btn) btn.disabled = true;
      mGen += 1;
      try {
        const res = await fn();
        if (res) applyState(res, true);
      } catch (err) {
        showNotice(err.message, true);
      } finally {
        if (btn && btn.isConnected) btn.disabled = false;
      }
    };

    // Click handler for board actions, copy buttons, share link, toggles
    app.addEventListener('click', async (e) => {
      document.querySelectorAll('.mx-menu[open]').forEach((m) => { if (!m.contains(e.target)) m.open = false; });

      const share = e.target.closest('#mx-share');
      if (share) {
        const url = `${location.origin}${cbUrl.mix(code)}`;
        if (await copyText(url)) {
          copiedUntil = Date.now() + 3000;
          const el = $('#mx-copied');
          if (el) el.hidden = false;
          clearTimeout(copiedTimer);
          copiedTimer = setTimeout(() => { copiedUntil = 0; const c = $('#mx-copied'); if (c) c.hidden = true; }, 3000);
        } else {
          showNotice(`Copy this link: ${url}`);
        }
        return;
      }
      const cp = e.target.closest('[data-copy]');
      if (cp) {
        if (await copyText(cp.dataset.copy)) {
          const prev = cp.innerHTML;
          cp.textContent = 'Copied!';
          setTimeout(() => { if (cp.isConnected) cp.innerHTML = prev; }, 2000);
        } else {
          showNotice('Could not copy to clipboard.', true, 4);
        }
        return;
      }
      const tog = e.target.closest('[data-toggle]');
      if (tog) {
        if (tog.dataset.toggle === 'server') serverFormOpen = !serverFormOpen;
        if (tog.dataset.toggle === 'score') scoreFormOpen = !scoreFormOpen;
        drawBoard();
        return;
      }
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      btn.closest('.mx-menu')?.removeAttribute('open');
      if (act === 'delete') {
        if (M.state !== 'open') {
          const msg = M.state === 'done'
            ? `Void & delete “${M.name}”?\n\nThis removes the mix and recalculates Mix ELO${M.war_id ? ' (and cancels the linked clan war)' : ''}.`
            : `Delete “${M.name}”?`;
          if (!confirm(msg)) return;
        } else if (!btn.dataset.asked) {
          const prev = btn.innerHTML;
          btn.dataset.asked = '1'; btn.textContent = 'Delete?';
          setTimeout(() => { if (btn.isConnected && btn.dataset.asked) { delete btn.dataset.asked; btn.innerHTML = prev; } }, 4000);
          return;
        }
        ownActionAt = Date.now();
        return runAction(btn, () => api(`mixes/${code}/delete`, {}));
      }
      if (act === 'start') {
        if (btn.dataset.blocked) { showNotice(`${btn.dataset.blocked}.`, false, 6); return; }
        if (btn.dataset.nudge) {
          return runAction(btn, async () => {
            const r = await api(`mixes/${code}/nudge`, {});
            showNotice(`Not everyone is ready. ${r.message}`);
            return r.mix;
          });
        }
        return runAction(btn, () => api(`mixes/${code}/start`, {}));
      }
      ownActionAt = Date.now();
      if (act === 'join') return runAction(btn, () => api(`mixes/${code}/join`, btn.dataset.side ? { side: btn.dataset.side } : {}));
      if (act === 'leave') return runAction(btn, () => api(`mixes/${code}/leave`, {}));
      if (act === 'side') return runAction(btn, () => api(`mixes/${code}/side`, { side: btn.dataset.side }));
      if (act === 'ready') return runAction(btn, () => api(`mixes/${code}/ready`, { ready: btn.dataset.val === '1' }));
      if (act === 'shuffle') return runAction(btn, () => api(`mixes/${code}/shuffle`, {}));
      if (act === 'reopen') return runAction(btn, () => api(`mixes/${code}/reopen`, {}));
      if (act === 'claim-clan') return runAction(btn, () => api(`mixes/${code}/clan`, { side: btn.dataset.side, clan: Number(btn.dataset.clan) }));
      if (act === 'clear-clan') return runAction(btn, () => api(`mixes/${code}/clan`, { side: btn.dataset.side, clan: null }));
      if (act === 'move') return runAction(btn, () => api(`mixes/${code}/move`, { user: Number(btn.dataset.u), side: btn.dataset.side }));
      if (act === 'captain') return runAction(btn, () => api(`mixes/${code}/captain`, { user: Number(btn.dataset.u) }));
      if (act === 'host') return runAction(btn, () => api(`mixes/${code}/host`, { user: Number(btn.dataset.u) }));
      if (act === 'kick') return runAction(btn, () => api(`mixes/${code}/kick`, { user: Number(btn.dataset.u) }));
      if (act === 'ban') return runAction(btn, () => api(`mixes/${code}/ban`, { user: Number(btn.dataset.u) }));
      if (act === 'unban') return runAction(btn, () => api(`mixes/${code}/unban`, { user: Number(btn.dataset.u) }));
      if (act === 'cancel') return runAction(btn, () => api(`mixes/${code}/cancel`, { answer: btn.dataset.ans }));
      if (act === 'confirm-score') return runAction(btn, async () => { scoreFormOpen = false; return api(`mixes/${code}/score`, { a: Number(btn.dataset.a), b: Number(btn.dataset.b) }); });
      if (act === 'clear-server') return runAction(btn, async () => { serverFormOpen = false; return api(`mixes/${code}/server`, { addr: '', pass: '' }); });
    });

    // Inline settings, map select, clan claim select, server form, score form
    app.addEventListener('change', async (e) => {
      const el = e.target;
      if (el.matches('[data-setting]')) {
        const key = el.dataset.setting;
        if (el.matches('select')) el.blur();
        ownActionAt = Date.now();
        mGen += 1;
        try { applyState(await api(`mixes/${code}/settings`, { [key]: key === 'size' ? Number(el.value) : el.value }), true); }
        catch (err) { showNotice(err.message, true); drawBoard(); }
      } else if (el.matches('[data-mix-map]')) {
        el.blur();
        ownActionAt = Date.now();
        mGen += 1;
        try { applyState(await api(`mixes/${code}/map`, { side: el.dataset.mixMap, map: el.value }), true); }
        catch (err) { showNotice(err.message, true); drawBoard(); }
      } else if (el.matches('[data-claim-clan]')) {
        const val = el.value;
        el.blur();
        if (!val) return;
        ownActionAt = Date.now();
        mGen += 1;
        try { applyState(await api(`mixes/${code}/clan`, { side: el.dataset.claimClan, clan: Number(val) }), true); }
        catch (err) { showNotice(err.message, true); drawBoard(); }
      }
    });
    app.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.mx-menu[open]').forEach((m) => { m.open = false; });
        if (e.target.matches('[data-setting="name"]')) { e.target.value = e.target.defaultValue; e.target.blur(); }
      } else if (e.key === 'Enter' && e.target.matches('[data-setting="name"]')) {
        e.preventDefault(); e.target.blur();
      }
    });
    app.addEventListener('focusout', (e) => {
      if (pollStale && e.target.matches?.('[data-setting], [data-mix-map], [data-claim-clan], [data-score-in], #mx-server-form input')) {
        setTimeout(() => { if (pollStale) { pollStale = false; drawBoard(); } }, 0);
      }
    });
    app.addEventListener('submit', async (e) => {
      const f = e.target;
      if (f.id === 'mx-server-form') {
        e.preventDefault();
        const fd = new FormData(f);
        ownActionAt = Date.now();
        runAction(f.querySelector('button[type="submit"]'), async () => {
          const r = await api(`mixes/${code}/server`, { addr: String(fd.get('addr') || '').trim(), pass: String(fd.get('pass') || '').trim() });
          serverFormOpen = false;
          showNotice('Server updated for players in this mix.');
          return r;
        });
      } else if (f.id === 'mx-score-form') {
        e.preventDefault();
        const fd = new FormData(f);
        ownActionAt = Date.now();
        runAction(f.querySelector('button[type="submit"]'), async () => {
          const r = await api(`mixes/${code}/score`, { a: Number(fd.get('a')), b: Number(fd.get('b')) });
          scoreFormOpen = false;
          return r;
        });
      }
    });

    drawBoard();
    drawChat();

    // Fast low-cost ?v= polling: 1.5s in open lobby, 2s while live, background polling for members (bg=1 preserves away), stops when done/cancelled
    let timer = 0;
    const schedule = (fast = false) => {
      clearTimeout(timer);
      if (M.state === 'done' || M.state === 'cancelled') return;
      if (document.hidden && !M.is_member) return;
      const ms = fast ? 50 : document.hidden ? (M.state === 'open' ? 5000 : 6000) : (M.state === 'open' ? 1500 : 2000);
      timer = setTimeout(poll, ms);
    };
    const poll = async () => {
      if (polling || M.state === 'done' || M.state === 'cancelled') { if (polling) wantPoll = true; else schedule(); return; }
      if (document.hidden && !M.is_member) return;
      polling = true;
      wantPoll = false;
      const gen = mGen;
      try {
        const bg = document.hidden ? '&bg=1' : '';
        const res = await api(`mixes/${code}?v=${M.rev}&p=${encodeURIComponent(M.present || '')}${bg}`);
        if (gen === mGen) applyState(res);
      } catch (err) {
        if (err.status === 404) applyState({ deleted: true });
      } finally {
        polling = false;
        const again = wantPoll;
        wantPoll = false;
        schedule(again);
      }
    };
    schedule();
  }

  window.cbMixPage = async (me) => {
    const [, kind, code] = location.pathname.split('/');
    if (kind === 'mix' && code) await mixRoomPage(me, code);
    else await mixListPage(me);
  };
})();
