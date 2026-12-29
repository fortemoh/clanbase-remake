// The live league: log in, my account, a war, the admin page, and what is live on a clan's page (archive.js
// draws the rest of that one). Talks to /api/ (backend/).
// <body data-page="account|war|messages|admin"> picks the page; on every page it fills in the header's log in.
(() => {
  if (window.cbMoved) return; // partials.js is sending this page to mohbase.com
  const app = document.getElementById('app');
  const { cbUrl, cbParams: params, cbCup: cup } = window; // partials.js
  const $ = (sel, el = app) => el.querySelector(sel);
  const $$ = (sel, el = app) => [...el.querySelectorAll(sel)];

  // ---------- helpers
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (path, body) => {
    const r = await (body === undefined ? window.cbFetch(`/api/${path}`) : fetch(`/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
      .catch(() => { throw new Error('The site can’t be reached. Check your connection and try again.'); })
      .finally(() => { if (body !== undefined) window.cbForget(); }); // whatever the pages remember of the league (early.js) may be different now
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Try again.'), { status: r.status });
    return j;
  };
  const files = new Map();
  const archive = (path, dir = '/data/') => {
    const key = dir + path;
    if (!files.has(key)) {
      files.set(key, window.cbFetch(window.cbDataUrl(path, dir)).then((r) => {
        if (!r.ok) { files.delete(key); return null; }
        return r.json();
      }).catch(() => { files.delete(key); return null; }));
    }
    return files.get(key);
  };
  const oldPlayer = async (id) => {
    const P = ((await archive(`p/${Number(id.slice(4)) % 200}.json`)) || {})[id];
    return P?.moved ? oldPlayer(P.moved) : P || { nick: id, clans: [] };
  };
  const NEW_CLAN = 10000000, MIX_CLAN = 9999999; // ids of clans registered here start here; below are ClanBase's own
  const rating = (n) => Number(n).toLocaleString('de-DE');
  const when = (t) => new Date(t * 1000).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  // The countries to choose from, by the archive's names; their flags are in partials.js
  const COUNTRIES = 'Albania,Austria,Belarus,Belgium,Bosnia Herzegovina,Brazil,Bulgaria,Canada,Croatia,Cyprus,Czech Republic,Denmark,Egypt,Estonia,Europe,Finland,France,Germany,Greece,Hungary,Iceland,International,Ireland,Israel,Italy,Latvia,Lithuania,Luxembourg,Macedonia,Malta,Moldova,Morocco,Netherlands,Norway,Poland,Portugal,Romania,Russian Federation,Serbia,Slovak Republic,Slovenia,Spain,Sweden,Switzerland,Tunisia,Turkey,USA,Ukraine,United Kingdom'.split(',');
  const flag = (c) => (c && window.cbFlags[c] ? `<img class="f flag" src="/img/flags/${window.cbFlags[c]}.svg" alt="" title="${esc(c)}">` : '');
  const countrySelect = (cur) => `<select class="input" name="country"><option value="">Not shown</option>${[...new Set([...COUNTRIES, ...(cur ? [cur] : [])])].map((c) => `<option${c === cur ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>`;

  const clanA = (id, name) => (id === MIX_CLAN ? `<a href="/mix">${esc(name)}</a>` : `<a href="${cbUrl.clan(id)}">${esc(name)}</a>${cup(id)}`);
  const table = (heads, rows, cls = '') => `<div class="tbl-wrap"><table class="tbl compact ${cls}"><thead><tr>${heads.map(([h, cls = '']) => `<th class="${cls}">${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((v, i) => `<td class="${heads[i][1] || ''}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const field = (label, input, cls = '') => `<label class="${cls}"><span>${label}</span>${input}</label>`;
  const title = (crumb, h, sub = [], actions = '') => {
    document.title = `ClanBase — ${crumb}`;
    return `<nav class="crumbs"><a href="/">Home</a> › <span>${esc(crumb)}</span></nav>
      <div class="pagetitle"><div><h1>${h}</h1><div class="pt-sub">${sub.filter(Boolean).map((s) => `<span>${s}</span>`).join('')}</div></div>${actions ? `<div class="pt-actions">${actions}</div>` : ''}</div>`;
  };
  const h3 = (t) => `<h3 class="sec-h">${t}</h3>`;
  const note = (t) => `<p class="arch-note">${t}</p>`;

  // Runs a button's or form's work once, and shows what went wrong under it
  const run = async (el, work) => {
    const box = el.closest('form, .acts, .link-row') || el;
    if (box.dataset.busy) return;
    box.dataset.busy = '1';
    const buttons = [...box.querySelectorAll('button'), ...(el.matches('button') ? [el] : [])];
    if (box.nextElementSibling?.matches('.msg')) box.nextElementSibling.remove();
    buttons.forEach((b) => { b.disabled = true; });
    try { await work(); } catch (e) {
      if (box.nextElementSibling?.matches('.msg')) box.nextElementSibling.remove();
      box.insertAdjacentHTML('afterend', `<p class="msg" role="alert">${esc(e.message)}</p>`);
    } finally {
      delete box.dataset.busy;
      buttons.forEach((b) => { b.disabled = false; });
    }
  };
  const click = (sel, work) => $$(sel).forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); run(el, () => work(el)); }));
  const submit = (sel, work) => $$(sel).forEach((f) => f.addEventListener('submit', (e) => { e.preventDefault(); run(f, () => work(Object.fromEntries(new FormData(f)), f)); }));
  const copy = (sel) => click(sel, async (b) => {
    await navigator.clipboard.writeText(b.closest('.link-row').querySelector('input').value);
    b.textContent = 'Copied';
  });
  const linkRow = (link, extra = '') => `<div class="link-row"><input class="input" readonly value="${esc(link)}" aria-label="Link"><button class="btn-ghost copy">Copy</button>${extra}</div>`;

  // ---------- log in
  const loginUrl = () => `/api/login?next=${encodeURIComponent(location.pathname + location.search)}`;
  const loginButton = () => `<a class="btn" href="${esc(loginUrl())}">Log in with Discord</a>`;

  // Leaving a clan, and what that does to it. k: { name, old, leader, members, leaders }, counting those with an account
  const leave = async (k) => {
    const last = k.members === 1 ? ` Nobody else in it has an account, so it leaves its ladders and its planned wars are called off.${k.old ? ' An old member can take it over again.' : ' You can’t undo this.'}`
      : k.leader && k.leaders === 1 ? ' Its longest-standing member becomes the leader.' : '';
    if (!confirm(`Leave ${k.name}?${last}`)) return false;
    await api(`clans/${k.id}/leave`, {});
    return true;
  };

  // What a war is waiting for, seen by someone leading `mine` (clan ids); second: whether it's them
  const waiting = (w, mine) => {
    // Leading both, you see it as the clan whose move it is
    const move = w.state === 'challenge' ? w.turn : [w.c1, w.c2].find((k) => k !== (w.state === 'reported' ? w.reported_by : w.cancel_by));
    const lead = mine.includes(move) ? move : [w.c1, w.c2].find((k) => mine.includes(k)) || null;
    const other = lead === w.c1 ? w.n2 : w.n1;
    const played = w.at * 1000 <= Date.now();
    if (w.state === 'challenge') return w.turn === lead ? ['Answer the challenge', true] : [`Waiting for ${w.turn === w.c1 ? w.n1 : w.n2}`, false];
    if (w.state === 'accepted') {
      if (lead && w.cancel_by && w.cancel_by !== lead) return [`${other} wants to call it off`, true];
      return played ? (lead ? ['Enter the result', true] : ['Waiting for the result', false]) : ['Agreed', false];
    }
    if (w.state === 'reported') return lead && w.reported_by !== lead ? ['Confirm the result', true] : [`Waiting for ${w.reported_by === w.c1 ? w.n2 : w.n1}`, false];
    if (w.state === 'disputed') return ['With the admin', false];
    if (w.state === 'final') return ['Final', false];
    return [w.state === 'declined' ? 'Declined' : 'Called off', false];
  };
  const thisYear = new Date().getFullYear();
  const day = (t) => { const d = new Date(t * 1000); return d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() === thisYear ? {} : { year: 'numeric' }), hour: '2-digit', minute: '2-digit' }); };
  // One block for each war. `mine`: the clans you lead, whose turn it can be. `us`: whose page it is, so only the other
  // clan is named and the score is seen from this side
  const warList = (wars, ladders, mine, us) => `<ul class="wars">${wars.map((w) => {
    const [text, me] = waiting(w, mine), away = w.c2 === us, sc = w.noshow ? [w.result === 1 ? 1 : 0, w.result === 1 ? 0 : 1] : w.a1 == null ? null : [w.a1 + w.a2, w.b1 + w.b2];
    const name = (n) => `${esc(w[`n${n}`])}${cup(w[`c${n}`])}`;
    return `<li><time>${day(w.at)}</time><span class="who"><a href="${cbUrl.war(w.id)}">${us === w.c1 || away ? `vs ${name(away ? 1 : 2)}` : `${name(1)} – ${name(2)}`}</a> <small>${esc(ladders[w.lid]?.name || '')}</small></span>
      <b class="score">${sc ? (away ? sc.reverse() : sc).join('–') : ''}</b>${me ? `<a class="btn btn-xs" href="${cbUrl.war(w.id)}">${esc(text)}</a>` : `<span class="state">${esc(text)}</span>`}</li>`; // yours to do: a button
  }).join('')}</ul>`;

  const SWORDS = '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.500L12.6 12.600M15.5 2.500L5.4 12.600M10 14.600L14.6 10M3.4 10L8 14.600M12.8 12.800L15.7 15.700M5.2 12.800L2.3 15.7"/></svg>';

  function header(me) {
    const box = document.querySelector('.mast-actions');
    if (!box) return;
    box.classList.add('on');
    document.querySelectorAll('[data-guest]').forEach((el) => { // the front page's log in button
      el.hidden = !!me.user?.ready;
      if (me.user) el.textContent = me.requests.some((q) => !q.refused) ? 'See your request' : 'Choose your player';
    });
    const wasDeskOpen = document.getElementById('my-clans-more')?.getAttribute('aria-expanded') === 'true';
    const wasMobOpen = document.getElementById('my-clans-toggle')?.getAttribute('aria-expanded') === 'true';
    document.getElementById('my-menu')?.remove();
    document.getElementById('side-dare-link')?.remove();
    document.querySelector('#side-mix .me-dot')?.remove();
    document.querySelector(`#site-menu a[href="${cbUrl.forum()}"] .me-dot`)?.remove();
    if (!me.user || me.user.ready || me.requests.some((q) => !q.refused)) document.getElementById('step')?.remove();
    const here = document.body.dataset.archive === 'clan' ? Number(params.get('id')) : null;
    const searchLink = document.querySelector(`#site-menu a[href="${cbUrl.search()}"]`);
    if (searchLink && here) searchLink.classList.add('active');
    if (!me.user) { box.innerHTML = `<a class="btn" href="${esc(loginUrl())}">Log in</a>`; return; }
    const dot = (n, title, cls = '') => (n ? ` <span class="me-dot${cls ? ` ${cls}` : ''}" title="${title}">${n}</span>` : '');
    const admin = me.user.owner || me.user.war_admin ? `<a class="btn-ghost" href="/admin">${me.user.owner ? 'Admin' : 'War admin'}${dot(me.user.todo, 'Waiting for you')}</a>` : '';
    if (!me.user.ready) {
      const asked = me.requests.some((q) => !q.refused);
      // Whoever hasn't said who they are gets that question first, wherever they go; only the pages to find yourself on stay open
      if (!asked && !['account', 'admin'].includes(document.body.dataset.page)) {
        if (!['player', 'clan', 'search'].includes(location.pathname.split('/')[1])) { location.replace('/account'); return; }
        if (!document.getElementById('step')) document.querySelector('.layout')?.insertAdjacentHTML('beforebegin', `<div class="wrap" id="step"><p><b>One step left: which player were you?</b> Open your own page and press “This is me”, or find yourself by nickname.</p><a class="btn" href="/account">Choose your player</a></div>`);
      }
      box.innerHTML = `${admin}<a class="${asked ? 'btn-ghost' : 'btn'}" href="/account">${asked ? esc(me.user.discord) : 'Choose your player'}</a>`;
      return;
    }
    const lead = me.clans.filter((k) => k.leader).map((k) => k.id);
    const mine = (k) => me.wars.filter((w) => waiting(w, k.leader ? [k.id] : [])[1]).length + k.asking; // wars to answer, players asking to join
    const invited = me.invitations.filter((i) => !i.asked).length;
    const n = me.wars.filter((w) => waiting(w, lead)[1]).length + invited + me.clans.reduce((sum, k) => sum + k.asking, 0);
    const mail = `<a class="mail" href="${cbUrl.messages()}" title="Messages" aria-label="Messages${me.user.mail ? `, ${me.user.mail} unread` : ''}">${window.cbMail}${me.user.mail ? `<span class="me-dot">${me.user.mail > 99 ? '99+' : me.user.mail}</span>` : ''}</a>`;
    box.innerHTML = `${mail}${admin}<a class="btn-ghost" href="/account">${esc(me.user.nick)}${dot(n, 'Waiting for you')}</a>`;

    // Forums in the menu: replies to you that you haven't seen
    const forums = document.querySelector(`#site-menu a[href="${cbUrl.forum()}"]`);
    if (me.user.answers) forums?.insertAdjacentHTML('beforeend', ` <span class="me-dot always" title="New replies to you">${me.user.answers}</span>`);

    // Your clans, folded into Menu: waiting items first, then clans you lead, then A to Z (top 5 on desktop, 1-tap drawer on phone)
    if (me.clans.length) {
      const SHOW = 5;
      const clans = [...me.clans].sort((a, b) => (mine(b) > 0) - (mine(a) > 0) || (b.leader ? 1 : 0) - (a.leader ? 1 : 0) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
      const ownIdx = clans.findIndex((k) => k.id === here);
      if (searchLink && ownIdx >= 0) searchLink.classList.remove('active');
      const open = wasDeskOpen || ownIdx >= SHOW;
      const more = clans.length > SHOW && clans.some((k, i) => i >= SHOW && !mine(k));
      const row = (k, i, mob) => {
        const hide = !mob && !open && i >= SHOW && !mine(k) ? ' hidden' : '';
        return `<a href="${cbUrl.clan(k.id)}"${k.id === here ? ' class="active"' : ''} title="${esc(k.name)}"${hide}><span class="cn">${esc(k.name)}</span>${cup(k.id)}${dot(mine(k), 'Waiting for you', mob ? 'always' : '')}</a>`;
      };
      document.querySelector('#site-menu .menu')?.insertAdjacentHTML('beforeend', `<div id="my-menu">
        <div class="menu-div lg"></div>
        <h4 class="lg">My clans <small>${clans.length}</small></h4>
        <div class="my-clans lg">${clans.map((k, i) => row(k, i, false)).join('')}${more ? `<button type="button" class="menu-more" id="my-clans-more" aria-expanded="${open}">${open ? 'Show fewer' : `All ${clans.length} clans »`}</button>` : ''}</div>
        <button type="button" class="mob-clans${ownIdx >= 0 ? ' active' : ''}${wasMobOpen ? ' open' : ''}" id="my-clans-toggle" aria-expanded="${wasMobOpen}">My clans <small>${clans.length}</small> <span class="chev" aria-hidden="true">${wasMobOpen ? '▴' : '▾'}</span></button>
        <div class="mob-drawer" id="my-clans-drawer"${wasMobOpen ? '' : ' hidden'}>${clans.map((k, i) => row(k, i, true)).join('')}</div>
      </div>`);
      document.getElementById('my-clans-more')?.addEventListener('click', (e) => {
        const b = e.currentTarget, show = b.getAttribute('aria-expanded') !== 'true';
        b.setAttribute('aria-expanded', String(show));
        b.textContent = show ? 'Show fewer' : `All ${clans.length} clans »`;
        document.querySelectorAll('#my-menu .my-clans a').forEach((a, i) => { a.hidden = !show && i >= SHOW && !mine(clans[i]); });
      });
      document.getElementById('my-clans-toggle')?.addEventListener('click', (e) => {
        const b = e.currentTarget, drawer = document.getElementById('my-clans-drawer');
        const show = b.getAttribute('aria-expanded') !== 'true';
        b.setAttribute('aria-expanded', String(show));
        b.classList.toggle('open', show);
        b.querySelector('.chev').textContent = show ? '▴' : '▾';
        drawer.hidden = !show;
      });
    }

    // Mix badge + Challenge a clan at the top of Competitions
    const mixCount = (me.user.mixes || 0) + (me.user.queue || 0);
    if (mixCount) {
      const tip = [me.user.queue ? `${me.user.queue} in queue` : '', me.user.mixes ? `${me.user.mixes} open` : ''].filter(Boolean).join(', ');
      document.getElementById('side-mix')?.insertAdjacentHTML('beforeend', ` <span class="me-dot always" title="${tip}">${mixCount}</span>`);
    }
    if (me.clans.some((k) => k.leader && k.lids.length)) {
      document.getElementById('side-comp')?.insertAdjacentHTML('afterbegin',
        `<a id="side-dare-link" href="/challenge"${document.body.dataset.page === 'challenge' ? ' class="active"' : ''}>${SWORDS}<span>Challenge a clan</span></a>`);
    }
  }

  // The front page: the old clans someone runs again, those with a cup or ladder award, and the players who have their old account back
  async function homeBack() {
    const box = document.getElementById('back');
    if (!box) return;
    // Signs before a name don't count, as in the member lists
    const az = (s) => s.replace(/^[^\p{L}\p{N}]+/u, '') || s;
    const list = (title, all, name, link) => (all.length ? `${h3(title)}<ul class="is-back">${[...all].sort((a, b) => az(name(a)).localeCompare(az(name(b)), 'en', { numeric: true }))
      .map((x) => `<li>${flag(x.country)}${link(x)}</li>`).join('')}</ul>` : '');
    await window.cbDraw('back', (B) => { if (B) box.innerHTML = list('Reclaimed clans', B.clans.filter((k) => cup(k.id)), (k) => k.name, (k) => clanA(k.id, k.name))
      + list('Reclaimed accounts', B.players, (p) => p.nick, (p) => `<a href="${cbUrl.player(p.id)}">${esc(p.nick)}</a>`); });
  }

  // ---------- who you are: finding your old player
  const oldA = (id, p) => `${flag(p.country)}<a href="${cbUrl.player(id)}" target="_blank">${esc(p.nick)}</a>`;
  const clansOf = (p) => { // the first few old clans, enough to tell players with the same nick apart
    const names = p.clans.map((c) => `${esc(c.clan)}${cup(c.cid)}`);
    return `<span class="dim">${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}</span>`;
  };

  // Which old player pages are someone's again: page -> { id, nick, country } of the account
  const whoIsBack = async () => new Map(((await window.cbLive('clans'))?.back || []).map(([page, id, nick, country]) => [page, { id, nick, country }]));
  // The people on an old clan's list as they are today: each keeps the nick they used in this clan, unless changed here (names),
  // and goes by their country now; the admin can have changed anyone else's (flags). Someone with several old accounts on it is there once; with `all` every one of them stays, to edit the list
  window.cbToday = async (people, names = {}, all = false) => {
    const back = await whoIsBack(), once = new Map(), flags = new Map((await window.cbLive('clans'))?.flags || []);
    return people.map((p) => {
      const now = back.get(p[0]), first = !all && now && once.get(now.id);
      if (!now) return flags.has(p[0]) ? Object.assign([...p], { 2: flags.get(p[0]) }) : p;
      if (first) { first.ids.push(p[0]); first[4] ||= p[4]; return null; }
      const today = Object.assign([...p], { 1: names[`user:${now.id}`] || names[p[0]] || p[1] || now.nick, 2: now.country === undefined ? p[2] : now.country, ids: [p[0]] });
      once.set(now.id, today);
      return today;
    }).filter(Boolean);
  };

  // Which of an old clan's list are former members: only in it on older saved pages, unless someone put them in the list here (placed) or
  // made them leader, or no page has a later list; and who was dragged to them. Tells for someone's ids on that list. In a killed clan
  // everyone is one. backend/clans.js does the same (formerIn)
  const FORMER = 'former';
  const formerIn = window.cbFormerIn = (roster, { placed = {}, heirs = [], clan } = {}) => {
    const latest = new Map((roster || []).map((p) => [p[0] || `nick:${p[1]}`, p[11]])), later = [...latest.values()].some(Boolean);
    return (ids) => {
      if (clan?.killed || ids.some((x) => heirs.includes(x))) return false;
      const to = ids.map((x) => placed[x]).find((x) => x != null);
      return to != null ? to === FORMER : later && ids.every((x) => latest.get(x) === 0);
    };
  };

  // Someone's old pages are one player, by the first they got: that one has the clans of all and is found by every name
  const joinPages = window.cbJoinPages = (saved, nicks, today) => { // the search's players, their other names, /api/nicks
    const to = new Map((today?.joined || []).flatMap(([main, , others]) => others.map((x) => [x, main]))), clans = new Map((today?.joined || []).map(([main, n]) => [main, n]));
    if (!to.size) return [saved, nicks];
    const names = { ...nicks };
    saved.forEach((p) => { const main = to.get(p[0]); if (main) names[main] = [...(names[main] || []), p[1], ...(p[4] ? p[4].split(' | ') : []), ...(nicks[p[0]] || [])]; });
    return [saved.filter((p) => !to.has(p[0])).map((p) => (clans.has(p[0]) ? Object.assign([...p], { 3: clans.get(p[0]) }) : p)), names];
  };

  // A search for old players. `pick` draws what comes after choosing one: (box, id, player, nick, back, button);
  // `status` can say why a player can't be chosen. With `everyone` also the players who are new here, and those
  // who are back by the nick they use now; `none` is what to say when nobody is found.
  function oldPicker(box, { placeholder, button, pick, status = () => '', everyone = false, none = 'No old player has this nickname. Try another one you used.' }) {
    box.innerHTML = `<div class="toolbar" style="margin:0 0 10px"><input class="input wide" type="search" placeholder="${placeholder}" aria-label="${placeholder}"></div><div class="hits"></div>`;
    const input = $('input', box), hits = $('.hits', box);
    let turn = 0;
    const draw = async () => {
      const q = input.value.trim().toLowerCase();
      const now = ++turn;
      if (q.length < 2) { hits.innerHTML = ''; return; }
      const today = everyone ? await api('nicks') : null;
      const [saved, nicks] = joinPages(...await Promise.all([archive('search-players.json'), archive('old-nicks.json', '/')]), today);
      const back = new Map(today?.nicks); // [id, nick, country, clans, other nicks]
      const all = !today ? saved : saved.map((p) => (back.has(p[0]) && back.get(p[0]) !== p[1] ? [p[0], back.get(p[0]), p[2], p[3], p[1]] : p)).concat(today.fresh);
      const other = (p) => (p[1].toLowerCase().includes(q) ? '' : [...(p[4] || '').split(' | '), ...(nicks[p[0]] || [])].find((n) => n.toLowerCase().includes(q)) || '');
      const found = all.filter((p) => p[1].toLowerCase().includes(q) || other(p));
      const rows = found.sort((a, b) => (b[1].toLowerCase() === q) - (a[1].toLowerCase() === q) || !other(b) - !other(a) || b[3] - a[3]).slice(0, 10);
      const players = await Promise.all(rows.map(async (p) => (p[0].startsWith('user:') ? { nick: p[1], country: p[2], clans: [] } : { ...await oldPlayer(p[0]), nick: p[1] })));
      if (now !== turn) return; // typed on
      hits.innerHTML = rows.length ? table([['Player'], ['Clans'], ['', 'num']], rows.map((p, i) => [`${oldA(p[0], players[i])}${other(p) && !(back.has(p[0]) && other(p) === p[4]) ? `<br><span class="dim">also ${esc(other(p))}</span>` : ''}`, players[i].clans.length ? clansOf(players[i]) : '<span class="dim">New here</span>',
        status(p[0]) || `<button class="${button === 'This is me' ? 'btn' : 'btn-ghost'} btn-xs pick" data-i="${i}">${button}</button>`]), 'roomy') + (found.length > rows.length ? note(`${found.length - rows.length} more. Type more of the nickname.`) : '')
        : note(none);
      $$('.pick', hits).forEach((b) => b.addEventListener('click', () => { const p = rows[b.dataset.i]; pick(hits, p[0], players[b.dataset.i], other(p) || p[1], draw, b); }));
    };
    let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(draw, 200); });
  }

  // For players: ask the admin for the account
  const askForOld = (box, done) => oldPicker(box, { placeholder: 'Your old nickname…', button: 'This is me', pick: (hits, id, p, nick, back) => askForm(hits, id, p, back, done) });
  function askForm(hits, id, p, back, done) {
    hits.innerHTML = `<form class="form"><h4>${flag(p.country)}${esc(p.nick)}</h4>${clansOf(p)}
      ${field('Note', '<textarea class="input" name="note" maxlength="300" placeholder="Anything that helps the admin recognise you"></textarea>', 'top')}
      <div class="acts"><button class="btn">Ask for this account</button><button type="button" class="btn-ghost back">Back</button></div></form>`;
    $('.back', hits).addEventListener('click', back);
    $('form', hits).addEventListener('submit', (e) => {
      e.preventDefault();
      run(e.target, async () => { await api('request', { player: id, note: e.target.note.value }); forget('claim'); await done(); });
    });
  }

  // For the admin, and for members of an old clan (`clan`): a personal link to an old account in one click, copied right away. `show` puts it on the page.
  const createInvite = (button, player, nick, show, clan) => run(button, async () => {
    const path = clan ? `clans/${clan}/old-invite` : 'admin/invite';
    let got = await api(path, { player, nick: nick.slice(0, 32) });
    if (got.open) {
      if (!confirm(`${got.open} already has a link that hasn’t been used yet. Make a new one? The old one stops working.`)) return;
      got = await api(path, { player, nick: nick.slice(0, 32), replace: true });
    }
    const copied = await navigator.clipboard.writeText(got.link).then(() => true, () => false);
    const box = show(`<p>${copied ? '<span class="now">Copied.</span> ' : ''}Send it only to <b style="color:#fff">${esc(got.nick)}</b>: whoever opens it and logs in gets this account. It works once, for 30 days, and is only shown now.</p>${linkRow(got.link)}`);
    $$('.copy', box).forEach((b) => b.addEventListener('click', () => run(b, async () => { await navigator.clipboard.writeText(got.link); b.textContent = 'Copied'; })));
  });
  window.cbInvite = createInvite; // for the old player pages, archive.js
  const icon = (path) => `<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="${path}"/></svg>`;
  const CROSS = 'M3.6 2.2L8 6.6l4.4-4.4 1.4 1.4L9.4 8l4.4 4.4-1.4 1.4L8 9.4l-4.4 4.4-1.4-1.4L6.6 8 2.2 3.6z';
  const pen = window.cbPen = (who, nick, kind = 'nick', title = 'Rename') => `<button class="pen ${kind}" ${who} data-nick="${esc(nick)}" title="${title}" aria-label="${title}${kind === 'nick' ? ` ${esc(nick)}` : ''}">${icon(kind === 'fact-off' ? CROSS : 'M11.3 1.3a1 1 0 0 1 1.4 0l2 2a1 1 0 0 1 0 1.4L5.6 13.8 1.5 14.5l.7-4.1z')}</button>`;
  window.cbSend = { api, run, loginUrl, header }; // for the forums, archive.js
  window.cbRename = (button, user) => run(button, async () => {
    const nick = prompt('New nick', user.nick);
    if (nick == null || nick.trim() === user.nick) return;
    await api('me', { nick, country: user.country || '' });
    location.reload();
  });
  window.cbRenamePlayer = (button, player, nick, old) => run(button, async () => { // the admin, any player's page
    const name = prompt(old ? 'New nick for this page. Leave it empty for the original one.' : 'New nick', nick);
    if (name == null || name.trim() === nick || (!old && !name.trim())) return;
    await api('admin/rename', { player, nick: name });
    location.reload();
  });
  // A flag to press, which becomes the list of countries: of a player, for the admin (who: an old page, or user:<id>), or of a clan
  window.cbLand = (who, country) => `<button class="land" data-land="${esc(who)}" data-now="${esc(country || '')}" title="Change country" aria-label="Change country">${flag(country) || icon('M3 1h1.4v14H3zM5.4 2H14l-2.4 3.2L14 8.4H5.4z')}</button>`;
  window.cbWireLand = (root, done, save = (player, country) => api('admin/country', { player, country })) => $$('.land', root).forEach((b) => b.addEventListener('click', () => {
    b.insertAdjacentHTML('afterend', countrySelect(b.dataset.now));
    const pick = b.nextElementSibling;
    b.hidden = true;
    pick.focus();
    pick.addEventListener('blur', () => { if (pick.value === b.dataset.now) { pick.remove(); b.hidden = false; } });
    pick.addEventListener('change', () => run(pick, async () => { await save(b.dataset.land, pick.value); await done(b.dataset.land, pick.value); }));
  }));
  const inviteForOld = (box, taken) => oldPicker(box, { placeholder: 'Find an old player…', button: 'Invite', status: (id) => (taken.has(id) ? '<span class="dim">Given back</span>' : ''), pick(hits, id, p, nick, back, button) {
    createInvite(button, id, nick, (html) => {
      hits.innerHTML = `<div class="form" style="max-width:none">${html}</div>`;
      return hits;
    });
  } });

  // ---------- my account
  // A clan's join link and the admin's personal links carry their token after the #, and "This is me" on
  // an old player's page the player; it is kept in this browser while you log in.
  const saved = (kind) => localStorage.getItem(`cb-${kind}`);
  const forget = (kind) => localStorage.removeItem(`cb-${kind}`);
  // It stays in the address until you're logged in: chat apps open links in a browser of their own, and
  // "Open in browser" there only takes the address along.
  function readLink(me) {
    const m = location.hash.match(/^#(join|invite)=([\w-]+)$/) || location.hash.match(/^#(claim)=((?:hid|pid):\d+)$/);
    if (!m) return;
    localStorage.setItem(`cb-${m[1]}`, m[2]);
    if (me.user) history.replaceState(null, '', location.pathname + location.search);
  }

  // An old clan nobody runs: whoever was in it can change it as a member, without becoming its leader
  // Killed by its leader a clan is no longer active; by the admin it is off the site (backend/clans.js)
  const kill = async (id, name, { admin, old }) => {
    if (!confirm(admin ? `Kill ${name}?\n\nThe clan is taken off the site: its page, the rankings, the search and its players’ pages. Everyone is out and its planned wars are called off.\n\nYou can open it again on the admin page, but without the members and changes it has here now.`
      : `Kill ${name}? Everyone is out, it leaves its ladders and its planned wars are called off.${old ? ' An old member can bring it back later.' : ' You can’t undo this.'}`)) return;
    await api(`clans/${id}/kill`, {});
    location.href = admin ? '/admin' : '/account';
  };
  const editOld = async (id) => { await api('clans/edit', { id }); location.href = `${cbUrl.clan(id)}?edit=1`; };

  async function accountPage(me) {
    readLink(me);
    const token = saved('join'), personal = saved('invite');
    if (me.players?.includes(saved('claim')) || me.requests?.some((q) => q.player_id === saved('claim'))) forget('claim'); // theirs, or asked for already
    const claimed = saved('claim') && await oldPlayer(saved('claim'));
    if (claimed?.nick === saved('claim')) forget('claim'); // no such player
    const claim = saved('claim');
    let gift = '';
    let offer = '', sorry = { failed: 'Logging in did not work. Try again.', banned: 'This account is blocked.', again: personal ? '' : 'Discord opened another browser. Press the button once more.' }[params.get('login')] || '';
    if (token) {
      try { offer = `You are invited to join <b>${esc((await api('clans/peek', { token })).name)}</b>.`; } catch (e) { forget('join'); sorry = e.message; }
    }
    if (personal) {
      try {
        gift = (await api('invite/peek', { token: personal })).nick;
        if (me.user && !me.user.ready) { // nothing to choose: it's theirs
          await api('invite', { token: personal });
          forget('invite');
          const m = await api('me');
          header(m);
          await accountPage(m);
          return;
        }
      } catch (e) { forget('invite'); gift = ''; sorry = e.message; }
    }
    const oops = sorry ? `<p class="msg" role="alert">${esc(sorry)}</p>` : '';
    const redraw = async () => { const m = await api('me'); header(m); await accountPage(m); };
    const logout = () => click('#logout', async () => { await api('logout', {}); location.href = '/'; });
    const askClaimed = (box) => { // came from an old player's page: that one is picked already
      if (claim) askForm($('.hits', box), claim, claimed, () => { forget('claim'); $('.hits', box).innerHTML = ''; }, redraw);
    };
    const withdraw = () => click('.withdraw', async (b) => { await api('request/withdraw', { player: b.dataset.id }); await redraw(); });

    // Sent along with the log in, which may end in another browser (backend/account.js)
    const kind = !me.user && ['invite', 'join', 'claim'].find(saved), link = kind ? `${kind}=${saved(kind)}` : '';
    document.cookie = `cb-link=${encodeURIComponent(link)}; path=/api; max-age=${link ? 3600 : 0}; secure; samesite=lax`;

    if (!me.user) {
      app.innerHTML = `${title('Log in', gift ? `Welcome back, ${esc(gift)}` : claim ? `${flag(claimed.country)}Are you ${esc(claimed.nick)}?` : 'Log in')}${claim && !gift ? note(`Log in with Discord to ask for this old account. ${clansOf(claimed)}`) : ''}${gift ? note(params.get('login') === 'again' ? 'Almost there: Discord opened another browser. Press the button once more and your old account is yours.' : 'This link gives you your old ClanBase account. Log in with Discord and it’s yours.') : ''}${offer ? note(offer) : ''}${oops}
        <div class="acts" style="margin-top:14px">${loginButton()}</div>
        ${note('We keep your Discord id and username, and never see your e-mail address or password.')}`;
      return;
    }

    const asked = await Promise.all(me.requests.map(async (q) => ({ id: q.player_id, refused: q.refused, ...(await oldPlayer(q.player_id)) })));
    const waiting = asked.filter((q) => !q.refused);
    const waitRow = (q) => [oldA(q.id, q), clansOf(q), `<span class="acts" style="justify-content:flex-end"><span class="now">Waiting for the admin</span><button class="btn-ghost btn-xs withdraw" data-id="${q.id}">Withdraw</button></span>`];

    // Logged in, but not anyone yet: an old player or a new one
    if (!me.user.ready) {
      app.innerHTML = `${title('Who were you?', waiting.length ? 'Almost there' : 'Which player were you?', [`Discord: ${esc(me.user.discord)}`], '<button class="btn-ghost" id="logout">Log out</button>')}
        ${oops}${offer ? note(`${offer} First choose who you are, then open the link again.`) : ''}
        ${asked.filter((q) => q.refused).map((q) => note(`The admin did not approve <b>${esc(q.nick)}</b> for you.`)).join('')}
        ${waiting.length ? `${h3('Your old account')}${table([['Player'], ['Clans'], ['', 'num']], waiting.map(waitRow), 'roomy')}${note('That’s all for now. The admin approves every old account by hand. Come back later: then it’s yours, and you can take over the clans you were in.')}${claim ? '<div id="old"></div>' : ''}` : `
        <p class="lead">One step left. Type the nickname you played with on ClanBase and press <b>This is me</b>: that gives you your old account back, and the clans you were in.</p>
        <div id="old"></div>
        ${note('Can’t find it? <a href="/search">Look up your old clan</a>, open your name in its member list and press “This is me” there.')}
        <div class="acts" style="margin-top:22px"><button class="btn-ghost" id="new-here">I never played on ClanBase</button></div>
        <form class="form" id="create" style="margin-top:10px" hidden>
          ${field('Nick', '<input class="input" name="nick" maxlength="32" required>')}
          ${field('Country', countrySelect())}
          <div class="acts"><button class="btn">Create account</button></div>
        </form>`}`;
      logout(); withdraw();
      if (waiting.length && !claim) return;
      askForOld($('#old'), redraw);
      askClaimed($('#old'));
      if (waiting.length) return;
      if (!claim) $('#old input').focus();
      click('#new-here', async (b) => { b.closest('.acts').hidden = true; $('#create').hidden = false; $('#create').nick.focus(); });
      submit('#create', async (v) => {
        const same = (await archive('search-players.json')).some((p) => p[1].toLowerCase() === v.nick.trim().toLowerCase());
        if (same && !confirm(`There is an old player called ${v.nick.trim()}. If that is you, press Cancel and choose it above. Create a new account anyway?`)) return;
        await api('account', v);
        await redraw();
      });
      return;
    }

    const old = await Promise.all(me.players.map(async (id) => ({ id, ...(await oldPlayer(id)) })));
    // The clans on their old pages without a row of theirs yet, each once. They are in the ones nobody runs, and can take those over
    const names = new Map(old.flatMap((p) => p.clans.map((c) => [c.cid, c.clan])));
    const from = new Map(); // their country; and the whole name, which a player's page can cut off
    if (names.size) for (const c of await archive('search-clans.json')) if (names.has(c[0])) { names.set(c[0], c[1]); from.set(c[0], c[3]); }
    const az = (name) => String(name).replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase() || String(name);
    const cids = [...names.keys()].filter((id) => ![...me.clans, ...me.invitations].some((k) => k.id === id));
    const parts = await Promise.all(Array.from({ length: Math.ceil(cids.length / 50) }, (_, i) => api(`clans?ids=${cids.slice(i * 50, i * 50 + 50)}`)));
    const back = new Map(parts.flatMap((r) => r.clans).map((k) => [k.id, k]));
    back.forEach((k, id) => names.set(id, k.name)); // the name it has now
    // All their clans in one list, those they lead first; not the ones they left. A clan's own page has the buttons to edit it,
    // take it over or leave it
    const theirs = [...me.clans, ...cids.filter((id) => !back.get(id)?.removed && !back.get(id)?.gone).map((id) => ({ id, name: names.get(id), country: from.get(id) }))]
      .sort((a, b) => (b.leader || 0) - (a.leader || 0) || az(a.name).localeCompare(az(b.name), 'en', { numeric: true }))
      .map((k) => `<li><span class="r-name">${flag(k.country)}<span class="nm">${clanA(k.id, k.name)}</span></span><span class="acts"><span class="dim">${k.leader ? 'Leader' : 'Member'}</span></span></li>`);
    const half = theirs.length > 10 ? Math.ceil(theirs.length / 2) : theirs.length;
    const lead = me.clans.filter((k) => k.leader).map((k) => k.id);

    app.innerHTML = `${title('My account', `${flag(me.user.country)}${esc(me.user.nick)}`, [`Discord: ${esc(me.user.discord)}`, old.length && `Old account${old.length > 1 ? 's' : ''}: ${old.map((p) => `<a href="${cbUrl.player(p.id)}">${esc(p.nick)}</a>`).join(', ')}`], '<button class="btn-ghost" id="rename">Change nick</button><button class="btn-ghost" id="logout">Log out</button>')}
      <form class="form" id="me-form" style="margin-top:14px" hidden>
        ${field('Nick', `<input class="input" name="nick" maxlength="32" required value="${esc(me.user.nick)}">`)}
        ${field('Country', countrySelect(me.user.country))}
        <div class="acts"><button class="btn">Save</button></div>
      </form>
      ${oops}
      ${gift ? `<div class="form" style="margin-top:14px"><p style="color:var(--text)">This link gives <b>${esc(gift)}</b>’s old account to whoever uses it. Add it to yours?</p><div class="acts"><button class="btn" id="use-gift">Add it to ${esc(me.user.nick)}</button><button class="btn-ghost" id="no-gift">No thanks</button></div></div>` : ''}
      ${offer ? `<div class="form" style="margin-top:14px"><p style="color:var(--text)">${offer}</p><div class="acts"><button class="btn" id="accept">Join</button><button class="btn-ghost" id="ignore">No thanks</button></div></div>` : ''}
      ${me.invitations.length ? h3('Invitations') + table([['Clan'], ['', 'num']], me.invitations.map((i) => [`<span class="clan-cell">${flag(i.country)}${clanA(i.id, i.name)}</span>`,
        `<span class="acts" style="justify-content:flex-end">${i.asked ? `<span class="dim">You asked to join</span><button class="btn-ghost btn-xs answer-clan" data-id="${i.id}" data-do="unask">Withdraw</button>`
          : `<button class="btn btn-xs answer-clan" data-id="${i.id}" data-do="ask">Join</button><button class="btn-ghost btn-xs answer-clan" data-id="${i.id}" data-do="unask">No thanks</button>`}</span>`]), 'roomy') : ''}
      ${me.wars.length ? h3('Wars') + warList(me.wars, me.ladders, lead, me.clans.length === 1 ? me.clans[0].id : 0) : ''}
      ${h3(`Clans${theirs.length ? ` <small>${theirs.length}</small>` : ''}`)}
      ${theirs.length ? `<div class="roster${half < theirs.length ? '' : ' one'}"><ul class="people">${theirs.slice(0, half).join('')}</ul>${half < theirs.length ? `<ul class="people">${theirs.slice(half).join('')}</ul>` : ''}</div>` : note('You are not in a clan yet. Create one, or open a clan’s page and ask to join.')}
      <div class="acts" style="margin-top:14px"><button class="btn-ghost" id="new">Create a clan</button><button class="btn-ghost" id="more">Claim an old account</button></div>
      <form class="form" id="new-form" style="margin-top:10px" hidden>
        ${field('Name', '<input class="input" name="name" maxlength="40" required>')}
        ${field('Tag', '<input class="input" name="tag" maxlength="12">')}
        ${field('Country', countrySelect(me.user.country))}
        <div class="acts"><button class="btn">Create the clan</button></div>
      </form>
      ${waiting.length ? h3('Old accounts you asked for') + table([['Player'], ['Clans'], ['', 'num']], waiting.map(waitRow), 'roomy') : ''}
      <div id="old" style="margin-top:10px" hidden></div>
      <div class="acts" style="margin-top:30px"><button class="btn-ghost danger" id="delete">Delete my account</button></div>`;

    logout(); withdraw();
    click('.answer-clan', async (b) => { await api(`clans/${b.dataset.id}/${b.dataset.do}`, {}); await redraw(); });
    click('#use-gift', async () => { await api('invite', { token: personal }); forget('invite'); await redraw(); });
    click('#no-gift', async () => { forget('invite'); await redraw(); });
    click('#ignore', async () => { forget('join'); await redraw(); });
    click('#accept', async () => { const k = await api('clans/join', { token }); forget('join'); location.href = cbUrl.clan(k.id); });
    click('#new', async () => { const f = $('#new-form'); f.hidden = !f.hidden; if (!f.hidden) f.name.focus(); });
    submit('#new-form', async (v) => { location.href = `${cbUrl.clan((await api('clans', v)).id)}?edit=1`; });
    click('#more', async () => { const box = $('#old'); box.hidden = !box.hidden; if (!box.hidden) { askForOld(box, redraw); $('input', box).focus(); } });
    if (claim) { const box = $('#old'); box.hidden = false; askForOld(box, redraw); askClaimed(box); box.scrollIntoView({ block: 'center' }); }
    click('#rename', async () => { const f = $('#me-form'); f.hidden = !f.hidden; if (!f.hidden) f.nick.select(); });
    submit('#me-form', async (v) => { await api('me', v); await redraw(); });
    click('#delete', async () => {
      if (!confirm('Delete your account? Your log in, old accounts, clan memberships, messages and forum posts are removed for good.')) return;
      await api('me/delete', {});
      location.href = '/';
    });
  }

  // Moves a row of a member list to another section: drag it (by its dots on a phone, where the rest scrolls), or press the dots
  // and pick one. to(row, section) does it. `canFormer(li)` tells whether a row can be dropped onto Former members.
  function moving(to, canFormer = (li) => !li.dataset.key.startsWith('user:')) {
    const sectOf = (el) => el?.closest('.sect');
    const fits = (li, section) => section !== FORMER || canFormer(li);
    const go = (li, section) => run($('.grip', li), () => to(li, section));
    $$('.sect li[data-key]').forEach((li) => {
      li.addEventListener('dragstart', (e) => e.preventDefault()); // the browser's own dragging of links
      $('.grip', li).addEventListener('click', () => {
        if ($('select', li)) return void $('select', li).remove();
        const here = sectOf(li).dataset.section;
        $('.r-name', li).insertAdjacentHTML('afterend', `<select class="input pick" aria-label="Section">${$$('.sect').filter(({ dataset: d }) => fits(li, d.section)).map(({ dataset: d }) => `<option value="${esc(d.section)}"${d.section === here ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select>`);
        $('select', li).focus();
        $('select', li).addEventListener('change', (e) => go(li, e.target.value));
      });
      li.addEventListener('pointerdown', (e) => {
        const grip = e.target.closest('.grip');
        if (e.button || !(grip || (e.pointerType !== 'touch' && !e.target.closest('button:not(.land), select')))) return;
        if (grip) { try { grip.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
        let [x, y, ghost, over, frame] = [e.clientX, e.clientY];
        const from = [x, y], stop = new AbortController();
        const aim = () => {
          const at = sectOf(document.elementFromPoint(x, y)), now = at && fits(li, at.dataset.section) ? at : null;
          if (now === over) return;
          over?.classList.remove('over');
          (over = now)?.classList.add('over');
        };
        let last = 0;
        const scroll = (t = 0) => { // near the top or bottom of the window the page moves along
          const by = y < 120 ? y - 120 : Math.max(0, y - window.innerHeight + 120);
          if (by && last) { window.scrollBy({ top: by * Math.min(t - last, 100) / 60, behavior: 'instant' }); aim(); }
          last = t;
          frame = requestAnimationFrame(scroll);
        };
        const end = (drop) => {
          stop.abort();
          if (!ghost) return;
          cancelAnimationFrame(frame);
          ghost.remove();
          li.classList.remove('dragged');
          over?.classList.remove('over');
          document.body.classList.remove('dragging');
          const quiet = (c) => { c.preventDefault(); c.stopPropagation(); }; // letting go is no click
          window.addEventListener('click', quiet, true);
          setTimeout(() => window.removeEventListener('click', quiet, true));
          if (drop && over && over !== sectOf(li)) go(li, over.dataset.section);
        };
        const on = (type, f) => window.addEventListener(type, f, { signal: stop.signal });
        on('pointermove', (m) => {
          [x, y] = [m.clientX, m.clientY];
          if (!ghost) {
            if (Math.hypot(x - from[0], y - from[1]) < 6) return;
            ghost = document.createElement('div');
            ghost.className = 'ghost';
            ghost.innerHTML = $('.r-name', li).innerHTML;
            document.body.append(ghost);
            document.body.classList.add('dragging');
            li.classList.add('dragged');
            scroll();
          }
          ghost.style.transform = `translate(${x + 12}px, ${y + 8}px)`;
          aim();
        });
        on('pointerup', () => end(true));
        on('pointercancel', () => end(false));
        on('keydown', (k) => { if (k.key === 'Escape') end(false); });
      });
    });
  }

  // ---------- a clan
  // Home of a clan that is back or new here. archive.js draws the rest of the page: `head` makes its top, with
  // the buttons it's given, `overview` what ClanBase saved about it, with these ladders and its awards next to it. C: the clan in the archive, if it's in it.
  // Everyone sees the same page. Edit clan adds the controls: a member gets those for the member list, a leader and the admin all of them.
  async function clanHome(me, page) {
    const { T, C, head, overview, drawn, sectionsOf } = page;
    const id = T.clan.id;
    const k = T.clan, lead = T.role === 'leader', admin = !!me.user?.owner;
    const editing = (admin || !!T.role) && (page.editing ?? params.get('edit') === '1'), full = editing && (lead || admin);
    const redraw = async () => { const [m, now] = await Promise.all([api('me'), api(`clans/${id}`)]); header(m); await clanHome(m, { ...page, T: now, editing, back: null }); };
    const standing = new Map(T.ladders.map((s) => [s.lid, s]));
    const lids = Object.keys(T.open).map(Number).sort((a, b) => T.open[a].name.localeCompare(T.open[b].name));
    const playing = lids.filter((l) => standing.get(l)?.active);
    const shown = lids.filter((l) => full || standing.get(l)?.active);
    const many = T.members.length > 1;
    const leaders = T.members.filter((m) => m.leader).length;
    const alive = T.members.length > 0;

    // Someone else's clan: challenge it with a clan you lead on the same ladder, or ask to join
    const rivals = me.user?.ready && !T.role ? (me.clans || []).filter((c) => c.leader && c.lids.some((l) => playing.includes(l))) : [];
    const dareUrl = (c) => `/challenge?clan=${c.id}&opponent=${id}&ladder=${playing.find((l) => c.lids.includes(l))}`;
    // An old member: listed by the clan, or on their own page (a few old memberships are only in one of the two)
    const mine = k.old && !T.role ? (me.players || []).filter((x) => !T.former.includes(x)) : [];
    const wasHere = mine.length > 0 && ((C?.roster || []).some((p) => mine.includes(p[0])) || (await Promise.all(mine.map(oldPlayer))).some((p) => p.clans.some((c) => c.cid === id)));
    const joining = !me.user && leaders ? `<a class="btn-ghost" href="${esc(loginUrl())}">Log in to join</a>` : !me.user?.ready || T.role || !(leaders || T.mine === 'invited') ? '' : T.mine === 'invited' ? '<button class="btn" id="ask">Join this clan</button><button class="btn-ghost" id="unask">No thanks</button>'
      : T.mine === 'asked' ? '<button class="btn-ghost" id="unask">Withdraw your request to join</button>' : `<button class="btn-ghost" id="ask">${wasHere ? 'Join this clan' : 'Ask to join'}</button>${wasHere ? '<button class="btn-ghost danger" id="leave">Leave</button>' : ''}`;
    const actions = [
      lead && playing.length && !editing ? `<a class="btn" href="/challenge?clan=${id}">Challenge a clan</a>` : '',
      T.role || admin ? `<button class="${editing ? 'btn' : 'btn-ghost'}" id="edit">${editing ? 'Done' : 'Edit clan'}</button>` : '',
      T.role && !editing ? '<button class="btn-ghost danger" id="leave">Leave</button>' : '', // (while editing it's at the end of the page)
      admin && k.killed ? '<button class="btn-ghost danger" id="kill">Kill clan</button>' : '', // (else at the end of the page, while editing)
      // One button even for a leader of several clans: the form it opens has a "Your clan" choice
      rivals.length ? `<a class="btn" href="${dareUrl(rivals[0])}">Challenge</a>` : '', joining].join('');

    const land = (who, country) => (editing && admin && who ? window.cbLand(who, country) : flag(country));
    const player = (m) => { const nick = `<a href="${cbUrl.player(m.players?.[0] || `user:${m.id}`)}">${esc(m.nick)}</a>`; return `${land(`user:${m.id}`, m.country)}${m.leader ? `<b title="Leader">${nick}</b>` : nick}`; };
    // Whoever changes the member list can move everyone to another section: by dragging, or with the button in front
    const S = sectionsOf(C, T);
    const row = (who, buttons, id) => `<li${move && id ? ` data-key="${esc(id)}"` : ''}>${move && id ? '<button class="pen grip" title="Drag to another section, or press to pick one" aria-label="Move to another section"><svg viewBox="0 0 10 16" width="9" height="14" fill="currentColor" aria-hidden="true"><circle cx="2.5" cy="3" r="1.4"/><circle cx="7.5" cy="3" r="1.4"/><circle cx="2.5" cy="8" r="1.4"/><circle cx="7.5" cy="8" r="1.4"/><circle cx="2.5" cy="13" r="1.4"/><circle cx="7.5" cy="13" r="1.4"/></svg></button>' : ''}<span class="r-name">${who}</span>${buttons ? `<span class="acts">${buttons}</span>` : ''}</li>`;
    const more = (nick, first, ...rest) => { // the buttons of a row: the first in view, two or more others behind the dots
      const others = rest.filter(Boolean);
      return first + (others.length < 2 ? others.join('') : `<button class="btn-ghost btn-xs more" aria-expanded="false" title="More" aria-label="More for ${esc(nick)}">⋯</button><span class="rest" hidden>${others.join('')}</span>`);
    };
    const kick = (m) => (m.id === T.me ? '' : `<button class="btn-ghost btn-xs danger member" data-user="${m.id}" data-do="remove" data-nick="${esc(m.nick)}">Kick</button>`);
    // Everyone can go by another nick in this clan only, and the admin can give them one; otherwise the nick they had in this clan on ClanBase, or their account's
    const was = new Map((C?.roster || []).filter((p) => p[0] && p[1]).map((p) => [p[0], p[1]]));
    const nickOf = (m) => T.names[`user:${m.id}`] || m.players.map((x) => T.names[x]).find(Boolean) || m.players.map((x) => was.get(x)).find(Boolean) || m.nick;
    const memberRow = (m) => row(`${player({ ...m, nick: nickOf(m) })}${!editing ? '' : m.id === T.me ? pen('data-me="1"', nickOf(m)) : full && admin ? pen(`data-user="${m.id}"`, nickOf(m)) : ''}`, !editing || (!many && !admin) ? '' : !full ? (m.leader ? '' : kick(m))
      : more(nickOf(m), '', m.leader && leaders < 2 ? '' : `<button class="btn-ghost btn-xs member" data-user="${m.id}" data-do="${m.leader ? 'member' : 'leader'}">${m.leader ? 'Demote' : 'Make leader'}</button>`, kick(m)), `user:${m.id}`);
    const openRow = (m) => row(`${player(m)} <span class="${m.asked ? 'now' : 'dim'}">${m.asked ? 'wants to join' : 'invited'}</span>`, m.asked
      ? `<button class="btn btn-xs add" data-player="user:${m.id}">Accept</button><button class="btn-ghost btn-xs danger uninvite" data-user="${m.id}">Refuse</button>`
      : `<button class="btn btn-xs add" data-player="user:${m.id}">Add</button><button class="btn-ghost btn-xs uninvite" data-user="${m.id}">Withdraw</button>`);
    const invitations = full ? T.invitations : lead ? T.invitations.filter((m) => m.asked) : []; // who wants to join waits for a leader, editing or not

    // An old clan's members as ClanBase last listed them are its members too, back on the site or not, and so are
    // the old players without an account its leaders put in
    const key = (p) => p[0] || `nick:${p[1]}`; // [player id, nick, country, ...]
    const gone = new Set([...T.former, ...T.members.flatMap((m) => m.players)]);
    const listed = (C?.roster || []).filter((p) => !gone.has(key(p))), own = new Set(listed.map(key));
    const old = listed.concat(T.added.filter((p) => !own.has(p.player)).map((p) => [p.player, p.nick, p.country])).map((p) => (T.names[p[0]] ? Object.assign([...p], { 1: T.names[p[0]] }) : p));
    const back = page.back || await whoIsBack(); // which of them have an account
    const chief = (p) => T.heirs.includes(p[0]) || (!leaders && !!p[4]); // made leader here, back or not; or nobody runs it, and the leader is still ClanBase's
    const oldRow = (p) => {
      const now = back.get(p[0]), heir = T.heirs.includes(p[0]);
      const nick = p[0] ? `<a href="${cbUrl.player(p[0])}">${esc(p[1])}</a>` : esc(p[1]);
      const name = `${land(p[0], p[2])}${chief(p) ? `<b title="Leader">${nick}</b>` : nick}${!editing || !p[0] ? '' : !now ? pen(`data-player="${esc(p[0])}"`, p[1]) : admin || now.id === me.user?.id ? pen(`data-user="${now.id}"`, p[1]) : ''}`;
      return row(name, !editing ? '' : more(p[1], // with an account or without, they are in the clan
        // A personal link gives the old account away without the admin, so members only make one for their clan's own old members
        !now && p[0] && ((T.role && own.has(p[0])) || me.user?.owner) ? `<button class="btn-ghost btn-xs old-link" data-id="${p[0]}" data-nick="${esc(p[1])}">Invite</button>` : '',
        full && p[0] ? `<button class="btn-ghost btn-xs old-lead" data-player="${esc(p[0])}" data-nick="${esc(p[1])}" data-do="${heir ? 'member' : 'leader'}"${now ? ' data-back="1"' : ''}>${heir ? 'Demote' : 'Make leader'}</button>` : '',
        !me.players?.includes(p[0]) && (full || (editing && !chief(p))) ? `<button class="btn-ghost btn-xs danger old-kick" data-player="${esc(key(p))}" data-nick="${esc(p[1])}">Kick</button>` : ''), key(p));
    };
    // Leaders first, then everyone A to Z; signs before a nick don't count
    // Former members are in a list of their own, folded until someone opens it; whoever changes the list can drag them up from there, and
    // others to it, also when there are none yet
    const isFormer = formerIn(C?.roster, T), were = [], stay = [];
    (await window.cbToday(old, T.names, editing)).forEach((p) => (isFormer(p.ids || [key(p)]) ? were : stay).push(p));
    const move = editing && (S.list.length > 0 || were.length > 0 || stay.length > 0), unfolded = !!$('.were')?.open;
    const az = (nick) => String(nick || '').replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase() || String(nick || '');
    const everyone = [...T.members.map((m) => [m.leader ? 0 : 1, nickOf(m), memberRow(m), S.of([`user:${m.id}`, ...m.players])]), ...stay.map((p) => [chief(p) ? 0 : 1, p[1], oldRow(p), S.of(p.ids || [key(p)])])]
      .sort((a, b) => a[0] - b[0] || az(a[1]).localeCompare(az(b[1]), 'en', { numeric: true }));
    were.sort((a, b) => az(a[1]).localeCompare(az(b[1]), 'en', { numeric: true }));
    const [asking, invited] = [invitations.filter((m) => m.asked).map(openRow), invitations.filter((m) => !m.asked).map(openRow)]; // who wants to join comes first
    const rowsIn = (section) => everyone.filter((x) => x[3] === section).map((x) => x[2]);
    // More than ten in two columns, down the left one first, as on every clan's page; with buttons where there is room for them (league.css)
    const count = everyone.length + asking.length + invited.length;
    const box = (rows, all = count) => {
      const half = all > 10 ? Math.ceil(rows.length / 2) : rows.length;
      const wide = half === rows.length ? ' one' : full ? ' wider' : rows.some((x) => x.includes('class="acts"')) ? ' wide' : '';
      const col = (part) => (part.length ? `<ul class="people">${part.join('')}</ul>` : '');
      return rows.length ? `<div class="roster${wide}">${col(rows.slice(0, half))}${col(rows.slice(half))}</div>` : '<div class="roster one"><p class="none">Nobody yet. Drag a member here.</p></div>';
    };
    const tool = (what, title, path) => `<button class="pen sec" data-do="${what}" title="${title}" aria-label="${title}">${icon(path)}</button>`;
    // The clan's sections (sectionsOf in archive.js); an empty one is only there for who can fill it
    const oneList = () => { const list = box([...asking, ...everyone.map((x) => x[2]), ...invited]); return move ? `<section class="sect" data-section="" data-name="Members">${list}</section>` : list; };
    const members = !S.list.length ? (count || move ? oneList() : '') : (asking.length ? box(asking) : '')
      + [...S.list, { key: '', name: 'Members' }].map((x, i) => {
        const rows = [...rowsIn(x.key), ...(x.key ? [] : invited)];
        return !rows.length && (!editing || (!x.key && S.home)) ? '' : `<section class="sect" data-section="${esc(x.key)}" data-name="${esc(x.name)}"><h4 class="squad-h">${esc(x.name)}${editing && x.key ? tool('rename', 'Rename this section', 'M11.3 1.3a1 1 0 0 1 1.4 0l2 2a1 1 0 0 1 0 1.4L5.6 13.8 1.5 14.5l.7-4.1z')
          + (i ? tool('up', 'Move this section up', 'M8 2.5l5.2 5.6-1.5 1.4L9 6.6v7H7v-7L4.3 9.5 2.8 8.1z') : '')
          + tool('remove', 'Remove this section', 'M3.6 2.2L8 6.6l4.4-4.4 1.4 1.4L9.4 8l4.4 4.4-1.4 1.4L8 9.4l-4.4 4.4-1.4-1.4L6.6 8 2.2 3.6z') : ''}</h4>${box(rows)}</section>`;
      }).join('');
    const former = !were.length && !(move && stay.length) ? '' : `<details class="were${move ? ' sect' : ''}" data-section="${FORMER}" data-name="Former members"${unfolded || !were.length ? ' open' : ''}><summary class="sec-h">Former members${were.length ? ` <small>${were.length}</small>` : ''}</summary>
      ${move && were.length ? '<p class="hint">Drag someone into the list above to make them a member again, or press the handle in front of their name.</p>' : ''}${box(were.map(oldRow), were.length)}</details>`;
    // What is still to be played or settled, and the last results; Matches has them all
    const soon = Date.now() / 1000 - 3 * 86400;
    const wars = [...T.wars.filter((w) => w.state !== 'final' && (!['declined', 'cancelled'].includes(w.state) || w.at > soon)), ...T.wars.filter((w) => w.state === 'final').slice(0, 5)];

    // The ladders it's on; while nobody runs it, those it was on when ClanBase was last saved (overview's own)
    const ladders = shown.length ? `${h3('Ladders')}<ul class="facts">${shown.map((l) => {
      const s = standing.get(l);
      return `<li${s ? ` title="${s.w}–${s.l}–${s.d}"` : ''}><span><a href="${cbUrl.ladder(l)}">${esc(T.open[l].name)}</a></span>${s ? `<b class="rating">${rating(s.rating)}</b>` : ''}${full ? `<button class="btn-ghost btn-xs ladder" data-lid="${l}" data-on="${s?.active ? '' : 1}">${s?.active ? 'Leave' : 'Join'}</button>` : ''}</li>`;
    }).join('')}</ul>` : lead ? `${h3('Ladders')}${note('Not on any ladder. Press Edit clan to join one.')}` : leaders || k.killed ? '' : undefined;

    app.innerHTML = `${head(T, actions)}
      ${overview(ladders, full)}
      ${wars.length ? h3('Wars') + warList(wars, T.open, lead ? [id] : [], id) : ''}
      ${k.killed ? '' : `<div id="members">${h3(`Members${everyone.length ? ` <small>${everyone.length}</small>` : ''}`)}</div>`}
      ${members}
      ${editing ? '<div id="add" style="margin-top:12px"></div><div class="acts" style="margin-top:10px"><button class="btn-ghost" id="new-section">Add a section</button></div>' : ''}
      ${former}
      ${full ? `${note('New to ClanBase? Send them this link:')}${linkRow(`${location.origin}/account#join=${k.join}`, '<button class="btn-ghost" id="renew">New link</button>')}` : ''}
      ${editing ? `<div class="acts" style="margin-top:24px"><button class="btn" id="done">Done</button>${T.role ? '<button class="btn-ghost danger" id="leave">Leave the clan</button>' : ''}${lead || admin ? '<button class="btn-ghost danger" id="kill">Kill the clan</button>' : ''}</div>` : ''}`;

    const go = async (path, body = {}) => { await api(`clans/${id}/${path}`, body); await redraw(); };
    copy('.copy');
    click('.more', async (b) => { const box = b.nextElementSibling; box.hidden = !box.hidden; b.setAttribute('aria-expanded', !box.hidden); });
    click('#edit, #done', async () => {
      if (!editing && !T.role && !leaders && wasHere) return void await editOld(id); // the admin, in an old clan of their own
      history.replaceState(null, '', location.pathname);
      await clanHome(me, { ...page, editing: !editing });
      if (editing) window.scrollTo({ top: 0 }); else $(lead ? '.pagetitle' : '#members').scrollIntoView({ block: 'start', behavior: 'smooth' });
      $('#edit')?.focus({ preventScroll: true });
    });
    click('#ask', () => go('ask'));
    click('#unask', () => go('unask'));
    click('.ladder', (b) => go('ladder', { lid: Number(b.dataset.lid), on: !!b.dataset.on }));
    click('.member', async (b) => {
      if (b.dataset.do === 'remove' && !confirm(`Kick ${b.dataset.nick} from the clan?`)) return;
      await go('member', { user: Number(b.dataset.user), do: b.dataset.do });
    });
    click('.add', (b) => go('add', { player: b.dataset.player }));
    click('.uninvite', (b) => go('uninvite', { user: Number(b.dataset.user) }));
    // The clan's own flag, in the title: to press for whoever runs it, also when there is none
    const name = $('.pagetitle h1');
    $$('.land, .flag, select', name).forEach((x) => x.remove());
    name.insertAdjacentHTML('afterbegin', full ? window.cbLand('clan', k.country) : flag(k.country));
    // Its name, tag, country and the rest: in the title and in General (archive.js), saved one by one
    const save = async (change) => { await api(`clans/${id}`, { name: k.name, tag: k.tag || '', country: k.country || '', ...change }); };
    const again = () => { location.href = `${cbUrl.clan(id)}?edit=1`; }; // (what is under its name is drawn by archive.js)
    click('.pen.fact', async (b) => {
      const what = b.dataset.fact, now = prompt({ name: 'Name of the clan', tag: 'Tag of the clan. Leave it empty for none.', discord: 'Discord invite link, like https://discord.gg/abc', youtube: 'YouTube channel: its link, or its @name', site: 'Website of the clan', irc: 'IRC channel' }[what], b.dataset.nick)?.trim();
      if (now == null || now === b.dataset.nick) return;
      await save(what === 'name' || what === 'tag' ? { [what]: now } : { facts: { [what]: now } });
      again();
    });
    click('.pen.fact-off', async (b) => { await save({ facts: { [b.dataset.fact]: '' } }); again(); });
    click('.fact-back', async (b) => { await save({ facts: { [b.dataset.fact]: null } }); again(); });
    window.cbWireLand(document, (who) => (who === 'clan' ? again() : redraw()), (who, country) => (who === 'clan' ? save({ country }) : api('admin/country', { player: who, country })));
    click('.old-kick', async (b) => { if (confirm(`Kick ${b.dataset.nick} from the clan?`)) await go('member', { player: b.dataset.player, do: 'remove' }); });
    click('.pen.nick', async (b) => {
      const own = !!b.dataset.me, user = own ? T.me : Number(b.dataset.user); // (the admin renames a whole account on the player's page)
      const nick = prompt(own ? 'Your nick in this clan only. Leave it empty for the original one.' : 'New nick in this clan only. Leave it empty for the original one.', b.dataset.nick);
      if (nick == null || nick.trim() === b.dataset.nick) return;
      if (user) return void await go('member', { user, do: 'rename', nick: nick.trim() });
      await go('member', { player: b.dataset.player, do: 'rename', nick });
    });
    // Sections: the answer has the new ones, so nothing else is asked again
    const arrange = async (body) => clanHome(me, { ...page, T: { ...T, ...await api(`clans/${id}/section`, body) }, editing, back });
    const ask = async (body, title, now = '') => { const name = prompt(title, now); if (name?.trim() && name.trim() !== now) await arrange({ ...body, name }); };
    click('#new-section', () => ask({ do: 'add' }, 'Name of the new section'));
    click('.pen.sec', async (b) => {
      const { section, name } = b.closest('.sect').dataset, body = { do: b.dataset.do, section };
      if (body.do === 'rename') return void await ask(body, 'New name of this section', name);
      if (body.do === 'remove' && $(`.sect[data-section="${CSS.escape(section)}"] li`) && !confirm(`Remove the section ${name}? Its members stay in the clan, under Members.`)) return;
      await arrange(body);
    });
    const memberByKey = new Map(T.members.map((m) => [`user:${m.id}`, m]));
    const canDropFormer = (li) => {
      const m = memberByKey.get(li.dataset.key);
      if (!m) return true; // archived/unclaimed player
      return full && m.id !== T.me && (!m.leader || leaders > 1);
    };
    if (move) moving(async (li, section) => { // seen at once, and put right if it could not be saved
      const { key: player } = li.dataset, find = () => $(`li[data-key="${CSS.escape(player)}"]`);
      const active = memberByKey.get(player);
      if (section === FORMER && active) {
        if (!confirm(`Move ${nickOf(active)} to Former members? They have an account, so this removes them from the clan.`)) return;
        await go('member', { user: active.id, do: 'remove' });
        return;
      }
      await clanHome(me, { ...page, T: { ...T, placed: { ...T.placed, [player]: section } }, editing, back });
      find()?.classList.add('moved');
      try { await api(`clans/${id}/section`, { do: 'place', player, section }); } catch (e) {
        await redraw();
        $('#members').insertAdjacentHTML('beforeend', `<p class="msg" role="alert">${esc(e.message)}</p>`);
      }
    }, canDropFormer);
    click('.old-lead', async (b) => {
      if (b.dataset.do === 'leader' && !b.dataset.back && !confirm(`Make ${b.dataset.nick} a leader? They have no account yet, so they can run the clan once they log in and get their old one back.`)) return;
      await go('member', { player: b.dataset.player, do: b.dataset.do });
    });
    $$('.old-link').forEach((b) => b.addEventListener('click', () => createInvite(b, b.dataset.id, b.dataset.nick, (html) => {
      const li = b.closest('li');
      b.remove();
      li.insertAdjacentHTML('afterend', `<li class="made">${html}</li>`);
      return li.nextElementSibling;
    }, me.user?.owner ? 0 : id)));
    if (editing) { // any player, old or new; they don't have to agree
      const here = new Set([...T.members.flatMap((m) => [...m.players, `user:${m.id}`]), ...stay.map(key)]); // (a former member can be added again)
      oldPicker($('#add'), { placeholder: 'Add a member: type a nickname…', button: 'Add', everyone: true, none: `Nobody has this nickname.${full ? ' New to ClanBase? Send them the link below.' : ''}`,
        status: (x) => (here.has(x) ? '<span class="dim">Member</span>' : ''),
        pick: (hits, x, p, nick, again, b) => run(b, async () => { await go('add', { player: x }); $('#add input')?.focus(); }) }); // ready for the next one
    }
    click('#renew', async () => { if (confirm('Make a new link? The old one stops working.')) await go('link'); });
    click('#leave', async () => { if (await leave({ id, name: k.name, old: k.old, leader: lead, members: T.role && T.members.length, leaders })) location.href = '/account'; });
    click('#kill', () => kill(id, k.name, { admin, old: k.old }));
    drawn(T);
  }

  window.cbClanHome = clanHome;
  // The buttons on the page of an old clan nobody runs, next to its name
  window.cbTakeOver = async (me, id, C, name, T) => {
    if (!me || (me.user && !me.user.ready)) return; // the league isn't running here, or they're still choosing who they are
    const drawn = $('.pagetitle');
    const show = (html) => {
      if ($('#take') || !drawn?.isConnected) return; // drawn again meanwhile
      if (!$('.pt-actions')) $('.pagetitle > div')?.insertAdjacentHTML('afterend', '<div class="pt-actions"></div>');
      $('.pt-actions')?.insertAdjacentHTML('beforeend', html);
    };
    if (!me.user) { show('<a class="btn-ghost" href="/account">This was my clan</a>'); return; }
    const killed = T?.clan.killed; // an old member can bring it back, but there is nothing to change or leave until then
    if (me.user.owner && !killed && !$('#edit') && !$('#edit-old')) { // the admin can change any clan
      show('<button class="btn-ghost" id="edit-old">Edit clan</button>');
      click('#edit-old', () => editOld(id));
    }
    if (me.user.owner && !$('#kill') && !$('#edit, #edit-old')) { // and take any off the site, also one its leader killed
      show('<button class="btn-ghost danger" id="kill">Kill clan</button>');
      click('#kill', () => kill(id, name, { admin: true }));
    }
    // A member here, listed by the clan, or on their own page: a few old memberships are only in one of the two
    const was = T?.role || (C.roster || []).some((p) => me.players.includes(p[0])) || (await Promise.all(me.players.map(oldPlayer))).some((p) => p.clans.some((c) => c.cid === id));
    if (!was || (await api(`clans?ids=${id}`)).clans.some((k) => k.removed === 1)) return; // closed by the admin
    if ($('#take')) return;
    const mayEdit = !killed && !$('#edit') && !$('#edit-old');
    show(`${!mayEdit ? '' : '<button class="btn-ghost" id="edit-old">Edit clan</button>'}<button class="btn" id="take">Take over</button>${killed || T?.role || me.players.some((x) => T?.former.includes(x)) ? '' : '<button class="btn-ghost danger" id="leave-old">Leave</button>'}`);
    if (mayEdit) click('#edit-old', () => editOld(id));
    click('#leave-old', async () => { if (await leave({ id, name })) location.reload(); });
    click('#take', async () => {
      if (!confirm(`Take over ${name}? You become its leader.`)) return;
      await api('clans/take', { id });
      location.href = `${cbUrl.clan(id)}?edit=1`;
    });
  };

  // Local date and time for <input type="datetime-local">, and back to unix seconds
  const localInput = (t) => { const d = new Date(t * 1000); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  const readInput = (v) => Math.floor(new Date(v).getTime() / 1000);
  const nextEvening = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(20, 0, 0, 0); return d / 1000; };
  const timeField = (t = nextEvening()) => field('Your time', `<input class="input" type="datetime-local" name="at" required value="${localInput(t)}">`);
  const mapField = (label, maps, not) => field(label, `<select class="input" name="map" required><option value="">Pick a map</option>${maps.filter((m) => m !== not).map((m) => `<option>${esc(m)}</option>`).join('')}</select>`);

  // ---------- challenging a clan: /challenge, with ?clan= (yours) &ladder= &opponent= when it's known already
  async function challengePage(me) {
    const top = title('Challenge', 'Challenge a clan');
    if (!me.user) { app.innerHTML = `${top}${note('Log in to challenge a clan.')}<div class="acts"><a class="btn" href="${esc(loginUrl())}">Log in</a></div>`; return; }
    const lead = me.clans.filter((k) => k.leader), mine = lead.filter((k) => k.lids.length);
    if (!mine.length) {
      app.innerHTML = `${top}${lead.length ? note(`${clanA(lead[0].id, lead[0].name)} isn’t on a ladder yet. Press Edit clan on its page to join one.`) : note('Only the leader of a clan can challenge others. <a href="/account">Take back your old clan, or start a new one</a>.')}`;
      return;
    }
    const L = me.ladders, asked = (k) => Number(params.get(k)) || 0, got = new Map(); // ladder -> its clans
    const on = async (lid) => { if (!got.has(lid)) got.set(lid, (await api(`ladders/${lid}`)).clans.filter((s) => s.active).sort((a, b) => b.rating - a.rating)); return got.get(lid); };
    // With several clans: the one asked for, else one that plays the ladder asked for
    let own = mine.find((k) => k.id === asked('clan')) || mine.find((k) => k.lids.includes(asked('ladder')) && k.id !== asked('opponent')) || mine[0];
    let lid = own.lids.includes(asked('ladder')) ? asked('ladder') : Object.keys(L).map(Number).find((l) => own.lids.includes(l)), rival = asked('opponent'), find = '';
    const between = (id) => me.wars.find((w) => w.lid === lid && ['challenge', 'accepted'].includes(w.state) && [w.c1, w.c2].includes(id) && [w.c1, w.c2].includes(own.id));
    const pills = (name, all, cur) => `<div class="pills" role="radiogroup">${all.map(([v, text]) => `<label><input type="radio" name="${name}" value="${esc(v)}" required${v === cur ? ' checked' : ''}><span>${esc(text)}</span></label>`).join('')}</div>`;
    const part = (name, html) => `<fieldset><legend>${name}</legend>${html}</fieldset>`;

    const draw = async () => {
      const clans = await on(lid), us = clans.find((s) => s.id === own.id), them = clans.find((s) => s.id === rival && s.id !== own.id);
      const side = (s, away) => `<div class="sb-team${away ? ' away' : ''}"><div><div class="sb-name">${flag(s.country)}${clanA(s.id, s.name)}</div><div class="sb-meta"><b class="rating">${rating(s.rating)}</b><span>${s.w}–${s.l}–${s.d}</span></div></div></div>`;
      const war = them && between(them.id), M = L[lid], sizes = Array.from({ length: M.max - M.min + 1 }, (_, i) => M.min + i);
      history.replaceState(null, '', `/challenge?${new URLSearchParams({ clan: own.id, ladder: lid, ...(them ? { opponent: them.id } : {}) })}`);
      app.innerHTML = `<nav class="crumbs"><a href="/">Home</a> › <span>Challenge</span></nav>
        <section class="scoreboard versus">
          ${side(us || { ...own, rating: 1000, w: 0, l: 0, d: 0 })}
          <div class="sb-center"><svg viewBox="0 0 18 18" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.5L12.6 12.6M15.5 2.5L5.4 12.6M10 14.6L14.6 10M3.4 10L8 14.6M12.8 12.8L15.7 15.7M5.2 12.8L2.3 15.7"/></svg><h1>Challenge</h1></div>
          ${them ? side(them, true) : '<div class="sb-team away"><div class="sb-name dim">Who?</div></div>'}
        </section>
        <form class="challenge">
          ${mine.length > 1 ? part('Your clan', pills('own', mine.map((k) => [k.id, k.name]), own.id)) : ''}
          ${part('Ladder', pills('lid', Object.keys(L).map(Number).filter((l) => own.lids.includes(l)).map((l) => [l, L[l].name]), lid))}
          ${war ? `${note(war.state === 'accepted' ? 'You already have a war planned with this clan here.' : 'There is already a challenge between you two here.')}<div class="acts"><a class="btn" href="${cbUrl.war(war.id)}">Open it</a><button type="button" class="btn-ghost" id="other">Pick another clan</button></div>`
          : them ? `
            ${part('When', `<input class="input" type="datetime-local" name="at" required value="${localInput(nextEvening())}" aria-label="Day and time"><small>Your own time. They see it in theirs.</small>`)}
            ${part('Team size', pills('size', sizes.map((n) => [n, `${n}on${n}`]), sizes.includes(6) ? 6 : sizes[0]))}
            ${part('Your map', `${pills('map', M.maps.map((m) => [m, m]))}<small>They pick the other one.</small>`)}
            ${part('Note', '<textarea class="input" name="note" maxlength="300" placeholder="Server, weapon limits… (you can leave this empty)" aria-label="Note"></textarea>')}
            <div class="acts"><button class="btn">Send the challenge</button><button type="button" class="btn-ghost" id="other">Pick another clan</button></div>
            <p class="dim small">They can accept, decline or suggest another time.</p>`
          : part('Opponent', '<input class="input" type="search" id="find" placeholder="Find a clan…" aria-label="Find a clan"><ul class="rivals"></ul>')}
        </form>`;
      const f = $('.challenge');
      const list = () => {
        const rows = clans.filter((s) => !mine.some((k) => k.id === s.id) && `${s.name} ${s.tag || ''}`.toLowerCase().includes(find.trim().toLowerCase()));
        $('.rivals').innerHTML = rows.map((s) => { const w = between(s.id); return `<li><button type="button" data-id="${s.id}">${flag(s.country)}<b>${esc(s.name)}</b>${cup(s.id)}${w ? `<small>${w.state === 'accepted' ? 'War planned' : 'Challenged'}</small>` : ''}<span class="rating">${rating(s.rating)}</span></button></li>`; }).join('')
          || `<li class="none">${clans.length > 1 ? 'No clan matches that.' : 'No other clan on this ladder is back yet.'}</li>`;
        click('.rivals button', async (b) => { rival = Number(b.dataset.id); await draw(); $('.crumbs').scrollIntoView({ block: 'start' }); });
      };
      if ($('.rivals')) { $('#find').value = find; list(); $('#find').addEventListener('input', (e) => { find = e.target.value; list(); }); }
      click('#other', async () => { rival = 0; await draw(); });
      f.addEventListener('change', async (e) => {
        if (e.target.name === 'lid') { lid = Number(e.target.value); await draw(); }
        if (e.target.name === 'own') { own = mine.find((k) => k.id === Number(e.target.value)); if (!own.lids.includes(lid)) [lid] = own.lids; if (rival === own.id) rival = 0; await draw(); }
      });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!them || war) return;
        run(f, async () => {
          const v = Object.fromEntries(new FormData(f));
          location.href = cbUrl.war((await api('wars', { clan: own.id, lid, opponent: them.id, at: readInput(v.at), size: Number(v.size), map: v.map, note: v.note })).id);
        });
      });
    };
    await draw();
  }

  // ---------- a war
  async function warPage(me) {
    const id = Number(params.get('id'));
    const W = await api(`wars/${id}`);
    const w = W.war, L = W.ladder, mine = W.lead;
    const redraw = async () => { const m = await api('me'); header(m); await warPage(m); };
    const played = w.at * 1000 <= Date.now();
    const done = w.state === 'final';
    const has = done || w.state === 'reported' || w.state === 'disputed';
    const other = mine === w.c1 ? w.n2 : w.n1;
    const [text] = waiting(w, mine ? [mine] : []);
    const pts = (p) => (p == null || !done ? '' : `<span class="delta ${p >= 0 ? 'up' : 'dn'}">${p >= 0 ? '+' : '−'}${Math.abs(p)}</span> pts`);
    const side = (cid, name, c, p, away) => `<div class="sb-team${away ? ' away' : ''}"><div><div class="sb-name">${flag(c)}${clanA(cid, name)}</div><div class="sb-meta">${cid === MIX_CLAN ? '' : pts(p)}</div></div></div>`;
    const status = done ? (w.result ? `${w.result === 1 ? w.n1 : w.n2} won${w.noshow ? ' (no-show)' : ''}` : 'Draw') : text;
    const sc = has ? (w.noshow ? [w.result === 1 ? 1 : 0, w.result === 2 ? 1 : 0] : [w.a1 + w.a2, w.b1 + w.b2]) : ['', ''];

    const rounds = () => `<div class="rounds"><span></span><span class="h" title="${esc(w.n1)}">${esc(w.n1)}</span><span class="h" title="${esc(w.n2)}">${esc(w.n2)}</span>
      ${[[w.map1, 'a1', 'b1'], [w.map2, 'a2', 'b2']].map(([m, a, b]) => `<span>${esc(m)}</span>${[a, b].map((n) => `<input class="input" type="number" name="${n}" min="0" max="30" required value="${w[n] ?? ''}" aria-label="${esc(m)}, rounds of ${esc(n[0] === 'a' ? w.n1 : w.n2)}">`).join('')}`).join('')}</div>`;
    const readRounds = (v) => ['a1', 'b1', 'a2', 'b2'].map((n) => Number(v[n]));

    const box = [];
    if (mine && w.state === 'challenge' && w.turn === mine) {
      const pick = w.map2 ? '' : mapField('Your map', L.maps, w.map1);
      box.push(`<form class="form" id="answer"><h4>Answer the challenge</h4>${pick}
        <div class="acts">${played ? '' : '<button class="btn">Accept</button>'}<button type="button" class="btn-ghost" id="other-time">Suggest another time</button><button type="button" class="btn-ghost danger off" data-ask="Decline this challenge?">Decline</button></div>
        ${played ? '<p>The suggested time has passed.</p>' : ''}
        <div id="time" hidden>${timeField(played ? undefined : w.at)}<div class="acts" style="margin-top:10px"><button type="button" class="btn" id="suggest">Suggest this time</button></div></div></form>`);
    } else if (mine && w.state === 'challenge') {
      box.push('<div class="acts"><button class="btn-ghost danger off" data-ask="Withdraw this challenge?">Withdraw</button></div>');
    }
    if (mine && (w.state === 'accepted' || (w.state === 'reported' && w.reported_by === mine)) && played) {
      box.push(`<form class="form" id="report"><h4>${w.state === 'reported' ? 'Change the result' : 'Enter the result'}</h4>${rounds()}
        <div class="acts"><button class="btn">Send</button><button type="button" class="btn-ghost" id="noshow">${esc(other)} didn’t show up</button></div>
        <p>${esc(other)} can confirm or dispute it. Without an answer it counts after 48 hours.</p></form>`);
    }
    if (mine && w.state === 'accepted') {
      const theirs = w.cancel_by && w.cancel_by !== mine; // before the war starts one clan is enough (backend/wars.js)
      box.push(played && w.cancel_by === mine ? note(`You asked to call this war off. It stays on until ${esc(other)} agrees.`)
        : `<div class="acts">${theirs ? `<span>${esc(other)} wants to call this war off.</span>` : ''}<button class="btn-ghost danger off" data-ask="${played && !theirs ? `Ask ${esc(other)} to call this war off?` : 'Call this war off? It is deleted, for both clans.'}">${theirs ? 'Agree' : 'Call it off'}</button></div>`);
    }
    if (mine && w.state === 'reported' && w.reported_by !== mine) {
      box.push(`<div class="form"><h4>${esc(other)} entered this result. Is it right?</h4><div class="acts"><button class="btn" id="confirm">Confirm</button><button class="btn-ghost danger" id="wrong">Dispute</button></div></div>
        <form class="form" id="dispute" hidden>${field('What went wrong', '<textarea class="input" name="text" maxlength="500" required></textarea>', 'top')}<div class="acts"><button class="btn">Send to the admin</button></div></form>`);
    }
    if ((W.owner || W.war_admin) && (has || w.state === 'accepted')) {
      box.push(`<form class="form" id="settle"><h4>Admin: set the result</h4>${rounds()}
        <div class="acts"><button class="btn">Make it final</button><button type="button" class="btn-ghost ns" data-n="2">${esc(w.n1)} didn’t show up</button><button type="button" class="btn-ghost ns" data-n="1">${esc(w.n2)} didn’t show up</button><button type="button" class="btn-ghost danger" id="void">Cancel the war</button></div></form>`);
    }

    const contacts = (cid) => (W.contacts || []).filter((x) => x.clan_id === cid).map((x) => esc(x.discord)).join(', ');
    const kv = [['Ladder', `<a href="${cbUrl.ladder(w.lid)}">${esc(L.name)}</a>`], ['Date', when(w.at)], ['Team size', `${w.size}on${w.size}`],
      ['Maps', has && !w.noshow ? (w.a2 === 0 && w.b2 === 0 ? esc([w.map1, w.map2].filter(Boolean).join(', ')) : `${esc(w.map1)} ${w.a1}–${w.b1}, ${esc(w.map2)} ${w.a2}–${w.b2}`) : esc([w.map1, w.map2].filter(Boolean).join(', '))],
      ['Note', w.note && esc(w.note)], ['Dispute', w.dispute && esc(w.dispute)],
      [`Discord`, W.contacts && `${esc(w.n1)}: ${contacts(w.c1)}<br>${esc(w.n2)}: ${contacts(w.c2)}`]];
    app.innerHTML = `${title(`${w.n1} – ${w.n2}`, `<span>${esc(w.n1)}${cup(w.c1)}</span> <span class="dim" style="font-size:16px">vs</span> <span>${esc(w.n2)}${cup(w.c2)}</span>`, [esc(L.name), when(w.at)])}
      <section class="scoreboard" style="margin-top:14px">
        <span data-emblem style="display:contents">${window.cbEmblem ? window.cbEmblem() : ''}</span>
        ${side(w.c1, w.n1, w.f1, w.points, false)}
        <div class="sb-center">
          ${has ? `<div class="sb-score"><span class="${w.result === 1 ? 'win' : ''}">${sc[0]}</span><span class="dash">–</span><span class="${w.result === 2 ? 'win' : ''}">${sc[1]}</span></div>` : ''}
          <div class="sb-status${done ? '' : ' wait'}">${esc(status)}</div>
        </div>
        ${side(w.c2, w.n2, w.f2, w.points == null ? null : -w.points, true)}
      </section>
      <div class="two-col" style="margin-top:16px">
        <section><dl class="kv">${kv.filter(([, v]) => v).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl></section>
        <section id="box">${box.join('')}</section>
      </div>`;

    const go = async (path, body) => { await api(path, body); await redraw(); };
    submit('#answer', (v) => go(`wars/${id}/answer`, { map: v.map }));
    click('#other-time', async () => { $('#time').hidden = false; });
    click('#suggest', () => { const f = $('#answer'); return go(`wars/${id}/answer`, { map: f.map?.value, at: readInput(f.at.value) }); });
    click('.off', async (b) => { if (!confirm(b.dataset.ask)) return;
      if ((await api(`wars/${id}/cancel`, {})).gone) location.href = cbUrl.clan(mine); else await redraw();
    });
    submit('#report', (v) => go(`wars/${id}/report`, { rounds: readRounds(v) }));
    click('#noshow', async () => { if (confirm(`Report that ${other} didn’t show up?`)) await go(`wars/${id}/report`, { noshow: true }); });
    click('#confirm', () => go(`wars/${id}/confirm`, { reported_at: w.reported_at }));
    click('#wrong', async () => { const f = $('#dispute'); f.hidden = !f.hidden; });
    submit('#dispute', (v) => go(`wars/${id}/dispute`, { text: v.text, reported_at: w.reported_at }));
    submit('#settle', (v) => go('admin/war', { id, rounds: readRounds(v) }));
    click('.ns', async (b) => { if (confirm(`${b.textContent}: make this final?`)) await go('admin/war', { id, noshow: Number(b.dataset.n) }); });
    click('#void', async () => { if (confirm('Cancel this war? It no longer counts.')) await go('admin/war', { id, cancel: true }); });
    header(me);
  }

  // ---------- admin (full admin for owner; disputes + mixes only for war admins)
  async function adminPage(me) {
    if (!me.user?.owner && !me.user?.war_admin) { app.innerHTML = `${title('Admin', 'Admin')}${note('Only the admin can open this page.')}`; return; }
    const A = await api('admin');
    const redraw = async () => { const m = await api('me'); header(m); await adminPage(m); };
    const mixesTable = (list) => table([['Mix'], ['Status'], ['Updated', 'hide-sm'], ['', 'num']], list.map((x) => [
      `<a href="${cbUrl.mix(x.code)}">${esc(x.name)}</a> <span class="dim">(${x.mode === 'realism' ? 'Realism' : 'Default'})</span>`,
      x.status === 'done' && x.score_a != null ? `<b>${x.score_a}–${x.score_b}</b>` : `<span class="dim">${esc(x.status)}</span>`,
      `<span class="dim">${day(x.updated)}</span>`,
      `<button class="btn-ghost btn-xs danger mix-del" data-code="${esc(x.code)}" data-name="${esc(x.name)}" data-done="${x.status === 'done' ? '1' : ''}" data-war="${x.war_id ? '1' : ''}">${x.status === 'done' ? 'Void &amp; delete' : 'Delete'}</button>`,
    ]));
    const wireMixDelete = () => click('.mix-del', async (b) => {
      const msg = b.dataset.done
        ? `Void & delete “${b.dataset.name}”? This removes the mix and recalculates Mix ELO${b.dataset.war ? ' (and cancels the linked clan war)' : ''}.`
        : `Delete “${b.dataset.name}”?`;
      if (confirm(msg)) { await api(`mixes/${b.dataset.code}/delete`, {}); await redraw(); }
    });

    if (!me.user.owner) {
      app.innerHTML = `${title('War admin', 'War admin')}
        ${h3('Disputes')}
        ${A.disputes.length ? warList(A.disputes, me.ladders, []) : note('No disputed wars right now.')}
        ${h3('Mixes')}
        ${A.mixes?.length ? mixesTable(A.mixes) : note('No mixes yet.')}`;
      wireMixDelete();
      return;
    }

    const ids = [...new Set([...A.requests, ...A.invites, ...A.claims].map((x) => x.player_id))];
    const old = new Map(await Promise.all(ids.map(async (id) => [id, await oldPlayer(id)])));
    const user = new Map(A.users.map((u) => [u.id, u]));
    const page = new Map(A.claims.map((x) => [x.user_id, x.player_id])); // whose old page is theirs; with several, the first they got (last in the list)
    const userA = (u) => `<a href="${cbUrl.player(page.get(u.id) || `user:${u.id}`)}">${esc(u.nick)}</a>`;
    app.innerHTML = `${title('Admin', 'Admin')}
      ${h3('Requests')}
      ${A.requests.length ? table([['Old account'], ['Asked by'], ['', 'num']], A.requests.map((q) => [`${oldA(q.player_id, old.get(q.player_id))}<br>${clansOf(old.get(q.player_id))}`,
        `<b>${esc(q.discord)}</b>${q.ready ? ` <span class="dim">(${esc(q.nick)})</span>` : ''}${q.note ? `<br>${esc(q.note)}` : ''}`,
        `<span class="acts" style="justify-content:flex-end;flex-wrap:nowrap"><button class="btn btn-xs answer" data-id="${q.player_id}" data-user="${q.user_id}" data-ok="1">Approve</button><button class="btn-ghost btn-xs danger answer" data-id="${q.player_id}" data-user="${q.user_id}" data-ok="">Refuse</button></span>`]), 'roomy') : note('Nobody is asking for an old account.')}
      ${A.joins.length ? h3('Waiting to join a clan') + table([['Player'], ['Clan'], ['Asked', 'hide-sm'], ['', 'num']], A.joins.map((j) => [`<span style="display:flex;align-items:center">${flag(user.get(j.user_id).country)}${userA(user.get(j.user_id))}</span>`, `<span class="clan-cell">${flag(j.country)}${clanA(j.clan_id, j.name)}</span>`, `<span class="dim">${day(j.created)}</span>`,
        `<span class="acts" style="justify-content:flex-end;flex-wrap:nowrap"><button class="btn btn-xs join" data-clan="${j.clan_id}" data-user="${j.user_id}" data-ok="1">Accept</button><button class="btn-ghost btn-xs danger join" data-clan="${j.clan_id}" data-user="${j.user_id}" data-ok="">Refuse</button></span>`])) : ''}
      ${h3('Invite an old player')}
      <div id="link"></div>
      ${A.invites.length ? `<div style="margin-top:10px">${table([['Open links'], ['Works until', 'hide-sm'], ['', 'num']], A.invites.map((i) => [`${oldA(i.player_id, old.get(i.player_id))}${i.nick !== old.get(i.player_id).nick ? ` <span class="dim">as ${esc(i.nick)}</span>` : ''}`,
        `<span class="dim">${when(i.expires)}</span>`, `<button class="btn-ghost btn-xs danger uninvite" data-id="${i.player_id}">Withdraw</button>`]))}</div>` : ''}
      ${A.disputes.length ? h3('Disputes') + warList(A.disputes, me.ladders, []) : ''}
      ${A.mixes?.length ? h3('Mixes') + mixesTable(A.mixes) : ''}
      ${A.claims.length ? h3('Accounts given back') + table([['Old account'], ['Now'], ['', 'num']], A.claims.map((x) => [oldA(x.player_id, old.get(x.player_id)), `${esc(user.get(x.user_id)?.nick)} <span class="dim">(${esc(user.get(x.user_id)?.discord)})</span>`, `<button class="btn-ghost btn-xs danger unclaim" data-id="${x.player_id}">Take back</button>`])) : ''}
      ${A.clans.length ? h3('Clans') + table([['Clan'], ['Members', 'num'], ['', 'num']], A.clans.map((k) => [`<span class="clan-cell">${flag(k.country)}${k.removed ? `<span class="dim">${esc(k.name)}</span>` : clanA(k.id, k.name)}</span>`, `<span data-count="${k.id}">${k.id < NEW_CLAN ? '…' : k.members + k.added.length}</span>`,
        `<button class="btn-ghost btn-xs${k.removed ? '' : ' danger'} clan" data-id="${k.id}" data-do="${k.removed ? 'open' : 'close'}" data-name="${esc(k.name)}">${k.removed ? 'Open again' : 'Close'}</button>`])) : ''}
      ${h3('Players')}
      ${table([['Player'], ['Discord'], ['Last seen'], ['', 'num']], A.users.map((u) => [u.ready ? `${flag(u.country)}${userA(u)}${u.war_admin ? ' <span class="now">War admin</span>' : ''}` : A.requests.some((q) => q.user_id === u.id) ? '<span class="now">Waiting for you</span>' : '<span class="dim">Hasn’t chosen a player</span>', `<span class="dim">${esc(u.discord)}</span>`, `<span class="dim">${day(u.seen)}</span>`,
        u.id === me.user.id ? '' : `${u.ready ? `<button class="btn-ghost btn-xs nick" data-id="${u.id}" data-nick="${esc(u.nick)}">Change nick</button> ` : ''}${u.ready && !u.banned ? `<button class="btn-ghost btn-xs war-admin" data-id="${u.id}" data-on="${u.war_admin ? '' : 1}" data-name="${esc(u.nick)}">${u.war_admin ? 'Remove war admin' : 'War admin'}</button> ` : ''}<button class="btn-ghost btn-xs${u.banned ? '' : ' danger'} user" data-id="${u.id}" data-ban="${u.banned ? '' : 1}" data-name="${esc(u.discord)}">${u.banned ? 'Unblock' : 'Block'}</button>`]))}`;

    // All its members, as on its page (clanHome): with an account, ClanBase's own list, and those put in here
    A.clans.filter((k) => k.id < NEW_CLAN).forEach(async (k) => {
      const roster = (await archive(`c/${k.id % 500}.json`))?.[k.id]?.roster || [], isFormer = formerIn(roster, k);
      const list = new Set(roster.map((p) => p[0] || `nick:${p[1]}`).filter((p) => !k.gone.includes(p) && !isFormer([p])));
      const box = $(`[data-count="${k.id}"]`);
      if (box) box.textContent = k.members + list.size + k.added.filter((p) => !list.has(p)).length;
    });

    click('.answer', async (b) => {
      await api('admin/request', { player: b.dataset.id, user: Number(b.dataset.user), approve: !!b.dataset.ok });
      await redraw();
    });
    click('.join', async (b) => { // as its leaders do on the clan's page
      await api(`clans/${b.dataset.clan}/${b.dataset.ok ? 'add' : 'uninvite'}`, b.dataset.ok ? { player: `user:${b.dataset.user}` } : { user: Number(b.dataset.user) });
      await redraw();
    });
    inviteForOld($('#link'), new Set(A.claims.map((x) => x.player_id)));
    click('.uninvite', async (b) => { await api('admin/uninvite', { player: b.dataset.id }); await redraw(); });
    click('.nick', async (b) => {
      const nick = prompt('New nick', b.dataset.nick);
      if (nick != null && nick.trim() !== b.dataset.nick) { await api('admin/user', { id: Number(b.dataset.id), nick }); await redraw(); }
    });
    click('.war-admin', async (b) => {
      const on = !!b.dataset.on;
      const msg = on ? `Make ${b.dataset.name} a war admin? They can settle/cancel wars and void mixes, but cannot approve accounts or manage clans/players.` : `Remove war admin from ${b.dataset.name}?`;
      if (confirm(msg)) { await api('admin/user', { id: Number(b.dataset.id), war_admin: on }); await redraw(); }
    });
    click('.unclaim', async (b) => { if (confirm('Take this old account back?')) { await api('admin/unclaim', { player: b.dataset.id }); await redraw(); } });
    click('.clan', async (b) => { if (b.dataset.do === 'open' || confirm(`Close ${b.dataset.name}? Its members and open wars are removed.`)) { await api('admin/clan', { id: Number(b.dataset.id), do: b.dataset.do }); await redraw(); } });
    wireMixDelete();
    click('.user', async (b) => { if (!b.dataset.ban || confirm(`Block ${b.dataset.name}? They leave their clans and can’t log in.`)) { await api('admin/user', { id: Number(b.dataset.id), banned: !!b.dataset.ban }); await redraw(); } });
  }

  // ---------- messages
  async function messagesPage(me) {
    if (!me.user?.ready) {
      app.innerHTML = `${title('Messages', 'Messages')}${note(me.user ? 'Choose your player first.' : 'Log in to read and write messages.')}<div class="acts" style="margin-top:14px">${me.user ? '<a class="btn" href="/account">Choose your player</a>' : loginButton()}</div>`;
      return;
    }
    const id = Number(params.get('id'));
    if (!id) {
      const { people } = await api('messages');
      app.innerHTML = `${title('Messages', 'Messages')}
        ${people.length ? `<ul class="mails">${people.map((p) => `<li${p.unread ? ' class="new"' : ''}><a href="${cbUrl.messages(p.id)}"><span class="who">${flag(p.country)}${esc(p.nick)}${p.unread ? `<span class="me-dot">${p.unread}</span>` : ''}</span>
          <span class="say">${p.mine ? 'You: ' : ''}${esc(p.text)}</span><time>${day(p.sent)}</time></a></li>`).join('')}</ul>`
        : note(`No messages yet. To write to someone, <a href="${cbUrl.search()}">find their page</a> and press the envelope. It is there for everyone who has an account here.`)}`;
      return;
    }

    // One conversation
    let T = await api(`messages/${id}`);
    const { who } = T;
    app.innerHTML = `${title('Messages', `${flag(who.country)}<a href="${cbUrl.player(who.player || `user:${who.id}`)}">${esc(who.nick)}</a>`, [`<a href="${cbUrl.messages()}">All messages</a>`])}
      <div class="chat" tabindex="0" aria-label="Messages with ${esc(who.nick)}"></div>
      <form class="write"><textarea class="input" name="text" maxlength="1000" rows="2" required placeholder="Write a message…" aria-label="Message"></textarea><button class="btn">Send</button></form>`;
    const chat = $('.chat');
    let pending = [], nextCid = 0, sendChain = Promise.resolve();
    const draw = async (forceScroll = false) => {
      const low = forceScroll || chat.scrollHeight - chat.scrollTop - chat.clientHeight < 40; // stays at the newest, unless you scrolled up
      const shownPending = [];
      const matched = new Map();
      for (const p of pending) {
        const used = matched.get(p.text) || 0;
        const confirmed = T.messages.filter((m) => m.id > p.afterId && m.mine && m.text === p.text).length;
        if (confirmed > used) matched.set(p.text, used + 1);
        else shownPending.push(p);
      }
      const all = [...T.messages, ...shownPending];
      chat.innerHTML = all.length ? all.map((m) => `<div class="say${m.mine ? ' mine' : ''}${m.pending ? ' is-pending' : ''}"><p>${esc(m.text)}</p><time>${day(m.sent)}</time></div>`).join('') : '<p class="none">No messages yet.</p>';
      if (low) chat.scrollTop = chat.scrollHeight;
      if (document.visibilityState !== 'visible' || !T.messages.some((m) => m.unread)) return;
      try {
        await api(`messages/${id}/seen`, { last: T.messages.at(-1).id });
        T.messages.forEach((m) => { m.unread = false; });
        header(await api('me'));
      } catch { /* no connection: try again next poll */ }
    };
    let looking = false;
    const look = async () => {
      if (looking) return;
      looking = true;
      try {
        const now = await api(`messages/${id}`).catch(() => null); // no connection: next time
        if (!now || (JSON.stringify(now.messages) === JSON.stringify(T.messages) && !now.messages.some((m) => m.unread))) return;
        T = now;
        await draw();
      } finally { looking = false; }
    };
    await draw();
    chat.scrollTop = chat.scrollHeight;
    const form = $('.write');
    const box = $('.write textarea');
    if (form.getBoundingClientRect().bottom > innerHeight) form.scrollIntoView({ block: 'end' }); // on a phone it's below the menu
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const txt = box.value.trim();
      if (!txt) return;
      if (form.nextElementSibling?.matches('.msg')) form.nextElementSibling.remove();
      box.value = '';
      box.focus();
      const cid = ++nextCid;
      pending.push({ cid, afterId: T.messages.at(-1)?.id || 0, mine: true, text: txt, sent: Math.floor(Date.now() / 1000), pending: true });
      draw(true);
      sendChain = sendChain.then(async () => {
        try {
          const res = await api(`messages/${id}`, { text: txt });
          pending = pending.filter((p) => p.cid !== cid);
          if (res?.message && !T.messages.some((m) => m.id === res.message.id)) {
            T.messages = [...T.messages, res.message].sort((a, b) => a.id - b.id).slice(-200);
          }
          await draw();
        } catch (err) {
          pending = pending.filter((p) => p.cid !== cid);
          if (box.isConnected && !box.value.trim()) { box.value = txt; box.focus(); }
          await draw();
          if (form.nextElementSibling?.matches('.msg')) form.nextElementSibling.remove();
          form.insertAdjacentHTML('afterend', `<p class="msg" role="alert">${esc(err.message)}</p>`);
        }
      });
    });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); box.form.requestSubmit(); } });
    // What comes in while you're looking
    setInterval(() => { if (document.visibilityState === 'visible') look(); }, 5000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); });
  }

  // ---------- start
  // A link pasted into a tab that already shows this page only changes the part after the #
  if (document.body.dataset.page === 'account') addEventListener('hashchange', () => location.reload());
  const pages = { account: accountPage, challenge: challengePage, war: warPage, messages: messagesPage, admin: adminPage, ...(window.cbMixPage ? { mix: window.cbMixPage } : {}) };
  const page = pages[document.body.dataset.page];
  const open = () => document.querySelector('.mast-actions')?.classList.add('on'); // the league can't be reached: the log in button as it is
  if (!page) { // the archive (archive.js) and the front page
    window.cbDraw('me', async (me) => {
      await window.cbCups;
      if (me) header(me); else open();
    });
    window.cbCups.then(homeBack);
    return;
  }
  app.innerHTML = '<p class="dim loading">Loading…</p>';
  api('me').then(async (me) => {
    await window.cbCups;
    header(me);
    await page(me);
  }).catch((e) => {
    open();
    const what = e.status === 404 ? 'Not found' : 'Something went wrong';
    app.innerHTML = `${title(what, what)}${note(esc(e.message))}`;
  });
})();
