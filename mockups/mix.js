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

  // ---------- synthesized Web Audio sounds (zero audio downloads)
  const sounds = (() => {
    const bell = (hz, start, len, loud = 1) => [
      ['sine', hz, start, len, loud], ['sine', hz * 2, start, len * 0.55, loud * 0.28], ['sine', hz * 3.01, start, len * 0.3, loud * 0.12],
    ];
    const bar = (hz, start, loud = 1) => [
      ['sine', hz, start, 0.34, loud], ['sine', hz * 3.93, start, 0.08, loud * 0.35], ['knock', 1200, start, 0.012, loud * 0.4],
    ];
    const ping = (hz, start, len) => [['sine', hz, start, len, 1, 0.012]];
    const MAP = {
      nudge: [0.26, [bell(784, 0, 0.5), bell(1047, 0.16, 0.6), bell(784, 0.5, 0.5), bell(1047, 0.66, 0.9)]],
      started: [0.20, [ping(740, 0, 0.47), ping(740, 0.6, 0.47), ping(740, 1.2, 0.47), ping(1480, 1.8, 1.5)]],
      allReady: [0.24, [bell(587, 0, 0.8, 0.8), bell(740, 0.05, 0.8, 0.7), bell(880, 0.1, 0.8, 0.7), bell(1175, 0.15, 0.9, 0.6)]],
      removed: [0.34, [bar(392, 0), bar(330, 0.12), bar(262, 0.24), bar(196, 0.36, 1.2)]],
      host: [0.24, [bell(1047, 0, 0.35, 0.8), bell(1319, 0.07, 0.35, 0.8), bell(1568, 0.14, 0.45, 0.8), bell(2093, 0.21, 0.8, 0.7)]],
      joined: [0.16, [bar(659, 0), bar(988, 0.09)]],
      left: [0.20, [bar(440, 0), bar(330, 0.1)]],
      switched: [0.28, [[['sine', 587, 0, 0.06, 1], ['sine', 740, 0.07, 0.08, 1]]]],
      chat: [0.24, [[['sine', 988, 0, 0.07, 1]]]],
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
        if (!MAP[name] || !ctx) return;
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
            <label><input type="radio" name="mode" value="default" checked><span>Objective Default</span></label>
            <label><input type="radio" name="mode" value="realism"><span>Objective Realism</span></label>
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
      const maps = [r.map_a, r.map_b].filter(Boolean).map(shortMap).join(' / ');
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
        : '';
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
      if (!rankings) return '';
      const def = rankings.default || [], real = rankings.realism || [];
      if (!def.length && !real.length) return '';
      if (!rankMode) rankMode = def.length ? 'default' : 'realism';
      const rows = rankMode === 'realism' ? real : def;
      return `<div class="mx-rank-head">
          <h3 class="sec-h">Mix rankings</h3>
          <span class="seg">
            <button type="button" class="${rankMode === 'default' ? 'on' : ''}" data-rank-mode="default">Objective Default</button>
            <button type="button" class="${rankMode === 'realism' ? 'on' : ''}" data-rank-mode="realism">Objective Realism</button>
          </span>
        </div>
        ${rows.length ? `<div class="tbl-wrap"><table class="tbl compact mx-ranks">
          <thead><tr><th class="c rk">Rank</th><th>Player</th><th class="num">Rating</th><th class="c">W–L–D</th></tr></thead>
          <tbody>${rows.map((p, i) => `<tr${i < 3 ? ` class="r${i + 1}"` : ''}>
            <td class="c rk"><span class="rank-n">${i + 1}</span></td>
            <td><span class="clan-cell">${flag(p.country)}<a href="${cbUrl.player(p.player)}">${esc(p.nick)}</a></span></td>
            <td class="num"><span class="rating">${ratingFmt(p.rating)}</span></td>
            <td class="c"><span class="rec">${p.w}–${p.l}–${p.d}</span></td>
          </tr>`).join('')}</tbody>
        </table></div>` : `<p class="arch-note">No ranked ${esc(shortMode(rankMode))} mixes finished yet.</p>`}`;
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

    app.addEventListener('click', async (e) => {
      const rm = e.target.closest('[data-rank-mode]');
      if (rm && lastData) {
        rankMode = rm.dataset.rankMode;
        drawList(lastData);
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
    await refresh();
    setInterval(() => { if (!document.hidden) refresh(); }, 20000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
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

    let ownActionAt = 0;
    let titleAlert = '';
    let noticeTimer = 0;
    let copiedUntil = 0;
    let copiedTimer = 0;
    let serverFormOpen = false;
    let scoreFormOpen = false;
    let pollStale = false;
    let polling = false;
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
      if (document.hidden) { signalAway(); return; }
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
        const prevIds = new Set(prev.members.map((x) => x.id));
        const nextIds = new Set(next.members.map((x) => x.id));
        if ([...nextIds].some((id) => id !== myId && !prevIds.has(id))) sounds.play('joined');
        else if ([...prevIds].some((id) => id !== myId && !nextIds.has(id))) sounds.play('left');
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

    const drawChat = () => {
      drawPeople();
      const log = $('#mx-chat');
      const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
      log.innerHTML = M.messages.length
        ? M.messages.map((msg) => `<div class="mx-msg${msg.event ? ' is-event' : ''}"><time>[${hhmm(msg.sent)}]</time> ${msg.event ? '' : `<span class="mx-author">${esc(msg.nick || 'Player')}</span> `}<span class="mx-body">${esc(msg.text)}</span></div>`).join('')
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
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          const inp = f.querySelector('input');
          const txt = inp.value.trim();
          if (!txt || f.dataset.busy) return;
          f.dataset.busy = '1';
          try {
            ownActionAt = Date.now();
            const next = await api(`mixes/${code}/chat`, { text: txt });
            inp.value = '';
            applyState(next, true);
          } catch (err) { showNotice(err.message, true); }
          finally { delete f.dataset.busy; }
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
      const canDelete = (M.is_host && open) || M.is_owner;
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

      // Server block (only for players/admin when not open)
      let serverHtml = '';
      if (M.server && (M.server.addr || M.is_host)) {
        const srv = M.server;
        const connectCmd = srv.addr ? `connect ${srv.addr}${srv.pass ? `; password ${srv.pass}` : ''}` : '';
        serverHtml = `<div class="mx-server-bar">
          ${srv.addr ? `<span class="mx-srv-lbl">Server:</span>
            <button type="button" class="btn-ghost btn-xs" data-copy="${esc(srv.addr)}" title="Copy server address">${COPY} ${esc(srv.addr)}</button>
            ${srv.pass ? `<button type="button" class="btn-ghost btn-xs" data-copy="${esc(srv.pass)}" title="Copy password">${COPY} pass: ${esc(srv.pass)}</button>` : ''}
            <button type="button" class="btn-ghost btn-xs" data-copy="${esc(connectCmd)}" title="Copy console connect command">${COPY} /connect</button>` : '<span class="dim">No server set yet.</span>'}
          ${M.is_host && M.state === 'started' ? `<button type="button" class="btn-ghost btn-xs" data-toggle="server">${srv.addr ? 'Edit server' : 'Set server'}</button>` : ''}
        </div>
        ${M.is_host && M.state === 'started' && serverFormOpen ? `<form class="mx-inline-form" id="mx-server-form">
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
        const otherAsk = sc && !sc.confirmed && sc.side !== M.my_side;
        const otherName = teamName(M, M.my_side === 'a' ? 'b' : 'a');
        const nameA = teamName(M, 'a'), nameB = teamName(M, 'b');
        scoreHtml = `<div class="mx-banner">
          <span>${sc && !sc.confirmed
            ? `<strong>${esc(sc.by_nick)} entered ${esc(nameA)} ${sc.a} – ${sc.b} ${esc(nameB)}.</strong> ${otherAsk ? 'Is that right?' : `One player on ${esc(otherName)} has to confirm.`}`
            : `<strong>Match over?</strong> Enter the score — one player on ${esc(otherName)} confirms it.`}</span>
          <span class="acts">
            ${otherAsk ? `<button type="button" class="btn btn-xs" data-act="confirm-score" data-a="${sc.a}" data-b="${sc.b}">Confirm ${sc.a} – ${sc.b}</button>` : ''}
            <button type="button" class="btn-ghost btn-xs" data-toggle="score">${sc ? 'Change score' : 'Enter score'}</button>
          </span>
          ${scoreFormOpen ? `<form class="mx-score-form" id="mx-score-form">
            <b>${esc(nameA)}</b>
            <input class="input" type="number" inputmode="numeric" min="0" max="99" name="a" data-score-in value="${sc ? sc.a : ''}" required aria-label="${esc(nameA)} rounds">
            <span>–</span>
            <input class="input" type="number" inputmode="numeric" min="0" max="99" name="b" data-score-in value="${sc ? sc.b : ''}" required aria-label="${esc(nameB)} rounds">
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
      if (M.is_host && M.state === 'started' && !M.score?.confirmed) {
        headActs.push('<button type="button" class="btn-ghost btn-xs" data-act="reopen" title="Back to lobby keeping teams and maps">Undo start</button>');
      }
      if (M.state === 'started' && leads && !M.cancel) {
        headActs.push('<button type="button" class="btn-ghost btn-xs danger" data-act="cancel" data-ans="ask">Cancel mix</button>');
      }

      const teamCard = (side, list) => {
        const clan = side === 'a' ? M.clan_a : M.clan_b;
        const tRating = M.team_ratings?.[side];
        const pts = side === 'a' ? M.points_a : M.points_b;
        const curMap = side === 'a' ? M.map_a : M.map_b;
        const canPickMap = open && M.me && (M.is_host || M.captains[side] === M.me);
        const canClearClan = open && clan && (M.is_host || M.is_owner || myLedClanIds.has(clan.id));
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
              <div class="mx-map">Map: ${canPickMap ? mapSelectHtml(side, curMap) : `<span>${esc(curMap || 'No map')}</span>`}</div>
            </div>
            ${!open
              ? `<div class="mx-team-score">${scVal != null ? `<b>${scVal}</b>${outcome ? ` <em class="is-${outcome}">${outcome === 'win' ? 'Win' : outcome === 'loss' ? 'Loss' : 'Draw'}</em>` : ' <small class="dim">pending</small>'}${M.state === 'done' && pts != null ? ` ${fmtDelta(pts)}` : ''}` : '<span class="dim">TBD</span>'}</div>`
              : claimControl ? `<div class="mx-team-claim">${claimControl}</div>` : ''}
          </header>
          <ul class="mx-rows">${list.map((p) => playerRowHtml(p, side)).join('')}${empties}</ul>
        </section>`;
      };

      const doneNote = M.state === 'done' && M.score
        ? `<p class="mx-subnote">Final score confirmed by ${esc(M.score.by_nick)} &amp; ${esc(M.score.confirmed_nick)}.${M.war_id ? ` <a href="${cbUrl.war(M.war_id)}">View ladder war »</a>` : M.points_a == null ? ' Unranked (1v1).' : ''}</p>`
        : M.state === 'cancelled' ? '<p class="mx-subnote">Both teams cancelled this mix.</p>' : '';

      board.innerHTML = `<section class="mx-head">
        <div class="mx-head-top">
          <div class="mx-head-main">
            <h1>
              <img class="gicon" src="/img/mohaa.svg" alt="">
              ${edits ? `<input class="mx-name-in" data-setting="name" value="${esc(M.name)}" maxlength="60" size="${Math.max(8, Math.min(36, M.name.length + 1))}" aria-label="Mix name" title="Click to rename">` : `<span>${esc(M.name)}</span>`}
              <button type="button" class="mx-icon-btn" id="mx-share" title="Copy link to share">${SHARE}</button>
              ${canDelete ? `<button type="button" class="mx-icon-btn is-danger" data-act="delete" title="Delete mix">${TRASH}</button>` : ''}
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
                  <option value="default"${M.mode === 'default' ? ' selected' : ''}>Objective Default</option>
                  <option value="realism"${M.mode === 'realism' ? ' selected' : ''}>Objective Realism</option>
                </select></span>`
              : `<span>${esc(countText)}</span><span>${esc(M.mode_label)}</span>`}
              ${hasClan && M.ladder ? `<span>Ladder: <a href="${cbUrl.ladder(M.ladder.id)}">${esc(M.ladder.name)}</a></span>` : ''}
              ${statusLabel ? `<span class="mx-status is-${M.state}">${statusLabel}</span>` : ''}
            </div>
          </div>
          ${headActs.length ? `<div class="acts">${headActs.join('')}</div>` : ''}
        </div>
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

    const applyState = (next, force = false) => {
      if (!next || next.unchanged) return;
      if (next.deleted) {
        if (!isOwn()) { sounds.play('removed'); showNotice('The host deleted this mix.', true); }
        setTimeout(() => { location.href = '/mix'; }, isOwn() ? 0 : 1500);
        return;
      }
      const prev = M;
      M = next;
      announceChanges(prev, next);
      if (!force && document.activeElement?.matches?.('[data-setting], [data-mix-map], [data-claim-clan], [data-score-in], #mx-server-form input')) {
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
        if (!btn.dataset.asked) {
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
        try { applyState(await api(`mixes/${code}/settings`, { [key]: key === 'size' ? Number(el.value) : el.value }), true); }
        catch (err) { showNotice(err.message, true); drawBoard(); }
      } else if (el.matches('[data-mix-map]')) {
        el.blur();
        ownActionAt = Date.now();
        try { applyState(await api(`mixes/${code}/map`, { side: el.dataset.mixMap, map: el.value }), true); }
        catch (err) { showNotice(err.message, true); drawBoard(); }
      } else if (el.matches('[data-claim-clan]')) {
        const val = el.value;
        el.blur();
        if (!val) return;
        ownActionAt = Date.now();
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

    // Smart low-cost polling: 4s in open lobby, 12s while live, stops once done/cancelled, pauses when hidden
    let timer = 0;
    const schedule = () => {
      clearTimeout(timer);
      if (M.state === 'done' || M.state === 'cancelled') return;
      timer = setTimeout(poll, M.state === 'open' ? 4000 : 12000);
    };
    const poll = async () => {
      if (polling || document.hidden || M.state === 'done' || M.state === 'cancelled') { schedule(); return; }
      polling = true;
      try {
        const res = await api(`mixes/${code}?v=${M.rev}&p=${encodeURIComponent(M.present || '')}`);
        applyState(res);
      } catch (err) {
        if (err.status === 404) applyState({ deleted: true });
      } finally {
        polling = false;
        schedule();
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
