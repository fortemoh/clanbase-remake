// Shared chrome for every page: masthead, left column, footer.
// Each page sets <body data-page="home|ladder|clan|match|player|archive">; archive pages
// also set data-archive="home|ladder|clan|match|player|search".
(() => {
  const page = document.body.dataset.page || 'home';
  const arch = document.body.dataset.archive || '';
  // The site lives at one address, so one log in: the first ones (workers.dev, the GitHub Pages copy) and www lead
  // there, with everything after the # (invite and join links). Only the four design mockups stay on GitHub.
  const { hostname, protocol, pathname, search, hash } = location;
  const mockup = hostname.endsWith('.github.io') && ['ladder', 'clan', 'match', 'player'].includes(page);
  if ((/\.(github\.io|workers\.dev)$/.test(hostname) && !mockup) || hostname === 'www.mohbase.com' || (hostname === 'mohbase.com' && protocol === 'http:')) {
    window.cbMoved = true; // the other scripts leave the page, and its links, alone
    const to = hostname.endsWith('.github.io') ? `/${pathname.split('/').pop().replace(/^index\.html$/, '')}` : pathname;
    location.replace(`https://mohbase.com${to}${search}${hash}`);
    return;
  }
  const at = mockup ? 'https://mohbase.com/' : '/', img = mockup ? 'img/' : '/img/';

  // Short addresses, /player/5 or /clan/5/matches (backend/pages.js has them all). cbUrl makes them and cbParams
  // reads them, for the other scripts too: the id, and the view or game that goes with it.
  const GAMES = { aa: 'allied-assault', sh: 'spearhead' };
  const cbUrl = window.cbUrl = {
    game: (g) => at + (GAMES[g] || GAMES.aa),
    forum: (g) => `${at}forum${g === 'sh' ? '/spearhead' : ''}`,
    clan: (id, view) => `${at}clan/${id}${view && view !== 'home' ? `/${view}` : ''}`,
    player: (id) => `${at}player/${String(id).replace(/^hid:/, '').replace(/^pid:/, 'p').replace(/^user:/, 'u')}`,
    search: (q) => `${at}search${q ? `?q=${encodeURIComponent(q)}` : ''}`,
    ...Object.fromEntries(['ladder', 'match', 'thread', 'war'].map((k) => [k, (id) => `${at}${k}/${id}`])),
  };
  const qs = window.cbParams = new URLSearchParams(search);
  if (!mockup) {
    const [kind, id, view] = pathname.slice(1).split('/');
    const g = Object.keys(GAMES).find((k) => GAMES[k] === (kind === 'forum' ? id : kind));
    if (g) qs.set('game', g);
    else if (id) qs.set('id', kind === 'player' ? id.replace(/^[pu]?/, (x) => ({ p: 'pid:', u: 'user:' }[x] || 'hid:')) : id);
    if (view) qs.set('view', view);
  }
  // Country -> flag file in img/flags (flag-icons by Panayiotis Lipiridis, MIT). European regions get the EU flag,
  // ClanBase's "International" the UN flag; anything unknown gets no flag.
  window.cbFlags = {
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
  // The award GIF ClanBase drew next to a clan's name; hovering it lists the clan's awards. cbCup gives a clan's own,
  // once cbCups has loaded (the pages wait for it). The gold, silver and bronze cups are redrawn as SVG so they stay sharp.
  const v = (document.currentScript.src.match(/\?v=\w+/) || [''])[0];
  let cups = {};
  if (!mockup && !window.cbLive) document.write('<script src="/early.js"></' + 'script>'); // a page from just before a deploy, without it
  window.cbCups = mockup ? Promise.resolve() : (window.cbFetch ? window.cbFetch(window.cbDataUrl('cups.json')) : fetch('/data/cups.json')).then((r) => (r.ok ? r.json() : {})).then((x) => { cups = x; }).catch(() => {});
  window.cbImg = (icon) => `/img/cb/${String(icon).replace(/^(smallcup(?:_silver|_bronze)?)\.gif$/, `$1.svg${v}`)}`;
  window.cbCupGif = (icon, title) => (icon && /^(smallcup(_silver|_bronze)?|ladder\d|cup\d)\.gif$/.test(icon)
    ? `<img class="cb-cup" src="${window.cbImg(icon)}" alt="" title="${String(title || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}">` : '');
  window.cbCup = (cid) => (cups[cid] ? window.cbCupGif(...cups[cid]) : '');

  const on = (yes) => (yes ? ' class="active"' : '');
  const find = ['clan', 'player'].includes(page) || ['clan', 'player', 'search'].includes(arch);
  const gameActive = ['ladder', 'match', 'archive'].includes(page) && !find && !['forum', 'thread'].includes(arch);
  const curLadder = arch === 'ladder' ? Number(qs.get('id')) : null;
  const asked = qs.get('game') === 'sh' ? 'sh' : 'aa'; // archive.js calls cbSetGame once it knows better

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
  // Each links into the archive, with its main (Objective) ladders; n is its number of ladders.
  const games = [
    { key: 'aa', icon: `${img}mohaa.svg`, name: 'Allied Assault', n: 6, href: cbUrl.game('aa'),
      ladders: [[560, 'Default'], [595, 'Realism']] },
    { key: 'sh', icon: `${img}mohaa-spearhead.svg`, name: 'Spearhead', n: 11, href: cbUrl.game('sh'),
      ladders: [[766, 'Default'], [902, 'Realism']] },
  ];
  const cupsUrl = (g, t) => `${cbUrl.game(g)}${t ? `?cups=${t}` : ''}#cups`;
  const goSearch = `onsubmit="location.href=cbUrl.search(this.q.value);return false"`;

  const top = `
    <a class="skip" href="#">Skip to the page</a>
    <header class="wrap masthead">
      <a class="logo" href="${at}" aria-label="ClanBase home">${emblem()}${wordmark()}</a>
      <form class="search" ${goSearch}>
        <input type="search" name="q" placeholder="Search clans and players…" aria-label="Search">
        <button class="btn" type="submit" style="border-radius:999px">Search</button>
      </form>
      <div class="mast-actions"><a class="btn" href="${at}account">Log in</a></div>
    </header>
    <div class="wrap"><div class="mast-line"></div></div>`;

  // On phones the menu is a few short rows above the page (style.css): what only the full one has is marked
  // lg, what only the short one has sm.
  const left = `
    <aside class="col-left" id="site-menu">
      <section class="panel">
        <h3 class="panel-h">Menu</h3>
        <nav class="panel-b menu">
          <a href="${at}"${on(page === 'home')}>News</a><a href="${cbUrl.forum()}"${on(arch === 'forum' || arch === 'thread')}>Forums</a><a href="${cbUrl.search()}"${on(find)}>Clans &amp; players</a>
        </nav>
      </section>

      <section class="panel">
        <h3 class="panel-h">Competitions</h3>
        <div class="panel-b comp">
          <h4 class="lg">Ladders <small>Medal of Honor</small></h4>
          <div class="games">
            ${games.map((g) => `
              <a href="${g.href}" data-game="${g.key}"${on(gameActive && g.key === asked)}>
                <img class="gicon" src="${g.icon}" alt="">${g.name}<span class="n">${g.n}</span>
              </a>
              ${g.ladders ? `<div class="sub">${g.ladders.map(([id, l]) =>
                `<a href="${cbUrl.ladder(id)}"${id === curLadder ? ' class="on"' : ''}><span class="lg">Objective </span>${l}</a>`).join('')}${g.n > g.ladders.length ? `<a class="lg${arch === 'home' && g.key === asked ? ' on' : ''}" href="${g.href}#ladders">All ladders »</a>` : ''}<a class="sm" href="${g.href}#cups">Cups</a></div>` : ''}`).join('')}
          </div>
          <h4 class="lg" style="margin-top:12px">Cups <small id="cups-game"></small></h4>
          ${['EuroCup', 'OpenCup', 'NationsCup', 'SummerCup', ''].map((t) => `<a class="lnk lg" data-cups="${t}" href="${cupsUrl('aa', t)}">${t || 'All cups'}</a>`).join('\n          ')}
        </div>
      </section>
    </aside>`;

  const footer = `
    <footer class="footer">
      <div class="wrap foot-in">
        <div class="foot-brand">${emblem()}<p>An unofficial fan archive of ClanBase's Medal of Honor ladders and cups.<br>Not affiliated with ClanBase or its owners.<br><span class="dim">Want something about you or your work removed? <a href="https://github.com/fortemoh/clanbase-remake/issues/new?title=Removal%20request" target="_blank" rel="noopener">Ask on GitHub</a></span></p></div>
        <div><h5>Compete</h5><a href="${cbUrl.game()}#ladders">Ladders</a><a href="${cbUrl.game()}#cups">Cups</a><a href="${cbUrl.search()}">Clans &amp; players</a></div>
        <div><h5>Community</h5><a href="${cbUrl.forum()}">Forums</a></div>
      </div>
    </footer>`;

  const swap = (sel, html) => { const el = document.querySelector(sel); if (el) el.outerHTML = html; };
  document.body.insertAdjacentHTML('afterbegin', defs);
  swap('#cb-top', top);
  swap('#cb-left', left);
  swap('#cb-footer', footer);
  document.querySelectorAll('[data-emblem]').forEach((el) => el.insertAdjacentHTML('beforeend', emblem()));
  document.querySelector('.skip')?.addEventListener('click', (e) => { // past the menu, for who goes by keyboard; the part after the # stays as it is
    e.preventDefault();
    const main = document.querySelector('.main');
    main.tabIndex = -1;
    main.focus();
  });
  window.cbEmblem = emblem; // archive pages draw their scoreboards after the data loads

  // The game of the page shown: marked in the menu, whose cup links lead to its cups
  window.cbSetGame = (key) => {
    document.querySelectorAll('#site-menu [data-game]').forEach((a) => a.classList.toggle('active', gameActive && a.dataset.game === key));
    const cups = key === 'sh' ? 'sh' : 'aa';
    document.querySelectorAll('#site-menu [data-cups]').forEach((a) => { a.href = cupsUrl(cups, a.dataset.cups); });
    const label = document.getElementById('cups-game');
    if (label) label.textContent = games.find((g) => g.key === cups).name;
  };
  window.cbSetGame(asked);

  // Tables list their low-priority columns (1-based) in data-hide-sm / data-hide-xs.
  document.querySelectorAll('table[data-hide-sm], table[data-hide-xs]').forEach((t) => {
    [['hideSm', 'hide-sm'], ['hideXs', 'hide-xs']].forEach(([key, cls]) => {
      const cols = (t.dataset[key] || '').split(',').filter(Boolean).map(Number);
      t.querySelectorAll('tr').forEach((row) => cols.forEach((c) => row.children[c - 1] && row.children[c - 1].classList.add(cls)));
    });
  });
})();
