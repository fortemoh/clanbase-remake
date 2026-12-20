// Shared chrome for every page: masthead, left column, footer.
// Each page sets <body data-page="home|ladder|clan|match|player|archive">; archive pages
// also set data-archive="home|ladder|clan|match|player|search".
(() => {
  const page = document.body.dataset.page || 'home';
  const arch = document.body.dataset.archive || '';
  const qs = new URLSearchParams(location.search);
  const on = (yes) => (yes ? ' class="active"' : '');
  const findClans = page === 'clan' || arch === 'clan' || (arch === 'search' && qs.get('type') !== 'players' && location.hash !== '#players');
  const findPlayers = page === 'player' || arch === 'player' || (arch === 'search' && !findClans);
  const aaActive = ['ladder', 'match', 'archive'].includes(page) && !findClans && !findPlayers;
  const curLadder = arch === 'ladder' ? Number(qs.get('id')) : null;

  // The CB emblem, redrawn after the original: a calligraphic gold oval split by a
  // centre stem, with a small "C" inside and a spear-tipped crossbar closing the "B".
  const emblemShapes = `
      <path fill-rule="evenodd" d="M4 40a96 37 0 1 0 192 0a96 37 0 1 0 -192 0Z M15 40a85 33 0 1 1 170 0a85 33 0 1 1 -170 0Z"/>
      <path d="M147.91 33.19 A52 14.5 0 1 0 147.91 46.81 L138 46.47 A44.5 11 0 1 1 138 33.53 Z"/>
      <path d="M96.4 6.6 C99 9.5 98.7 13 98.7 16.5 C98.7 20.5 99 23.8 96.8 26.4 L103.2 26.4 C101 23.8 101.3 20.5 101.3 16.5 C101.3 13 101 9.5 103.6 6.6 Z"/>
      <path d="M96.8 53.6 C99 56.2 98.7 59.5 98.7 63.5 C98.7 67 99 70.5 96.4 73.4 L103.6 73.4 C101 70.5 101.3 67 101.3 63.5 C101.3 59.5 101 56.2 103.2 53.6 Z"/>
      <path d="M140.2 40 L148.6 36.4 L152.4 38.3 L185.6 38.5 V41.5 L152.4 41.7 L148.6 43.6 Z"/>`;

  const emblem = (cls = '') => `
    <svg class="emblem ${cls}" viewBox="0 0 200 80" aria-hidden="true">
      <g fill="url(#cbGold)" stroke="#4a3200" stroke-width=".6">${emblemShapes}</g>
      <g fill="url(#cbShine)">${emblemShapes}</g>
      <circle cx="117" cy="27.5" r="5" fill="url(#cbGlow)"/>
      <path d="M117 20.5 L117.9 26.6 L125 27.5 L117.9 28.4 L117 34.5 L116.1 28.4 L109 27.5 L116.1 26.6 Z" fill="#fff"/>
    </svg>`;

  // CLANBASE in wide, thin geometric letters; the B has no left stem, like the original.
  const wordmark = (cls = '') => `
    <svg class="wordmark ${cls}" viewBox="-2 -2 266 24" aria-label="ClanBase">
      <g fill="none" stroke="url(#cbSilver)" stroke-width="3.2" stroke-linejoin="round">
        <path d="M24 1.6H7Q1.6 1.6 1.6 7V13Q1.6 18.4 7 18.4H24"/>
        <path d="M35.6 0V18.4H58"/>
        <path d="M68 20L80 1.8L92 20"/>
        <path d="M103.6 20V2.4L124.4 17.6V0"/>
        <path d="M136 1.6H153Q160 1.6 160 5.8Q160 10 153 10H141M153 10Q160 10 160 14.2Q160 18.4 153 18.4H136"/>
        <path d="M170 20L182 1.8L194 20"/>
        <path d="M228 1.6H210Q205.6 1.6 205.6 5.8Q205.6 10 210 10H222Q226.4 10 226.4 14.2Q226.4 18.4 222 18.4H204"/>
        <path d="M262 1.6H245Q239.6 1.6 239.6 7V13Q239.6 18.4 245 18.4H262M239.6 10H257"/>
      </g>
    </svg>`;

  const defs = `
    <svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
      <linearGradient id="cbGold" gradientUnits="userSpaceOnUse" x1="0" y1="3" x2="0" y2="77">
        <stop offset="0" stop-color="#fff2a8"/><stop offset=".28" stop-color="#ffd84a"/>
        <stop offset=".55" stop-color="#e2a90c"/><stop offset=".8" stop-color="#a87400"/><stop offset="1" stop-color="#6b4600"/>
      </linearGradient>
      <linearGradient id="cbShine" gradientUnits="userSpaceOnUse" x1="0" y1="3" x2="0" y2="77">
        <stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".38" stop-color="#fff" stop-opacity=".08"/>
        <stop offset=".5" stop-color="#fff" stop-opacity="0"/>
      </linearGradient>
      <radialGradient id="cbGlow"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <linearGradient id="cbSilver" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="20">
        <stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#e6e6e8"/><stop offset="1" stop-color="#a9a9b0"/>
      </linearGradient>
      <linearGradient id="cbGoldBox" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff4b8"/><stop offset=".45" stop-color="#ffcc00"/><stop offset="1" stop-color="#a06c00"/>
      </linearGradient>
    </defs></svg>`;

  // Games: icons from fortemoh/moh-icons.
  // Allied Assault links into the archive: its busiest ladders, by matches recovered.
  const games = [
    { icon: 'img/mohaa.svg', name: 'Allied Assault', n: 82, href: 'archive.html',
      ladders: [[595, 'Objective Realism'], [560, 'Objective'], [898, 'Obj Realism 2on2'], [2248, 'Obj Realism 3on3'], [1383, 'Objective 1on1']] },
    { icon: 'img/mohaa-spearhead.svg', name: 'Spearhead', n: 0 },
    { icon: 'img/mohaa-breakthrough.svg', name: 'Breakthrough', n: 0 },
  ];
  const goSearch = 'onsubmit="location.href=\'archive-search.html?q=\'+encodeURIComponent(this.q.value);return false"';

  const top = `
    <header class="wrap masthead">
      <button class="menu-btn" type="button" aria-label="Open menu" aria-expanded="false"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
      <a class="logo" href="index.html" aria-label="ClanBase home">${emblem()}${wordmark()}</a>
      <form class="search" ${goSearch}>
        <input type="search" name="q" placeholder="Search clans and players…" aria-label="Search">
        <button class="btn" type="submit" style="border-radius:999px">Search</button>
      </form>
      <div class="mast-actions"><a class="btn-ghost" href="#">Log in</a><a class="btn join-btn" href="#">Join ClanBase</a></div>
    </header>
    <div class="wrap"><div class="mast-line"></div></div>`;

  const left = `
    <aside class="col-left" id="site-menu">
      <div class="drawer-only drawer-top">
        <div class="drawer-head"><span class="drawer-title">ClanBase</span><button class="drawer-close" type="button" aria-label="Close menu">✕</button></div>
        <form class="search" ${goSearch}><input type="search" name="q" placeholder="Search…" aria-label="Search"><button class="btn" type="submit" style="border-radius:999px">Go</button></form>
        <div class="drawer-actions"><a class="btn-ghost" href="#">Log in</a><a class="btn" href="#">Join ClanBase</a></div>
      </div>
      <section class="panel">
        <h3 class="panel-h">Menu</h3>
        <nav class="panel-b menu">
          <h4>Info</h4>
          <a href="index.html"${on(page === 'home')}>News</a><a href="#">Forums</a><a href="#">Downloads</a>
          <h4>Find</h4>
          <a href="archive-search.html#clans"${on(findClans)}>Clans</a><a href="archive-search.html?type=players#players"${on(findPlayers)}>Players</a>
          <a href="#">Demos</a><a href="#">Bans</a>
          <h4>Support</h4>
          <a href="#">FAQ</a><a href="#">Help Desk</a><a href="#">Cheat &amp; Abuse</a>
        </nav>
      </section>

      <section class="panel">
        <h3 class="panel-h">Competitions</h3>
        <div class="panel-b comp">
          <h4>Ladders <small>Medal of Honor</small></h4>
          <div class="games">
            ${games.map((g) => `
              <a href="${g.href || '#'}"${g.href ? on(aaActive) : ''}>
                <img class="gicon" src="${g.icon}" alt="">${g.name}<span class="n">${g.n}</span>
              </a>
              ${g.ladders && aaActive ? `<div class="sub">${g.ladders.map(([id, l]) =>
                `<a href="archive-ladder.html?id=${id}"${id === curLadder ? ' class="on"' : ''}>${l}</a>`).join('')}<a href="archive.html#ladders"${arch === 'home' ? ' class="on"' : ''}>All ladders »</a></div>` : ''}`).join('')}
          </div>
          <h4 style="margin-top:12px">Cups</h4>
          <a class="lnk cup" href="archive-ladder.html?id=12891">EuroCup XXVI <span class="tri">▶</span></a>
          <a class="lnk cup" href="archive-ladder.html?id=12892">OpenCup Fall 2012 <span class="tri">▶</span></a>
          <a class="lnk" href="archive.html#cups">All cups</a>
        </div>
      </section>
    </aside>`;

  const footer = `
    <footer class="footer">
      <div class="wrap foot-in">
        <div class="foot-brand">${emblem()}<p>ClanBase — the European online league.<br>Medal of Honor ladders, cups and EuroCup, back online.<br><span class="dim">Fan-made remake mockup.</span></p></div>
        <div><h5>Compete</h5><a href="archive.html#ladders">Ladders</a><a href="archive.html#cups">Cups</a><a href="archive-search.html">Clans</a><a href="archive-search.html?type=players#players">Players</a></div>
        <div><h5>Community</h5><a href="#">Forums</a><a href="#">Downloads</a><a href="#">Demos</a></div>
        <div><h5>Support</h5><a href="#">FAQ</a><a href="#">Help Desk</a><a href="#">Cheat &amp; Abuse</a><a href="#">Rules</a></div>
      </div>
      <div class="wrap foot-legal"><span>All times CET · 1,284 clans online</span><span><a href="#" style="display:inline">Privacy</a> · <a href="#" style="display:inline">Terms</a></span></div>
    </footer>`;

  const switcher = `
    <nav class="mock-switch" aria-label="Mockup pages">
      <span>Mockup</span>
      <a href="index.html"${page === 'home' ? ' class="on"' : ''}>Home</a>
      <a href="ladder.html"${page === 'ladder' ? ' class="on"' : ''}>Ladder</a>
      <a href="clan.html"${page === 'clan' ? ' class="on"' : ''}>Clan</a>
      <a href="match.html"${page === 'match' ? ' class="on"' : ''}>Match</a>
      <a href="player.html"${page === 'player' ? ' class="on"' : ''}>Player</a>
      <a href="archive.html"${page === 'archive' ? ' class="on"' : ''}>Archive</a>
    </nav>`;

  const swap = (sel, html) => { const el = document.querySelector(sel); if (el) el.outerHTML = html; };
  document.body.insertAdjacentHTML('afterbegin', defs);
  swap('#cb-top', top);
  swap('#cb-left', left);
  swap('#cb-footer', footer);
  document.querySelectorAll('[data-emblem]').forEach((el) => el.insertAdjacentHTML('beforeend', emblem()));
  window.cbEmblem = emblem; // archive pages draw their scoreboards after the data loads

  document.body.insertAdjacentHTML('beforeend', switcher);

  // Small screens: the left column becomes a slide-out menu.
  document.body.insertAdjacentHTML('beforeend', '<div class="nav-backdrop"></div>');
  const btn = document.querySelector('.menu-btn');
  const setNav = (open) => { document.body.classList.toggle('nav-open', open); btn.setAttribute('aria-expanded', String(open)); };
  btn.addEventListener('click', () => setNav(!document.body.classList.contains('nav-open')));
  document.querySelector('.nav-backdrop').addEventListener('click', () => setNav(false));
  document.querySelector('.drawer-close').addEventListener('click', () => setNav(false));
  addEventListener('keydown', (e) => { if (e.key === 'Escape') setNav(false); });

  // Tables list their low-priority columns (1-based) in data-hide-sm / data-hide-xs.
  document.querySelectorAll('table[data-hide-sm], table[data-hide-xs]').forEach((t) => {
    [['hideSm', 'hide-sm'], ['hideXs', 'hide-xs']].forEach(([key, cls]) => {
      const cols = (t.dataset[key] || '').split(',').filter(Boolean).map(Number);
      t.querySelectorAll('tr').forEach((row) => cols.forEach((c) => row.children[c - 1] && row.children[c - 1].classList.add(cls)));
    });
  });
})();
