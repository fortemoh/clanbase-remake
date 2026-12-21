// Archive pages: ClanBase's Medal of Honor data (Allied Assault and Spearhead), rebuilt from saved
// copies of ClanBase's pages.
// Data comes from data/*.json (written by tools/export_archive.py). Each page sets
// <body data-archive="home|ladder|clan|match|player|search"> and has <main id="app">.
(() => {
  if (window.cbMoved) return; // partials.js is sending this page to mohbase.com
  const view = document.body.dataset.archive;
  const app = document.getElementById('app');
  const { cbUrl, cbParams: params } = window; // partials.js
  const SHARDS = { c: 500, m: 1000, p: 200 };
  const DATA_V = '20261221155837'; // set by tools/export_archive.py on every export, so a push reaches browsers at once

  // ---------- helpers
  const cache = new Map();
  const get = (path) => {
    if (!cache.has(path)) {
      cache.set(path, fetch(`/data/${path}${DATA_V ? `?v=${DATA_V}` : ''}`).then((r) => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
        return r.json();
      }));
    }
    return cache.get(path);
  };
  const clanShard = (cid) => get(`c/${cid % SHARDS.c}.json`).then((s) => s[cid]);
  const matchShard = (wid) => get(`m/${wid % SHARDS.m}.json`).then((s) => s[wid]);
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

  // Country -> flag file in img/flags (flag-icons by Panayiotis Lipiridis, MIT). European regions get the EU flag,
  // ClanBase's "International" the UN flag; anything unknown gets no flag.
  const FLAGS = {
    Afghanistan: 'af', Albania: 'al', Algeria: 'dz', Argentina: 'ar', Australia: 'au', Austria: 'at', Azerbaijan: 'az',
    Belgium: 'be', 'Bosnia Herzegovina': 'ba', 'Bosnia Herzegowina': 'ba', Brazil: 'br', Bulgaria: 'bg', Canada: 'ca',
    'Central African Republic': 'cf', Chile: 'cl', China: 'cn', Colombia: 'co', Croatia: 'hr', Cyprus: 'cy',
    'Czech Republic': 'cz', Denmark: 'dk', Egypt: 'eg', Estonia: 'ee', Europe: 'eu', 'Faroe Islands': 'fo',
    Finland: 'fi', France: 'fr', Germany: 'de', Greece: 'gr', Hungary: 'hu', Iceland: 'is', International: 'un',
    Iran: 'ir', Iraq: 'iq', Ireland: 'ie', Israel: 'il', Italy: 'it', Jamaica: 'jm', Japan: 'jp', Kazakhstan: 'kz',
    Korea: 'kr', Kuwait: 'kw', Kyrgyzstan: 'kg', Libya: 'ly', Lichtenstein: 'li', Liechtenstein: 'li', Lithuania: 'lt',
    Latvia: 'lv', Luxembourg: 'lu', Macedonia: 'mk', Malaysia: 'my', Malta: 'mt', Mexico: 'mx', Moldova: 'md',
    Mongolia: 'mn', Montenegro: 'me', Morocco: 'ma', Netherlands: 'nl', 'New Zealand': 'nz', Niue: 'nu', Norway: 'no',
    Pakistan: 'pk', Peru: 'pe', Philippines: 'ph', Poland: 'pl', Portugal: 'pt', Romania: 'ro',
    'Russian Federation': 'ru', 'San Marino': 'sm', 'Saudi Arabia': 'sa', Serbia: 'rs', Seychelles: 'sc',
    Singapore: 'sg', 'Slovak Republic': 'sk', Slovenia: 'si', 'South Africa': 'za', Spain: 'es', 'Sri Lanka': 'lk',
    Suriname: 'sr', Sweden: 'se', Switzerland: 'ch', Syria: 'sy', Thailand: 'th', Tonga: 'to', Tunisia: 'tn',
    Turkey: 'tr', USA: 'us', Ukraine: 'ua', 'United Arab Emirates': 'ae', 'United Kingdom': 'gb', Uruguay: 'uy',
    Uzbekistan: 'uz', Venezuela: 've', Vietnam: 'vn', Belarus: 'by', Georgia: 'ge', Armenia: 'am', India: 'in',
    Indonesia: 'id', 'Korea, Republic of': 'kr', Greenland: 'gl', Andorra: 'ad', Monaco: 'mc', Gibraltar: 'gi',
    Benelux: 'eu', Scandinavia: 'eu', Skandinavia: 'eu', 'Baltic states': 'eu', 'Eastern Europe': 'eu',
    'Iberian Peninsula': 'eu', _i: 'un', at: 'at', ca: 'ca', ch: 'ch', co: 'co', cz: 'cz', ie: 'ie', iq: 'iq',
    lu: 'lu', mn: 'mn', tn: 'tn', to: 'to', vn: 'vn'
  };
  const flag = (c) => (c && FLAGS[c] ? `<img class="f flag" src="/img/flags/${FLAGS[c]}.svg" alt="" title="${esc(c)}">` : '');
  // The live league (backend/): what it knows about a page, or null where it isn't running
  const live = (path) => fetch(`/api/${path}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const NEW_CLAN = 10000000, NEW_WAR = 100000000; // ids of clans and wars made there start here
  const matchUrl = (wid) => (wid >= NEW_WAR ? cbUrl.war(wid) : cbUrl.match(wid));
  const clanA = (cid, name, cls = '') => (cid ? `<a${cls ? ` class="${cls}"` : ''}${String(name || '').length > 28 ? ` title="${esc(name)}"` : ''} href="${cid >= NEW_CLAN ? cbUrl.team(cid) : cbUrl.clan(cid)}">${esc(name)}</a>` : esc(name));
  const ladderA = (lid, name) => `<a href="${cbUrl.ladder(lid)}">${esc(name || `Ladder #${lid}`)}</a>`;
  // The award GIF ClanBase drew next to a clan's name; hovering it lists the clan's awards.
  // ClanBase's award GIFs; the gold, silver and bronze cups are redrawn as SVG so they stay sharp
  const cbImg = (icon) => `/img/cb/${String(icon).replace(/^(smallcup(?:_silver|_bronze)?)\.gif$/, `$1.svg?v=${DATA_V}`)}`;
  const cupGif = (icon, title) => (icon && /^(smallcup(_silver|_bronze)?|ladder\d|cup\d)\.gif$/.test(icon)
    ? `<img class="cb-cup" src="${cbImg(icon)}" alt="" title="${esc(title || '')}">` : '');
  // The two games. The overview and the forum take theirs from the address (/spearhead, /forum/spearhead); a ladder, cup,
  // match or thread knows its own. setGame() also marks it in the menu and points the menu's cup links at it.
  const GAMES = {
    aa: { name: 'Allied Assault', icon: '/img/mohaa.svg', index: 'index.json', forum: 'forum-index.json' },
    sh: { name: 'Spearhead', icon: '/img/mohaa-spearhead.svg', index: 'index-sh.json', forum: 'forum-index-sh.json' },
  };
  const gi = (g) => `<img class="i-game" src="${(GAMES[g] || GAMES.aa).icon}" alt="">`;
  const homeUrl = (g, q = '') => `${cbUrl.game(g)}${q ? `?${q}` : ''}`;
  const gameList = (gs) => (gs && gs.length ? gs : ['aa']).map((g) => `${gi(g)}${GAMES[g].name}`).join(' · ');
  let game = 'aa';
  let icon = '';
  let crumbsBase = '';
  const setGame = (g) => {
    game = GAMES[g] ? g : 'aa';
    icon = `<img class="t-icon" src="${GAMES[game].icon}" alt="">`;
    crumbsBase = `<a href="${homeUrl(game)}">${GAMES[game].name} archive</a>`;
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
  const wld = (w, l, d) => (w == null ? '<span class="dim">—</span>' : `<span class="w">${w}</span>–<span class="l">${l ?? 0}</span>–${d ?? 0}`);

  // ---------- building blocks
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
  const paged = (el, cols, rows, { per = 50, cls = '', empty } = {}) => {
    let p = 0;
    const draw = () => {
      const pages = Math.max(1, Math.ceil(rows.length / per));
      el.innerHTML = table(cols, rows.slice(p * per, (p + 1) * per), cls, empty) + (pages > 1 ? pager(p, pages) : '');
      el.querySelectorAll('[data-p]').forEach((a) => a.addEventListener('click', (e) => {
        e.preventDefault();
        p = Number(a.dataset.p);
        draw();
        el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }));
    };
    draw();
  };

  const tabsNav = (defs) => `<nav class="tabs">${defs.map(([k, label, n]) => `<a href="#${k}" data-tab="${k}">${label}${n ? ` <em>${num(n)}</em>` : ''}</a>`).join('')}</nav>`;
  const wireTabs = (defs, onShow) => {
    const show = () => {
      const key = location.hash.slice(1);
      const cur = defs.some((d) => d[0] === key) ? key : defs[0][0];
      document.querySelectorAll('[data-tab]').forEach((a) => a.classList.toggle('on', a.dataset.tab === cur));
      document.querySelectorAll('[data-pane]').forEach((s) => { s.hidden = s.dataset.pane !== cur; });
      if (onShow) onShow(cur);
    };
    addEventListener('hashchange', show);
    show();
  };

  const frame = ({ crumbs, title, sub = [], actions = '', tabs = '' }) => `
    <nav class="crumbs">${crumbs}</nav>
    <div class="pagetitle">
      ${title.includes('clan-id') ? title : `<div>${title}<div class="pt-sub">${sub.filter(Boolean).map((s) => `<span>${s}</span>`).join('')}</div></div>`}
      ${actions ? `<div class="pt-actions">${actions}</div>` : ''}
      ${tabs}
    </div>`;

  const note = (html) => `<p class="arch-note">${html}</p>`;
  const kv = (pairs) => `<dl class="kv">${pairs.filter(([, v]) => v != null && v !== '' && v !== false && v !== 0).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  const filterRows = (rows, q, pick) => {
    q = q.trim().toLowerCase();
    return q ? rows.filter((r) => pick(r).some((v) => v && String(v).toLowerCase().includes(q))) : rows;
  };
  const debounce = (fn, ms = 120) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  // Ladder match lists: [wid, date, c1, n1, c2, n2, s1, s2, result, maps, hasPage]
  const matchCols = [
    { h: 'Date' }, { h: 'Home', cls: 'num' }, { h: 'Score', cls: 'c' }, { h: 'Away' },
    { h: 'Maps', hide: 'sm' }, { h: 'Report', cls: 'c', hide: 'sm' },
  ];
  const sizeOf = (m) => (m[11] ? `<span class="dim">${m[11]}</span> · ` : ''); // in a ladder with 2on2 and 3on3 matches
  const matchCells = (m) => {
    const r1 = won(m[8], 'clan1');
    const cls = (r) => (r === 'w' ? 'winner' : r === 'l' ? 'loser' : '');
    const r2 = r1 === 'w' ? 'l' : r1 === 'l' ? 'w' : r1;
    return [
      `<span class="dim">${day(m[1])}</span>`,
      clanA(m[2], m[3], cls(r1)),
      `<a class="score" href="${matchUrl(m[0])}">${m[6] == null && m[0] >= NEW_WAR ? 'vs' : `${esc(m[6])}–${esc(m[7])}`}</a>${/noshow/.test(m[8]) ? ' <span class="dim">(no-show)</span>' : ''}`,
      clanA(m[4], m[5], cls(r2)),
      `<span class="maps">${sizeOf(m)}${esc(m[9])}</span>`,
      m[10] ? `<a href="${matchUrl(m[0])}" title="${m[0] >= NEW_WAR ? 'War page' : 'Match page archived'}">✓</a>` : '<span class="dim">—</span>',
    ];
  };

  const fail = (what) => {
    app.innerHTML = frame({ crumbs: `${crumbsBase} › <span>Not found</span>`, title: `<h1>${icon}${what} not found</h1>` })
      + note(`Nothing in the archive has this id. Try the <a href="/clans">search</a>.`);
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
    document.title = `ClanBase — ${G.name} archive`;

    app.innerHTML = `${frame({
      crumbs: `<a href="/">Home</a> › <span>${G.name} archive</span>`,
      title: `<h1>${icon}${G.name} archive</h1>`,
      sub: [`ClanBase ${span[0] ? (span[0] === span[span.length - 1] ? span[0] : `${span[0]}–${span[span.length - 1]}`) : ''}`],
      tabs: tabsNav(tabs),
    })}
      <div class="stats">
        <div class="stat gold"><span>Matches</span><b>${num(T.matches)}</b></div>
        <div class="stat"><span>Clans</span><b>${num(T.clans)}</b></div>
        <div class="stat"><span>Ladders &amp; cups</span><b>${num(T.ladders + T.cups)}</b></div>
        <div class="stat"><span>Players</span><b>${num(T.players)}</b></div>
      </div>
      ${years.length ? `<h3 class="sec-h">Matches per year</h3>
      <figure class="yc" role="img" aria-label="Matches recovered per year: ${years.map(([y, n]) => `${y}: ${n}`).join(', ')}">
        ${years.map(([y, n]) => `<div class="yc-col"><span class="yc-v">${num(n)}</span><i style="height:${Math.max(1.5, (100 * n) / max)}%"></i><span class="yc-y">${y}</span></div>`).join('')}
      </figure>` : ''}
      <section data-pane="ladders"></section>
      <section data-pane="cups"></section>
      <section data-pane="clans">
        <h3 class="sec-h">Most matches recovered</h3>
        ${table([{ h: '#', cls: 'c' }, { h: 'Clan' }, { h: 'Tag', hide: 'xs' }, { h: 'Matches', cls: 'num' }],
          idx.top_clans.map((c, i) => [`<span class="rank-n">${i + 1}</span>`, `<span class="clan-cell">${flag(c[3])}${clanA(c[0], c[1])}</span>`, esc(c[2]), num(c[4])]), 'compact')}
        <p class="more-link"><a href="/clans">Search all clans »</a></p>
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

    const listPane = (kind) => {
      const pane = app.querySelector(`[data-pane="${kind === 'ladder' ? 'ladders' : 'cups'}"]`);
      const realism = (l) => (kind === 'ladder' && /Real/.test(l.name) ? 1 : 0); // Default ladders before Realism ones
      const all = idx.ladders.filter((l) => l.kind === kind).sort((a, b) => realism(a) - realism(b) || b.matches - a.matches || b.snaps - a.snaps);
      const regions = [...new Set(all.map((l) => l.region).filter(Boolean))].sort();
      pane.innerHTML = `
        <div class="toolbar">
          <input class="input" type="search" placeholder="Filter ${kind}s…" aria-label="Filter ${kind}s">
          ${regions.length > 1 ? `<select class="input sel" aria-label="Region"><option value="">All regions</option>${regions.map((r) => `<option>${esc(r)}</option>`).join('')}</select>` : ''}
          <span class="r dim count"></span>
        </div><div class="list"></div>`;
      const input = pane.querySelector('input.input');
      const sel = pane.querySelector('select') || { value: '', addEventListener() {} };
      const cols = [{ h: kind === 'ladder' ? 'Ladder' : 'Cup' }, { h: 'Region', hide: 'xs' }, { h: 'Team size', hide: 'sm' },
        { h: 'Years', cls: 'c', hide: 'sm' }, { h: 'Matches', cls: 'num' }, { h: 'Rankings', cls: 'num', hide: 'xs' }];
      const draw = () => {
        const rows = filterRows(all, input.value, (l) => [l.name, l.series]).filter((l) => !sel.value || l.region === sel.value);
        pane.querySelector('.count').textContent = plural(rows.length, kind);
        paged(pane.querySelector('.list'), cols, rows.map((l) => [
          `${gi(game)}${ladderA(l.id, l.name)}`,
          `${flag(l.region)}${esc(l.region || '—')}`, esc(l.size || '—'),
          l.from ? (l.from === l.to ? l.from : `${l.from}–${l.to.slice(2)}`) : '—',
          l.matches ? num(l.matches) : '<span class="dim">0</span>', l.snaps ? num(l.snaps) : '<span class="dim">0</span>',
        ]), { per: 40, cls: 'compact' });
      };
      input.addEventListener('input', debounce(draw));
      sel.addEventListener('change', draw);
      draw();
    };
    listPane('ladder');
    cupsPane();
    wireTabs(tabs);
  }

  // ---------- ladder or cup
  async function ladderPage() {
    const id = Number(params.get('id'));
    let L;
    try { L = await get(`l/${id}.json`); } catch { return fail('Ladder'); }
    if (L.merged_into) { location.replace(`${cbUrl.ladder(L.merged_into)}${location.hash}`); return; } // tools/merge_ladders.py
    setGame(L.game);
    document.title = `ClanBase — ${L.name}`;
    const cup = L.kind === 'cup';
    const me = await window.cbMe;
    if (me?.ladders?.[id]) addLive(L, await live(`ladders/${id}`));
    // A clan you lead on this ladder can challenge the others that play; with several, the form lets you pick
    const own = L.now ? (me.clans || []).filter((c) => c.leader && L.now.has(c.id)) : [];
    L.dare = own.length && ((cid) => {
      if (!L.now.has(cid) || own.some((k) => k.id === cid)) return '';
      const war = (k) => me.wars.find((x) => x.lid === id && [x.c1, x.c2].includes(cid) && [x.c1, x.c2].includes(k.id) && ['challenge', 'accepted'].includes(x.state));
      const free = own.find((k) => !war(k)), w = war(own[0]);
      return free ? `<a class="btn btn-xs" href="${cbUrl.team(free.id)}?dare=${cid}&ladder=${id}">Challenge</a>` : `<a class="btn-ghost btn-xs" href="${matchUrl(w.id)}">${w.state === 'accepted' ? 'War planned' : 'Challenged'}</a>`;
    });
    const defs = [['ranking', cup ? 'Standings' : 'Ranking'], ['matches', 'Matches', L.match_total], ['rules', 'Rules']];
    const rec = (L.record || '').match(/^(\d+)\s*(.*)$/);

    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › <a href="${homeUrl(game)}#${cup ? 'cups' : 'ladders'}">${cup ? 'Cups' : 'Ladders'}</a> › <span>${esc(L.name)}</span>`,
      title: `<h1>${icon}${esc(L.name)}</h1>`,
      sub: [L.region && `${flag(L.region)}${esc(L.region)}`, cup ? esc(L.series || 'Cup') : 'Ladder', L.platform && esc(L.platform), L.size && esc(L.size), L.started && `Started ${esc(L.started)}`],
      tabs: tabsNav(defs),
    })}
      <section data-pane="ranking">
        <section class="ladder-top">
          ${kv([
            ['Clans', L.clans != null && `${num(L.clans)}${L.active != null ? ` <span class="dim">· ${num(L.active)} active when last saved</span>` : ''}`],
            ['Supervisors', L.sups.length && L.sups.map((s) => esc(s.nick)).join(', ')],
            ['Map pool', L.map_pool.length && esc(L.map_pool.join(', '))],
            ['IRC', L.irc && esc(L.irc)],
            ['Saved', L.first && `${day(L.first)} – ${day(L.last)}`],
            ['Snapshots', L.snaps.length && plural(L.snaps.length, 'ranking page')],
          ])}
          <div class="record">
            <span data-emblem style="display:contents"></span>
            ${rec ? `<span class="k">Rank 1 record</span><div class="big">${rec[1]} <small>${esc(rec[2])}</small></div>
              ${L.holder ? `<div class="holder">${clanA(L.holder.cid, L.holder.name)}&nbsp;<span class="dim">· record holder</span></div>` : ''}`
              : `<span class="k">Matches recovered</span><div class="big">${num(L.match_total)}</div>`}
            <div class="facts">${rec ? `<span>Matches recovered: <b>${num(L.match_total)}</b></span>` : ''}${L.top_maps.length ? `<span>Most played: <b>${esc(L.top_maps[0][0])}</b></span>` : ''}</div>
          </div>
        </section>
        <div id="ranking"></div>
      </section>
      <section data-pane="matches"><div id="matches"></div></section>
      <section data-pane="rules">${rulesPane(L)}</section>`;
    app.querySelectorAll('[data-emblem]').forEach((el) => window.cbEmblem && el.insertAdjacentHTML('beforeend', window.cbEmblem()));

    rankingPane(L, app.querySelector('#ranking'));
    let matchesDrawn = false;
    wireTabs(defs, (cur) => {
      if (cur === 'matches' && !matchesDrawn) { matchesDrawn = true; matchesPane(L, app.querySelector('#matches')); }
    });
  }

  // Puts the live league into an open ladder: clans that are back or new take their place in "All
  // clans" by their rating now, and their wars are listed under this year's matches.
  function addLive(L, R) {
    if (!R) return;
    const old = new Map(L.all.map((r) => [r[1], r]));
    L.now = new Set(R.clans.filter((c) => c.active).map((c) => c.id)); // run by someone, so they can be challenged
    R.clans.forEach((c) => {
      const o = old.get(c.id) || [];
      const row = [null, c.id, c.name, c.tag, c.country, c.rating, c.w, c.l, c.d, c.streak, null, null, null, null, o[14], o[15]];
      L.all = L.all.filter((r) => r[1] !== c.id);
      const at = L.all.findIndex((r) => r[5] != null && r[5] < c.rating);
      L.all.splice(at < 0 ? L.all.length : at, 0, row);
    });
    L.live = R.wars.map((w) => {
      const t = new Date(w.at * 1000);
      const date = new Date(t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' ');
      const done = w.state === 'final';
      const [s1, s2] = !done ? [null, null] : w.noshow ? [w.result === 1 ? 1 : 0, w.result === 2 ? 1 : 0] : [w.a1 + w.a2, w.b1 + w.b2];
      return [w.id, date, w.c1, w.n1, w.c2, w.n2, s1, s2, done ? `${['draw', 'clan1', 'clan2'][w.result]}${w.noshow ? ' (noshow)' : ''}` : '', `${w.map1} / ${w.map2}`, 1, L.snaps.some((s) => s.size) ? `${w.size}on${w.size}` : null];
    });
    L.match_total += L.live.length;
  }

  function rankingPane(L, el) {
    if (!L.snaps.length) {
      el.innerHTML = note('No ranking page for this one was saved. Its matches are under <a href="#matches">Matches</a>.');
      return;
    }
    const snaps = L.snaps.slice().reverse();
    el.innerHTML = `
      <div class="toolbar">
        <select class="input sel" aria-label="Snapshot">${L.all && L.all.length ? '<option value="all">All clans</option>' : ''}${L.now?.size ? `<option value="now">Playing now (${L.now.size})</option>` : ''}${snaps.map((s, i) => `<option value="${i}">${day(s.t)}${s.size ? ` · ${s.size}` : ''}</option>`).join('')}</select>
        <input class="input" type="search" placeholder="Find a clan…" aria-label="Find a clan">
      </div><div class="list"></div>`;
    const sel = el.querySelector('select');
    const input = el.querySelector('input[type="search"]');
    // rows: [rank, cid, name, tag, country, rating, w, l, d, streak, act30, nr1, group, rounds, cupIcon, cupTitle]
    const cols = [
      { h: 'Rank' }, { h: 'Clan' }, { h: 'Rating', cls: 'num' }, { h: 'W–L–D', cls: 'c', hide: 'xs' }, { h: 'Win %', cls: 'num', hide: 'sm' },
      { h: 'Streak', cls: 'c', hide: 'xs' }, { h: '30 days', cls: 'num', hide: 'sm' }, { h: 'Nr 1 since', hide: 'sm' },
    ];
    const rankRow = (r, rankHtml, pos) => ({
      cls: pos && pos <= 3 ? `r${pos}` : '',
      cells: [
        `<span class="rank-cell">${rankHtml}</span>`,
        `<span class="clan-cell">${flag(r[4])}${clanA(r[1], r[2])}${cupGif(r[14], r[15])}</span>`,
        `<span class="rating">${rating(r[5])}</span>`, `<span class="rec">${wld(r[6], r[7], r[8])}</span>`, pct(r[6], r[7], r[8]),
        streak(r[9]), r[10] == null ? '<span class="dim">—</span>' : num(r[10]), r[11] ? day(r[11]) : '<span class="dim">—</span>',
      ],
    });

    const draw = () => {
      if (sel.value === 'all' || sel.value === 'now') {
        // Every clan ever saved in this ladder, once, at its last saved rating, ranked together:
        // the ladder as if every clan were back from hibernation.
        const qq = input.value.trim().toLowerCase();
        const rows = L.all.map((r, k) => [r, k + 1]).filter(([r]) => sel.value === 'all' || L.now.has(r[1])).filter(([r]) => !qq || [r[2], r[3]].some((v) => v && String(v).toLowerCase().includes(qq)));
        paged(el.querySelector('.list'), [
          { h: 'Rank' }, { h: 'Clan' }, { h: 'Rating', cls: 'num' }, { h: 'W–L–D', cls: 'c', hide: 'xs' }, { h: 'Win %', cls: 'num', hide: 'sm' },
          { h: 'Streak', cls: 'c', hide: 'xs' },
        ], rows.map(([r, pos]) => ({ cls: pos <= 3 ? `r${pos}` : '', cells: [
          `<span class="rank-cell"><span class="rank-n">${pos}</span></span>`,
          `<span class="clan-cell">${flag(r[4])}${clanA(r[1], r[2])}${cupGif(r[14], r[15])}${L.dare ? L.dare(r[1]) : ''}</span>`,
          `<span class="rating">${rating(r[5])}</span>`, `<span class="rec">${wld(r[6], r[7], r[8])}</span>`, pct(r[6], r[7], r[8]),
          streak(r[9]),
        ] })), { per: 50, cls: 'compact' });
        return;
      }
      const i = Number(sel.value);
      const snap = snaps[i];
      const q = input.value;
      const qq = q.trim().toLowerCase();
      const match = (r) => !qq || [r[2], r[3]].some((v) => v && String(v).toLowerCase().includes(qq));

      if (snap.rows.some((r) => r[12] || r[13])) { // cup group stage
        const sorted = snap.rows.filter(match).sort((a, b) => String(a[12] || '').localeCompare(String(b[12] || '')) || a[0] - b[0]);
        paged(el.querySelector('.list'), [{ h: 'Group', cls: 'c' }, { h: 'Rank', cls: 'c' }, { h: 'Clan' }, { h: 'W–L–D', cls: 'c' }, { h: 'Rounds', cls: 'c', hide: 'xs' }],
          sorted.map((r) => ({ cls: r[0] === 1 ? 'r1' : '', cells: [esc(r[12] || '—'), `<span class="rank-n">${r[0]}</span>`, `<span class="clan-cell">${flag(r[4])}${clanA(r[1], r[2])}${cupGif(r[14], r[15])}</span>`, wld(r[6], r[7], r[8]), esc(r[13] || '—')] })),
          { per: 60, cls: 'compact' });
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
        : rankRow(m.r, m.pos ? `<span class="rank-n">${m.pos}</span>` : '<span class="rank-n">·</span>', m.pos))),
      { per: 50, cls: 'compact' });
    };
    sel.addEventListener('change', draw);
    input.addEventListener('input', debounce(draw));
    draw();
  }

  function matchesPane(L, el) {
    const now = L.live || [];
    const years = [...new Set([...now.map((m) => m[1].slice(0, 4)), ...Object.keys(L.match_years).reverse()])];
    if (!L.match_total) { el.innerHTML = note('No matches from this one turned up in the saved clan pages.'); return; }
    if (L.match_total - now.length > Object.values(L.match_years).reduce((a, b) => a + b, 0)) years.push('undated');
    el.innerHTML = `
      <div class="toolbar">
        <span class="seg years">${years.map((y, i) => `<a href="#matches" data-y="${y}"${i === 0 ? ' class="on"' : ''}>${y === 'undated' ? 'No date' : y}</a>`).join('')}</span>
        <input class="input" type="search" placeholder="Find a clan…" aria-label="Find a clan">
        <span class="r dim count"></span>
      </div><div class="list"><p class="dim">Loading…</p></div>`;
    const input = el.querySelector('.input');
    let rows = [];
    const draw = () => {
      const shown = filterRows(rows, input.value, (m) => [m[3], m[5]]);
      el.querySelector('.count').textContent = plural(shown.length, 'match', 'matches');
      paged(el.querySelector('.list'), matchCols, shown.map(matchCells));
    };
    const load = async (y) => {
      el.querySelectorAll('[data-y]').forEach((a) => a.classList.toggle('on', a.dataset.y === y));
      rows = now.filter((m) => m[1].startsWith(y)).concat(y === 'undated' || L.match_years[y] ? await get(`lm/${L.id}-${y}.json`) : []);
      draw();
    };
    el.querySelectorAll('[data-y]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); load(a.dataset.y); }));
    input.addEventListener('input', debounce(draw));
    load(years[0]);
  }

  function rulesPane(L) {
    const chapters = Object.entries(L.chapters || {});
    const maxMap = L.top_maps.length ? L.top_maps[0][1] : 1;
    const parts = [];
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

  // ---------- clan: laid out like ClanBase's own clan pages (claninfo.php), where Home,
  // Matches and Awards were separate pages
  async function clanPage() {
    const id = Number(params.get('id'));
    const view = ['matches', 'awards', 'log'].includes(params.get('view')) ? params.get('view') : 'home';
    if (id >= NEW_CLAN) { location.replace(cbUrl.team(id)); return; } // registered here, so never on ClanBase
    const [C, all] = await Promise.all([clanShard(id), get('ladders.json')]); // all: lid -> [name, kind, game]
    if (!C) return fail('Clan');
    if (C.merged_into) { // an account merged into another clan: open that clan
      location.replace(`${cbUrl.clan(C.merged_into, view)}${params.get('ladder') ? `?ladder=${encodeURIComponent(params.get('ladder'))}` : ''}`);
      return;
    }
    setGame((C.games || [])[0]);
    const [me, back] = await Promise.all([window.cbMe, live(`clans?ids=${id}`)]);
    const lead = me?.clans?.some((k) => k.id === id && k.leader);
    const now = back?.clans.some((k) => k.taken && !k.removed) ? `<a class="btn${lead ? '' : '-ghost'}" href="${cbUrl.team(id)}">${lead ? 'Manage clan' : 'Clan now'}</a>` : '';
    const lname = new Map(Object.entries(all).map(([lid, l]) => [Number(lid), l[0]]));
    const lgame = (lid) => (all[lid] || [])[2];
    const ms = C.matches; // [wid, date, lid, opp, oppName, myScore, oppScore, res, maps]
    const heading = view === 'home' ? C.name : `${C.name} ${view}`;
    document.title = `ClanBase — ${heading}`;
    const tab = (v, label, n) => `<a href="${cbUrl.clan(id, v)}"${v === view ? ' class="on"' : ''}>${label}${n ? ` <em>${num(n)}</em>` : ''}</a>`;
    const head = frame({
      crumbs: `${crumbsBase} › <a href="/clans">Clans</a> › ${view === 'home' ? `<span>${esc(C.name)}</span>` : `<a href="${cbUrl.clan(id)}">${esc(C.name)}</a> › <span>${{ awards: 'Awards', matches: 'Matches', log: 'Log' }[view]}</span>`}`,
      title: `<h1>${esc(heading)}${C.cup ? cupGif(C.cup.icon, C.cup.title) : ''}</h1>`,
      sub: [C.country && `${flag(C.country)}${esc(C.country)}`, gameList(C.games), C.source && `From ${esc(C.source)}`],
      actions: now,
      tabs: `<nav class="tabs">${tab('home', 'Home')}${tab('matches', 'Matches', ms.length)}${tab('awards', 'Awards', C.awards.length)}${C.log ? tab('log', 'Log', C.log) : ''}</nav>`,
    });

    if (view === 'log') {
      // ClanBase's clan log: [date, icon, entry html (built by the export, players linked)]
      const entries = C.log ? await get(`log/${id}.json`) : [];
      app.innerHTML = `${head}
        ${entries.length ? `<div class="toolbar"><input class="input" type="search" placeholder="Find a player or ladder…" aria-label="Filter the log"><span class="r dim count"></span></div><div class="list"></div>
          <p class="dim small">Merged from every saved copy of this clan’s log.</p>` : note('No log was saved for this clan.')}`;
      if (!entries.length) return;
      const input = app.querySelector('.toolbar .input');
      const ico = (n) => (/^(prop|addmember|delmember|joinladder|leaveladder|newcl|star|ladder[123])\.gif$/.test(n) ? `<img class="cb-icon" src="/img/cb/${n}" alt="">` : '');
      const draw = () => {
        const qq = input.value.trim().toLowerCase();
        const rows = qq ? entries.filter((e) => e[2].replace(/<[^>]+>/g, '').toLowerCase().includes(qq)) : entries;
        app.querySelector('.count').textContent = plural(rows.length, 'entry', 'entries');
        paged(app.querySelector('.list'), [{ h: 'Date' }, { h: '', cls: 'c' }, { h: 'Event' }],
          rows.map((e) => [`<span class="dim">${day(e[0], true)}</span>`, ico(e[1]), e[2].replace(/href="archive-player(?:\.html)?\?id=((?:hid|pid):\d+)"/g, (_, p) => `href="${cbUrl.player(p)}"`)]), { per: 100, cls: 'compact clan-log' });
      };
      input.addEventListener('input', debounce(draw));
      draw();
      return;
    }

    if (view === 'awards') {
      // [icon, league, competition, lid, first seen]
      app.innerHTML = `${head}
        <h3 class="sec-h">ClanBase Awards</h3>
        ${C.awards.length ? `${table([{ h: 'Rank', cls: 'c' }, { h: 'League' }, { h: 'Cup' }, { h: 'Date', cls: 'num' }],
          C.awards.map((a) => [a[0] ? `<img class="cb-icon" src="${esc(cbImg(a[0]))}" alt="">` : '', esc(a[1]),
            a[3] ? ladderA(a[3], a[2]) : esc(a[2]), day(a[4])]), 'compact awards')}
          <p class="dim small">Dates are when a saved page first lists the award.</p>` : note('No awards recovered.')}`;
      return;
    }

    if (view === 'matches') {
      // [wid, date, lid, opp, oppName, myScore, oppScore, res, maps, points, ladderName]: ScrimBase
      // matches (forte) have no match page or ClanBase ladder, so m[10] names the ladder
      const pts = (n) => (n == null ? '<span class="dim">—</span>' : `<span class="delta ${n >= 0 ? 'up' : 'dn'}">${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n)}</span>`);
      const matchRows = (list) => list.map((m) => [
        `<span class="dim">${day(m[1])}</span>`, clanA(m[3], m[4]),
        `${gi(lgame(m[2]))}${m[2] ? ladderA(m[2], lname.get(m[2])) : esc(m[10] || '')}`,
        `<span class="maps">${sizeOf(m)}${esc(m[8])}</span>`,
        m[0] ? `<a class="score" href="${cbUrl.match(m[0])}">${esc(m[5])}–${esc(m[6])}</a>` : `<span class="score">${esc(m[5])}–${esc(m[6])}</span>`, resLabel[m[7]],
        pts(m[9]),
      ]);
      const ladderKey = (m) => String(m[2] ?? m[10]);
      const mCols = [{ h: 'Date' }, { h: 'Opponent' }, { h: 'Maps', hide: 'sm' }, { h: 'Score', cls: 'c' }, { h: 'Result', cls: 'c' }, { h: 'Points', cls: 'num', hide: 'xs' }];
      // Like ClanBase's own Matches tab: first the ladders and cups the clan played in, then a
      // ladder's matches. One entry per ladder or cup, from its matches and its saved standings.
      const kind = new Map(Object.entries(all).map(([lid, l]) => [lid, l[1]]));
      const standing = new Map(C.ladders.map((l) => [String(l[0]), l]));
      const groups = new Map();
      ms.forEach((m) => {
        const k = ladderKey(m);
        if (!groups.has(k)) groups.set(k, { key: k, lid: m[2], name: m[2] ? lname.get(m[2]) || `Ladder #${m[2]}` : m[10], list: [] });
        groups.get(k).list.push(m);
      });
      C.ladders.forEach((l) => { if (!groups.has(String(l[0]))) groups.set(String(l[0]), { key: String(l[0]), lid: l[0], name: l[1], list: [] }); });
      const pageUrl = (k) => `${cbUrl.clan(id, 'matches')}${k ? `?ladder=${encodeURIComponent(k)}` : ''}`;
      const tally = (list) => wld(...['w', 'l', 'd'].map((r) => list.filter((m) => m[7] === r).length));
      const picked = groups.get(params.get('ladder') || '');
      if (picked) {
        const st = standing.get(picked.key);
        app.innerHTML = `${head}
          <p class="back"><a href="${pageUrl()}">‹ All ladders &amp; cups</a></p>
          <h3 class="sec-h">${picked.lid ? ladderA(picked.lid, picked.name) : esc(picked.name)}</h3>
          ${st ? kv([['Best rank', st[2] && `<span class="rank-n">${st[2]}</span>`], ['Last rank', st[3] && num(st[3])],
            ['Rating', st[4] && `<span class="rating">${rating(st[4])}</span>`], ['Record', st[5] != null && `<span class="rec">${wld(st[5], st[6], st[7])}</span>`]]) : ''}
          <div class="toolbar">
            <input class="input" type="search" placeholder="Find an opponent…" aria-label="Find an opponent">
            <span class="r dim count"></span>
          </div><div class="list"></div>`;
        const input = app.querySelector('.toolbar .input');
        const draw = () => {
          const rows = filterRows(picked.list, input.value, (m) => [m[4]]);
          app.querySelector('.count').textContent = plural(rows.length, 'match', 'matches');
          paged(app.querySelector('.list'), mCols, matchRows(rows).map((cells) => cells.filter((_, i) => i !== 2)),
            { empty: 'No matches of this clan in this one were saved.' });
        };
        input.addEventListener('input', debounce(draw));
        draw();
        return;
      }
      const isCup = (g) => kind.get(g.key) === 'cup';
      const order = [...groups.values()].sort((a, b) => b.list.length - a.list.length || a.name.localeCompare(b.name));
      const list = (title, gs) => (gs.length ? `<h3 class="sec-h">${title}</h3>
        ${table([{ h: title === 'Cups' ? 'Cup' : 'Ladder' }, { h: 'Matches', cls: 'num' }, { h: 'W–L–D', cls: 'c', hide: 'xs' }, { h: 'Best rank', cls: 'c', hide: 'xs' }, { h: 'Rating', cls: 'num', hide: 'sm' }],
          gs.map((g) => { const st = standing.get(g.key); return { cls: st && st[2] === 1 ? 'r1' : '', cells: [
            `${gi(lgame(g.lid))}<a href="${pageUrl(g.key)}">${esc(g.name)}</a>`,
            g.list.length ? num(g.list.length) : '<span class="dim">—</span>', `<span class="rec">${g.list.length ? tally(g.list) : '—'}</span>`,
            st && st[2] ? `<span class="rank-n">${st[2]}</span>` : '<span class="dim">—</span>', `<span class="rating">${rating(st && st[4])}</span>`,
          ] }; }), 'compact')}` : '');
      app.innerHTML = `${head}
        ${list('Ladders', order.filter((g) => !isCup(g)))}
        ${list('Cups', order.filter(isCup))}
        ${groups.size ? '' : note('No matches of this clan were saved.')}`;
      return;
    }

    // Home: General, then the member list in the clan's own squads
    const homepage = C.home && /^(https?:\/\/)?[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(C.home) ? (/^https?:\/\//i.test(C.home) ? C.home : `http://${C.home}`) : null;
    // roster: [pid, nick, country, squad, leader, status, first, last, squadNo, since, trustee, onLatestPage]
    const current = C.roster.filter((p) => p[11]);
    const earlier = C.roster.filter((p) => !p[11]);
    const squads = [];
    current.forEach((p) => {
      const key = `${p[8] ?? ''}|${p[3] ?? ''}`;
      let sq = squads.find((x) => x.key === key);
      if (!sq) squads.push(sq = { key, no: p[8], name: p[3], rows: [] });
      sq.rows.push(p);
    });
    squads.sort((a, b) => (a.no ?? 1e9) - (b.no ?? 1e9));
    const nick = (p) => {
      const a = p[0] ? `<a href="${cbUrl.player(p[0])}">${esc(p[1])}</a>` : esc(p[1]);
      return `${flag(p[2])}${p[4] ? `<b>${a}</b>` : a}`;
    };
    // Flag and nick, the leader in bold; A to Z (signs before a nick don't count), down the left column, then the right
    const az = (p) => String(p[1] || '').replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase() || String(p[1] || '');
    const roster = (rows) => {
      const all = [...rows].sort((a, b) => az(a).localeCompare(az(b), 'en', { numeric: true }));
      const half = Math.ceil(all.length / 2);
      const col = (part) => `<ul>${part.map((p) => `<li><span class="r-name">${nick(p)}</span></li>`).join('')}</ul>`;
      return `<div class="roster">${col(all.slice(0, half))}${all.length > 1 ? col(all.slice(half)) : ''}</div>`;
    };
    const oneList = squads.length === 1 && !squads[0].name;

    app.innerHTML = `${head}
      <h3 class="sec-h">General</h3>
      ${kv([
        ['Full name', esc(C.name)], ['Tag', C.tag && esc(C.tag)], ['Founded', C.founded && esc(C.founded)],
        [(C.games || []).length > 1 ? 'Games' : 'Game', gameList(C.games)],
        ['Homepage', homepage && esc(C.home.replace(/^https?:\/\//, '').replace(/\/$/, ''))],
        ['IRC', C.irc && esc(C.irc)], ['Country', C.country && `${flag(C.country)}${esc(C.country)}`],
        ['Last modified on', C.modified && esc(C.modified)],
      ])}
      <h3 class="sec-h">Members</h3>
      ${current.length ? `${squads.map((sq) => `${oneList ? '' : `<h4 class="squad-h">${sq.no ? `${sq.no}. ` : ''}${esc(sq.name || 'Members')}</h4>`}${roster(sq.rows)}`).join('')}
`
        : note(C.profile ? 'No member list was on the saved page.' : 'No member list was saved for this clan.')}
      ${earlier.length ? `<details class="more"><summary>Earlier members (${earlier.length}), from older saved pages</summary>
        ${roster(earlier)}
      </details>` : ''}`;
  }

  // ---------- match
  async function matchPage() {
    const id = Number(params.get('id'));
    const M = await matchShard(id);
    if (!M) return fail('Match');
    setGame(M.game);
    const [C1, C2] = await Promise.all([clanShard(M.c1), clanShard(M.c2)]);
    document.title = `ClanBase — ${M.n1} vs ${M.n2}`;
    const r1 = won(M.result, 'clan1');
    const r2 = r1 === 'w' ? 'l' : r1 === 'l' ? 'w' : r1;
    const D = M.detail;
    // The match list's date is the reliable one; some match pages were parsed with the capture's year.
    const when = M.date ? (M.date.length > 10 || !D || !D.time ? M.date : `${M.date}${D.time.slice(10)}`) : (D && D.time) || null;
    const status = /noshow/.test(M.result || '') ? 'No-show' : r1 === 'd' ? 'Draw' : r1 ? `${esc(r1 === 'w' ? M.n1 : M.n2)} won` : 'Result unknown';
    const delta = (p) => (p == null ? '' : `<span class="delta ${p >= 0 ? 'up' : 'dn'}">${p >= 0 ? '+' : '−'}${Math.abs(p)}</span>`);
    const team = (cid, name, C, pts, away) => `
      <div class="sb-team${away ? ' away' : ''}">
        <div>
          <div class="sb-name">${clanA(cid, name)}</div>
          <div class="sb-meta">${C && C.country ? `<span>${flag(C.country)}${esc(C.country)}</span>` : ''}${pts != null ? `<span>${delta(pts)} pts</span>` : ''}</div>
        </div>
      </div>`;
    const h2h = C1 ? C1.matches.filter((m) => m[3] === M.c2) : [];
    const h2hTally = { w: 0, l: 0, d: 0 };
    h2h.forEach((m) => { if (h2hTally[m[7]] != null) h2hTally[m[7]] += 1; });
    const rules = D ? Object.entries(D.rules) : [];

    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › ${ladderA(M.lid, M.lname)} › <span>Match #${num(id)}</span>`,
      title: `<h1>${esc(M.n1)} <span class="dim" style="font-size:16px">vs</span> ${esc(M.n2)}</h1>`,
      sub: [`${gi(game)}${esc(M.lname || '')}`, day(when, true), `Match #${num(id)}`],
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
    app.querySelectorAll('[data-emblem]').forEach((el) => window.cbEmblem && el.insertAdjacentHTML('beforeend', window.cbEmblem()));
  }

  // Cup matches: both lineups (player of the match marked), the match report and the comments
  function cupExtras(X) {
    const lineups = X.lineups.filter((side) => side.players.length);
    const comment = (c) => `
      <article class="post">
        <header>
          <span class="p-author">${posterA(c[0], c[1], c[2])}</span>
          ${c[3] ? `<span class="p-clan">${c[4] ? clanA(c[4], c[3]) : esc(c[3])}</span>` : ''}
          <time>${c[5] ? day(c[5], true) : ''}</time>
        </header>
        <div class="p-body">${c[6] || '<span class="dim">(empty)</span>'}</div>
      </article>`;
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
      ${X.comments.length ? `<h3 class="sec-h">Comments <small>${X.comments.length}</small></h3><div class="posts">${X.comments.map(comment).join('')}</div>` : ''}`;
  }

  // ---------- player
  const playsFor = (R) => R.clans.map((k) => `${flag(k.country)}<a href="${cbUrl.team(k.id)}">${esc(k.name)}</a>`).join(', ');
  const wireRename = (user) => app.querySelector('#rename')?.addEventListener('click', (e) => window.cbRename(e.target, user));

  // Someone who is new here, so without a page in the archive
  async function newPlayerPage(id) {
    const [R, me] = await Promise.all([live(`player?id=${id}`), window.cbMe]);
    if (!R?.user) return fail('Player');
    if (R.old) { location.replace(cbUrl.player(R.old)); return; } // has an old page back since
    const { nick, country } = R.user;
    document.title = `ClanBase — ${nick}`;
    app.innerHTML = `${frame({
      actions: me?.user?.id === R.user.id ? '<button class="btn-ghost" id="rename">Change nick</button>' : '',
      crumbs: `<a href="/">Home</a> › <a href="/players">Players</a> › <span>${esc(nick)}</span>`,
      title: `<h1>${esc(nick)}</h1>`,
      sub: [country && `${flag(country)}${esc(country)}`],
    })}
      <div class="two-col">
        <section><h3 class="sec-h">General</h3>${kv([['Nickname', esc(nick)], ['Country', country && `${flag(country)}${esc(country)}`], ['Plays now for', playsFor(R)]])}</section>
      </div>`;
    wireRename(me?.user);
  }

  async function playerPage() {
    const id = params.get('id') || '';
    if (/^user:\d+$/.test(id)) return newPlayerPage(id);
    if (!/^(hid|pid):\d+$/.test(id)) return fail('Player');
    const [P, back] = await Promise.all([playerShard(id), live(`player?id=${id}`)]);
    if (!P) return fail('Player');
    if (P.moved) { location.replace(cbUrl.player(P.moved)); return; } // merged into another page
    const now = back?.user ? playsFor(back) : '';
    setGame((P.games || [])[0]);
    const nick = back?.user?.nick || P.nick; // whoever has the account back can rename it
    const aka = [P.nick, ...P.nicks].filter((n) => n !== nick);
    document.title = `ClanBase — ${nick}`;
    const firsts = P.clans.map((c) => c.first).filter(Boolean).sort();
    const lasts = P.clans.map((c) => c.last).filter(Boolean).sort();
    // Theirs: they can rename it. Nobody's yet: the admin can invite them, anyone else can say it's them
    const viewer = back && await window.cbMe, me = back?.user ? null : viewer;
    const mine = back?.user && viewer?.players?.includes(id);
    const invite = me?.user?.owner;
    const asked = me?.requests?.find((q) => q.player_id === id);
    const claim = !me || invite ? '' : asked ? (asked.refused ? '' : '<span class="now">Waiting for the admin</span>') : `<a class="btn" href="/account#claim=${id}">This is me</a>`;
    app.innerHTML = `${frame({
      actions: mine ? '<button class="btn-ghost" id="rename">Change nick</button>' : invite ? '<button class="btn" id="invite">Create invite</button>' : claim,
      crumbs: `${crumbsBase} › <a href="/players">Players</a> › <span>${esc(nick)}</span>`,
      title: `<h1>${esc(nick)}</h1>`,
      sub: [P.country && `${flag(P.country)}${esc(P.country)}`, gameList(P.games), id.startsWith('hid') ? `ClanBase ID ${num(id.slice(4))}` : 'Membership record'],
    })}
      <div class="stats">
        <div class="stat gold"><span>Clans</span><b>${P.clans.length}</b></div>
        <div class="stat"><span>First seen</span><b>${firsts.length ? day(firsts[0]) : '—'}</b></div>
        <div class="stat"><span>Last seen</span><b>${lasts.length ? day(lasts[lasts.length - 1]) : '—'}</b></div>
        <div class="stat"><span>Nicknames</span><b>${aka.length + 1}</b></div>
      </div>
      <div class="two-col">
        <section><h3 class="sec-h">General</h3>${kv([['Nickname', esc(nick)], ['Also known as', aka.length && esc(aka.join(', '))], ['Country', P.country && `${flag(P.country)}${esc(P.country)}`], ['Plays now for', now]])}</section>
      </div>
      <h3 class="sec-h">Clan history</h3>
      ${table([{ h: 'Clan' }, { h: 'Nick' }],
        P.clans.map((c) => [`${clanA(c.cid, c.clan)}${c.cup ? cupGif(c.cup.icon, c.cup.title) : ''}`, esc(c.nick || '—')]))}`;
    wireRename(viewer?.user);
    app.querySelector('#invite')?.addEventListener('click', (e) => window.cbInvite(e.target, id, P.nick, (html) => {
      app.querySelector('.made')?.remove();
      app.querySelector('.pagetitle').insertAdjacentHTML('afterend', `<div class="form made" style="max-width:none;margin-top:14px">${html}</div>`);
      return app.querySelector('.made');
    }));
  }

  // ---------- search
  async function searchPage() {
    if (location.hash === '#players' && params.get('type') !== 'players') { location.replace(`/players${location.search}`); return; } // an older link
    const type = params.get('type') === 'players' ? 'players' : 'clans';
    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › <span>Search</span>`,
      title: `<h1>${icon}Find clans and players</h1>`,
      sub: ['Medal of Honor, 2002–2013'],
      tabs: `<nav class="tabs">${[['clans', 'Clans'], ['players', 'Players']].map(([k, label]) => `<a href="/${k}" data-tab="${k}"${k === type ? ' class="on"' : ''}>${label}</a>`).join('')}</nav>`,
    })}
      <div class="toolbar">
        <input class="input wide" type="search" placeholder="${type === 'clans' ? 'Name or tag…' : 'Nickname…'}" aria-label="Search" value="${esc(params.get('q') || '')}" autofocus>
        <span class="r dim count"></span>
      </div>
      <div class="list"><p class="dim">Loading…</p></div>`;
    const input = app.querySelector('.toolbar .input'), list = app.querySelector('.list'), count = app.querySelector('.count');
    let draw;
    if (type === 'clans') {
      const clans = await get('search-clans.json');
      draw = (q) => {
        const c = filterRows(clans, q, (r) => [r[1], r[2], r[5]]);
        count.textContent = plural(c.length, 'clan');
        paged(list, [{ h: 'Clan' }, { h: 'Tag', hide: 'xs' }, { h: 'Matches', cls: 'num' }],
          c.map((r) => [`<span class="clan-cell">${flag(r[3])}${clanA(r[0], r[1])}</span>${r[5] && q.trim() && !`${r[1]} ${r[2]}`.toLowerCase().includes(q.trim().toLowerCase()) ? ` <span class="dim small">aka ${esc(r[5].split(' | ').find((n) => n.toLowerCase().includes(q.trim().toLowerCase())) || '')}</span>` : ''}`, esc(r[2] || ''), num(r[4])]), { per: 50, empty: 'No clan matches that.' });
      };
    } else {
      const [saved, renamed] = await Promise.all([get('search-players.json'), live('nicks')]);
      const now = new Map(renamed?.nicks); // players who are back go by the nick they use today, and are still found by the old one
      const players = saved.map((r) => (now.has(r[0]) && now.get(r[0]) !== r[1] ? [r[0], now.get(r[0]), r[2], r[3], [r[1], r[4]].filter(Boolean).join(' | ')] : r)).concat(renamed?.fresh || []);
      draw = (q) => {
        const p = filterRows(players, q, (r) => [r[1], r[4]]); // r[4]: other nicks of players shown under one name
        count.textContent = plural(p.length, 'player');
        paged(list, [{ h: 'Player' }, { h: 'Clans', cls: 'num' }],
          p.map((r) => [`${flag(r[2])}<a href="${cbUrl.player(r[0])}">${esc(r[1])}</a>`, num(r[3])]), { per: 50, empty: 'No player matches that.' });
      };
    }
    const show = () => { // the address and the other tab keep what you typed
      const q = input.value ? `?q=${encodeURIComponent(input.value)}` : '';
      history.replaceState(null, '', `/${type}${q}`);
      app.querySelectorAll('[data-tab]').forEach((a) => { a.href = `/${a.dataset.tab}${q}`; });
      draw(input.value);
    };
    input.addEventListener('input', debounce(show, 150));
    show();
  }

  // ---------- forums: ClanBase's MoH: Allied Assault and MoH: Spearhead forums, every saved thread
  const posterA = (nick, pl, country) => `${flag(country)}${pl ? `<a href="${cbUrl.player(pl)}">${esc(nick)}</a>` : esc(nick || 'Unknown')}`;

  async function forumPage() {
    if (!GAMES[game].forum) setGame('aa');
    const idx = await get(GAMES[game].forum); // [id, title, starter, starterId, first, last, posts, lastNick]
    const posts = idx.reduce((n, t) => n + t[6], 0);
    const years = idx.map((t) => (t[4] || '').slice(0, 4)).filter(Boolean).sort();
    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › <span>Forum</span>`,
      title: `<h1>${icon}MoH: ${GAMES[game].name} forum</h1>`,
      sub: [plural(idx.length, 'thread'), plural(posts, 'post'), years.length ? `${years[0]}–${years[years.length - 1]}` : ''],
      tabs: `<nav class="tabs">${['aa', 'sh'].map((g) => `<a href="${cbUrl.forum(g)}"${g === game ? ' class="on"' : ''}>${GAMES[g].name}</a>`).join('')}</nav>`,
    })}
      <div class="toolbar">
        <input class="input wide" type="search" placeholder="Search titles and authors…" aria-label="Search the forum">
        <span class="seg sort"><a href="#" data-sort="last" class="on">Latest</a><a href="#" data-sort="posts">Most replies</a></span>
        <span class="r dim count"></span>
      </div>
      <div class="threads"></div>`;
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

  async function threadPage() {
    const id = params.get('id') || '';
    if (!/^\w+$/.test(id)) return fail('Thread');
    let T;
    try { T = await get(`forum/${id}.json`); } catch { return fail('Thread'); }
    setGame(T.game);
    document.title = `ClanBase — ${T.title}`;
    // posts: [nick, playerId, country, clan, cid, crew, date, subject, html, depth], each reply after the
    // post it answers, one deeper; shown nested, like the comments on Reddit
    const first = T.posts[0];
    const by = (p) => `<span class="p-author">${posterA(p[0], p[1], p[2])}${p[5] ? '<span class="crew-tag">Crew</span>' : ''}</span>
      ${p[3] ? `<span class="p-clan">${p[4] ? clanA(p[4], p[3]) : esc(p[3])}</span>` : ''}<time>${day(p[6], true)}</time>`;
    const said = (p) => `${p[7] ? `<b class="c-subject">${esc(p[7])}</b>` : ''}<div class="p-body">${p[8] || (p[7] ? '' : '<span class="dim">(empty)</span>')}</div>`;
    let at = 1;
    const replies = (depth) => {
      let out = '';
      while (at < T.posts.length && T.posts[at][9] >= depth) {
        const p = T.posts[at];
        at += 1;
        const kids = replies(p[9] + 1);
        out += `<div class="cmt"><header>${by(p)}</header>${said(p)}${kids ? `<div class="kids${p[9] > 6 ? ' deep' : ''}">${kids}</div>` : ''}</div>`;
      }
      return out;
    };
    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › <a href="${cbUrl.forum(game)}">Forum</a> › <span>${esc(T.title)}</span>`,
      title: `<h1>${esc(T.title)}</h1>`,
      sub: [`Started by ${esc(first[0] || 'Unknown')}`, day(first[6])],
    })}
      <article class="c-op"><header>${by(first)}</header>${said(first)}</article>
      ${T.posts.length > 1 ? `<div class="comments">${replies(1)}</div>` : ''}
      <nav class="thread-nav">
        ${T.newer ? `<a class="btn-ghost" href="${cbUrl.thread(T.newer)}">← Newer thread</a>` : '<span></span>'}
        <a class="btn-ghost" href="${cbUrl.forum(game)}">All threads</a>
        ${T.older ? `<a class="btn-ghost" href="${cbUrl.thread(T.older)}">Older thread →</a>` : '<span></span>'}
      </nav>`;
  }

  const pages = { home: homePage, ladder: ladderPage, clan: clanPage, match: matchPage, player: playerPage, search: searchPage, forum: forumPage, thread: threadPage };
  app.innerHTML = '<p class="dim loading">Loading the archive…</p>';
  (pages[view] || homePage)().catch((e) => {
    console.error(e);
    app.innerHTML = note(`Couldn’t load the archive data (${esc(e.message)}).`);
  });
})();
