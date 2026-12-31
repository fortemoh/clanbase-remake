// Archive pages: ClanBase's Medal of Honor data (Allied Assault and Spearhead), rebuilt from saved
// copies of ClanBase's pages.
// Data comes from data/*.json (written by tools/export_archive.py). Each page sets
// <body data-archive="home|ladder|clan|match|player|search"> and has <main id="app">.
(() => {
  if (window.cbMoved) return; // partials.js is sending this page to mohbase.com
  const view = document.body.dataset.archive;
  const app = document.getElementById('app');
  const { cbUrl, cbParams: params, cbImg, cbCup: cup, cbCupGif: cupGif } = window; // partials.js
  const live = window.cbLive; // early.js: what the live league (backend/) knows, or null where it isn't running
  const SHARDS = { c: 500, m: 1000, p: 200, x: 250 };

  // ---------- helpers
  const cache = new Map();
  const get = (path) => {
    if (!cache.has(path)) {
      cache.set(path, window.cbFetch(window.cbDataUrl(path)).then((r) => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
        return r.json();
      }).catch((e) => { cache.delete(path); throw e; }));
    }
    return cache.get(path);
  };
  const clanShard = (cid) => get(`c/${cid % SHARDS.c}.json`).then((s) => s[cid]);
  const matchShard = (wid) => get(`m/${wid % SHARDS.m}.json`).then((s) => s[wid]);
  const textShard = (wid) => get(`x/${wid % SHARDS.x}.json`).then((s) => s[wid] || {}); // long reports, only read when opened
  const playerShard = (pid) => get(`p/${Number(pid.split(':')[1]) % SHARDS.p}.json`).then((s) => s[pid]);

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => (n == null || n === '' ? '—' : Number.isFinite(+n) ? Number(n).toLocaleString('en-GB') : esc(n));
  const rating = (n) => (n == null ? '<span class="dim">—</span>' : Number(n).toLocaleString('de-DE'));
  const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  const day = (d, time = false) => {
    if (!d) return '—';
    const [y, m, dd] = d.slice(0, 10).split('-');
    if (!m) return esc(y);
    const t = time && d.length > 11 ? ` ${d.slice(11, 16)}` : '';
    return `${dd ? `${+dd} ` : ''}${MONTHS[m - 1]} ${y}${t}`;
  };
  const tsDay = (ts) => (ts ? day(`${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`) : '—');
  const pct = (w, l, d) => { const n = (w || 0) + (l || 0) + (d || 0); return n ? `${Math.round((100 * (w || 0)) / n)}%` : '—'; };

  const flag = (c) => (c && window.cbFlags[c] ? `<img class="f flag" src="/img/flags/${window.cbFlags[c]}.svg" alt="" title="${esc(c)}">` : '');
  const NEW_CLAN = 10000000, NEW_WAR = 100000000, MIX_CLAN = 9999999; // ids of clans and wars made there start here
  const matchUrl = (wid) => (wid >= NEW_WAR ? cbUrl.war(wid) : cbUrl.match(wid));
  const stamp = (at) => { const t = new Date(at * 1000); return new Date(t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' '); }; // as the archive's dates
  const warDate = (w) => stamp(w.at);
  const warScore = (w) => (w.noshow ? [w.result === 1 ? 1 : 0, w.result === 2 ? 1 : 0] : [w.a1 + w.a2, w.b1 + w.b2]);
  // Old clans go by the name they have now everywhere, also those nobody runs; only posts keep the name of their day (oldClanA)
  let clansNow = new Map(), clansGone = new Set(), flagsNow = new Map(); // gone: old clans the admin closed, which are off the site
  const loadNames = () => live('clans').then((r) => {
    clansNow = new Map((r?.clans || []).map((k) => [k.id, k])); clansGone = new Set(r?.gone || []);
    flagsNow = new Map([...(r?.flags || []), ...(r?.back || []).filter((x) => x.length > 3).map((x) => [x[0], x[3]])]);
  });
  // The country a clan or player has now, everywhere: as changed on the clan's page, by the player themselves or by the admin
  const clanLand = (cid, country) => { const k = clansNow.get(Number(cid)); return k?.country === undefined ? country : k.country; };
  const clanFlag = (cid, country) => flag(clanLand(cid, country));
  const landNow = (player, country) => (flagsNow.has(player) ? flagsNow.get(player) : country);
  const goneClan = (cid) => clansGone.has(Number(cid)); // off every list: rankings, standings, matches, players' pages, search
  const nameNow = (cid, name) => clansNow.get(Number(cid))?.name || name;
  const clanA = (cid, name, ...rest) => oldClanA(cid, nameNow(cid, name), ...rest);
  const oldClanA = (cid, name, cls = '', gif = cup(cid)) => (cid === MIX_CLAN ? `<a${cls ? ` class="${cls}"` : ''} href="/mix">${esc(name)}</a>` : cid ? `<a${cls ? ` class="${cls}"` : ''}${String(name || '').length > 28 ? ` title="${esc(name)}"` : ''} href="${cbUrl.clan(cid)}">${esc(name)}</a>${gif}` : esc(name));
  const rankedA = (r) => clanA(r[1], r[2], '', cup(r[1]) || cupGif(r[14], r[15])); // a row of a ranking
  const ladderA = (lid, name) => `<a href="${cbUrl.ladder(lid)}">${esc(name || `Ladder #${lid}`)}</a>`;
  // The two games. The overview and the forum take theirs from the address (/spearhead, /forum/spearhead); a ladder, cup,
  // match or thread knows its own. setGame() also marks it in the menu and points the menu's cup links at it.
  const GAMES = {
    aa: { name: 'Allied Assault', icon: '/img/mohaa.svg', index: 'index.json', forum: 'forum-index.json' },
    sh: { name: 'Spearhead', icon: '/img/mohaa-spearhead.svg', index: 'index-sh.json', forum: 'forum-index-sh.json' },
  };
  const gi = (g) => `<img class="i-game" src="${(GAMES[g] || GAMES.aa).icon}" alt="">`;
  const gameIcons = (gs) => (gs || []).map((g) => `<img class="i-game" src="${(GAMES[g] || GAMES.aa).icon}" alt="${GAMES[g]?.name || ''}" title="${GAMES[g]?.name || ''}">`).join(''); // in a clan's or player's title
  const homeUrl = (g, q = '') => `${cbUrl.game(g)}${q ? `?${q}` : ''}`;
  const sizes = (s) => s.replace(' - ', ' – '); // '4vs4 - 12vs12'
  let game = 'aa';
  let icon = '';
  let crumbsBase = '';
  const setGame = (g) => {
    game = GAMES[g] ? g : 'aa';
    icon = `<img class="t-icon" src="${GAMES[game].icon}" alt="">`;
    crumbsBase = `<a href="${homeUrl(game)}">${GAMES[game].name}</a>`;
    if (window.cbSetGame) window.cbSetGame(game);
  };
  setGame(params.get('game'));
  const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

  const won = (result, side) => {
    const r = (result || '').split(' ')[0];
    if (r === 'draw') return 'd';
    if (r !== 'clan1' && r !== 'clan2') return '';
    return r === side ? 'w' : 'l';
  };
  const resLabel = { w: '<span class="res w">W</span>', l: '<span class="res l">L</span>', d: '<span class="res d">D</span>', '': '<span class="dim">—</span>' };
  const streak = (s) => (s > 0 ? `<span class="streak w">${s}W</span>` : s < 0 ? `<span class="streak l">${-s}L</span>` : '<span class="dim">–</span>');
  const wld = (w, l, d) => (w == null ? '<span class="dim">—</span>' : `<span class="w">${w}</span><span>–<span class="l">${l ?? 0}</span>–${d ?? 0}</span>`); // in tables the first dashes are below each other (.rec)
  const WLD = '<span class="rec"><span>W</span><span>–L–D</span></span>';

  // ---------- building blocks
  // A place on a ladder: the first three are the gold, silver and bronze ladder of ClanBase's awards. In a cup it's a number, where a
  // ladder would say something else
  const place = (n, cup) => (n >= 1 && n <= 3 && !cup ? `<img class="rank-l" src="${cbImg(`ladder${n}.gif`)}" alt="${n}" title="${['1st', '2nd', '3rd'][n - 1]}">` : `<span class="rank-n">${n}</span>`);
  const hideCls = (c) => (c.hide ? ` hide-${c.hide}` : '');
  const table = (cols, rows, cls = '', empty = 'Nothing recovered.') => `
    <div class="tbl-wrap"><table class="tbl ${cls}">
      <thead><tr>${cols.map((c) => `<th class="${c.cls || ''}${hideCls(c)}">${c.h}</th>`).join('')}</tr></thead>
      <tbody>${rows.length ? rows.map((r) => {
        const row = Array.isArray(r) ? { cells: r } : r;
        if (row.divider) return `<tr class="divider"><td colspan="${cols.length}">${row.divider}</td></tr>`;
        return `<tr${row.cls ? ` class="${row.cls}"` : ''}>${row.cells.map((v, i) => `<td class="${cols[i].cls || ''}${hideCls(cols[i])}">${v}</td>`).join('')}</tr>`;
      }).join('') : `<tr><td colspan="${cols.length}" class="dim">${empty}</td></tr>`}</tbody>
    </table></div>`;

  const pager = (p, n) => {
    const out = [];
    if (p > 0) out.push(`<a href="#" data-p="${p - 1}" aria-label="Previous page">«</a>`);
    let last = -1;
    [...new Set([0, p - 2, p - 1, p, p + 1, p + 2, n - 1])].filter((i) => i >= 0 && i < n).sort((a, b) => a - b).forEach((i) => {
      if (i - last > 1) out.push('<span class="gap">…</span>');
      out.push(i === p ? `<span class="on">${i + 1}</span>` : `<a href="#" data-p="${i}">${i + 1}</a>`);
      last = i;
    });
    if (p < n - 1) out.push(`<a href="#" data-p="${p + 1}" aria-label="Next page">»</a>`);
    return `<div class="pager">${out.join('')}</div>`;
  };

  // Renders rows into el, `per` at a time, with a pager under the table.
  const paged = (el, cols, rows, { per = 50, cls = '', empty, render } = {}) => {
    let p = 0;
    const draw = () => {
      const pages = Math.max(1, Math.ceil(rows.length / per));
      const slice = rows.slice(p * per, (p + 1) * per);
      el.innerHTML = table(cols, render ? slice.map(render) : slice, cls, empty) + (pages > 1 ? pager(p, pages) : '');
      el.querySelectorAll('[data-p]').forEach((a) => a.addEventListener('click', (e) => {
        e.preventDefault();
        p = Number(a.dataset.p);
        draw();
        el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }));
    };
    draw();
  };

  // A log, a clan's or a player's own: [date, icon, entry html (built by the export, players and clans linked)]
  const logBox = (find) => `<div class="toolbar"><input class="input" type="search" placeholder="${find}" aria-label="Filter the log"><span class="r dim count"></span></div><div class="list"></div>`;
  const drawLog = (entries, per) => {
    const input = app.querySelector('.toolbar .input');
    const ico = (n) => (/^(prop|addmember|delmember|joinladder|leaveladder|newcl|star|ladder[123])\.gif$/.test(n) ? `<img class="cb-icon" src="/img/cb/${n}" alt="">` : '');
    const link = (s) => s.replace(/href="archive-(player|clan)(?:\.html)?\?id=((?:(?:hid|pid):)?\d+)"/g, (_, kind, id) => `href="${cbUrl[kind](id)}"`)
      .replace(/<a href="[^"]*\/clan\/(\d+)"[^>]*>[^<]*<\/a>/g, (a, id) => a + cup(id));
    const draw = () => {
      const qq = input.value.trim().toLowerCase();
      const rows = qq ? entries.filter((e) => e[2].replace(/<[^>]+>/g, '').toLowerCase().includes(qq)) : entries;
      app.querySelector('.count').textContent = plural(rows.length, 'entry', 'entries');
      paged(app.querySelector('.list'), [{ h: 'Date' }, { h: '', cls: 'c' }, { h: 'Event' }], rows,
        { per, cls: 'compact clan-log', render: (e) => [`<span class="dim">${day(e[0], true)}</span>`, ico(e[1]), link(e[2])] });
    };
    input.addEventListener('input', debounce(draw));
    draw();
  };

  const tabsNav = (defs) => `<nav class="tabs">${defs.map(([k, label, n]) => `<a href="#${k}" data-tab="${k}">${label}${n ? ` <em>${num(n)}</em>` : ''}</a>`).join('')}</nav>`;
  let tabsOf; // the page drawn before this one no longer listens
  const wireTabs = (defs, onShow) => {
    tabsOf?.abort();
    tabsOf = new AbortController();
    const show = () => {
      const key = location.hash.slice(1);
      const cur = defs.some((d) => d[0] === key) ? key : defs[0][0];
      document.querySelectorAll('[data-tab]').forEach((a) => a.classList.toggle('on', a.dataset.tab === cur));
      document.querySelectorAll('[data-pane]').forEach((s) => { s.hidden = s.dataset.pane !== cur; });
      if (onShow) onShow(cur);
    };
    addEventListener('hashchange', show, { signal: tabsOf.signal });
    show();
  };

  const frame = ({ crumbs, title, sub = [], actions = '', tabs = '' }) => `
    <nav class="crumbs">${crumbs}</nav>
    <div class="pagetitle">
      ${title.includes('clan-id') ? title : `<div>${title}${sub.some(Boolean) ? `<div class="pt-sub">${sub.filter(Boolean).map((s) => `<span>${s}</span>`).join('')}</div>` : ''}</div>`}
      ${actions ? `<div class="pt-actions">${actions}</div>` : ''}
      ${tabs}
    </div>`;

  // A clan's or player's own place elsewhere, as a button in the page's title
  const LOGOS = {
    Website: '<svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="9" cy="9" r="7.4"/><path d="M1.6 9h14.8M9 1.6c2.2 2 3.3 4.500 3.300 7.400S11.200 14.400 9 16.400C6.800 14.400 5.700 11.900 5.700 9S6.800 3.600 9 1.600z"/></svg>',
    IRC: '<svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 2.500L5 15.500M13 2.500l-2 13M2.800 6.300h13M2.200 11.700h13"/></svg>',
    YouTube: '<svg viewBox="0 0 24 17" width="20" height="14" fill="currentColor" aria-hidden="true"><path d="M23.5 2.7A3 3 0 0 0 21.4.5C19.5 0 12 0 12 0S4.5 0 2.6.5A3 3 0 0 0 .5 2.7 31 31 0 0 0 0 8.4a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-5.8 31 31 0 0 0-.5-5.7zM9.6 12V4.8l6.3 3.6z"/></svg>',
    Discord: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/></svg>',
  };
  // Challenge a clan, from a ladder
  const SWORDS = '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.500L12.6 12.600M15.5 2.500L5.4 12.600M10 14.600L14.6 10M3.4 10L8 14.600M12.8 12.800L15.7 15.700M5.2 12.800L2.3 15.7"/></svg>';
  const linkButton = (where, url, what = '') => `<a class="btn-ghost logo" href="${esc(url)}" target="_blank" rel="nofollow ugc noopener" title="${where}${what ? `: ${esc(what)}` : ''}" aria-label="${where}${what ? `: ${esc(what)}` : ''}">${LOGOS[where]}</a>`;
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('.irc[data-copy]');
    if (!b || b.classList.contains('open')) return;
    const say = (copied) => { b.insertAdjacentHTML('beforeend', `<span class="bubble" role="status">${esc(b.dataset.copy)}${copied ? ' <small>copied</small>' : ''}</span>`); b.classList.add('open'); setTimeout(() => { b.querySelector('.bubble')?.remove(); b.classList.remove('open'); }, 4000); };
    (navigator.clipboard ? navigator.clipboard.writeText(b.dataset.copy).then(() => true, () => false) : Promise.resolve(false)).then(say);
  });

  const note = (html) => `<p class="arch-note">${html}</p>`;
  const kv = (pairs) => `<dl class="kv">${pairs.filter(([, v]) => v != null && v !== '' && v !== false && v !== 0).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  const filterRows = (rows, q, pick) => {
    q = q.trim().toLowerCase();
    return q ? rows.filter((r) => pick(r).some((v) => v && String(v).toLowerCase().includes(q))) : rows;
  };
  const debounce = (fn, ms = 120) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  // Ladder match lists: [wid, date, c1, n1, c2, n2, s1, s2, result, maps, reportFlags]
  // reportFlags bitmask (non-zero only when a written report or comments exist): 1 = report, 2 = comments, 4 = lineups
  const reportTitle = (flags) => {
    const parts = [flags & 1 && 'match report', flags & 2 && 'comments', flags & 4 && 'lineups'].filter(Boolean);
    if (!parts.length) return '';
    const s = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} & ${parts.at(-1)}` : parts[0];
    return s[0].toUpperCase() + s.slice(1);
  };
  const matchCols = [
    { h: 'Date' }, { h: 'Home', cls: 'num' }, { h: 'Score', cls: 'c' }, { h: 'Away' },
    { h: 'Maps', hide: 'sm' }, { h: 'Report', cls: 'c', hide: 'sm' },
  ];
  const sizeOf = (m) => (m[11] ? `<span class="dim">${m[11]}</span> · ` : ''); // in a ladder with 2on2 and 3on3 matches
  const matchCells = (m) => {
    const r1 = won(m[8], 'clan1');
    const cls = (r) => (r === 'w' ? 'winner' : r === 'l' ? 'loser' : '');
    const r2 = r1 === 'w' ? 'l' : r1 === 'l' ? 'w' : r1;
    const tip = reportTitle(m[10]);
    return [
      `<span class="dim">${day(m[1])}</span>`,
      clanA(m[2], m[3], cls(r1)),
      `<a class="score" href="${matchUrl(m[0])}">${m[6] == null && m[0] >= NEW_WAR ? 'vs' : `${esc(m[6])}–${esc(m[7])}`}</a>${/noshow/.test(m[8]) ? ' <span class="dim">(no-show)</span>' : ''}`,
      clanA(m[4], m[5], cls(r2)),
      `<span class="maps">${sizeOf(m)}${esc(m[9])}</span>`,
      m[10] ? `<a href="${matchUrl(m[0])}" title="${esc(tip)}" aria-label="${esc(tip)}">✓</a>` : '<span class="dim">—</span>',
    ];
  };

  const fail = (what) => {
    app.innerHTML = frame({ crumbs: `${crumbsBase} › <span>Not found</span>`, title: `<h1>${icon}${what} not found</h1>` })
      + note(`Nothing here has this id. Try the <a href="/search">search</a>.`);
  };

  // ---------- archive home: totals, matches per year, every ladder and cup
  async function homePage() {
    const G = GAMES[game];
    const idx = await get(G.index);
    const T = idx.totals;
    const years = Object.entries(idx.years);
    const span = [...years.map(([y]) => y), ...idx.ladders.flatMap((l) => [l.from, l.to])].filter(Boolean).sort(); // first to last year saved
    const max = Math.max(1, ...years.map(([, n]) => n));
    const tabs = [['ladders', 'Ladders', T.ladders], ...(T.cups ? [['cups', 'Cups', T.cups]] : []), ...(T.clans ? [['clans', 'Top clans']] : [])];
    document.title = `ClanBase — ${G.name}`;

    app.innerHTML = `${frame({
      crumbs: `<a href="/">Home</a> › <span>${G.name}</span>`,
      title: `<h1>${icon}${G.name}</h1>`,
      sub: [span[0] && (span[0] === span[span.length - 1] ? span[0] : `${span[0]}–${span[span.length - 1]}`), plural(T.matches, 'match', 'matches'), plural(T.clans, 'clan'), plural(T.players, 'player')],
      tabs: tabsNav(tabs),
    })}
      <section data-pane="ladders">
        <div class="list"></div>
        ${years.length ? `<h3 class="sec-h">Matches per year</h3>
        <figure class="yc" role="img" aria-label="Matches recovered per year: ${years.map(([y, n]) => `${y}: ${n}`).join(', ')}">
          ${years.map(([y, n]) => `<div class="yc-col"><span class="yc-v">${num(n)}</span><i style="height:${Math.max(1.5, (100 * n) / max)}%"></i><span class="yc-y">${y}</span></div>`).join('')}
        </figure>` : ''}
      </section>
      <section data-pane="cups"></section>
      <section data-pane="clans">
        <h3 class="sec-h">Most matches recovered</h3>
        ${table([{ h: '#', cls: 'c' }, { h: 'Clan' }, { h: 'Tag', hide: 'xs' }, { h: 'Matches', cls: 'num' }],
          idx.top_clans.filter((c) => !goneClan(c[0])).map((c, i) => [`<span class="rank-n">${i + 1}</span>`, `<span class="clan-cell">${clanFlag(c[0], c[3])}${clanA(c[0], c[1])}</span>`, esc(c[2]), num(c[4])]), 'compact')}
        <p class="more-link"><a href="/search">Search all clans »</a></p>
      </section>`;

    // Cups by type (EuroCup, OpenCup, NationsCup, SummerCup), each split by mode, newest first.
    // ?cups=EuroCup#cups shows one type.
    const cupsPane = () => {
      const pane = app.querySelector('[data-pane="cups"]');
      const cups = idx.ladders.filter((l) => l.kind === 'cup');
      const TYPES = ['EuroCup', 'OpenCup', 'NationsCup', 'SummerCup', 'Other'];
      const MODES = [['Default', 'Objective Default'], ['Realism', 'Objective Realism'], ['TDM', 'TDM Default'], ['TDM Realism', 'TDM Realism'], ['Other', 'Other modes']];
      const typeName = (t) => (t === 'Other' ? 'Other cups' : t);
      const n = (t) => cups.filter((c) => !t || c.type === t).length;
      const asked = params.get('cups');
      let cur = TYPES.includes(asked) ? asked : '';
      pane.innerHTML = `
        <nav class="chips" aria-label="Cup type">${['', ...TYPES].filter((t) => n(t)).map((t) =>
          `<a href="${homeUrl(game, t && `cups=${t}`)}#cups" data-type="${t}">${t ? typeName(t) : 'All cups'} <em>${num(n(t))}</em></a>`).join('')}</nav>
        <div class="toolbar"><input class="input" type="search" placeholder="Filter cups…" aria-label="Filter cups"><span class="r dim count"></span></div>
        <div class="list"></div>`;
      const input = pane.querySelector('input.input');
      const cols = [{ h: 'Cup' }, { h: 'Year', cls: 'c' }, { h: 'Matches', cls: 'num' }, { h: 'Rankings', cls: 'num', hide: 'xs' }];
      const row = (l) => [`${gi(game)}${ladderA(l.id, l.name)}`,
        l.year || '<span class="dim">—</span>',
        l.matches ? num(l.matches) : '<span class="dim">0</span>', l.snaps ? num(l.snaps) : '<span class="dim">0</span>'];
      const newest = (a, b) => (b.year || '').localeCompare(a.year || '') || b.id - a.id;
      const draw = () => {
        pane.querySelectorAll('.chips a').forEach((a) => a.classList.toggle('on', a.dataset.type === cur));
        const rows = filterRows(cups.filter((c) => !cur || c.type === cur), input.value, (l) => [l.name, l.series, l.year]);
        pane.querySelector('.count').textContent = plural(rows.length, 'cup');
        pane.querySelector('.list').innerHTML = TYPES.map((t) => {
          const inType = rows.filter((c) => c.type === t);
          if (!inType.length) return '';
          return `<h3 class="sec-h">${typeName(t)}</h3>${MODES.map(([m, label]) => {
            const g = inType.filter((c) => c.mode === m).sort(newest);
            return g.length ? `<h4 class="mode-h">${label} <span class="dim">${num(g.length)}</span></h4>${table(cols, g.map(row), 'compact')}` : '';
          }).join('')}`;
        }).join('') || note('No cup matches that.');
      };
      pane.querySelector('.chips').addEventListener('click', (ev) => {
        const a = ev.target.closest('a[data-type]');
        if (!a) return;
        ev.preventDefault();
        cur = a.dataset.type;
        history.replaceState(null, '', a.getAttribute('href'));
        draw();
      });
      input.addEventListener('input', debounce(draw));
      draw();
    };

    const realism = (l) => (/Real/.test(l.name) ? 1 : 0); // Default ladders before Realism ones
    const byMatches = (a, b) => realism(a) - realism(b) || b.matches - a.matches || b.snaps - a.snaps;
    const regionKey = (l) => (l.region === 'Europe' ? '0' : l.region ? `1${l.region}` : '2'); // Europe's first, then the rest by name
    const ladderTable = (ls) => table([{ h: 'Ladder' }, { h: 'Region', hide: 'xs' }, { h: 'Team size', hide: 'sm' },
      { h: 'Years', cls: 'c', hide: 'sm' }, { h: 'Matches', cls: 'num' }, { h: 'Rankings', cls: 'num', hide: 'xs' }],
    ls.map((l) => [
      `${gi(game)}${ladderA(l.id, l.name)}`, `${flag(l.region)}${esc(l.region || '—')}`, esc(sizes(l.size || '—')),
      l.from ? (l.from === l.to ? l.from : `${l.from}–${l.to.slice(2)}`) : '—',
      l.matches ? num(l.matches) : '<span class="dim">0</span>', l.snaps ? num(l.snaps) : '<span class="dim">0</span>',
    ]), 'compact ladder-list');
    // Everything in one list, by region; in a region the ones first left out (more) after the others
    const mixLaddersHtml = game === 'aa' ? `<h3 class="sec-h" style="margin-top:0">Mix player ladders</h3>${table(
      [{ h: 'Ladder' }, { h: 'Type', hide: 'xs' }, { h: 'Match size', hide: 'sm' }, { h: 'Status', cls: 'c' }],
      [
        [`${gi('aa')}${ladderA('mix-default', 'Objective Default Mix')}`, 'Players (Mix ELO)', '2on2 – 6on6', '<span class="now">Open</span>'],
        [`${gi('aa')}${ladderA('mix-realism', 'Objective Realism Mix')}`, 'Players (Mix ELO)', '2on2 – 6on6', '<span class="now">Open</span>'],
      ], 'compact ladder-list')}<h3 class="sec-h">Clan ladders</h3>` : '';
    app.querySelector('[data-pane="ladders"] .list').innerHTML = mixLaddersHtml + ladderTable(idx.ladders.filter((l) => l.kind === 'ladder')
      .sort((a, b) => regionKey(a).localeCompare(regionKey(b)) || (a.more || 0) - (b.more || 0) || byMatches(a, b)));
    cupsPane();
    wireTabs(tabs, (cur) => window.cbMarkList?.(game, cur));
  }

  // ---------- player mix ladder (Objective Default Mix & Objective Realism Mix)
  async function mixLadderPage(mode) {
    setGame('aa');
    const R = await live(`mix-ladders/${mode}`);
    if (!R) return fail('Ladder');
    const L = R.ladder;
    const otherMode = mode === 'realism' ? 'default' : 'realism';
    const otherLabel = otherMode === 'realism' ? 'Realism Mix' : 'Default Mix';
    document.title = `ClanBase — ${L.name}`;
    const defs = [['ranking', 'Ranking', R.totals.players], ['matches', 'Matches', R.totals.matches], ['rules', 'Info & rules']];

    app.innerHTML = `${frame({
      actions: `<a class="btn-ghost" href="${cbUrl.ladder(`mix-${otherMode}`)}">${otherLabel}</a><a class="btn" href="/mix">Play Mix</a>`,
      crumbs: `${crumbsBase} › <a href="${homeUrl('aa')}#ladders">Ladders</a> › <span>${esc(L.name)}</span>`,
      title: `<h1>${icon}${esc(L.name)}</h1>`,
      sub: ['Player ladder', L.mode_label, '2on2–6on6', plural(R.totals.players, 'player')],
      tabs: tabsNav(defs),
    })}
      <section data-pane="ranking"><div id="ranking"></div></section>
      <section data-pane="matches"><div id="matches"></div></section>
      <section data-pane="rules">${kv([
        ['Type', `Individual player ladder (${esc(L.mode_label)})`],
        ['Eligible matches', 'Finished 2v2–6v6 Mix vs Mix and Mix vs Clan matches (1v1 is unranked; Clan vs Clan counts on clan ladders only).'],
        ['Rating', 'Starts at 1.000 · ELO K = 40 (±20 for equal teams, up to ±40). Team strength is the average Mix ELO of its players.'],
        ['Party queue risk', 'Premade Quick Queue parties carry a +50 effective ELO handicap per extra teammate (+50 duo, +100 trio, +150 4-stack, +200 5-stack), so stacked parties win less and risk losing more ELO against solo players.'],
        ['Quick Queue', 'Blind matchmaking (2v2–5v5), BO1 First to 13, 5-map veto (V2 Rocket Facility, The Bridge, The Hunt, VSUK Abbey, Harbor — Team A bans 1, Team B bans 2, Team A makes the final ban, Team B picks starting side).'],
        ['Map pool', L.maps?.length && esc(L.maps.join(', '))],
      ])}<p style="margin-top:14px"><a class="btn" href="/mix">Join Quick Queue or create a mix »</a></p></section>`;

    // Ranking tab
    const rEl = app.querySelector('#ranking');
    const ranked = (R.players || []).map((p, i) => [p, i + 1]);
    if (!ranked.length) {
      rEl.innerHTML = `${note(`No players are ranked on the ${esc(L.name)} ladder yet. Finish a ranked 2v2+ mix to appear here.`)}<p style="margin-top:12px"><a class="btn" href="/mix">Go to Mix »</a></p>`;
    } else {
      rEl.innerHTML = '<div class="toolbar"><input class="input" type="search" placeholder="Find a player…" aria-label="Find a player"><span class="r dim count"></span></div><div class="list"></div>';
      const input = rEl.querySelector('.input');
      const cols = [
        { h: 'Rank', cls: 'c rk' }, { h: 'Player' }, { h: 'Rating', cls: 'num' },
        { h: WLD, cls: 'c', hide: 'xs' }, { h: 'Win %', cls: 'num', hide: 'sm' }, { h: 'Streak', cls: 'num', hide: 'xs' },
      ];
      const drawRank = () => {
        const shown = filterRows(ranked, input.value, ([p]) => [p.nick, p.country]);
        rEl.querySelector('.count').textContent = plural(shown.length, 'player');
        paged(rEl.querySelector('.list'), cols, shown, { per: 50, cls: 'compact', empty: 'No player matches that.', render: ([p, pos]) => ({
          cls: pos <= 3 ? `r${pos}` : '',
          cells: [
            `<span class="rank-cell">${place(pos, false)}</span>`,
            `<span class="clan-cell">${flag(p.country)}<a href="${cbUrl.player(p.player)}">${esc(p.nick)}</a></span>`,
            `<span class="rating">${rating(p.rating)}</span>`,
            `<span class="rec">${wld(p.w, p.l, p.d)}</span>`,
            pct(p.w, p.l, p.d),
            streak(p.streak),
          ],
        }) });
      };
      input.addEventListener('input', debounce(drawRank));
      drawRank();
    }

    // Matches tab
    const drawMatches = () => {
      const mEl = app.querySelector('#matches');
      const list = R.matches || [];
      if (!list.length) {
        mEl.innerHTML = note(`No ranked ${esc(L.mode_label)} mixes finished yet.`);
        return;
      }
      mEl.innerHTML = '<div class="toolbar"><input class="input" type="search" placeholder="Find a player, clan or map…" aria-label="Find a match"><span class="r dim count"></span></div><div class="list"></div>';
      const input = mEl.querySelector('.input');
      const sideHtml = (clan, team) => (clan
        ? `<span class="clan-cell">${clanFlag(clan.id, clan.country)}${clanA(clan.id, clan.name)}</span>`
        : team.map((p) => `<a href="${cbUrl.player(p.player)}">${esc(p.nick)}</a>`).join(', ') || '<span class="dim">Mix</span>');
      const fmtPts = (d) => (d == null ? '' : `<span class="mx-delta ${d >= 0 ? 'up' : 'dn'}">${d >= 0 ? '+' : '−'}${Math.abs(d)}</span>`);
      const mCols = [{ h: 'Date' }, { h: 'Teams', cls: 'name' }, { h: 'Score', cls: 'c' }, { h: 'Maps', hide: 'sm' }];
      const draw = () => {
        const shown = filterRows(list, input.value, (m) => [
          m.name, m.map_a, m.map_b, m.map_c, m.clan_a?.name, m.clan_b?.name,
          ...m.team_a.map((p) => p.nick), ...m.team_b.map((p) => p.nick),
        ]);
        mEl.querySelector('.count').textContent = plural(shown.length, 'match', 'matches');
        paged(mEl.querySelector('.list'), mCols, shown, { per: 30, cls: 'compact', empty: 'No match matches that.', render: (m) => {
          const maps = [m.map_a, m.map_b, m.map_c].filter(Boolean).join(' / ');
          const sz = m.team_a.length && m.team_b.length ? `${m.team_a.length}v${m.team_b.length}` : m.size ? `${m.size / 2}v${m.size / 2}` : '';
          const tag = m.source === 'queue' ? `Quick ${sz}` : sz;
          const wonA = m.score_a > m.score_b, wonB = m.score_b > m.score_a;
          return [
            `${day(stamp(m.updated))}${tag ? `<br><span class="dim">${esc(tag)}</span>` : ''}`,
            `<span${wonA ? ' class="won"' : ''}>${sideHtml(m.clan_a, m.team_a)}</span> <span class="dim">vs</span> <span${wonB ? ' class="won"' : ''}>${sideHtml(m.clan_b, m.team_b)}</span>`,
            `<a class="score" href="${cbUrl.mix(m.code)}">${m.score_a}–${m.score_b}</a>${m.points_a != null ? `<br>${fmtPts(m.points_a)} <span class="dim">/</span> ${fmtPts(m.points_b)}` : ''}`,
            esc(maps || '—'),
          ];
        } });
      };
      input.addEventListener('input', debounce(draw));
      draw();
    };

    let matchesDrawn = false;
    wireTabs(defs, (cur) => {
      if (cur === 'matches' && !matchesDrawn) { matchesDrawn = true; drawMatches(); }
    });
  }

  // ---------- ladder or cup
  async function ladderPage() {
    const rawId = params.get('id') || '';
    if (rawId === 'mix-default' || rawId === 'mix-realism') return mixLadderPage(rawId.slice(4));
    const id = Number(rawId);
    let L;
    try { L = await get(`l/${id}.json`); } catch { return fail('Ladder'); }
    if (L.merged_into) { location.replace(`${cbUrl.ladder(L.merged_into)}${location.hash}`); return; } // tools/merge_ladders.py
    L.least = L.kind === 'cup' ? new Map() : leastRatings(L);
    if (clansGone.size) { // clans the admin killed are off its rankings and standings (the saved ranks stay as they were)
      L.all = L.all?.filter((r) => !goneClan(r[1]));
      L.snaps.forEach((x) => { x.rows = x.rows.filter((r) => !goneClan(r[1])); });
    }
    setGame(L.game);
    document.title = `ClanBase — ${L.name}`;
    const cup = L.kind === 'cup';
    if (cup) window.cbMarkList?.(game, 'cups');
    const [me, now] = await Promise.all([live('me'), window.cbSite?.open.includes(id) ? live(`ladders/${id}`) : null]);
    addLive(L, now);
    // A clan you lead on this ladder can challenge the others that play; with several, the form lets you pick
    const own = L.now ? (me?.clans || []).filter((c) => c.leader && L.now.has(c.id)) : [];
    L.dare = own.length && ((cid) => {
      if (!L.now.has(cid) || own.some((k) => k.id === cid)) return '';
      const war = (k) => me.wars.find((x) => x.lid === id && [x.c1, x.c2].includes(cid) && [x.c1, x.c2].includes(k.id) && ['challenge', 'accepted'].includes(x.state));
      const free = own.find((k) => !war(k)), w = war(own[0]);
      const [url, what, cls] = free ? [`/challenge?clan=${free.id}&opponent=${cid}&ladder=${id}`, 'Challenge', ''] : [matchUrl(w.id), w.state === 'accepted' ? 'War planned with' : 'You challenged', w.state === 'accepted' ? ' planned' : ' asked'];
      const label = esc(`${what} ${nameNow(cid, L.all.find((r) => r[1] === cid)?.[2] || 'this clan')}`);
      return `<a class="dare${cls}" href="${url}" title="${label}" aria-label="${label}">${SWORDS}</a>`;
    });
    if (L.ones) L.ones = L.ones.filter((r) => !goneClan(r[2]));
    const defs = [['ranking', cup ? 'Standings' : 'Ranking'], ['matches', 'Matches', L.match_total], ...(L.news ? [['news', 'News']] : []), ...(L.ones?.length ? [['ones', 'Number ones']] : []), ['rules', 'Info & rules']];

    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › <a href="${homeUrl(game)}#${cup ? 'cups' : 'ladders'}">${cup ? 'Cups' : 'Ladders'}</a> › <span>${esc(L.name)}</span>`,
      title: `<h1>${icon}${esc(L.name)}</h1>`,
      sub: [L.region && `${flag(L.region)}${esc(L.region)}`, cup ? esc(L.series || 'Cup') : 'Ladder', L.size && esc(sizes(L.size)), L.started && `Started ${esc(L.started)}`],
      tabs: tabsNav(defs),
    })}
      <section data-pane="ranking">${firstThree(L)}<div id="ranking"></div>${topScorers(L)}</section>
      <section data-pane="matches"><div id="matches"></div></section>
      ${L.news ? '<section data-pane="news"><p class="dim">Loading…</p></section>' : ''}
      ${L.ones?.length ? `<section data-pane="ones">${numberOnes(L)}</section>` : ''}
      <section data-pane="rules">${rulesPane(L)}</section>`;

    rankingPane(L, app.querySelector('#ranking'));
    let matchesDrawn = false, newsDrawn = false;
    wireTabs(defs, (cur) => {
      if (cur === 'news' && !newsDrawn) { newsDrawn = true; newsPane(L, app.querySelector('[data-pane="news"]')); }
      if (cur === 'matches' && !matchesDrawn) { matchesDrawn = true; matchesPane(L, app.querySelector('#matches')); }
    });
  }

  // A cup's first three. top: [place, clan id, name, country], two clans when they shared a place (tools/cup_facts.py)
  const firstThree = (L) => {
    const top = (L.top || []).filter((r) => !goneClan(r[1]));
    return top.length ? `<ol class="first-three">${top.map((r) => `<li><img src="${cbImg(['smallcup.gif', 'smallcup_silver.gif', 'smallcup_bronze.gif'][r[0] - 1])}" alt="${['1st', '2nd', '3rd'][r[0] - 1]}">
      ${clanFlag(r[1], r[3])}${r[1] ? `<a href="${cbUrl.clan(r[1])}">${esc(nameNow(r[1], r[2]))}</a>` : esc(r[2])}</li>`).join('')}</ol>` : '';
  };

  // The cup's news, newest first: [day, headline, author, player page, country, match it reports on, a line about a final]
  async function newsPane(L, el) {
    const rows = await get(`n/${L.id}.json`).catch(() => []);
    el.innerHTML = rows.length ? `<ul class="cup-news">${rows.map(([d, title, nick, pl, land, wid, line]) => `<li>
      <time>${d ? day(d) : ''}</time>
      <div>${wid ? `<a href="${cbUrl.match(wid)}">${esc(title)}</a>` : `<b>${esc(title)}</b>`}${nick ? ` <small>by ${posterA(nick, pl, land)}</small>` : ''}${line ? `<p>${esc(line)}</p>` : ''}</div>
    </li>`).join('')}</ul>` : note('The news could not be read.');
  }

  // The cup's best players as ClanBase counted them; rows: [nick, player page, country, clan id, clan, per map, total, maps]
  const topScorers = (L) => (L.scorers ? `<h3 class="sec-h">Top scorers</h3>${table([{ h: '', cls: 'c rk' }, { h: 'Player' }, { h: 'Clan', cls: 'name' },
    { h: 'Per map', cls: 'num' }, { h: L.scorers.what === 'kills' ? 'Kills' : 'Frags', cls: 'num' }, { h: 'Maps', cls: 'num', hide: 'xs' }],
    L.scorers.rows.map((r, i) => [`<span class="rank-n">${i + 1}</span>`, posterA(r[0], r[1], r[2]), r[3] ? clanA(r[3], r[4]) : esc(r[4]), r[5].toFixed(1), num(r[6]), num(r[7])]), 'compact')}` : '');

  // Everyone who was number one for over a week: [from, until, clan id, name, country, how it ended, by whom (id, name), match, size]
  const numberOnes = (L) => {
    const days = (r) => (r[1] ? plural(Math.round((new Date(r[1]) - new Date(r[0])) / 864e5), 'day') : '<span class="dim">—</span>');
    const end = (r) => (r[5] === 'beaten' ? `${r[8] ? `<a href="${cbUrl.match(r[8])}">Beaten</a>` : 'Beaten'}${r[7] ? ` by ${r[6] ? clanA(r[6], r[7]) : esc(r[7])}` : ''}`
      : { ignored: 'Ignored a challenge', hibernated: 'Went into hibernation', resigned: 'Resigned when challenged' }[r[5]] || '<span class="dim">—</span>');
    const ended = L.ones.some((r) => r[5]);
    return `<p class="dim small">Clans that were number one for more than a week.</p>${table([{ h: 'Clan', cls: 'name' }, ...(L.ones[0].length > 9 ? [{ h: 'Size', cls: 'c' }] : []), { h: 'From' }, { h: 'Until', hide: 'sm' }, { h: 'For', cls: 'num' }, ...(ended ? [{ h: 'How it ended', hide: 'xs' }] : [])],
      L.ones.map((r) => [`<span class="clan-cell">${clanFlag(r[2], r[4])}${r[2] ? clanA(r[2], r[3]) : esc(r[3])}</span>`, ...(r.length > 9 ? [r[9]] : []), day(r[0]), day(r[1]), days(r), ...(ended ? [end(r)] : [])]), 'compact')}`;
  };

  // Puts the live league into an open ladder: clans that are back or new take their place in "All
  // clans" by their rating now, and their wars are listed under this year's matches.
  function addLive(L, R) {
    if (!R) return;
    const old = new Map(L.all.map((r) => [r[1], r]));
    L.map_pool = R.ladder.maps;
    L.now = new Set(R.clans.filter((c) => c.active).map((c) => c.id)); // run by someone, so they can be challenged
    R.clans.forEach((c) => {
      const o = old.get(c.id) || [];
      const row = [null, c.id, c.name, c.tag, c.country, c.rating, c.w, c.l, c.d, c.streak, null, null, null, null, o[14], o[15]];
      L.all = L.all.filter((r) => r[1] !== c.id);
      const at = L.all.findIndex((r) => (r[5] ?? L.least.get(r[1]) ?? Infinity) < c.rating);
      L.all.splice(at < 0 ? L.all.length : at, 0, row);
    });
    L.live = R.wars.map((w) => {
      const done = w.state === 'final';
      const [s1, s2] = done ? warScore(w) : [null, null];
      return [w.id, warDate(w), w.c1, w.n1, w.c2, w.n2, s1, s2, done ? `${['draw', 'clan1', 'clan2'][w.result]}${w.noshow ? ' (noshow)' : ''}` : '', [w.map1, w.map2].filter(Boolean).join(' / '), 0, L.snaps.some((s) => s.size) ? `${w.size}on${w.size}` : null];
    });
    L.match_total += L.live.length;
  }

  // ClanBase hid the rating of number 1, so a clan last saved there has none: clan -> the lowest it can have been, which is
  // what number 2 had in the last ranking it topped. A few on a merged ladder have a lower place than that: what the clan
  // under them has, so the list stays in order.
  function leastRatings(L) {
    const all = L.all || [], out = new Map();
    const near = (i, step) => { let k = i + step; while (all[k] && all[k][5] == null) k += step; return all[k]?.[5]; };
    all.forEach((r, i) => {
      if (r[5] != null) return;
      const top = L.snaps.filter((x) => x.rows.some((y) => y[1] === r[1] && y[0] === 1 && y[5] == null)).sort((a, b) => b.t.localeCompare(a.t))[0];
      const second = top?.rows.find((y) => y[0] === 2 && y[5] != null)?.[5];
      if (second != null) out.set(r[1], second > (near(i, -1) ?? Infinity) ? near(i, 1) ?? second : second);
    });
    return out;
  }

  let onlyReclaimed = false; // kept when the page is drawn again with today's answers
  function rankingPane(L, el) {
    if (!L.snaps.length) {
      el.innerHTML = note(`${L.knockout ? 'A knock-out cup, without groups.' : 'No ranking page for this one was saved.'} Its matches are under <a href="#matches">Matches</a>.`);
      return;
    }
    const snaps = L.snaps.slice().reverse();
    // No date picker or search above it, by request: a ladder shows its All clans list, a cup its last saved standings.
    // Above a ladder is only the choice to see just the clans someone runs again, by request
    const sel = { value: L.all && L.all.length ? 'all' : '0' };
    const reclaimed = (r) => !!clansNow.get(r[1])?.led || !!L.now?.has(r[1]);
    const back = L.kind !== 'cup' && sel.value === 'all' ? L.all.filter(reclaimed).length : 0;
    el.innerHTML = `${back ? `<div class="toolbar"><span class="seg"><a href="#ranking" data-only="">All clans</a><a href="#ranking" data-only="1" title="Clans someone runs again">Reclaimed ${num(back)}</a></span></div>` : ''}<div class="list"></div>`;
    const input = { value: '' };
    // rows: [rank, cid, name, tag, country, rating, w, l, d, streak, act30, nr1, group, rounds, cupIcon, cupTitle]
    const cols = [
      { h: 'Rank', cls: 'c rk' }, { h: 'Clan' }, { h: 'Rating', cls: 'num' }, { h: WLD, cls: 'c', hide: 'xs' }, { h: 'Win %', cls: 'num', hide: 'sm' },
      { h: 'Streak', cls: 'num', hide: 'xs' }, { h: '30 days', cls: 'num', hide: 'sm' }, { h: 'Nr 1 since', hide: 'sm' },
    ];
    const rankRow = (r, rankHtml, pos) => ({
      cls: pos && pos <= 3 ? `r${pos}` : '',
      cells: [
        `<span class="rank-cell">${rankHtml}</span>`,
        `<span class="clan-cell">${clanFlag(r[1], r[4])}${rankedA(r)}</span>`,
        `<span class="rating">${rating(r[5])}</span>`, `<span class="rec">${wld(r[6], r[7], r[8])}</span>`, pct(r[6], r[7], r[8]),
        streak(r[9]), r[10] == null ? '<span class="dim">—</span>' : num(r[10]), r[11] ? day(r[11]) : '<span class="dim">—</span>',
      ],
    });

    const draw = () => {
      if (sel.value === 'all' || sel.value === 'now') {
        // Every clan ever saved in this ladder, once, at its last saved rating, ranked together:
        // the ladder as if every clan were back from hibernation.
        const qq = input.value.trim().toLowerCase();
        const rows = L.all.map((r, k) => [r, k + 1]).filter(([r]) => sel.value === 'all' || L.now.has(r[1])).filter(([r]) => !(back && onlyReclaimed) || reclaimed(r)).filter(([r]) => !qq || [r[2], r[3], nameNow(r[1])].some((v) => v && String(v).toLowerCase().includes(qq)));
        paged(el.querySelector('.list'), [
          { h: 'Rank', cls: 'c rk' }, { h: 'Clan' }, { h: 'Rating', cls: 'num' }, { h: WLD, cls: 'c', hide: 'xs' }, { h: 'Win %', cls: 'num', hide: 'sm' },
          { h: 'Streak', cls: 'num', hide: 'xs' }, ...(L.dare ? [{ h: '', cls: 'c dares' }] : []),
        ], rows, { per: 50, cls: 'compact', render: ([r, pos]) => ({ cls: pos <= 3 ? `r${pos}` : '', cells: [
          `<span class="rank-cell">${place(pos, L.kind === 'cup')}</span>`,
          `<span class="clan-cell">${clanFlag(r[1], r[4])}${rankedA(r)}</span>`,
          r[5] == null && L.least.has(r[1]) ? `<span class="rating" title="At least ${rating(L.least.get(r[1]))}: ClanBase hid the rating of number 1">${rating(L.least.get(r[1]))}</span>` : `<span class="rating">${rating(r[5])}</span>`, `<span class="rec">${wld(r[6], r[7], r[8])}</span>`, pct(r[6], r[7], r[8]),
          streak(r[9]), ...(L.dare ? [L.dare(r[1])] : []),
        ] }) });
        return;
      }
      const i = Number(sel.value);
      const snap = snaps[i];
      const q = input.value;
      const qq = q.trim().toLowerCase();
      const match = (r) => !qq || [r[2], r[3], nameNow(r[1])].some((v) => v && String(v).toLowerCase().includes(qq));

      if (snap.rows.some((r) => r[12] || r[13])) { // cup group stage: a table for each group, side by side where there is room
        const groups = new Map();
        snap.rows.filter(match).forEach((r) => { const g = String(r[12] || ''); groups.set(g, [...(groups.get(g) || []), r]); });
        const rounds = snap.rows.some((r) => r[13]); // many pages didn't have them
        const cols = [{ h: 'Rank', cls: 'c rk' }, { h: 'Clan', cls: 'name' }, { h: WLD, cls: 'c' }, ...(rounds ? [{ h: 'Rounds', cls: 'c rounds-n' }] : [])];
        el.querySelector('.list').innerHTML = `<div class="groups">${[...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([g, rows]) => `<section><h3 class="sec-h">${g ? `Group ${esc(g)}` : 'No group'}</h3>
          ${table(cols, rows.sort((a, b) => a[0] - b[0]).map((r) => ({ cls: r[0] === 1 ? 'r1' : '', cells: [`<span class="rank-n">${r[0]}</span>`, `<span class="clan-cell">${clanFlag(r[1], r[4])}${rankedA(r)}</span>`,
            `<span class="rec">${wld(r[6], r[7], r[8])}</span>`, ...(rounds ? [esc(r[13] || '—')] : [])] })), 'compact')}</section>`).join('')}</div>`;
        if (!groups.size) el.querySelector('.list').innerHTML = note('No clan matches that.');
        return;
      }

      // Every clan in one ranking by rating, which is how ClanBase ranked: where ClanBase's
      // hibernation list was saved, those clans are ranked in with the rest. A clan rated above
      // or below the part of the ranking that was saved can't be given an exact place.
      const active = snap.rows;
      const seen = new Set(active.map((r) => r[1]));
      const extra = snap.hyb ? snap.hyb.rows.filter((r) => !seen.has(r[1])) : [];
      const ranks = active.map((r) => r[0]).filter(Boolean);
      const firstRank = ranks.length ? Math.min(...ranks) : 1;
      const lastRank = ranks.length ? Math.max(...ranks) : 0;
      let prevKey = Infinity;
      const items = active.map((r) => {
        const key = r[5] ?? (r[0] === 1 ? Infinity : prevKey); // rank 1's rating was hidden
        prevKey = key;
        return { r, extra: false, key };
      }).concat(extra.map((r) => ({ r, extra: true, key: r[5] ?? -Infinity })));
      items.sort((x, y) => y.key - x.key || x.extra - y.extra || (x.r[0] || 0) - (y.r[0] || 0));
      const topKey = active.length && firstRank > 1 ? items.find((m) => !m.extra).key : Infinity;
      const bottomKey = active.length && lastRank >= 40 ? items.filter((m) => !m.extra).pop().key : -Infinity;
      let lastActive = active.length ? 0 : null;
      let added = 0;
      items.forEach((m) => {
        if (!m.extra) { m.pos = m.r[0] + added; lastActive = m.r[0]; return; }
        m.zone = m.key > topKey ? 'above' : m.key < bottomKey ? 'below' : 'in';
        if (m.zone === 'in' && lastActive !== null) m.pos = lastActive + added + 1;
        added += 1;
      });
      const above = items.filter((m) => m.zone === 'above');
      const below = items.filter((m) => m.zone === 'below');
      const middle = items.filter((m) => !m.extra || m.zone === 'in');
      const ordered = [
        ...above, ...(above.length ? [{ divider: `↑ Ranks 1–${firstRank - 1} weren’t saved for this date, so the clans above can’t be placed exactly.` }] : []),
        ...middle,
        ...(below.length ? [{ divider: `↓ Rated lower than the last saved rank. The rest of the ranking wasn’t saved, so these clans can’t be placed exactly.` }] : []), ...below,
      ];
      const shown = ordered.filter((m) => (m.divider ? !qq : match(m.r)));
      paged(el.querySelector('.list'), cols, shown.map((m) => (m.divider ? { divider: m.divider }
        : rankRow(m.r, m.pos ? place(m.pos, L.kind === 'cup') : '<span class="rank-n">·</span>', m.pos))),
      { per: 50, cls: 'compact' });
    };
    const pick = () => el.querySelectorAll('[data-only]').forEach((a) => {
      a.classList.toggle('on', !!a.dataset.only === onlyReclaimed);
      a.setAttribute('aria-current', !!a.dataset.only === onlyReclaimed);
    });
    el.querySelectorAll('[data-only]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); onlyReclaimed = !!a.dataset.only; pick(); draw(); }));
    pick();
    draw();
  }

  function matchesPane(L, el) {
    const now = L.live || [];
    const years = [...new Set([...now.map((m) => m[1].slice(0, 4)), ...Object.keys(L.match_years).reverse()])];
    if (!L.match_total) { el.innerHTML = note('No matches from this one turned up in the saved clan pages.'); return; }
    if (L.match_total - now.length > Object.values(L.match_years).reduce((a, b) => a + b, 0)) years.push('undated');
    const ry = { ...(L.report_years || {}) };
    now.forEach((m) => { if (m[10]) { const y = m[1].slice(0, 4); ry[y] = (ry[y] || 0) + 1; } });
    const reportTotal = Object.values(ry).reduce((a, b) => a + b, 0);
    el.innerHTML = `
      <div class="toolbar">
        <span class="seg years"></span>
        ${reportTotal ? `<span class="seg"><a href="#matches" data-rep="" class="on" aria-current="true">All</a><a href="#matches" data-rep="1" title="Only matches with a written report or comments">With reports <small>${num(reportTotal)}</small></a></span>` : ''}
        <input class="input" type="search" placeholder="Find a clan…" aria-label="Find a clan">
        <span class="r dim count"></span>
      </div><div class="list"><p class="dim">Loading…</p></div>`;
    const input = el.querySelector('.input'), yearsEl = el.querySelector('.seg.years');
    let rows = [], curYear = years[0], onlyReports = false, seq = 0;
    const drawYears = () => {
      const list = onlyReports ? years.filter((y) => ry[y]) : years;
      yearsEl.innerHTML = list.map((y) => `<a href="#matches" data-y="${y}"${y === curYear ? ' class="on"' : ''}>${y === 'undated' ? 'No date' : y}${onlyReports ? ` <small>${num(ry[y])}</small>` : ''}</a>`).join('');
      yearsEl.querySelectorAll('[data-y]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); load(a.dataset.y); }));
    };
    const draw = () => {
      const base = onlyReports ? rows.filter((m) => m[10]) : rows;
      const shown = filterRows(base, input.value, (m) => [m[3], m[5], nameNow(m[2]), nameNow(m[4])]);
      el.querySelector('.count').textContent = plural(shown.length, 'match', 'matches');
      paged(el.querySelector('.list'), matchCols, shown, { render: matchCells, empty: onlyReports ? 'No matches with reports or comments match that.' : undefined });
    };
    const load = async (y) => {
      const my = ++seq;
      curYear = y;
      drawYears();
      const loaded = now.filter((m) => m[1].startsWith(y)).concat(y === 'undated' || L.match_years[y] ? await get(`lm/${L.id}-${y}.json`) : [])
        .filter((m) => !goneClan(m[2]) && !goneClan(m[4]));
      if (my !== seq) return;
      rows = loaded;
      draw();
    };
    el.querySelectorAll('[data-rep]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      const next = !!a.dataset.rep;
      if (next === onlyReports) return;
      onlyReports = next;
      el.querySelectorAll('[data-rep]').forEach((x) => {
        x.classList.toggle('on', !!x.dataset.rep === onlyReports);
        x.setAttribute('aria-current', !!x.dataset.rep === onlyReports);
      });
      if (onlyReports && !ry[curYear]) {
        const first = years.find((y) => ry[y]);
        if (first) return load(first);
      }
      drawYears();
      draw();
    }));
    input.addEventListener('input', debounce(draw));
    load(years[0]);
  }

  function rulesPane(L) {
    const chapters = Object.entries(L.chapters || {});
    const maxMap = L.top_maps.length ? L.top_maps[0][1] : 1;
    const info = [
      ['Clans', L.clans != null && `${num(L.clans)}${L.active != null ? ` <span class="dim">· ${num(L.active)} active when last saved</span>` : ''}`],
      ['Supervisors', L.sups.length && L.sups.map((s) => esc(s.nick)).join(', ')],
      ['IRC', L.irc && esc(L.irc)],
      ['Saved', L.first && `${day(L.first)} – ${day(L.last)}`],
      ['Snapshots', L.first && L.snaps.length && plural(L.snaps.length, 'ranking page')],
    ];
    const parts = info.some(([, v]) => v) ? [kv(info)] : [];
    if (L.map_pool.length || L.settings.length || L.top_maps.length) {
      parts.push(`<div class="two-col">
        <section><h3 class="sec-h">Settings</h3>${kv([
          ['Map pool', L.map_pool.length && esc(L.map_pool.join(', '))],
          ['Server', L.settings.length && `<code class="cvars">${L.settings.map(esc).join('<br>')}</code>`],
          ['Pool changes', L.map_pools.length > 1 && L.map_pools.map((p) => `${day(p.from)}: ${esc(p.maps.join(', '))}`).join('<br>')],
        ]) || note('No settings were saved.')}</section>
        <section><h3 class="sec-h">Most played maps</h3>${L.top_maps.length ? `<ul class="bars">${L.top_maps.map(([m, n]) => `<li><span>${esc(m)}</span><span class="bar"><i style="width:${(100 * n) / maxMap}%"></i></span><span class="num">${num(n)}</span></li>`).join('')}</ul>
          <p class="dim small">Counted from the map names clans typed into their match reports.</p>` : note('No map names recovered.')}</section>
      </div>`);
    }
    if (chapters.length) {
      parts.push(`<h3 class="sec-h">Rules</h3><div class="chapters">${chapters.map(([h, ps]) => `<section><h4>${esc(h)}</h4>${ps.map((p) => `<p>${esc(p)}</p>`).join('')}</section>`).join('')}</div>`);
    }
    return parts.join('') || note('No rules page for this one was saved.');
  }

  // The sections of a clan's member list: its own once someone changed them here (backend/clans.js), else those of its last
  // saved page, numbered ones first. of(ids) is the section of whoever has these ids, '' for none
  const sectionsOf = (C, T) => {
    const key = (p) => `${p[8] ?? ''}|${p[3] ?? ''}`; // [pid, nick, country, squad, leader, status, first, last, squadNo, since, trustee, onLatestPage]
    const was = new Map(), old = new Map();
    (C?.roster || []).forEach((p) => {
      const k = key(p);
      was.set(p[0] || `nick:${p[1]}`, k);
      if (p[11] && k !== '|' && !old.has(k)) old.set(k, { key: k, no: p[8] ?? 1e9, name: `${p[8] ? `${p[8]}. ` : ''}${p[3] || 'Members'}` });
    });
    const list = T?.sections || [...old.values()].sort((a, b) => a.no - b.no);
    // Whoever is in none of them is under Members: the clan's own section of that name (its key stays when it's renamed); else, when its
    // last page had everyone in one section, in that one, unless it says it's for some only; else one the page adds
    const [only] = old.size === 1 && !C.roster.some((p) => p[11] && key(p) === '|') ? old.keys() : [];
    const forSome = /legend(s|z|\(|ary mem)|honor|active|retired|hibernat|management|leader|hall of fame|cup|\boc\b|\bcod\b|c\.o\.d/i;
    const home = (list.find((x) => /^\d*\|\s*members\s*$/i.test(x.key)) || list.find((x) => /^\s*members\s*$/i.test(x.name))
      || list.find((x) => x.key === only && !forSome.test(only)))?.key || '';
    return { list, home, of: (ids) => {
      const k = ids.map((x) => T?.placed?.[x]).find((x) => x != null) ?? ids.map((x) => was.get(x)).find((x) => x);
      return list.some((x) => x.key === k) ? k : home;
    } };
  };

  // The awards with a GIF, best first
  const PLACES = { 'smallcup.gif': '1st', 'smallcup_silver.gif': '2nd', 'smallcup_bronze.gif': '3rd', 'cup2.gif': '1st, second league', 'cup3.gif': '1st, third league',
    'cup4.gif': '1st, fourth league', 'ladder1.gif': '1st', 'ladder2.gif': '2nd', 'ladder3.gif': '3rd' };
  // Awards by importance, by request: EuroCup, NationsCup, OpenCup, SummerCup, then hosted and other cups, then ladders.
  // In each, gold before silver before bronze (the premier league before the lower ones), the newest first.
  const CUP_SERIES = [/euro ?cup|\bEC\b/i, /nations? ?cup|nations?\b|\bNC\b/i, /open ?cup|\bOC\b|cup (?:spring|fall)|(?:spring|fall) ?'?\d/i, /summer/i];
  const awardKind = (gif, name = '') => {
    if (/ladder$/i.test(name) || /^ladder/.test(gif || '')) return CUP_SERIES.length + 1;
    const k = /hosted|#\d/i.test(name) ? -1 : CUP_SERIES.findIndex((rx) => rx.test(name));
    return k < 0 ? CUP_SERIES.length : k;
  };
  const placeOf = (gif) => ((i) => (i < 0 ? 99 : i))(Object.keys(PLACES).indexOf(gif));
  // a, b: [GIF, league, name, ladder or cup, date], as clans' pages have them
  const byImportance = (a, b) => awardKind(a[0], a[2]) - awardKind(b[0], b[2]) || placeOf(a[0]) - placeOf(b[0])
    || (b[1] === 'Premier') - (a[1] === 'Premier') || String(b[4] || '').localeCompare(String(a[4] || ''));
  const otherGame = (a) => !a[3] && (!/MoH|Medal of Honor|\bObj|Deathmatch|\bTDM (Default|Realism)/i.test(a[2]) || /\b(UT|Q[234]|QL|CoD|CS|SoF|BF|DoD|HL)/i.test(a[2])); // as in backend/extract.mjs

  // ---------- clan: laid out like ClanBase's own clan pages (claninfo.php), where Home,
  // Matches and Awards were separate pages
  async function clanPage() {
    const id = Number(params.get('id'));
    const view = ['matches', 'awards', 'log'].includes(params.get('view')) ? params.get('view') : 'home';
    // T: the clan in the live league (backend/clans.js show), null when it isn't back
    const fresh = id >= NEW_CLAN; // registered here, so never on ClanBase
    const asked = live(`clans/${id}`, fresh || clansNow.has(id) ? undefined : 'null'); // hardly any other clan is known there
    const [A, all] = await Promise.all([fresh ? null : clanShard(id), get('ladders.json')]); // all: lid -> [name, kind, game]
    if (A?.merged_into) { // an account merged into another clan: open that clan
      location.replace(`${cbUrl.clan(A.merged_into, view)}${params.get('ladder') ? `?ladder=${encodeURIComponent(params.get('ladder'))}${params.get('reports') === '1' ? '&reports=1' : ''}` : ''}`);
      return;
    }
    if (goneClan(id)) return fail('Clan'); // the admin killed it (an account merged into another clan still opens that one)
    const [me, T] = await Promise.all([live('me'), asked]);
    if (!A && !T) return fail('Clan');
    const C = A ? { ...A, ...(T ? { name: T.clan.name, tag: T.clan.tag, country: T.clan.country } : {}) } : { ...T.clan, // (its leaders can rename an old one)
      games: ['aa'], matches: [], awards: [], roster: [], ladders: [] };
    setGame((C.games || [])[0]);
    const lname = new Map(Object.entries(all).map(([lid, l]) => [Number(lid), l[0]]));
    const lgame = (lid) => (all[lid] || [])[2];
    // [wid, date, lid, opp, oppName, myScore, oppScore, res, maps], the new wars before ClanBase's
    const ms = (T?.wars || []).filter((w) => w.state === 'final').map((w) => {
      const [us, them] = w.c1 === id ? [0, 1] : [1, 0], sc = warScore(w);
      return [w.id, warDate(w), w.lid, [w.c1, w.c2][them], [w.n1, w.n2][them], sc[us], sc[them], !w.result ? 'd' : w.result === us + 1 ? 'w' : 'l',
        w.noshow ? 'no-show' : `${w.map1} / ${w.map2}`, w.points == null ? null : us ? -w.points : w.points, null, T.open[w.lid]?.max <= 3 ? `${w.size}on${w.size}` : null];
    }).concat(C.matches).filter((m) => !goneClan(m[3]));
    const ladderKey = (m) => String(m[2] ?? m[10]);
    const stTotal = (st) => (st && st[5] != null ? (st[5] || 0) + (st[6] || 0) + (st[7] || 0) : null);
    const standing = new Map(C.ladders.map((l) => [String(l[0]), l]));
    (T?.ladders || []).forEach((l) => { const o = standing.get(String(l.lid)); standing.set(String(l.lid), [l.lid, o?.[1] || lname.get(l.lid), o?.[2], o?.[3], l.rating, l.w, l.l, l.d]); }); // where it stands now
    const groups = new Map();
    ms.forEach((m) => {
      const k = ladderKey(m);
      if (!groups.has(k)) groups.set(k, { key: k, lid: m[2], name: m[2] ? lname.get(m[2]) || `Ladder #${m[2]}` : m[10], list: [] });
      groups.get(k).list.push(m);
    });
    standing.forEach((l) => { if (!groups.has(String(l[0]))) groups.set(String(l[0]), { key: String(l[0]), lid: l[0], name: l[1], list: [] }); });
    const totalPlayed = [...groups.values()].reduce((n, g) => n + Math.max(g.list.length, stTotal(standing.get(g.key)) || 0), 0);
    const F = T?.clan.facts || {}; // what its leader put on the page, or took off it
    const homepage = C.home && /^(https?:\/\/)?[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(C.home) && C.home.replace(/^https?:\/\//i, '').replace(/\/$/, '');
    // Its places elsewhere, as buttons. ClanBase's old homepages are long gone, or someone else's by now: theirs opens the copy
    // the Wayback Machine saved around the time the clan last changed its page. IRC has nothing to open: it shows the channel, and copies it
    const irc = F.irc ?? C.irc, year = /\b(20\d\d)\b/.exec(C.modified || '')?.[1] || 2007;
    const places = () => (F.discord ? linkButton('Discord', F.discord) : '') + (F.youtube ? linkButton('YouTube', F.youtube) : '')
      + (F.site ? linkButton('Website', F.site, F.site.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')) : F.site == null && homepage ? linkButton('Website', `https://web.archive.org/web/${year}/http://${homepage}`, `${homepage}, as saved by the Wayback Machine`) : '')
      + (irc ? `<button class="btn-ghost logo irc" data-copy="${esc(irc)}" title="IRC: ${esc(irc)}" aria-label="IRC: ${esc(irc)}">${LOGOS.IRC}</button>` : '');
    document.title = `ClanBase — ${C.name}${view === 'home' ? '' : ` ${view}`}`;
    const tab = (v, label, n) => `<a href="${cbUrl.clan(id, v)}"${v === view ? ' class="on"' : ''}>${label}${n ? ` <em>${num(n)}</em>` : ''}</a>`;
    const top = (name, actions = '') => frame({
      crumbs: `<a href="/">Home</a> › <a href="/search">Clans &amp; players</a> › ${view === 'home' ? `<span>${esc(name)}</span>` : `<a href="${cbUrl.clan(id)}">${esc(name)}</a> › <span>${{ awards: 'Awards', matches: 'Matches', log: 'Log' }[view]}</span>`}`,
      title: `<h1 class="name">${flag(C.country)}<span>${esc(name)}${view === 'home' ? '' : ` ${view}`}${cup(id)}</span>${C.tag?.trim() && C.tag.trim().toLowerCase() !== name.trim().toLowerCase() ? `<small class="clan-tag" title="Tag">${esc(C.tag.trim())}</small>` : ''}${[[T?.clan.killed, 'No longer active'], [C.solo, '1on1 account', 'One player’s own account']].filter((x) => x[0]).map(([, what, why = '']) => `<small class="clan-tag" title="${esc(why)}">${esc(what)}</small>`).join('')}${gameIcons(C.games)}</h1>`,
      actions: ((at) => at && `<span class="logos">${at}</span>`)(places()) + actions,
      tabs: `<nav class="tabs">${tab('home', 'Home')}${tab('matches', 'Matches', totalPlayed)}${fresh ? '' : tab('awards', 'Awards', C.awards.length)}${C.log ? tab('log', 'Log', C.log) : ''}</nav>`,
    });
    const head = top(C.name);
    // [icon, league, competition, lid, first seen]; by the name its cup or ladder has here, unless the saved one says which league it was
    const awardA = (a, name = (n) => n) => { const n = name((a[3] && !/^\w+ league /.test(a[2]) && lname.get(a[3])) || a[2]); return a[3] ? ladderA(a[3], n) : esc(n); };
    const short = (n) => n.replace(/^MoHAA (?!Cup)/, ''); // on Home, where there is little room
    // The best n of them, for on Home: those for Medal of Honor before other games' (national teams have those), then by importance (byImportance), and the same
    // one once. Those without a GIF are under Awards only
    const bestAwards = (n) => {
      const won = C.awards.filter((a) => PLACES[a[0]]);
      won.sort((a, b) => otherGame(a) - otherGame(b) || byImportance(a, b));
      const rows = [...new Map(won.map((a) => [`${a[0]} ${awardA(a)}`, a])).entries()].map(([, a]) => a).slice(0, n);
      return rows.length && `<h3 class="sec-h">Awards <small>${C.awards.length}</small>${C.awards.length > rows.length ? `<a class="r" href="${cbUrl.clan(id, 'awards')}">All awards »</a>` : ''}</h3>
        <ul class="facts">${rows.map((a) => `<li title="${PLACES[a[0]]}"><img class="cb-icon" src="${esc(cbImg(a[0]))}" alt="${PLACES[a[0]]}"><span>${awardA(a, short)}</span></li>`).join('')}</ul>`;
    };
    // An old clan nobody runs: its members can take it over
    const wayBack = (now = T) => { if (!fresh && !C.solo && !now?.members.some((m) => m.leader)) window.cbTakeOver?.(me, id, C, C.name, now).catch(() => {}); };

    if (view === 'log') {
      // ClanBase's clan log: [date, icon, entry html (built by the export, players linked)]
      const entries = C.log ? await get(`log/${id}.json`) : [];
      app.innerHTML = `${head}
        ${entries.length ? `${logBox('Find a player or ladder…')}
          <p class="dim small">Merged from every saved copy of this clan’s log.</p>` : note('No log was saved for this clan.')}`;
      if (entries.length) drawLog(entries, 100);
      wayBack();
      return;
    }

    if (view === 'awards') {
      app.innerHTML = `${head}
        <h3 class="sec-h">ClanBase Awards</h3>
        ${C.awards.length ? `${table([{ h: 'Place' }, { h: 'League' }, { h: 'Competition' }, { h: 'Date', cls: 'num' }],
          // ladders have no leagues; a[5]: the place, '1st' (from the export, else from the GIF)
          C.awards.slice().sort((a, b) => otherGame(a) - otherGame(b) || byImportance(a, b)).map((a) => [
            `<span class="place">${a[0] ? `<img class="cb-icon" src="${esc(cbImg(a[0]))}" alt="">` : '<i class="cb-icon"></i>'}${esc(a[5] || (PLACES[a[0]] || '').split(',')[0] || '')}</span>`,
            awardKind(a[0], a[2]) > CUP_SERIES.length ? '<span class="dim">—</span>' : esc(a[1]),
            awardA(a), day(a[4])]), 'compact awards')}
          <p class="dim small">Dates are when a saved page first lists the award.</p>` : note('No awards recovered.')}`;
      wayBack();
      return;
    }

    if (view === 'matches') {
      // [wid, date, lid, opp, oppName, myScore, oppScore, res, maps, points, ladderName]: ScrimBase
      // matches (forte) have no match page or ClanBase ladder, so m[10] names the ladder
      const pts = (n) => (n == null ? '<span class="dim">—</span>' : `<span class="delta ${n >= 0 ? 'up' : 'dn'}">${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n)}</span>`);
      const repOf = (m) => (m[0] && C.reports?.[m[0]]) || 0;
      const matchRow = (m) => {
        const rep = repOf(m), tip = reportTitle(rep);
        return [
          `<span class="dim">${day(m[1])}</span>`, clanA(m[3], m[4]),
          `<span class="maps">${sizeOf(m)}${esc(m[8])}</span>`,
          m[0] ? `<a class="score" href="${matchUrl(m[0])}">${esc(m[5])}–${esc(m[6])}</a>` : `<span class="score">${esc(m[5])}–${esc(m[6])}</span>`, resLabel[m[7]],
          pts(m[9]),
          rep ? `<a href="${matchUrl(m[0])}" title="${esc(tip)}" aria-label="${esc(tip)}">✓</a>` : '<span class="dim">—</span>',
        ];
      };
      const mCols = [
        { h: 'Date' }, { h: 'Opponent' }, { h: 'Maps', hide: 'sm' }, { h: 'Score', cls: 'c' },
        { h: 'Result', cls: 'c' }, { h: 'Points', cls: 'num', hide: 'xs' }, { h: 'Report', cls: 'c', hide: 'sm' },
      ];
      // Like ClanBase's own Matches tab: first the ladders and cups the clan played in, then a
      // ladder's matches. One entry per ladder or cup, from its matches and its saved standings.
      const kind = new Map(Object.entries(all).map(([lid, l]) => [lid, l[1]]));
      const pageUrl = (k) => `${cbUrl.clan(id, 'matches')}${k ? `?ladder=${encodeURIComponent(k)}` : ''}`;
      const tally = (list) => wld(...['w', 'l', 'd'].map((r) => list.filter((m) => m[7] === r).length));
      const picked = groups.get(params.get('ladder') || '');
      if (picked) {
        const st = standing.get(picked.key);
        const total = stTotal(st);
        const reportCount = picked.list.filter((m) => repOf(m)).length;
        let onlyReports = !!reportCount && params.get('reports') === '1';
        app.innerHTML = `${head}
          <p class="back"><a href="${pageUrl()}">‹ All ladders &amp; cups</a></p>
          <h3 class="sec-h">${picked.lid ? ladderA(picked.lid, picked.name) : esc(picked.name)}</h3>
          ${st ? kv([['Best rank', st[2] && place(st[2], kind.get(picked.key) === 'cup')], ['Last rank', st[3] && num(st[3])],
            ['Rating', st[4] && `<span class="rating">${rating(st[4])}</span>`], ['Record', st[5] != null && `<span class="rec">${wld(st[5], st[6], st[7])}</span>`]]) : ''}
          <div class="toolbar">
            ${reportCount ? `<span class="seg"><a href="${esc(pageUrl(picked.key))}" data-rep=""${onlyReports ? '' : ' class="on" aria-current="true"'}>All</a><a href="${esc(pageUrl(picked.key))}&amp;reports=1" data-rep="1"${onlyReports ? ' class="on" aria-current="true"' : ''} title="Only matches with a written report or comments">With reports <small>${num(reportCount)}</small></a></span>` : ''}
            <input class="input" type="search" placeholder="Find an opponent…" aria-label="Find an opponent">
            <span class="r dim count"></span>
          </div><div class="list"></div>`;
        const input = app.querySelector('.toolbar .input');
        const draw = () => {
          const base = onlyReports ? picked.list.filter((m) => repOf(m)) : picked.list;
          const rows = filterRows(base, input.value, (m) => [m[4], nameNow(m[3])]);
          app.querySelector('.count').textContent = !onlyReports && !input.value.trim() && total != null && total > rows.length
            ? `${num(rows.length)} saved of ${num(total)} matches`
            : plural(rows.length, 'match', 'matches');
          paged(app.querySelector('.list'), mCols, rows,
            { empty: onlyReports ? 'No matches with reports or comments match that.' : 'No matches of this clan in this one were saved.', render: matchRow });
        };
        app.querySelectorAll('[data-rep]').forEach((a) => a.addEventListener('click', (e) => {
          e.preventDefault();
          const next = !!a.dataset.rep;
          if (next === onlyReports) return;
          onlyReports = next;
          app.querySelectorAll('[data-rep]').forEach((x) => {
            x.classList.toggle('on', !!x.dataset.rep === onlyReports);
            x.setAttribute('aria-current', !!x.dataset.rep === onlyReports);
          });
          draw();
        }));
        input.addEventListener('input', debounce(draw));
        draw();
        wayBack();
        return;
      }
      const isCup = (g) => kind.get(g.key) === 'cup';
      const weight = (g) => Math.max(g.list.length, stTotal(standing.get(g.key)) || 0);
      const order = [...groups.values()].sort((a, b) => weight(b) - weight(a) || a.name.localeCompare(b.name));
      const list = (title, gs) => (gs.length ? `<h3 class="sec-h">${title}</h3>
        ${table([{ h: title === 'Cups' ? 'Cup' : 'Ladder' }, { h: 'Matches', cls: 'num' }, { h: WLD, cls: 'c', hide: 'xs' }, { h: 'Best rank', cls: 'c', hide: 'xs' }, { h: 'Rating', cls: 'num', hide: 'sm' }, { h: 'Reports', cls: 'num', hide: 'sm' }],
          gs.map((g) => {
            const st = standing.get(g.key), total = stTotal(st), saved = g.list.length;
            const useSt = total != null && total >= saved;
            const matches = useSt && total > saved
              ? `<span title="${saved} saved matches of ${total} played">${num(saved)} <span class="dim">/ ${num(total)}</span></span>`
              : (useSt ? total : saved) ? num(useSt ? total : saved) : '<span class="dim">—</span>';
            const rec = useSt ? wld(st[5], st[6], st[7]) : (saved ? tally(g.list) : wld());
            const reps = g.list.filter((m) => repOf(m)).length;
            return { cls: st && st[2] === 1 ? 'r1' : '', cells: [
              `${gi(lgame(g.lid))}<a href="${pageUrl(g.key)}">${esc(g.name)}</a>`,
              matches, `<span class="rec">${rec}</span>`,
              st && st[2] ? place(st[2], isCup(g)) : '<span class="dim">—</span>', `<span class="rating">${rating(st && st[4])}</span>`,
              reps ? `<a href="${pageUrl(g.key)}&amp;reports=1" title="${plural(reps, 'match', 'matches')} with a written report or comments">${num(reps)}</a>` : '<span class="dim">—</span>',
            ] };
          }), 'compact')}` : '');
      app.innerHTML = `${head}
        ${list('Ladders', order.filter((g) => !isCup(g)))}
        ${list('Cups', order.filter(isCup))}
        ${groups.size ? (totalPlayed > ms.length ? `<p class="dim small">${num(ms.length)} individual ${ms.length === 1 ? 'match' : 'matches'} saved out of ${num(totalPlayed)} played.</p>` : '') : note(fresh ? 'No matches yet.' : 'No matches of this clan were saved.')}`;
      wayBack();
      return;
    }

    // Home: General, ladders and awards, then the member list in the clan's own sections
    // roster: [pid, nick, country, squad, leader, status, first, last, squadNo, since, trustee, onLatestPage];
    // without those who left here since, and with the names its members gave them (backend/clans.js), or for those who are back the one
    // they use now. A killed clan has nobody any more: they all were
    const killed = T?.clan.killed;
    const people = await window.cbToday(C.roster.filter((p) => killed || !T?.former.includes(p[0] || `nick:${p[1]}`)).map((p) => (T?.names[p[0]] ? Object.assign([...p], { 1: T.names[p[0]] }) : p))
      .concat((T?.added || []).filter((p) => !C.roster.some((r) => r[0] === p.player)).map((p) => [p.player, T.names[p.player] || p.nick, p.country])), T?.names);
    // In the clan's sections; for those on older saved pages only, or in none, see sectionsOf
    const S = sectionsOf(C, T);
    const ids = (p) => p.ids || [p[0] || `nick:${p[1]}`], isFormer = window.cbFormerIn(C.roster, T || {}); // former members: folded in under the others
    const were = people.filter((p) => isFormer(ids(p))), stay = people.filter((p) => !were.includes(p));
    const squads = [...S.list, { key: '', name: 'Members' }].map((sq) => ({ ...sq, rows: stay.filter((p) => S.of(ids(p)) === sq.key) })).filter((sq) => sq.rows.length);
    const nick = (p) => {
      const a = p[0] ? `<a href="${cbUrl.player(p[0])}">${esc(p[1])}</a>` : esc(p[1]);
      return `${flag(p[2])}${p[4] ? `<b>${a}</b>` : a}`;
    };
    // Flag and nick, the leader in bold; A to Z (signs before a nick don't count). In a clan of more than ten in two
    // columns, down the left one, then the right
    const az = (p) => String(p[1] || '').replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase() || String(p[1] || '');
    const roster = (rows, count = stay.length) => {
      const all = [...rows].sort((a, b) => az(a).localeCompare(az(b), 'en', { numeric: true }));
      const half = count > 10 ? Math.ceil(all.length / 2) : all.length;
      const col = (part) => `<ul>${part.map((p) => `<li><span class="r-name">${nick(p)}</span></li>`).join('')}</ul>`;
      return `<div class="roster${half < all.length ? '' : ' one'}">${col(all.slice(0, half))}${half < all.length ? col(all.slice(half)) : ''}</div>`;
    };
    const oneList = squads.length === 1 && !squads[0].key;
    const lists = squads.map((sq) => `${oneList ? '' : `<h4 class="squad-h">${esc(sq.name)}</h4>`}${roster(sq.rows)}`).join('');

    // What its leader put here instead is a link, which ClanBase's old ones are not: long gone, or someone else's by now
    const bare = (u) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
    const link = (u) => `<a class="site" href="${esc(u)}" target="_blank" rel="nofollow ugc noopener">${esc(bare(u))}</a>`;
    const none = '<span class="dim">None</span>';
    // One of the facts a leader can change (table facts): `was` is what ClanBase had, '' here that it was taken off the page
    const fact = (what, name, was, show = esc) => {
      const own = F[what], now = own ?? was;
      return `<span class="val">${now ? (own ? show(own) : esc(was)) : own === '' && was ? '<span class="dim">Removed</span>' : none}</span>${window.cbPen(`data-fact="${what}"`, now || '', 'fact', `${now ? 'Change' : 'Add'} ${name}`)}${
        now ? window.cbPen(`data-fact="${what}"`, '', 'fact-off', `Remove ${name}`) : own === '' && was ? `<button class="btn-ghost btn-xs fact-back" data-fact="${what}">Put back</button>` : ''}`;
    };
    // What whoever runs it can change (league.js). Everyone else sees all of it in the title
    const general = () => [
      ['Name', esc(C.name) + window.cbPen('data-fact="name"', C.name, 'fact', 'Change the name')], ['Tag', `${C.tag ? esc(C.tag) : none}${window.cbPen('data-fact="tag"', C.tag || '', 'fact', 'Change the tag')}`],
      ['Country', `${window.cbLand('clan', C.country)}<span>${esc(C.country || 'Not shown')}</span>`],
      ['Discord', fact('discord', 'Discord', '', link)], ['YouTube', fact('youtube', 'YouTube', '', link)],
      ['Website', fact('site', 'website', homepage, link)], ['IRC', fact('irc', 'IRC', C.irc)],
    ];
    // The ladders it's on now come from league.js; by default the ones it was on when ClanBase was last saved, most played first
    const wasOn = () => {
      const played = (l) => (l[5] || 0) + (l[6] || 0) + (l[7] || 0);
      const first = (l) => l[4] == null && l[3] === 1; // 1st, where ClanBase hid the rating: the gold ladder instead
      const rows = C.ladders.filter((l) => (l[4] != null || first(l)) && all[l[0]]?.[1] === 'ladder').sort((x, y) => played(y) - played(x)).slice(0, 4);
      return rows.length && `<h3 class="sec-h">Ladders</h3><ul class="facts">${rows.map((l) => `<li${l[5] == null ? '' : ` title="${l[5]}–${l[6]}–${l[7]}"`}><span>${ladderA(l[0], short(lname.get(l[0])))}</span><b class="rating">${first(l) ? place(1) : rating(l[4])}</b></li>`).join('')}</ul>`;
    };
    // One card with the title: the ladders and best awards next to each other. While editing (buttons), General comes first, with everything there is to change
    const overview = (ladders = wasOn(), buttons) => {
      const cols = [buttons && `<h3 class="sec-h">General</h3>${kv(general())}`, ladders, bestAwards(4)].filter(Boolean);
      return cols.length ? `<div class="clan-card with-${cols.length}">${cols.map((x) => `<section>${x}</section>`).join('')}</div>` : '';
    };

    // Back, or new here: its members, ladders and wars of today (league.js), with what ClanBase saved around it
    if (T && (T.members.length || fresh || (me?.user?.owner && params.get('edit') === '1' && !killed))) {
      await window.cbClanHome(me || {}, { T, C: A, overview, sectionsOf, head: (K, actions) => top(K.clan.name, actions), drawn: wayBack });
      return;
    }

    app.innerHTML = `${head}
      ${overview()}
      <h3 class="sec-h">${killed ? 'Former members' : 'Members'}</h3>
      ${C.roster.length || people.length ? lists || note('Everyone has left this clan.')
        : note(C.profile ? 'No member list was on the saved page.' : 'No member list was saved for this clan.')}
      ${were.length ? `<details class="were"><summary class="sec-h">Former members <small>${were.length}</small></summary>${roster(were, were.length)}</details>` : ''}`;
    wayBack();
  }

  // ---------- match
  async function matchPage() {
    const id = Number(params.get('id'));
    const M = await matchShard(id);
    if (!M || goneClan(M.c1) || goneClan(M.c2)) return fail('Match');
    setGame(M.game);
    M.n1 = nameNow(M.c1, M.n1);
    M.n2 = nameNow(M.c2, M.n2);
    const [C1, C2] = await Promise.all([clanShard(M.c1), clanShard(M.c2)]);
    document.title = `ClanBase — ${M.n1} vs ${M.n2}`;
    const r1 = won(M.result, 'clan1');
    const r2 = r1 === 'w' ? 'l' : r1 === 'l' ? 'w' : r1;
    const D = M.detail;
    // The match list's date is the reliable one; some match pages were parsed with the capture's year.
    const when = M.date ? (M.date.length > 10 || !D || !D.time ? M.date : `${M.date}${D.time.slice(10)}`) : (D && D.time) || null;
    const status = r1 === 'd' ? 'Draw' : r1 ? `${esc(r1 === 'w' ? M.n1 : M.n2)} won${/noshow/.test(M.result) ? ' (no-show)' : ''}` : 'Result unknown';
    const delta = (p) => (p == null ? '' : `<span class="delta ${p >= 0 ? 'up' : 'dn'}">${p >= 0 ? '+' : '−'}${Math.abs(p)}</span>`);
    const team = (cid, name, C, pts, away) => `
      <div class="sb-team${away ? ' away' : ''}">
        <div>
          <div class="sb-name">${clanA(cid, name)}</div>
          <div class="sb-meta">${C && clanLand(cid, C.country) ? `<span>${clanFlag(cid, C.country)}${esc(clanLand(cid, C.country))}</span>` : ''}${pts != null ? `<span>${delta(pts)} pts</span>` : ''}</div>
        </div>
      </div>`;
    const h2h = C1 ? C1.matches.filter((m) => m[3] === M.c2) : [];
    const h2hTally = { w: 0, l: 0, d: 0 };
    h2h.forEach((m) => { if (h2hTally[m[7]] != null) h2hTally[m[7]] += 1; });
    const rules = D ? Object.entries(D.rules) : [];

    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › ${ladderA(M.lid, M.lname)} › <span>Match #${id}</span>`,
      title: `<h1><span>${esc(M.n1)}${cup(M.c1)}</span> <span class="dim" style="font-size:16px">vs</span> <span>${esc(M.n2)}${cup(M.c2)}</span></h1>`,
      sub: [`${gi(game)}${esc(M.lname || '')}`, day(when, true), `Match #${id}`],
    })}
      <section class="scoreboard">
        <span data-emblem style="display:contents"></span>
        ${team(M.c1, M.n1, C1, M.p1, false)}
        <div class="sb-center">
          <div class="sb-score"><span class="${r1 === 'w' ? 'win' : ''}">${esc(M.s1)}</span><span class="dash">–</span><span class="${r2 === 'w' ? 'win' : ''}">${esc(M.s2)}</span></div>
          <div class="sb-status">${status}</div>
          <div class="sb-sub">${M.maps ? esc(M.maps) : 'Maps not recorded'}</div>
        </div>
        ${team(M.c2, M.n2, C2, M.p2, true)}
      </section>
      <div class="two-col">
        <section>
          <h3 class="sec-h">Details</h3>
          ${kv([
            ['Ladder', ladderA(M.lid, M.lname)], ['Played', day(when, true)], ['Team size', (D && D.size && esc(D.size)) || M.size],
            ['Maps', M.maps && esc(M.maps)],
            ...rules.map(([k, v]) => [esc(k), esc(v)]),
            ['Rating points', (M.p1 != null || M.p2 != null) && `${esc(M.n1)} ${delta(M.p1) || '—'} · ${esc(M.n2)} ${delta(M.p2) || '—'}`],
          ])}
          ${D && D.text ? `<blockquote class="report">${esc(D.text)}</blockquote>` : ''}
        </section>
        <section>
          <h3 class="sec-h">Head to head</h3>
          ${h2h.length ? `<div class="h2h"><div><b class="${h2hTally.w > h2hTally.l ? 'lead' : ''}">${h2hTally.w}</b><small>${esc(M.n1)}</small></div><span class="vsx">${plural(h2hTally.d, 'draw')}</span><div><b class="${h2hTally.l > h2hTally.w ? 'lead' : ''}">${h2hTally.l}</b><small>${esc(M.n2)}</small></div></div>
            ${table([{ h: 'Date' }, { h: 'Score', cls: 'c' }, { h: 'Result', cls: 'c' }], h2h.slice(0, 8).map((m) => ({ cls: m[0] === id ? 'r1' : '', cells: [`<span class="dim">${day(m[1])}</span>`, `<a class="score" href="${cbUrl.match(m[0])}">${esc(m[5])}–${esc(m[6])}</a>`, resLabel[m[7]]] })), 'compact')}`
            : note('No other matches between these clans were recovered.')}
        </section>
      </div>
      ${M.cup ? cupExtras(M.cup) : ''}`;
    app.querySelector('.talk')?.addEventListener('toggle', async (e) => {
      const texts = await textShard(id).catch(() => null);
      if (texts) e.target.querySelector('.posts').innerHTML = texts.comments.map(postCard).join('');
    }, { once: true });
    app.querySelectorAll('.read-on').forEach((el) => el.addEventListener('toggle', async () => {
      const texts = await textShard(id).catch(() => null);
      if (!texts) { el.open = false; return; }
      el.previousElementSibling.innerHTML = texts.reports[el.dataset.report];
      el.remove();
    }, { once: true }));
    app.querySelectorAll('[data-emblem]').forEach((el) => window.cbEmblem && el.insertAdjacentHTML('beforeend', window.cbEmblem()));
  }

  // A report or a comment: [nick, player page, country, clan, clan id, date, text, cut short?]
  const postCard = (c, n) => `
    <article class="post">
      <header>
        <span class="p-author">${posterA(c[0], c[1], c[2])}</span>
        ${c[3] ? `<span class="p-clan">${c[4] ? oldClanA(c[4], c[3]) : esc(c[3])}</span>` : ''}
        <time>${c[5] ? day(c[5], true) : ''}</time>
      </header>
      <div class="p-body">${c[6] || '<span class="dim">(empty)</span>'}</div>
      ${c[7] ? `<details class="read-on" data-report="${n}"><summary>Read the whole report</summary></details>` : ''}
    </article>`;

  // What ClanBase's match page had: both lineups (player of the match marked), the match report or both clans' own, and the comments
  function cupExtras(X) {
    const lineups = X.lineups.filter((side) => side.players.length);
    return `
      ${lineups.length ? `<h3 class="sec-h">Lineups</h3><div class="lineups">${lineups.map((side) => `
        <section class="lineup"><h4>${side.cid ? clanA(side.cid, side.clan) : esc(side.clan || '')}</h4><ul>${side.players.map((p) => `
          <li>${posterA(p[0], p[1], p[2])}${p[3] ? `<span class="potm" title="Player of the match${p[4] ? `, ${plural(p[4], 'vote')}` : ''}">Player of the match</span>` : ''}</li>`).join('')}</ul></section>`).join('')}</div>` : ''}
      ${X.report ? `<h3 class="sec-h">Match report</h3>
        <article class="post op report-post">
          <header><span class="p-author">${posterA(X.report.nick, X.report.player, null)}</span></header>
          <h3 class="p-subject">${esc(X.report.title)}</h3>
          <div class="p-body">${X.report.html.replaceAll('src="img/', 'src="/img/')}</div>
        </article>` : ''}
      ${X.reports && X.reports.length ? `<h3 class="sec-h">Match report${X.reports.length > 1 ? 's' : ''}</h3><div class="posts">${X.reports.map(postCard).join('')}</div>` : ''}
      ${X.talk ? `<details class="talk"><summary class="sec-h">Comments <small>${X.talk}</small></summary><div class="posts"></div></details>` : ''}
      ${X.comments.length ? `<h3 class="sec-h">Comments <small>${X.comments.length}</small></h3><div class="posts">${X.comments.map(postCard).join('')}</div>` : ''}`;
  }

  // ---------- player
  // One card with the title: a table of the player's clans with the name in each.
  // clans: [{cid, clan, nick, first, last, leads}], without dates for one they are only in here.
  // The clans they put away (hidden) are in a section of their own at the end, folded in.
  // edit: (clan) => [a pen to go after the name, buttons], while the page is edited
  async function playerBoxes({ nick, clans, edit, mixLadders }) {
    const { countries = [], clans: facts = {} } = await window.cbFetch(window.cbDataUrl('clan-facts.json', '/')).then((r) => (r.ok ? r.json() : {})).catch(() => ({})); // backend/extract.mjs
    const year = (d) => (d || '').slice(0, 4), till = (y) => (y > '2025' ? 'now' : y), span = (a, b) => (till(a) === till(b) ? till(a) : `${a}–${till(b)}`); // (Forte's own list is of today; the last cup was in 2025)

    const mixBox = mixLadders?.length ? `<div class="player-mix">${table(
      [{ h: 'Mix ladders', cls: 'clans-h' }, { h: 'Rank', cls: 'c rk' }, { h: 'Rating', cls: 'num' }, { h: WLD, cls: 'c', hide: 'xs' }, { h: 'Win %', cls: 'num', hide: 'sm' }, { h: 'Streak', cls: 'num', hide: 'xs' }],
      mixLadders.map((l) => ({
        cls: l.rank <= 3 ? `r${l.rank}` : '',
        cells: [`${gi('aa')}${ladderA(l.id, l.name)}`, `<span class="rank-cell">${place(l.rank, false)}</span>`, `<span class="rating">${rating(l.rating)}</span>`, `<span class="rec">${wld(l.w, l.l, l.d)}</span>`, pct(l.w, l.l, l.d), streak(l.streak)],
      })), 'compact')}</div>` : '';

    // The ones of today first, then the latest
    const rows = (list) => [...list].sort((a, b) => (year(b.last) || '9999').localeCompare(year(a.last) || '9999') || (year(b.first) || '9999').localeCompare(year(a.first) || '9999') || String(a.clan).localeCompare(b.clan))
      .map((c) => { const [land = -1, played = 'a'] = facts[c.cid] || [];
        const [pen = '', out] = edit?.(c) || [];
        return [`<span class="clan-cell">${clanFlag(c.cid, countries[land] || c.country)}${clanA(c.cid, c.clan)}${c.leads ? '<span class="leads">Leader</span>' : ''}</span>`, esc(c.nick || nick) + pen,
        [...played].map((g) => gi(g === 's' ? 'sh' : 'aa')).join(''), c.first ? span(year(c.first), year(c.last)) : 'now', ...(edit ? [out] : [])]; });
    const clanList = (list, head) => table([{ h: head ? `Clans <small>${list.length}</small>` : 'Clan', cls: head ? 'clans-h' : '' }, { h: 'Name', cls: 'name' }, { h: 'Game', cls: 'game', hide: 'xs' }, { h: 'Years', cls: 'years', hide: edit && 'xs' }, ...(edit ? [{ h: '', cls: 'num' }] : [])], rows(list), 'compact theirs');
    const shown = clans.filter((c) => !c.hidden), away = clans.filter((c) => c.hidden);
    return `${mixBox}${shown.length ? `<div class="player-clans">${clanList(shown, true)}</div>` : ''}
      ${away.length ? `<details class="were"${edit ? ' open' : ''}><summary class="sec-h">Hidden clans <small>${away.length}</small></summary>${clanList(away)}</details>` : ''}`;
  }
  // Your own page, or with `player` any, for the admin: `old` when nobody has it
  const wireRename = (user, player, nick, old) => {
    app.querySelector('#rename')?.addEventListener('click', (e) => window.cbRename(e.target, user));
    app.querySelector('#rename-any')?.addEventListener('click', (e) => window.cbRenamePlayer(e.target, player, nick, old));
  };
  const renameAny = '<button class="btn-ghost" id="rename-any">Rename</button>';
  // Everyone can put clans away on their own page, and go by another nick in one. The admin can on any, and changes the country there or
  // takes the player out of clans, as on the clan's own page. clans: with the ids of their pages that are in it; back: what the live
  // league knows (names: {clan: nick there}); draw: the page again
  const editButton = (editing) => `<button class="${editing ? 'btn' : 'btn-ghost'}" id="edit-player">${editing ? 'Done' : 'Edit'}</button>`;
  const clanEditor = (id, nick, clans, back, admin) => {
    const here = (c) => back.user && back.clans.some((k) => String(k.id) === String(c.cid)); // in it with their account
    const change = async (c, body) => { for (const who of back.user && (here(c) || body.do === 'rename') ? [{ user: back.user.id }] : c.ids.map((player) => ({ player }))) await window.cbSend.api(`clans/${c.cid}/member`, { ...who, ...body }); };
    return {
      edit: (c) => [window.cbPen(`data-cid="${c.cid}"`, c.nick || nick), `<span class="acts"><button class="btn-ghost btn-xs away" data-cid="${c.cid}" aria-label="${c.hidden ? 'Show' : 'Hide'} ${esc(c.clan)}">${c.hidden ? 'Show' : 'Hide'}</button>${
        admin ? `<button class="btn-ghost btn-xs danger out" data-cid="${c.cid}" aria-label="Remove ${esc(c.clan)}">Remove</button>` : ''}</span>`],
      wire: (editing, draw) => {
        app.querySelector('#edit-player')?.addEventListener('click', () => draw(!editing));
        window.cbWireLand(app, async (player, country) => { flagsNow.set(player, country); await draw(true); });
        const each = (sel, work) => app.querySelectorAll(sel).forEach((b) => b.addEventListener('click', () => window.cbSend.run(b, () => work(clans.find((c) => String(c.cid) === b.dataset.cid), b))));
        each('.theirs .pen', async (c, b) => {
          const name = prompt(`New nick in ${c.clan} only. Leave it empty for the original one.`, b.dataset.nick)?.trim();
          if (name == null || name === b.dataset.nick) return;
          await change(c, { do: 'rename', nick: name });
          if (name) back.names[c.cid] = name; else delete back.names[c.cid];
          await draw(true);
        });
        each('.theirs .away', async (c) => {
          const on = !back.hidden.includes(Number(c.cid));
          await window.cbSend.api('hide', { player: id, clan: Number(c.cid), on });
          back.hidden = on ? [...back.hidden, Number(c.cid)] : back.hidden.filter((x) => x !== Number(c.cid));
          await draw(true);
        });
        each('.theirs .out', async (c) => {
          if (!confirm(`Remove ${c.clan} from this page? ${nick} is then out of the clan’s member list too.`)) return;
          await change(c, { do: 'remove' });
          clans.splice(clans.indexOf(c), 1);
          await draw(true);
        });
      },
    };
  };
  // For who has an account themselves, on the page of someone else who has one
  const writeTo = (viewer, user) => (viewer?.user?.ready && user && user.id !== viewer.user.id ? `<a class="btn mail-to" href="${cbUrl.messages(user.id)}" title="Send a message" aria-label="Send ${esc(user.nick)} a message">${window.cbMail}</a>` : '');

  // Players' own YouTube channels, by the id in their page's address: a button next to their name
  const YOUTUBE = { 'hid:2752531': '@ttommeh' };
  const youtube = (id) => (YOUTUBE[id] ? linkButton('YouTube', `https://www.youtube.com/${YOUTUBE[id]}`) : '');

  // Someone who is new here, so without a page in the archive
  async function newPlayerPage(id) {
    const [R, me] = await Promise.all([live(`player?id=${id}`), live('me')]);
    if (!R?.user) return fail('Player');
    if (R.old) { location.replace(cbUrl.player(R.old)); return; } // has an old page back since
    const { nick, country } = R.user;
    document.title = `ClanBase — ${nick}`;
    const clans = R.clans.map((k) => ({ cid: k.id, clan: k.name, country: k.country, leads: !!k.leader, ids: [id] }));
    const admin = !!me?.user?.owner, mine = me?.user?.id === R.user.id, editor = (admin || (mine && clans.length)) && clanEditor(id, nick, clans, R, admin);
    const draw = async (editing = false) => {
      const land = landNow(id, country);
      const boxes = await playerBoxes({ nick, edit: editing ? editor.edit : null, mixLadders: R.mix_ladders, clans: clans.map((c) => ({ ...c, nick: R.names?.[c.cid], hidden: R.hidden?.includes(Number(c.cid)) })) });
      app.innerHTML = `${frame({
        actions: (editor ? editButton(editing) : '') + (mine ? '<button class="btn-ghost" id="rename">Change nick</button>' : `${admin ? renameAny : ''}${writeTo(me, R.user)}`),
        crumbs: `<a href="/">Home</a> › <a href="/search">Clans &amp; players</a> › <span>${esc(nick)}</span>`,
        title: `<h1 class="name nick">${editing && admin ? window.cbLand(id, land) : flag(land)}<span>${esc(nick)}</span></h1>`,
      })}
        ${boxes}`;
      wireRename(me?.user, id, nick);
      if (editor) editor.wire(editing, draw);
    };
    await draw();
  }

  async function playerPage() {
    const id = params.get('id') || '';
    if (/^user:\d+$/.test(id)) return newPlayerPage(id);
    if (!/^(hid|pid):\d+$/.test(id)) return fail('Player');
    const [P, back, visitor] = await Promise.all([playerShard(id), live(`player?id=${id}`), live('me')]);
    if (!P) return fail('Player');
    if (P.moved || back?.moved) { location.replace(cbUrl.player(P.moved || back.moved)); return; } // merged into another page, or whoever has it goes by another one
    // Their other old pages too, as one: each clan once, without those they left here
    const page = async (x) => { const Q = await playerShard(x); return Q?.moved ? page(Q.moved) : Q; };
    const more = (await Promise.all((back?.also || []).map(async (x) => ({ id: x.id, left: x.left, ...await page(x.id) })))).filter((x) => x.clans);
    const pages = [{ ...P, id, left: back?.left || [] }, ...more], was = new Map();
    pages.forEach((x) => x.clans.filter((c) => !x.left.includes(c.cid)).forEach((c) => {
      const had = was.get(c.cid), days = [had?.first, had?.last, c.first, c.last].filter(Boolean).sort();
      was.set(c.cid, had ? { ...had, first: days[0], last: days.at(-1), leader: had.leader || c.leader, ids: [...had.ids, x.id] } : { ...c, ids: [x.id] });
    }));
    const clans = [...was.values()].filter((c) => !goneClan(c.cid)), games = ['aa', 'sh'].filter((g) => pages.some((x) => x.games?.includes(g)));
    setGame((P.games || [])[0]);
    const nick = back?.user?.nick || back?.nick || P.nick; // whoever has the account back can rename it, and the admin every page
    // The clans they are in here and weren't in on ClanBase; also without an account: a clan's leader can put them in
    (back?.clans || []).forEach((k) => { if (!clans.some((c) => String(c.cid) === String(k.id))) clans.push({ cid: k.id, clan: k.name, country: k.country, nick, ids: [id] }); });
    // A clan they lead here, or are to lead once they have an account; or that nobody leads here and they led on ClanBase, as on the clan's page
    const leads = (c) => {
      const here = back?.user && back.clans.find((k) => String(k.id) === String(c.cid));
      return here ? !!here.leader : back?.leads?.includes(Number(c.cid)) || (!!c.leader && !clansNow.get(Number(c.cid))?.led);
    };
    document.title = `ClanBase — ${nick}`;
    // Theirs: they can rename it. Nobody's yet: the admin can invite them, anyone else can say it's them
    const viewer = back && visitor, me = back?.user ? null : viewer;
    const log = (await Promise.all(pages.filter((x) => x.log).map((x) => get(`log/${x.id.replace(':', '-')}.json`)))).flat()
      .filter((e) => { const k = /archive-clan\?id=(\d+)/.exec(e[2] || ''); return !(k && goneClan(k[1])); }).sort((a, b) => b[0].localeCompare(a[0])); // the clans they joined and left
    const mine = back?.user && viewer?.players?.includes(id);
    const invite = me?.user?.owner;
    const asked = me?.requests?.find((q) => q.player_id === id);
    const claim = !me || invite ? '' : asked ? (asked.refused ? '' : '<span class="now">Waiting for the admin</span>') : `<a class="btn" href="/account#claim=${id}">This is me</a>`;
    const admin = !!viewer?.user?.owner, editor = (admin || (mine && clans.length)) && clanEditor(id, nick, clans, back, admin);
    const draw = async (editing = false, showingLog = false) => {
      const land = landNow(id, P.country);
      const boxes = showingLog ? `<h3 class="sec-h">Joined and left, ${log[log.length - 1][0].slice(0, 4)}–${log[0][0].slice(0, 4)}</h3>${logBox('Find a clan…')}`
        : await playerBoxes({ nick, edit: editing ? editor.edit : null, mixLadders: back?.mix_ladders, clans: clans.map((c) => ({ ...c, nick: back?.names?.[c.cid] || c.nick, leads: leads(c), hidden: back?.hidden?.includes(Number(c.cid)) })) });
      app.innerHTML = `${frame({
        actions: youtube(id) + (log.length ? `<button class="${showingLog ? 'btn' : 'btn-ghost'}" id="toggle-log" aria-pressed="${showingLog}">Log</button>` : '') + (editor ? editButton(editing) : '') + (mine ? '<button class="btn-ghost" id="rename">Change nick</button>' : (viewer?.user?.owner ? renameAny : '') + (invite ? '<button class="btn" id="invite">Invite</button>' : claim) + writeTo(viewer, back?.user)),
        crumbs: `<a href="/">Home</a> › <a href="/search">Clans &amp; players</a> › <span>${esc(nick)}</span>`,
        title: `<h1 class="name nick">${editing && admin ? window.cbLand(id, land) : flag(land)}<span>${esc(nick)}</span>${gameIcons(games)}</h1>`,
      })}
        ${boxes}`;
      if (showingLog) drawLog(log, 25);
      app.querySelector('#toggle-log')?.addEventListener('click', () => draw(false, !showingLog));
      wireRename(viewer?.user, id, nick, !back?.user);
      app.querySelector('#invite')?.addEventListener('click', (e) => window.cbInvite(e.target, id, nick, (html) => {
        app.querySelector('.made')?.remove();
        app.querySelector('.pagetitle').insertAdjacentHTML('afterend', `<div class="form made" style="max-width:none;margin:14px 0">${html}</div>`);
        return app.querySelector('.made');
      }));
      if (editor) editor.wire(editing, draw);
    };
    await draw();
  }

  // ---------- search: clans and players together, by any name they had
  async function searchPage() {
    document.title = 'ClanBase — Clans and players';
    app.innerHTML = `${frame({
      crumbs: '<a href="/">Home</a> › <span>Clans &amp; players</span>',
      title: '<h1>Clans and players</h1>',
      sub: ['Allied Assault and Spearhead'],
    })}
      <div class="toolbar">
        <input class="input wide" type="search" placeholder="Clan, tag or nickname…" aria-label="Search clans and players" value="${esc(params.get('q') || '')}" autofocus>
      </div>
      <div id="found"><p class="dim">Loading…</p></div>`;
    const input = app.querySelector('.toolbar .input'), found = app.querySelector('#found');
    const [clans, players, aka, renamed] = await Promise.all([get('search-clans.json'), get('search-players.json'), window.cbFetch(window.cbDataUrl('old-nicks.json', '/')).then((r) => (r.ok ? r.json() : {})), live('nicks')]);
    const [saved, nicks] = window.cbJoinPages(players, aka, renamed);
    const now = new Map(renamed?.nicks); // players who are back go by the nick they use today, and are still found by the old one
    const split = (x) => (x ? x.split(' | ') : []);
    // [row, its name and tag, lowercased name/tag, its other names, lowercased other names]
    const prep = (r, names, other) => [r, names, names.map((n) => n.toLowerCase()), other, other.map((n) => n.toLowerCase())];
    const all = [
      { title: 'Clans', cols: [{ h: 'Clan' }, { h: 'Tag', hide: 'xs' }, { h: 'Matches', cls: 'num' }],
        list: clans.filter((r) => !goneClan(r[0])).map((r) => {
          const k = clansNow.get(r[0]);
          return k && k.name !== r[1] ? prep(r, [k.name, k.tag || ''], [r[1], r[2] || '', ...split(r[5])]) : prep(r, [r[1], r[2] || ''], split(r[5]));
        }),
        cells: (r, aka, name, tag) => [`<span class="clan-cell">${clanFlag(r[0], r[3])}${clanA(r[0], name)}</span>${aka}`, esc(tag), num(r[4])] },
      { title: 'Players', cols: [{ h: 'Player' }, { h: 'Clans', cls: 'num' }],
        list: saved.map((r) => prep(r, [now.get(r[0]) || r[1]], [r[1], ...split(r[4]), ...(nicks[r[0]] || [])])).concat((renamed?.fresh || []).map((r) => prep(r, [r[1]], []))),
        cells: (r, aka, name) => [`${flag(landNow(r[0], r[2]))}<a href="${cbUrl.player(r[0])}">${esc(name)}</a>${aka}`, num(r[3])] },
    ];
    // Exactly what you typed first, then what starts with it; within those, most matches or clans first, as the files are
    const place = (names, q) => (names.includes(q) ? 0 : names.some((n) => n.startsWith(q)) ? 1 : 2);
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      history.replaceState(null, '', cbUrl.search(input.value.trim()));
      const hits = all.map((k) => (q ? k.list.map(([r, names, at, other, otherLow]) => {
        if (at.some((n) => n.includes(q))) return [r, names, '', place(at, q)];
        const idx = otherLow.findIndex((n) => n.includes(q));
        if (idx < 0) return null;
        const aka = other[idx];
        return [r, names, aka === r[1] || aka === r[2] ? '' : ` <span class="dim small">aka ${esc(aka)}</span>`, 3]; // found by a name changed here too, but that isn't shown
      }).filter(Boolean).sort((a, b) => a[3] - b[3]) : k.list.map(([r, names]) => [r, names, ''])));
      found.innerHTML = all.map((k, i) => (hits[i].length ? `<h3 class="sec-h">${k.title} <small>${num(hits[i].length)}</small></h3><div data-of="${i}"></div>` : '')).join('') || note('No clan or player matches that.');
      found.querySelectorAll('[data-of]').forEach((el) => {
        const k = all[el.dataset.of];
        paged(el, k.cols, hits[el.dataset.of], { per: 10, render: ([r, names, aka]) => k.cells(r, aka, ...names) });
      });
    };
    input.addEventListener('input', debounce(draw, 150));
    draw();
  }

  // ---------- forums: ClanBase's MoH: Allied Assault and MoH: Spearhead forums, every saved thread, and what is posted here
  // (backend/forum.js): new threads, and answers in all of them
  const posterA = (nick, pl, country) => `${flag(landNow(pl, country))}${pl ? `<a href="${cbUrl.player(pl)}">${esc(nick)}</a>` : esc(nick || 'Unknown')}`;
  const postText = (s) => s.split(/(https?:\/\/[^\s<>"]*[^\s<>".,:;!?')\]])/).map((x, i) => (i % 2 ? `<a href="${esc(x)}" target="_blank" rel="nofollow ugc noopener">${esc(x)}</a>` : esc(x))).join('');
  const canPost = (me) => !!me?.user?.ready;
  // What someone without an account sees where the others write; nothing while the league can't be reached
  const toPost = (me, what) => (!me || canPost(me) ? '' : me.user ? '<a class="btn-ghost" href="/account">Choose your player to post</a>' : `<a class="btn-ghost" href="${esc(window.cbSend.loginUrl())}">Log in to ${what}</a>`);
  const postForm = (button, { title, text = '', cancel = true, label = 'Write a reply…' } = {}) => `<form class="compose">
    ${title == null ? '' : `<input class="input" name="title" maxlength="100" required placeholder="Title" aria-label="Title" value="${esc(title)}">`}
    <textarea class="input" name="text" maxlength="4000" rows="${title == null ? 3 : 6}" required placeholder="${label}" aria-label="${label.replace('…', '')}">${esc(text)}</textarea>
    <div class="acts"><button class="btn">${button}</button>${cancel ? '<button type="button" class="btn-ghost cancel">Cancel</button>' : ''}</div></form>`;
  const wireForm = (form, send, close) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      window.cbSend.run(form, () => send(Object.fromEntries(new FormData(form))));
    });
    form.querySelector('.cancel')?.addEventListener('click', () => { if (form.nextElementSibling?.matches('.msg')) form.nextElementSibling.remove(); close(); });
  };
  const writing = () => [...app.querySelectorAll('.compose .input')].some((el) => el.value !== el.defaultValue);

  async function forumPage() {
    if (!GAMES[game].forum) setGame('aa');
    const [old, now, me] = await Promise.all([get(GAMES[game].forum), live(`forum?game=${game}`), live('me')]);
    // Replies to you that you haven't seen, in both forums: a line for each thread, which leads to the first of them
    const toMe = new Map();
    if (me?.user?.answers) (await live('answers'))?.answers.forEach((a) => toMe.set(a.thread, [...(toMe.get(a.thread) || []), a]));
    // [id, title, starter, starterId, first, last, posts, lastNick], the last answered first
    const was = new Map(old.map((t) => [t[0], t]));
    const today = (now?.threads || []).map((t) => {
      const o = was.get(t.id);
      return o ? [...o.slice(0, 5), stamp(t.last), o[6] + t.replies, t.by] : [t.id, t.title, t.starter, null, stamp(t.first), stamp(t.last), t.replies + 1, t.by];
    });
    const again = new Set(today.map((t) => t[0]));
    const idx = [...today, ...old.filter((t) => !again.has(t[0]))];
    const posts = idx.reduce((n, t) => n + t[6], 0);
    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › <span>Forum</span>`,
      title: `<h1>${icon}MoH: ${GAMES[game].name} forum</h1>`,
      sub: [plural(idx.length, 'thread'), plural(posts, 'post')],
      actions: canPost(me) ? '<button class="btn" id="new-thread">New thread</button>' : toPost(me, 'post'),
      tabs: `<nav class="tabs">${['aa', 'sh'].map((g) => `<a href="${cbUrl.forum(g)}"${g === game ? ' class="on"' : ''}>${GAMES[g].name}</a>`).join('')}</nav>`,
    })}
      <div id="compose" hidden></div>
      ${toMe.size ? `<h3 class="sec-h">New replies to you</h3><ol class="thread-list">${[...toMe.values()].map((as) => `
        <li><a class="thread-row" href="${cbUrl.thread(as[0].thread)}#p${as.at(-1).id}">
          <span class="t-title">${esc(as[0].title)}</span>
          <span class="t-meta">${[...new Set(as.map((a) => a.by))].slice(0, 3).map(esc).join(', ')}${new Set(as.map((a) => a.by)).size > 3 ? ' and others' : ''} · ${day(stamp(as[0].sent))}</span>
          <span class="t-count" title="${plural(as.length, 'new reply', 'new replies')}">${as.length}</span>
        </a></li>`).join('')}</ol>` : ''}
      <div class="toolbar">
        <input class="input wide" type="search" placeholder="Search titles and authors…" aria-label="Search the forum">
        <span class="seg sort"><a href="#" data-sort="last" class="on">Latest</a><a href="#" data-sort="posts">Most replies</a></span>
        <span class="r dim count"></span>
      </div>
      <div class="threads"></div>`;
    const box = app.querySelector('#compose');
    app.querySelector('#new-thread')?.addEventListener('click', () => {
      if (!box.hidden) { box.querySelector('.input').focus(); return; }
      box.innerHTML = postForm('Post', { title: '', label: 'What do you want to say?' });
      box.hidden = false;
      wireForm(box.firstElementChild, async (v) => { location.href = cbUrl.thread((await window.cbSend.api('forum', { game, ...v })).id); }, () => { box.hidden = true; box.innerHTML = ''; });
      box.querySelector('.input').focus();
    });
    const input = app.querySelector('.toolbar .input');
    let sort = 'last';
    let page = 0;
    const per = 30;
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      let rows = q ? idx.filter((t) => [t[1], t[2]].some((v) => v && v.toLowerCase().includes(q))) : idx.slice();
      if (sort === 'posts') rows.sort((a, b) => b[6] - a[6]);
      app.querySelector('.count').textContent = plural(rows.length, 'thread');
      const pages = Math.max(1, Math.ceil(rows.length / per));
      page = Math.min(page, pages - 1);
      const el = app.querySelector('.threads');
      el.innerHTML = `<ol class="thread-list">${rows.slice(page * per, (page + 1) * per).map((t) => `
        <li><a class="thread-row" href="${cbUrl.thread(t[0])}">
          <span class="t-title">${esc(t[1])}</span>
          <span class="t-meta">${esc(t[2] || 'Unknown')} · ${day(t[4])}${t[6] > 1 ? ` · last reply by ${esc(t[7] || '?')}, ${day(t[5])}` : ''}</span>
          <span class="t-count" title="${plural(t[6] - 1, 'reply', 'replies')}">${t[6] - 1}</span>
        </a></li>`).join('') || '<li class="dim">No thread matches that.</li>'}</ol>${pages > 1 ? pager(page, pages) : ''}`;
      el.querySelectorAll('[data-p]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); page = Number(a.dataset.p); draw(); el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }));
    };
    input.addEventListener('input', debounce(() => { page = 0; draw(); }));
    app.querySelectorAll('[data-sort]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      sort = a.dataset.sort;
      page = 0;
      app.querySelectorAll('[data-sort]').forEach((b) => b.classList.toggle('on', b === a));
      draw();
    }));
    draw();
  }

  const postAt = (key) => app.querySelector(`[data-key="${key}"]`);
  // To the post in the address (#p5), if it's there
  const arrive = () => {
    const el = /^#p\d+$/.test(location.hash) && postAt(location.hash.slice(2));
    if (el) el.scrollIntoView({ block: 'center' });
    return !!el;
  };
  // The replies to you that are on the page now count as seen; they are marked until you leave it
  async function seen() {
    const { api, header } = window.cbSend;
    try {
      if (!(await live('me'))?.user?.answers) return;
      const here = (await api('answers')).answers.filter((a) => String(a.thread) === params.get('id') && postAt(a.id));
      if (!here.length) return;
      here.forEach((a) => postAt(a.id).querySelector('.p-author').insertAdjacentHTML('beforeend', '<span class="crew-tag">New</span>'));
      await api('answers/seen', { posts: here.map((a) => a.id) });
      header(await api('me'));
    } catch { /* no connection: they stay new */ }
  }

  async function threadPage() {
    const id = params.get('id') || '', fresh = /^[1-9]\d*$/.test(id); // started here, not on ClanBase
    if (!/^\w+$/.test(id)) return fail('Thread');
    const [T, now, me] = await Promise.all([fresh ? null : get(`forum/${id}.json`).catch(() => null), live(`thread?id=${id}`), live('me')]);
    if (fresh ? !now : !T) return fail('Thread');
    const { game: g, title } = T || now;
    setGame(g);
    document.title = `ClanBase — ${title}`;

    // Every post with its answers, shown nested, like the comments on Reddit. The archive's are [nick, playerId, country,
    // clan, cid, crew, date, subject, html, depth], each after the one it answers, one deeper. `key` is what an answer
    // here names as its parent: -n for the nth of those, or the id of one posted here
    const all = new Map(), at = [];
    (T?.posts || []).forEach((p, i) => {
      const node = { key: -(i + 1), old: p, kids: [] }, up = i ? at.slice(0, Math.max(1, p[9])).findLast(Boolean) : null;
      up?.kids.push(node);
      at.length = i ? Math.max(1, p[9]) : 0;
      at[i ? Math.max(1, p[9]) : 0] = node;
      all.set(node.key, node);
    });
    (now?.posts || []).forEach((p) => {
      const node = { key: p.id, post: p, kids: [] };
      if (all.size) (all.get(p.parent) || all.values().next().value).kids.push(node);
      all.set(node.key, node);
    });
    const first = all.values().next().value;

    const mine = (p) => canPost(me) && p.user === me.user.id;
    const head = ({ old: p, post }) => (p ? `<span class="p-author">${posterA(p[0], p[1], p[2])}${p[5] ? '<span class="crew-tag">Crew</span>' : ''}</span>
      ${p[3] ? `<span class="p-clan">${p[4] ? oldClanA(p[4], p[3]) : esc(p[3])}</span>` : ''}<time>${day(p[6], true)}</time>`
      : `<span class="p-author">${post.user ? posterA(post.nick, post.player || `user:${post.user}`, post.country) : '<span class="dim">Deleted</span>'}</span><time>${day(stamp(post.sent), true)}${post.edited ? ' · edited' : ''}</time>`);
    const said = ({ old: p, post }) => (p ? `${p[7] ? `<b class="c-subject">${esc(p[7])}</b>` : ''}<div class="p-body">${p[8] || (p[7] ? '' : '<span class="dim">(empty)</span>')}</div>`
      : post.user ? `<div class="p-body new">${postText(post.text)}</div>` : '');
    const acts = (n) => {
      const p = n.post, out = [];
      if (canPost(me) && (!p || p.user)) out.push('<button data-do="reply">Reply</button>');
      if (p && mine(p)) out.push('<button data-do="edit">Edit</button>');
      if (p?.user && (mine(p) || me?.user?.owner)) out.push('<button data-do="delete">Delete</button>');
      return out.length ? `<div class="p-acts">${out.join('')}</div>` : '';
    };
    const inside = (n) => `<header>${head(n)}</header>${said(n)}${acts(n)}`;
    const comments = (n, depth = 1) => n.kids.map((k) => `<div class="cmt" data-key="${k.key}">${inside(k)}${k.kids.length ? `<div class="kids${depth > 6 ? ' deep' : ''}">${comments(k, depth + 1)}</div>` : ''}</div>`).join('');
    const starter = first.old ? first.old[0] || 'Unknown' : first.post.nick;
    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › <a href="${cbUrl.forum(game)}">Forum</a> › <span>${esc(title)}</span>`,
      title: `<h1>${esc(title)}</h1>`,
      sub: [starter && `Started by ${esc(starter)}`, day(first.old ? first.old[6] : stamp(first.post.sent))],
    })}
      <article class="c-op" data-key="${first.key}">${inside(first)}</article>
      ${first.kids.length ? `<div class="comments">${comments(first)}</div>` : ''}
      ${canPost(me) ? `<div id="answer">${postForm('Reply', { cancel: false })}</div>` : me ? `<div class="acts" id="answer">${toPost(me, 'reply')}</div>` : ''}
      <nav class="thread-nav">
        ${T?.newer ? `<a class="btn-ghost" href="${cbUrl.thread(T.newer)}">← Newer thread</a>` : '<span></span>'}
        <a class="btn-ghost" href="${cbUrl.forum(game)}">All threads</a>
        ${T?.older ? `<a class="btn-ghost" href="${cbUrl.thread(T.older)}">Older thread →</a>` : '<span></span>'}
      </nav>`;
    if (!canPost(me)) return;

    const { api, run } = window.cbSend;
    const answer = async (parent, v) => { // and shows it
      const { id: key } = await api('thread', { id, parent, ...v });
      await threadPage();
      postAt(key)?.scrollIntoView({ block: 'center' });
      await seen();
    };
    const main = app.querySelector('#answer form');
    // With the opening post gone, an answer goes under the first one that is still there
    wireForm(main, (v) => answer(first.old || first.post.user ? first.key : [...all.values()].find((n) => n.post?.user)?.key, v));
    app.querySelectorAll('.p-acts button').forEach((b) => b.addEventListener('click', async () => {
      const el = b.closest('[data-key]'), n = all.get(Number(el.dataset.key)), bar = b.parentElement;
      if (b.dataset.do === 'delete') {
        const whole = n === first && (me.user.owner || !n.kids.length);
        if (!confirm(whole ? `Delete this thread${n.kids.length ? ', with every reply' : ''}?` : 'Delete this post?')) return;
        await run(b, async () => {
          await api(`posts/${n.key}/delete`, {});
          if (whole) location.href = cbUrl.forum(game); else await threadPage();
        });
        return;
      }
      if (n === first && b.dataset.do === 'reply') { main.scrollIntoView({ block: 'center' }); main.text.focus({ preventScroll: true }); return; }
      // The form comes where the buttons are; for an edit, instead of the text
      const edit = b.dataset.do === 'edit', body = edit && el.querySelector(':scope > .p-body');
      bar.insertAdjacentHTML('afterend', edit ? postForm('Save', { text: n.post.text, title: n === first ? title : null }) : postForm('Reply'));
      const form = bar.nextElementSibling, hide = (yes) => { bar.hidden = yes; if (body) body.hidden = yes; };
      hide(true);
      wireForm(form, edit ? async (v) => { await api(`posts/${n.key}`, v); await threadPage(); } : (v) => answer(n.key, v), () => { form.remove(); hide(false); });
      form.text.focus();
    }));
  }

  const pages = { home: homePage, ladder: ladderPage, clan: clanPage, match: matchPage, player: playerPage, search: searchPage, forum: forumPage, thread: threadPage };
  app.innerHTML = '<p class="dim loading">Loading the archive…</p>';
  const soon = new Promise((done) => setTimeout(done, 2000)); // the archive doesn't wait for a slow league
  const draw = async () => {
    await Promise.all([window.cbCups, Promise.race([loadNames(), soon])]);
    await (pages[view] || homePage)();
  };
  draw().then(async () => {
    const there = arrive();
    if (await window.cbNews() && !writing()) { // not while you're writing in the forum
      cache.clear(); // the pages change what they read
      const field = app.querySelector('.toolbar .input[type="search"]'), typed = field?.value, busy = field && document.activeElement === field;
      await draw();
      const again = app.querySelector('.toolbar .input[type="search"]');
      if (again && typed && again.value !== typed) { again.value = typed; again.dispatchEvent(new Event('input')); }
      if (busy) again?.focus();
      if (!there) arrive();
    }
    if (view === 'thread') await seen();
  }).catch((e) => {
    console.error(e);
    app.innerHTML = note(`Couldn’t load the archive data (${esc(e.message)}).`);
  });
})();
