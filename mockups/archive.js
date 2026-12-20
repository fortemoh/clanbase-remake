// Archive pages: ClanBase Allied Assault data recovered from the Wayback Machine.
// Data comes from data/*.json (written by tools/export_archive.py). Each page sets
// <body data-archive="home|ladder|clan|match|player|search"> and has <main id="app">.
(() => {
  const view = document.body.dataset.archive;
  const app = document.getElementById('app');
  const params = new URLSearchParams(location.search);
  const SHARDS = { c: 500, m: 1000, p: 200 };

  // ---------- helpers
  const cache = new Map();
  const get = (path) => {
    if (!cache.has(path)) {
      cache.set(path, fetch(`data/${path}`).then((r) => {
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

  const FLAGS = {
    Netherlands: 'nl', Germany: 'de', Poland: 'pl', Estonia: 'ee', Croatia: 'hr', France: 'fr', Belgium: 'be',
    Spain: 'es', Portugal: 'pt', Sweden: 'se', Finland: 'fi', Denmark: 'dk', Norway: 'no', 'United Kingdom': 'uk',
    Europe: 'eu', Hungary: 'hu', Israel: 'il', Italy: 'it', USA: 'us', 'Czech Republic': 'cz', Slovenia: 'si',
    Austria: 'at', Switzerland: 'ch', Greece: 'gr', Ireland: 'ie', Canada: 'ca', 'Russian Federation': 'ru',
    Ukraine: 'ua', Romania: 'ro', Lithuania: 'lt', Latvia: 'lv', 'Slovak Republic': 'sk', Iceland: 'is',
    Turkey: 'tr', Luxembourg: 'lu', Bulgaria: 'bg', Serbia: 'rs', International: 'int',
  };
  const flag = (c) => (c ? `<i class="f ${FLAGS[c] || 'xx'}" title="${esc(c)}"></i>` : '');
  const clanA = (cid, name, cls = '') => (cid ? `<a${cls ? ` class="${cls}"` : ''}${String(name || '').length > 28 ? ` title="${esc(name)}"` : ''} href="archive-clan.html?id=${cid}">${esc(name)}</a>` : esc(name));
  const ladderA = (lid, name) => `<a href="archive-ladder.html?id=${lid}">${esc(name || `Ladder #${lid}`)}</a>`;
  const archived = (url, label = 'View on archive.org') => (url ? `<a class="btn-ghost" href="${esc(url)}" target="_blank" rel="noopener">${label} ↗</a>` : '');
  const initials = (tag, name) => esc((String(tag || name || '?').replace(/[^\p{L}\p{N}]/gu, '') || '?').slice(0, 3));
  const icon = '<img class="t-icon" src="img/mohaa.svg" alt="">';
  const crumbsBase = '<a href="archive.html">Allied Assault archive</a>';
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
  const trophySvg = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.2A5 5 0 0 1 13 14.8V18h3v3H8v-3h3v-3.2A5 5 0 0 1 8.2 12H8a4 4 0 0 1-4-4V5h3V3Zm-1 4v1a2 2 0 0 0 1 1.7V7H6Zm11 0v2.7A2 2 0 0 0 18 8V7h-1Z"/></svg>';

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
  const matchCells = (m) => {
    const r1 = won(m[8], 'clan1');
    const cls = (r) => (r === 'w' ? 'winner' : r === 'l' ? 'loser' : '');
    const r2 = r1 === 'w' ? 'l' : r1 === 'l' ? 'w' : r1;
    return [
      `<span class="dim">${day(m[1])}</span>`,
      clanA(m[2], m[3], cls(r1)),
      `<a class="score" href="archive-match.html?id=${m[0]}">${esc(m[6])}–${esc(m[7])}</a>${/noshow/.test(m[8]) ? ' <span class="dim">(no-show)</span>' : ''}`,
      clanA(m[4], m[5], cls(r2)),
      `<span class="maps">${esc(m[9])}</span>`,
      m[10] ? `<a href="archive-match.html?id=${m[0]}" title="Match page archived">✓</a>` : '<span class="dim">—</span>',
    ];
  };

  const fail = (what) => {
    app.innerHTML = frame({ crumbs: `${crumbsBase} › <span>Not found</span>`, title: `<h1>${icon}${what} not found</h1>` })
      + note(`Nothing in the archive has this id. Try the <a href="archive-search.html">search</a>.`);
  };

  // ---------- archive home: totals, matches per year, every ladder and cup
  async function homePage() {
    const idx = await get('index.json');
    const T = idx.totals;
    const years = Object.entries(idx.years);
    const max = Math.max(...years.map(([, n]) => n));
    const peak = years.find(([, n]) => n === max)[0];

    app.innerHTML = `${frame({
      crumbs: `<a href="index.html">Home</a> › <span>Allied Assault archive</span>`,
      title: `<h1>${icon}Allied Assault archive</h1>`,
      sub: ['ClanBase 2002–2013', 'Recovered from the Wayback Machine'],
      tabs: tabsNav([['ladders', 'Ladders', T.ladders], ['cups', 'Cups', T.cups], ['clans', 'Top clans']]),
    })}
      <div class="stats">
        <div class="stat gold"><span>Matches</span><b>${num(T.matches)}</b></div>
        <div class="stat"><span>Clans</span><b>${num(T.clans)}</b></div>
        <div class="stat"><span>Ladders &amp; cups</span><b>${num(T.ladders + T.cups)}</b></div>
        <div class="stat"><span>Players</span><b>${num(T.players)}</b></div>
      </div>
      ${note(`Everything here was rebuilt from ClanBase pages saved by the Wayback Machine between ${day(T.first)} and ${day(T.last)}.
        The archive only holds pages someone happened to save, so the record has gaps: rankings show the top 40,
        ${num(T.profiles)} clans have a full profile, and ${num(T.match_pages)} matches have their own page.`)}
      <h3 class="sec-h">Matches per year</h3>
      <figure class="yc" role="img" aria-label="Matches recovered per year: ${years.map(([y, n]) => `${y}: ${n}`).join(', ')}">
        ${years.map(([y, n]) => `<div class="yc-col${y === peak ? ' peak' : ''}" tabindex="0"><span class="yc-v">${num(n)}</span><i style="height:${Math.max(1.5, (100 * n) / max)}%"></i><span class="yc-y">${y.slice(2)}</span></div>`).join('')}
      </figure>
      <section data-pane="ladders"></section>
      <section data-pane="cups"></section>
      <section data-pane="clans">
        <h3 class="sec-h">Most matches recovered</h3>
        ${table([{ h: '#', cls: 'c' }, { h: 'Clan' }, { h: 'Tag', hide: 'xs' }, { h: 'Matches', cls: 'num' }],
          idx.top_clans.map((c, i) => [`<span class="rank-n">${i + 1}</span>`, `<span class="clan-cell">${flag(c[3])}${clanA(c[0], c[1])}</span>`, esc(c[2]), num(c[4])]), 'compact')}
        <p class="more-link"><a href="archive-search.html">Search all ${num(T.clans)} clans »</a></p>
      </section>`;

    const listPane = (kind) => {
      const pane = app.querySelector(`[data-pane="${kind === 'ladder' ? 'ladders' : 'cups'}"]`);
      const all = idx.ladders.filter((l) => l.kind === kind).sort((a, b) => b.matches - a.matches || b.snaps - a.snaps);
      const regions = [...new Set(all.map((l) => l.region).filter(Boolean))].sort();
      pane.innerHTML = `
        <div class="toolbar">
          <input class="input" type="search" placeholder="Filter ${kind}s…" aria-label="Filter ${kind}s">
          <select class="input sel" aria-label="Region"><option value="">All regions</option>${regions.map((r) => `<option>${esc(r)}</option>`).join('')}</select>
          <span class="r dim count"></span>
        </div><div class="list"></div>`;
      const [input, sel] = pane.querySelectorAll('.input');
      const cols = [{ h: kind === 'ladder' ? 'Ladder' : 'Cup' }, { h: 'Region', hide: 'xs' }, { h: 'Team size', hide: 'sm' },
        { h: 'Years', cls: 'c', hide: 'sm' }, { h: 'Matches', cls: 'num' }, { h: 'Rankings', cls: 'num', hide: 'xs' }];
      const draw = () => {
        const rows = filterRows(all, input.value, (l) => [l.name, l.series]).filter((l) => !sel.value || l.region === sel.value);
        pane.querySelector('.count').textContent = plural(rows.length, kind);
        paged(pane.querySelector('.list'), cols, rows.map((l) => [
          `<img class="i-game" src="img/mohaa.svg" alt="">${ladderA(l.id, l.name)}`,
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
    listPane('cup');
    wireTabs([['ladders'], ['cups'], ['clans']]);
  }

  // ---------- ladder or cup
  async function ladderPage() {
    const id = Number(params.get('id'));
    let L;
    try { L = await get(`l/${id}.json`); } catch { return fail('Ladder'); }
    document.title = `ClanBase — ${L.name}`;
    const cup = L.kind === 'cup';
    const defs = [['ranking', cup ? 'Standings' : 'Ranking'], ['matches', 'Matches', L.match_total], ['rules', 'Rules']];
    const rec = (L.record || '').match(/^(\d+)\s*(.*)$/);

    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › <a href="archive.html#${cup ? 'cups' : 'ladders'}">${cup ? 'Cups' : 'Ladders'}</a> › <span>${esc(L.name)}</span>`,
      title: `<h1>${icon}${esc(L.name)}</h1>`,
      sub: [L.region && `${flag(L.region)}${esc(L.region)}`, cup ? esc(L.series || 'Cup') : 'Ladder', L.platform && esc(L.platform), L.size && esc(L.size), L.started && `Started ${esc(L.started)}`],
      actions: archived(L.src),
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

  function rankingPane(L, el) {
    if (!L.snaps.length) {
      el.innerHTML = note('No ranking page for this one was saved by the Wayback Machine. Its matches are under <a href="#matches">Matches</a>.');
      return;
    }
    const snaps = L.snaps.slice().reverse();
    const anyHyb = snaps.some((s) => s.hyb);
    el.innerHTML = `
      <div class="toolbar">
        <select class="input sel" aria-label="Snapshot">${snaps.map((s, i) => `<option value="${i}">${day(s.t)}${s.hyb ? ' · + hibernating' : ''}</option>`).join('')}</select>
        <input class="input" type="search" placeholder="Find a clan…" aria-label="Find a clan">
        ${anyHyb ? '<label class="hyb-toggle"><input type="checkbox" checked> Include hibernating clans</label>' : ''}
        <span class="r src"></span>
      </div><div class="hyb-note"></div><div class="list"></div>`;
    const sel = el.querySelector('select');
    const input = el.querySelector('input[type="search"]');
    const toggle = el.querySelector('.hyb-toggle input');
    // rows: [rank, cid, name, tag, country, rating, w, l, d, streak, act30, nr1, group, rounds]
    const cols = [
      { h: 'Rank' }, { h: 'Clan' }, { h: 'Rating', cls: 'num' }, { h: 'W–L–D', cls: 'c', hide: 'xs' }, { h: 'Win %', cls: 'num', hide: 'sm' },
      { h: 'Streak', cls: 'c', hide: 'xs' }, { h: '30 days', cls: 'num', hide: 'sm' }, { h: 'Nr 1 since', hide: 'sm' },
    ];
    const rankRow = (r, rankHtml, hyb) => ({
      cls: hyb ? 'hyb' : r[0] && r[0] <= 3 ? `r${r[0]}` : '',
      cells: [
        `<span class="rank-cell">${rankHtml}</span>`,
        `<span class="clan-cell">${flag(r[4])}${clanA(r[1], r[2])}${hyb ? '<span class="hyb-tag" title="In ClanBase’s hibernation list">Hibernating</span>' : ''}</span>`,
        `<span class="rating">${rating(r[5])}</span>`, `<span class="rec">${wld(r[6], r[7], r[8])}</span>`, pct(r[6], r[7], r[8]),
        streak(r[9]), r[10] == null ? '<span class="dim">—</span>' : num(r[10]), r[11] ? day(r[11]) : '<span class="dim">—</span>',
      ],
    });

    const draw = () => {
      const i = Number(sel.value);
      const snap = snaps[i];
      const withHyb = Boolean(snap.hyb && (!toggle || toggle.checked || !snap.rows.length));
      const prev = snaps[i + 1] && snaps[i + 1].rows.length && new Map(snaps[i + 1].rows.map((r) => [r[1], r[0]]));
      const links = [snap.src && `<a href="${esc(snap.src)}" target="_blank" rel="noopener">Ranking on archive.org ↗</a>`,
        withHyb && snap.hyb.src && `<a href="${esc(snap.hyb.src)}" target="_blank" rel="noopener">Hibernation list ↗</a>`].filter(Boolean);
      el.querySelector('.src').innerHTML = links.join(' · ');
      const q = input.value;
      const isGroups = snap.rows.some((r) => r[12] || r[13]);
      const hnote = el.querySelector('.hyb-note');
      hnote.innerHTML = '';

      if (isGroups) {
        const rows = filterRows(snap.rows, q, (r) => [r[2], r[3]]);
        const sorted = rows.slice().sort((a, b) => String(a[12] || '').localeCompare(String(b[12] || '')) || a[0] - b[0]);
        paged(el.querySelector('.list'), [{ h: 'Group', cls: 'c' }, { h: 'Rank', cls: 'c' }, { h: 'Clan' }, { h: 'W–L–D', cls: 'c' }, { h: 'Rounds', cls: 'c', hide: 'xs' }],
          sorted.map((r) => ({ cls: r[0] === 1 ? 'r1' : '', cells: [esc(r[12] || '—'), `<span class="rank-n">${r[0]}</span>`, `<span class="clan-cell">${flag(r[4])}${clanA(r[1], r[2])}</span>`, wld(r[6], r[7], r[8]), esc(r[13] || '—')] })),
          { per: 60, cls: 'compact' });
        return;
      }

      if (!withHyb) {
        if (anyHyb && !snap.hyb && toggle && toggle.checked) {
          hnote.innerHTML = note('No hibernation list was saved near this date, so only active clans are shown. Dates marked “+ hibernating” in the list have one.');
        }
        const mv = (r) => {
          if (!prev) return '';
          const was = prev.get(r[1]);
          if (was == null) return '<span class="mv new">NEW</span>';
          return was > r[0] ? `<span class="mv up">▲${was - r[0]}</span>` : was < r[0] ? `<span class="mv dn">▼${r[0] - was}</span>` : '<span class="mv eq">–</span>';
        };
        const rows = filterRows(snap.rows, q, (r) => [r[2], r[3]]);
        paged(el.querySelector('.list'), cols, rows.map((r) => rankRow(r, `<span class="rank-n">${r[0]}</span>${mv(r)}`, false)), { per: 50, cls: 'compact' });
        return;
      }

      // Active and hibernating clans ranked together by rating, which is how ClanBase ranked.
      // A hibernating clan's place is only known where the saved active ranking covers its
      // rating: above the first saved rank (when ranks 1–40 are missing) or below the last
      // one (when ranks past 40 are missing) it is listed apart, without a place.
      const active = snap.rows;
      const seen = new Set(active.map((r) => r[1]));
      const hyb = snap.hyb.rows.filter((r) => !seen.has(r[1]));
      const ranks = active.map((r) => r[0]).filter(Boolean);
      const firstRank = ranks.length ? Math.min(...ranks) : 1;
      const lastRank = ranks.length ? Math.max(...ranks) : 0;
      let prevKey = Infinity;
      const items = active.map((r) => {
        const key = r[5] ?? (r[0] === 1 ? Infinity : prevKey); // rank 1's rating was hidden
        prevKey = key;
        return { r, hyb: false, key };
      }).concat(hyb.map((r) => ({ r, hyb: true, key: r[5] ?? -Infinity })));
      items.sort((x, y) => y.key - x.key || x.hyb - y.hyb || (x.r[0] || 0) - (y.r[0] || 0));
      const topKey = active.length && firstRank > 1 ? items.find((m) => !m.hyb).key : Infinity;
      const bottomKey = active.length && lastRank >= 40 ? items.filter((m) => !m.hyb).pop().key : -Infinity;
      let lastActive = active.length ? 0 : null;
      let hybAbove = 0;
      items.forEach((m) => {
        if (!m.hyb) { m.pos = m.r[0] + hybAbove; lastActive = m.r[0]; return; }
        m.zone = m.key > topKey ? 'above' : m.key < bottomKey ? 'below' : 'in';
        if (m.zone === 'in' && lastActive !== null) m.pos = lastActive + hybAbove + 1;
        hybAbove += 1;
      });
      const above = items.filter((m) => m.zone === 'above');
      const below = items.filter((m) => m.zone === 'below');
      const middle = items.filter((m) => !m.hyb || m.zone === 'in');
      const ordered = [
        ...above, ...(above.length ? [{ divider: `↑ Rated higher than rank ${firstRank}. Active ranks 1–${firstRank - 1} weren’t saved for this date, so these hibernating clans can’t be placed exactly.` }] : []),
        ...middle,
        ...(below.length ? [{ divider: `↓ Rated lower than rank ${lastRank}. Active clans past rank ${lastRank} weren’t saved, so these hibernating clans can’t be placed exactly.` }] : []), ...below,
      ];
      const hybMin = snap.hyb.rows.length ? Math.min(...snap.hyb.rows.map((r) => r[5] ?? Infinity)) : -Infinity;
      const maybeLow = snap.hyb.rows.length >= 40 && items.some((m) => !m.hyb && m.key < hybMin);
      const days = Math.round(Math.abs(new Date(snap.hyb.t) - new Date(snap.t)) / 864e5);
      hnote.innerHTML = note(active.length
        ? `Showing ${plural(active.length, 'active clan')} and ${plural(hyb.length, 'hibernating clan')} together, ranked by rating.
           The hibernation list is from ${day(snap.hyb.t)}${days ? ` (${plural(days, 'day')} ${new Date(snap.hyb.t) > new Date(snap.t) ? 'after' : 'before'} this ranking)` : ''}; ClanBase showed only its 40 highest-rated clans${maybeLow ? `, so clans rated under ${rating(hybMin)} may sit a few places lower than shown` : ''}.
           <span class="dim">#</span> is the clan’s rank in the active ranking.`
        : `Only ClanBase’s hibernation list was saved around ${day(snap.hyb.t)}: its 40 highest-rated clans, which had left the active ranking.`);
      const qq = q.trim().toLowerCase();
      const shown = ordered.filter((m) => (m.divider ? !qq : !qq || [m.r[2], m.r[3]].some((v) => v && String(v).toLowerCase().includes(qq))));
      paged(el.querySelector('.list'), cols, shown.map((m) => (m.divider ? { divider: m.divider }
        : rankRow(m.r, `${m.pos ? `<span class="rank-n">${m.pos}</span>` : '<span class="rank-n">·</span>'}${m.hyb ? '' : `<span class="mv eq orig" title="Rank in the active ranking">#${m.r[0]}</span>`}`, m.hyb))),
      { per: 50, cls: 'compact' });
    };
    sel.addEventListener('change', draw);
    input.addEventListener('input', debounce(draw));
    if (toggle) toggle.addEventListener('change', draw);
    draw();
  }

  function matchesPane(L, el) {
    const years = Object.keys(L.match_years).reverse();
    if (!L.match_total) { el.innerHTML = note('No matches from this one turned up in the saved clan pages.'); return; }
    if (L.match_total > Object.values(L.match_years).reduce((a, b) => a + b, 0)) years.push('undated');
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
      rows = await get(`lm/${L.id}-${y}.json`);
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
    return parts.join('') || note('No rules page for this one was saved by the Wayback Machine.');
  }

  // ---------- clan
  async function clanPage() {
    const id = Number(params.get('id'));
    const [C, idx] = await Promise.all([clanShard(id), get('index.json')]);
    if (!C) return fail('Clan');
    document.title = `ClanBase — ${C.name}`;
    const lname = new Map(idx.ladders.map((l) => [l.id, l.name]));
    const ms = C.matches; // [wid, date, lid, opp, oppName, myScore, oppScore, res, maps]
    const tally = { w: 0, l: 0, d: 0 };
    ms.forEach((m) => { if (tally[m[7]] != null) tally[m[7]] += 1; });
    const best = C.ladders.filter((l) => l[2]).sort((a, b) => a[2] - b[2])[0];
    const defs = [['overview', 'Overview'], ['matches', 'Matches', ms.length], ['members', 'Members', C.roster.length]];
    // Only link things that look like a web address ("soon" and "-" were common entries).
    const homepage = C.home && /^(https?:\/\/)?[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(C.home) ? (/^https?:\/\//i.test(C.home) ? C.home : `http://${C.home}`) : null;
    const year = (C.archived || '').slice(0, 4) || '2005';

    const matchRows = (list) => list.map((m) => [
      `<span class="dim">${day(m[1])}</span>`, clanA(m[3], m[4]),
      `<img class="i-game" src="img/mohaa.svg" alt="">${ladderA(m[2], lname.get(m[2]))}`,
      `<span class="maps">${esc(m[8])}</span>`,
      `<a class="score" href="archive-match.html?id=${m[0]}">${esc(m[5])}–${esc(m[6])}</a>`, resLabel[m[7]],
    ]);
    const mCols = [{ h: 'Date' }, { h: 'Opponent' }, { h: 'Ladder', hide: 'sm' }, { h: 'Maps', hide: 'sm' }, { h: 'Score', cls: 'c' }, { h: 'Result', cls: 'c' }];
    const award = (a) => {
      const t = a.title || '';
      const cls = /\bNr 1\b|^Winner\b|champion/i.test(t) ? 'g' : /\bNr 2\b|second|runner/i.test(t) ? 's' : 'b';
      return `<div class="trophy"><span class="ico ${cls}">${trophySvg}</span><span><b>${esc(t)}</b><small>Seen ${day(a.first_seen)}${a.last_seen && a.last_seen.slice(0, 10) !== a.first_seen.slice(0, 10) ? ` – ${day(a.last_seen)}` : ''}</small></span></div>`;
    };

    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › <a href="archive-search.html">Clans</a> › <span>${esc(C.name)}</span>`,
      title: `<div class="clan-id"><div class="clan-logo txt">${initials(C.tag, C.name)}</div><div>
        <h1>${esc(C.name)}${C.tag && C.tag !== C.name ? ` <span class="tag">${esc(C.tag)}</span>` : ''}</h1>
        <div class="pt-sub">${[C.country && `${flag(C.country)}${esc(C.country)}`, '<img class="i-game" src="img/mohaa.svg" alt="">Allied Assault', C.founded && `Founded ${esc(C.founded)}`, C.archived && `Profile saved ${tsDay(C.archived)}`].filter(Boolean).map((s) => `<span>${s}</span>`).join('')}</div>
      </div></div>`,
      actions: archived(C.src),
      tabs: tabsNav(defs),
    })}
      <section data-pane="overview">
        <div class="stats">
          <div class="stat gold"><span>Best rank</span><b>${best ? `#${best[2]} <small>${esc(best[1])}</small>` : '—'}</b></div>
          <div class="stat"><span>Matches</span><b>${num(ms.length)}</b></div>
          <div class="stat"><span>Win rate</span><b>${pct(tally.w, tally.l, tally.d)}</b></div>
          <div class="stat"><span>Record</span><b>${tally.w}<small>W</small> ${tally.l}<small>L</small> ${tally.d}<small>D</small></b></div>
        </div>
        ${C.profile ? '' : note('ClanBase’s page for this clan was never saved. What’s here comes from ladder rankings and other clans’ match lists.')}
        <div class="two-col">
          <section>
            <h3 class="sec-h">General</h3>
            ${kv([
              ['Name', esc(C.name)], ['Tag', C.tag && esc(C.tag)], ['Also known as', C.names.length && esc(C.names.join(', '))],
              ['Country', C.country && `${flag(C.country)}${esc(C.country)}`],
              ['Homepage', homepage && `<a href="https://web.archive.org/web/${year}/${esc(homepage)}" target="_blank" rel="noopener">${esc(C.home.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a> <span class="dim">(archived)</span>`],
              ['IRC', C.irc && esc(C.irc)], ['Last modified', C.modified && `<span class="dim">${esc(C.modified)}</span>`],
            ])}
          </section>
          <section>
            <h3 class="sec-h">Awards</h3>
            ${C.awards.length ? `<div class="trophies">${C.awards.slice(0, 6).map(award).join('')}</div>${C.awards.length > 6 ? `<details class="more"><summary>${C.awards.length - 6} more</summary><div class="trophies">${C.awards.slice(6).map(award).join('')}</div></details>` : ''}` : note('No awards recovered.')}
          </section>
        </div>
        <h3 class="sec-h">Ladders &amp; cups</h3>
        ${table([{ h: 'Ladder' }, { h: 'Best', cls: 'c' }, { h: 'Last rank', cls: 'c', hide: 'xs' }, { h: 'Rating', cls: 'num', hide: 'sm' }, { h: 'W–L–D', cls: 'c', hide: 'xs' }, { h: 'Seen in rankings', hide: 'sm' }],
          C.ladders.map((l) => ({ cls: l[2] === 1 ? 'r1' : '', cells: [
            `<img class="i-game" src="img/mohaa.svg" alt="">${ladderA(l[0], l[1])}`, l[2] ? `<span class="rank-n">${l[2]}</span>` : '<span class="dim">—</span>',
            l[3] ? num(l[3]) : '<span class="dim">—</span>', `<span class="rating">${rating(l[4])}</span>`, `<span class="rec">${wld(l[5], l[6], l[7])}</span>`,
            `${l[8] ? `${plural(l[8], 'time')} <span class="dim">· ${day(l[9])}${l[10] !== l[9] ? ` – ${day(l[10])}` : ''}</span>` : l[11] ? '' : '<span class="dim">Member</span>'}${l[11] && (!l[10] || l[11] > l[10]) ? `<span class="hyb-tag" title="Last seen in the hibernation list">Hibernating ${day(l[11]).split(' ').pop()}</span>` : ''}`,
          ] })), 'compact')}
        <h3 class="sec-h">Recent matches ${ms.length > 10 ? `<span class="r"><a href="#matches">All ${num(ms.length)} »</a></span>` : ''}</h3>
        ${table(mCols, matchRows(ms.slice(0, 10)))}
      </section>
      <section data-pane="matches">
        <div class="toolbar">
          <select class="input sel" aria-label="Ladder"><option value="">All ladders</option>${[...new Set(ms.map((m) => m[2]))].map((lid) => `<option value="${lid}">${esc(lname.get(lid) || `Ladder #${lid}`)}</option>`).join('')}</select>
          <input class="input" type="search" placeholder="Find an opponent…" aria-label="Find an opponent">
          <span class="r dim count"></span>
        </div><div class="list"></div>
      </section>
      <section data-pane="members">
        ${C.roster.length ? `${table([{ h: 'Player' }, { h: 'Squad' }, { h: 'Country', hide: 'sm' }, { h: 'Seen', hide: 'xs' }],
          C.roster.map((p) => [
            `${p[0] ? `<a href="archive-player.html?id=${p[0]}">${esc(p[1])}</a>` : esc(p[1])}${p[4] ? ' <span class="role lead">Leader</span>' : ''}${p[5] === 'suspended' ? ' <span class="dim">(suspended)</span>' : ''}`,
            esc(p[3] || '—'), `${flag(p[2])}${esc(p[2] || '—')}`, `<span class="dim">${day(p[6])}${p[7] && p[7] !== p[6] ? ` – ${day(p[7])}` : ''}</span>`,
          ]))}` : note('No member list was saved for this clan.')}
      </section>`;

    const pane = app.querySelector('[data-pane="matches"]');
    const [sel, input] = pane.querySelectorAll('.input');
    const draw = () => {
      const rows = filterRows(ms, input.value, (m) => [m[4]]).filter((m) => !sel.value || String(m[2]) === sel.value);
      pane.querySelector('.count').textContent = plural(rows.length, 'match', 'matches');
      paged(pane.querySelector('.list'), mCols, matchRows(rows));
    };
    sel.addEventListener('change', draw);
    input.addEventListener('input', debounce(draw));
    draw();
    wireTabs(defs);
  }

  // ---------- match
  async function matchPage() {
    const id = Number(params.get('id'));
    const M = await matchShard(id);
    if (!M) return fail('Match');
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
        <div class="clan-logo txt">${initials(C && C.tag, name)}</div>
        <div>
          <div class="sb-name">${clanA(cid, name)}</div>
          <div class="sb-meta">${C && C.country ? `<span>${flag(C.country)}${esc(C.country)}</span>` : ''}${pts != null ? `<span>${delta(pts)} pts</span>` : ''}</div>
        </div>
      </div>`;
    const h2h = C1 ? C1.matches.filter((m) => m[3] === M.c2) : [];
    const h2hTally = { w: 0, l: 0, d: 0 };
    h2h.forEach((m) => { if (h2hTally[m[7]] != null) h2hTally[m[7]] += 1; });
    const rules = D ? Object.entries(D.rules) : [];
    const media = M.media.map((u) => `<li><a href="https://web.archive.org/web/2006/${esc(u)}" target="_blank" rel="noopener">${/demo/i.test(u) ? 'Demo' : /\.(jpe?g|png|gif)$/i.test(u) ? 'Screenshot' : 'Link'}</a> <span class="dim">${esc(u.replace(/^https?:\/\//, '').slice(0, 70))}</span></li>`);

    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › ${ladderA(M.lid, M.lname)} › <span>Match #${num(id)}</span>`,
      title: `<h1>${esc(M.n1)} <span class="dim" style="font-size:16px">vs</span> ${esc(M.n2)}</h1>`,
      sub: [`<img class="i-game" src="img/mohaa.svg" alt="">${esc(M.lname || '')}`, day(when, true), `Match #${num(id)}`],
      actions: archived(M.src),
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
            ['Ladder', ladderA(M.lid, M.lname)], ['Played', day(when, true)], ['Team size', D && D.size && esc(D.size)],
            ['Maps', M.maps && esc(M.maps)],
            ...rules.map(([k, v]) => [esc(k), esc(v)]),
            ['Rating points', (M.p1 != null || M.p2 != null) && `${esc(M.n1)} ${delta(M.p1) || '—'} · ${esc(M.n2)} ${delta(M.p2) || '—'}`],
          ])}
          ${D && D.text ? `<blockquote class="report">${esc(D.text)}</blockquote>` : ''}
          ${D ? '' : note('Only the clans’ match lists were saved for this match, not its own page, so the kick-off time, server rules and lineups are unknown.')}
        </section>
        <section>
          <h3 class="sec-h">Head to head</h3>
          ${h2h.length ? `<div class="h2h"><div><b class="${h2hTally.w > h2hTally.l ? 'lead' : ''}">${h2hTally.w}</b><small>${esc(M.n1)}</small></div><span class="vsx">${plural(h2hTally.d, 'draw')}</span><div><b class="${h2hTally.l > h2hTally.w ? 'lead' : ''}">${h2hTally.l}</b><small>${esc(M.n2)}</small></div></div>
            ${table([{ h: 'Date' }, { h: 'Score', cls: 'c' }, { h: 'Result', cls: 'c' }], h2h.slice(0, 8).map((m) => ({ cls: m[0] === id ? 'r1' : '', cells: [`<span class="dim">${day(m[1])}</span>`, `<a class="score" href="archive-match.html?id=${m[0]}">${esc(m[5])}–${esc(m[6])}</a>`, resLabel[m[7]]] })), 'compact')}`
            : note('No other matches between these clans were recovered.')}
          ${media.length ? `<h3 class="sec-h">Demos &amp; screenshots</h3><ul class="demos">${media.join('')}</ul><p class="dim small">Links go to the Wayback Machine, which saved few of these files.</p>` : ''}
        </section>
      </div>`;
    app.querySelectorAll('[data-emblem]').forEach((el) => window.cbEmblem && el.insertAdjacentHTML('beforeend', window.cbEmblem()));
  }

  // ---------- player
  async function playerPage() {
    const id = params.get('id') || '';
    if (!/^(hid|pid):\d+$/.test(id)) return fail('Player');
    const P = await playerShard(id);
    if (!P) return fail('Player');
    document.title = `ClanBase — ${P.nick}`;
    const firsts = P.clans.map((c) => c.first).filter(Boolean).sort();
    const lasts = P.clans.map((c) => c.last).filter(Boolean).sort();
    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › <a href="archive-search.html?type=players">Players</a> › <span>${esc(P.nick)}</span>`,
      title: `<h1>${esc(P.nick)}</h1>`,
      sub: [P.country && `${flag(P.country)}${esc(P.country)}`, '<img class="i-game" src="img/mohaa.svg" alt="">Allied Assault', id.startsWith('hid') ? `ClanBase ID ${num(id.slice(4))}` : 'Membership record'],
      actions: archived(P.src),
    })}
      <div class="stats">
        <div class="stat gold"><span>Clans</span><b>${P.clans.length}</b></div>
        <div class="stat"><span>First seen</span><b>${firsts.length ? day(firsts[0]) : '—'}</b></div>
        <div class="stat"><span>Last seen</span><b>${lasts.length ? day(lasts[lasts.length - 1]) : '—'}</b></div>
        <div class="stat"><span>Nicknames</span><b>${P.nicks.length + 1}</b></div>
      </div>
      <div class="two-col">
        <section><h3 class="sec-h">General</h3>${kv([['Nickname', esc(P.nick)], ['Also known as', P.nicks.length && esc(P.nicks.join(', '))], ['Country', P.country && `${flag(P.country)}${esc(P.country)}`]])}</section>
        <section><h3 class="sec-h">About this record</h3>${note('Rebuilt from saved clan member lists. ClanBase match pages didn’t list who played, so a player’s matches can’t be recovered: see each clan’s matches instead.')}</section>
      </div>
      <h3 class="sec-h">Clan history</h3>
      ${table([{ h: 'Clan' }, { h: 'Nick', hide: 'sm' }, { h: 'Squad' }, { h: 'Seen', hide: 'xs' }],
        P.clans.map((c) => [`${clanA(c.cid, c.clan)}${c.status === 'suspended' ? ' <span class="dim">(suspended)</span>' : ''}`, esc(c.nick || '—'), esc(c.squad || '—'),
          `<span class="dim">${day(c.first)}${c.last && c.last !== c.first ? ` – ${day(c.last)}` : ''}</span>`]))}`;
  }

  // ---------- search
  async function searchPage() {
    const type = params.get('type') === 'players' ? 'players' : 'clans';
    app.innerHTML = `${frame({
      crumbs: `${crumbsBase} › <span>Search</span>`,
      title: `<h1>${icon}Find clans and players</h1>`,
      sub: ['Allied Assault, 2002–2013'],
      tabs: tabsNav([['clans', 'Clans'], ['players', 'Players']]),
    })}
      <div class="toolbar">
        <input class="input wide" type="search" placeholder="Name, tag or nickname…" aria-label="Search" value="${esc(params.get('q') || '')}" autofocus>
        <span class="r dim count"></span>
      </div>
      <section data-pane="clans"><div class="list"><p class="dim">Loading…</p></div></section>
      <section data-pane="players"><div class="list"><p class="dim">Loading…</p></div></section>`;
    if (!location.hash) history.replaceState(null, '', `#${type}`);
    const input = app.querySelector('.toolbar .input');
    const [clans, players] = await Promise.all([get('search-clans.json'), get('search-players.json')]);
    let cur = type;
    const draw = () => {
      const q = input.value;
      const c = filterRows(clans, q, (r) => [r[1], r[2], r[5]]);
      const p = filterRows(players, q, (r) => [r[1]]);
      app.querySelector('.count').textContent = cur === 'clans' ? plural(c.length, 'clan') : plural(p.length, 'player');
      paged(app.querySelector('[data-pane="clans"] .list'), [{ h: 'Clan' }, { h: 'Tag', hide: 'xs' }, { h: 'Country', hide: 'sm' }, { h: 'Matches', cls: 'num' }],
        c.map((r) => [`<span class="clan-cell">${flag(r[3])}${clanA(r[0], r[1])}</span>${r[5] && q.trim() && !`${r[1]} ${r[2]}`.toLowerCase().includes(q.trim().toLowerCase()) ? ` <span class="dim small">aka ${esc(r[5].split(' | ').find((n) => n.toLowerCase().includes(q.trim().toLowerCase())) || '')}</span>` : ''}`, esc(r[2] || ''), esc(r[3] || '—'), num(r[4])]), { per: 50, empty: 'No clan matches that.' });
      paged(app.querySelector('[data-pane="players"] .list'), [{ h: 'Player' }, { h: 'Country', hide: 'xs' }, { h: 'Clans', cls: 'num' }],
        p.map((r) => [`<a href="archive-player.html?id=${r[0]}">${esc(r[1])}</a>`, `${flag(r[2])}${esc(r[2] || '—')}`, num(r[3])]), { per: 50, empty: 'No player matches that.' });
    };
    input.addEventListener('input', debounce(() => {
      const u = new URL(location.href);
      if (input.value) u.searchParams.set('q', input.value); else u.searchParams.delete('q');
      history.replaceState(null, '', u);
      draw();
    }, 150));
    wireTabs([['clans'], ['players']], (t) => { cur = t; draw(); });
  }

  const pages = { home: homePage, ladder: ladderPage, clan: clanPage, match: matchPage, player: playerPage, search: searchPage };
  app.innerHTML = '<p class="dim loading">Loading the archive…</p>';
  (pages[view] || homePage)().catch((e) => {
    console.error(e);
    app.innerHTML = note(`Couldn’t load the archive data (${esc(e.message)}).`);
  });
})();
