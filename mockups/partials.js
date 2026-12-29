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
    messages: (id) => `${at}messages${id ? `/${id}` : ''}`, // with the player who has account `id`
    mix: (code) => `${at}mix${code ? `/${code}` : ''}`,
    ...Object.fromEntries(['ladder', 'match', 'thread', 'war'].map((k) => [k, (id) => `${at}${k}/${id}`])),
  };
  window.cbMail = '<svg viewBox="0 0 20 16" width="20" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="1.2" y="1.2" width="17.6" height="13.6" rx="2"/><path d="M1.8 2.6 10 9l8.2-6.4" stroke-linecap="round"/></svg>'; // the envelope
  const qs = window.cbParams = new URLSearchParams(search);
  if (!mockup) {
    const [kind, id, view] = pathname.slice(1).split('/');
    const g = Object.keys(GAMES).find((k) => GAMES[k] === (kind === 'forum' ? id : kind));
    if (g) qs.set('game', g);
    else if (id) qs.set('id', kind === 'player' ? id.replace(/^[pu]?/, (x) => ({ p: 'pid:', u: 'user:' }[x] || 'hid:')) : id);
    if (view) qs.set('view', view);
  }
  // Country -> flag file in img/flags (flag-icons by Panayiotis Lipiridis, MIT). European regions get the EU flag,
  // ClanBase's "International" the UN flag; Benelux, Scandinavia, North America, Tibet, Serbia and Montenegro and Yugoslavia ClanBase's
  // own flags for them (x-bnl, x-sca, x-na, x-ti, x-cs, x-yu); anything unknown gets no flag.
  window.cbFlags = {
    Afghanistan: 'af', Albania: 'al', Algeria: 'dz', Argentina: 'ar', Australia: 'au', Austria: 'at', Azerbaijan: 'az',
    Belgium: 'be', 'Bosnia Herzegovina': 'ba', 'Bosnia Herzegowina': 'ba', Brazil: 'br', Bulgaria: 'bg', Canada: 'ca',
    'Central African Republic': 'cf', Chile: 'cl', China: 'cn', Colombia: 'co', Croatia: 'hr', Cyprus: 'cy',
    'Czech Republic': 'cz', Denmark: 'dk', Egypt: 'eg', Estonia: 'ee', Europe: 'eu', 'Faroe Islands': 'fo',
    Finland: 'fi', France: 'fr', Germany: 'de', Greece: 'gr', Hungary: 'hu', Iceland: 'is', International: 'un', 'North America': 'x-na', 'N.America': 'x-na', Tibet: 'x-ti', Taiwan: 'tw', Bolivia: 'bo', 'Costa Rica': 'cr',
    'Serbia and Montenegro': 'x-cs', Yugoslavia: 'x-yu', Tajikistan: 'tj',
    Iran: 'ir', Iraq: 'iq', Ireland: 'ie', Israel: 'il', Italy: 'it', Jamaica: 'jm', Japan: 'jp', Kazakhstan: 'kz',
    Korea: 'kr', Kuwait: 'kw', Kyrgyzstan: 'kg', Libya: 'ly', Lichtenstein: 'li', Liechtenstein: 'li', Lithuania: 'lt',
    Latvia: 'lv', Luxembourg: 'lu', Macedonia: 'mk', Malaysia: 'my', Malta: 'mt', Mexico: 'mx', Moldova: 'md',
    Mongolia: 'mn', Montenegro: 'me', Morocco: 'ma', Netherlands: 'nl', 'New Zealand': 'nz', Niue: 'nu', Norway: 'no',
    Pakistan: 'pk', Peru: 'pe', Philippines: 'ph', Poland: 'pl', Portugal: 'pt', Romania: 'ro',
    'Russian Federation': 'ru', 'San Marino': 'sm', 'Saudi Arabia': 'sa', Serbia: 'rs', Seychelles: 'sc',
    Singapore: 'sg', 'Slovak Republic': 'sk', Slovenia: 'si', 'South Africa': 'za', Spain: 'es', 'Sri Lanka': 'lk',
    Suriname: 'sr', Sweden: 'se', Switzerland: 'ch', Syria: 'sy', Thailand: 'th', Tonga: 'to', Tunisia: 'tn',
    Turkey: 'tr', USA: 'us', Ukraine: 'ua', 'United Arab Emirates': 'ae', 'United Kingdom': 'gb', Uruguay: 'uy',
    Uzbekistan: 'uz', Venezuela: 've', Vietnam: 'vn', Belarus: 'by', 'Belarus Republic': 'by', Georgia: 'ge', Armenia: 'am', India: 'in',
    Indonesia: 'id', 'Korea, Republic of': 'kr', Greenland: 'gl', Andorra: 'ad', Monaco: 'mc', Gibraltar: 'gi',
    Benelux: 'x-bnl', Scandinavia: 'x-sca', Skandinavia: 'x-sca', 'Baltic states': 'eu', 'Eastern Europe': 'eu',
    'Iberian Peninsula': 'eu', _i: 'un', at: 'at', ca: 'ca', ch: 'ch', co: 'co', cz: 'cz', ie: 'ie', iq: 'iq',
    lu: 'lu', mn: 'mn', tn: 'tn', to: 'to', vn: 'vn'
  };
  // The award GIF ClanBase drew next to a clan's name; hovering it lists the clan's awards. cbCup gives a clan's own,
  // once cbCups has loaded (the pages wait for it). The gold, silver and bronze cups and ladders are redrawn as SVG, in one style, so they stay sharp at any size.
  const v = (document.currentScript.src.match(/\?v=\w+/) || [''])[0];
  let cups = {};
  if (!mockup && !window.cbLive) document.write('<script src="/early.js"></' + 'script>'); // a page from just before a deploy, without it
  window.cbCups = mockup ? Promise.resolve() : (window.cbFetch ? window.cbFetch(window.cbDataUrl('cups.json')) : fetch('/data/cups.json')).then((r) => (r.ok ? r.json() : {})).then((x) => { cups = x; }).catch(() => {});
  window.cbImg = (icon) => `/img/cb/${String(icon).replace(/^(smallcup(?:_silver|_bronze)?|ladder[123])\.gif$/, `$1.svg${v}`)}`;
  window.cbCupGif = (icon, title) => (icon && /^(smallcup(_silver|_bronze)?|ladder\d|cup\d)\.gif$/.test(icon)
    ? `<img class="cb-cup" src="${window.cbImg(icon)}" alt="" title="${String(title || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}">` : '');
  window.cbCup = (cid) => (cups[cid] ? window.cbCupGif(...cups[cid]) : '');

  const on = (yes) => (yes ? ' class="active"' : '');
  const find = ['clan', 'player'].includes(page) || ['clan', 'player', 'search'].includes(arch);
  const gameActive = ['ladder', 'match', 'archive'].includes(page) && !find && !['forum', 'thread'].includes(arch);
  const curLadder = arch === 'ladder' ? (qs.get('id') || '') : '';
  const asked = qs.get('game') === 'sh' ? 'sh' : 'aa'; // archive.js calls cbSetGame once it knows better

  // The CB emblem, redrawn after the original: a bevelled gold ring with three curved spikes, a small ring inside, open on
  // the right, and a star. Lit from the upper left, in the site's amber; the first path is under the seams between the bands,
  // which are thin in the header. Each page has the shapes once (in defs).
  const emblemShapes = `
      <path fill="none" stroke="#c68d07" stroke-width="14" stroke-linejoin="round" d="M1000 223.5C983.3 218.6 961.5 198.5 903 198.7C561.2 200.1 144 327.2 144 524C144 720.8 561.2 847.9 903 849.3C961.5 849.5 983.3 829.4 1000 824.5C1016.7 829.4 1038.5 849.5 1097 849.3C1132.7 849.2 1606.9 838.9 1785 659C1832 611.5 1835 580.4 1835 524C1835 467.6 1832 436.5 1785 389C1606.9 209.1 1132.7 198.8 1097 198.7C1038.5 198.5 1016.7 218.6 1000 223.5ZM1000 223.5L1000 397.5A446.5 126.5 0 0 0 1000 650.5L1000 824.5M1835 524L1492.5 524M1195 410.2A446.5 126.5 0 0 1 1195 637.8"/>
      <path fill="url(#cbOuter)" fill-rule="evenodd" d="M1000 176.5C1549.6 176.5 1939.5 320.7 1939.5 524C1939.5 727.3 1549.6 871.5 1000 871.5C450.4 871.5 60.5 727.3 60.5 524C60.5 320.7 450.4 176.5 1000 176.5ZM1000 223.5C983.3 218.6 961.5 198.5 903 198.7C561.2 200.1 144 327.2 144 524C144 720.8 561.2 847.9 903 849.3C961.5 849.5 983.3 829.4 1000 824.5C1016.7 829.4 1038.5 849.5 1097 849.3C1132.7 849.2 1606.9 838.9 1785 659C1832 611.5 1835 580.4 1835 524C1835 467.6 1832 436.5 1785 389C1606.9 209.1 1132.7 198.8 1097 198.7C1038.5 198.5 1016.7 218.6 1000 223.5Z"/>
      <path fill="url(#cbWarm)" fill-rule="evenodd" d="M1000 176.5C1549.6 176.5 1939.5 320.7 1939.5 524C1939.5 727.3 1549.6 871.5 1000 871.5C450.4 871.5 60.5 727.3 60.5 524C60.5 320.7 450.4 176.5 1000 176.5ZM1000 223.5C983.3 218.6 961.5 198.5 903 198.7C561.2 200.1 144 327.2 144 524C144 720.8 561.2 847.9 903 849.3C961.5 849.5 983.3 829.4 1000 824.5C1016.7 829.4 1038.5 849.5 1097 849.3C1132.7 849.2 1606.9 838.9 1785 659C1832 611.5 1835 580.4 1835 524C1835 467.6 1832 436.5 1785 389C1606.9 209.1 1132.7 198.8 1097 198.7C1038.5 198.5 1016.7 218.6 1000 223.5Z"/>
      <path fill="url(#cbLemon)" fill-rule="evenodd" d="M1000 176.5C1549.6 176.5 1939.5 320.7 1939.5 524C1939.5 727.3 1549.6 871.5 1000 871.5C450.4 871.5 60.5 727.3 60.5 524C60.5 320.7 450.4 176.5 1000 176.5ZM1000 223.5C983.3 218.6 961.5 198.5 903 198.7C561.2 200.1 144 327.2 144 524C144 720.8 561.2 847.9 903 849.3C961.5 849.5 983.3 829.4 1000 824.5C1016.7 829.4 1038.5 849.5 1097 849.3C1132.7 849.2 1606.9 838.9 1785 659C1832 611.5 1835 580.4 1835 524C1835 467.6 1832 436.5 1785 389C1606.9 209.1 1132.7 198.8 1097 198.7C1038.5 198.5 1016.7 218.6 1000 223.5Z"/>
      <path fill="url(#cbSpot1)" fill-rule="evenodd" d="M1000 176.5C1549.6 176.5 1939.5 320.7 1939.5 524C1939.5 727.3 1549.6 871.5 1000 871.5C450.4 871.5 60.5 727.3 60.5 524C60.5 320.7 450.4 176.5 1000 176.5ZM1000 223.5C983.3 218.6 961.5 198.5 903 198.7C561.2 200.1 144 327.2 144 524C144 720.8 561.2 847.9 903 849.3C961.5 849.5 983.3 829.4 1000 824.5C1016.7 829.4 1038.5 849.5 1097 849.3C1132.7 849.2 1606.9 838.9 1785 659C1832 611.5 1835 580.4 1835 524C1835 467.6 1832 436.5 1785 389C1606.9 209.1 1132.7 198.8 1097 198.7C1038.5 198.5 1016.7 218.6 1000 223.5Z"/>
      <path fill="url(#cbInner)" d="M227.5 524C227.5 357.7 503.2 236.2 903.7 219.5C966.1 216.9 986 295.1 992.9 385L1000 397.5L1000 223.5C983.3 218.6 961.5 198.5 903 198.7C561.2 200.1 144 327.2 144 524C144 720.8 561.2 847.9 903 849.3C961.5 849.5 983.3 829.4 1000 824.5L1000 650.5L992.9 663C986 752.9 966.1 831.1 903.7 828.5C503.2 811.8 227.5 690.3 227.5 524Z"/>
      <path fill="url(#cbInner)" d="M1005.6 410C1010.6 310.2 1028.2 216.8 1096.3 219.1C1433.1 230.8 1662.4 304.6 1741.7 423.9C1776.7 476.6 1679 503.8 1491.9 517.2L1492.5 524L1835 524C1835 467.6 1832 436.5 1785 389C1606.9 209.1 1132.7 198.8 1097 198.7C1038.5 198.5 1016.7 218.6 1000 223.5L1000 397.5Z"/>
      <path fill="url(#cbInner)" d="M1005.6 638C1010.6 737.8 1028.2 831.2 1096.3 828.9C1433.1 817.2 1662.4 743.4 1741.7 624.1C1776.7 571.5 1679 544.2 1491.9 530.8L1492.5 524L1835 524C1835 580.4 1832 611.5 1785 659C1606.9 838.9 1132.7 849.2 1097 849.3C1038.5 849.5 1016.7 829.4 1000 824.5L1000 650.5Z"/>
      <path fill="url(#cbTopL)" d="M903.7 219.5C966.1 216.9 986 295.1 992.9 385L1000 397.5L1000 223.5C983.3 218.6 961.5 198.5 903 198.7Z"/>
      <path fill="url(#cbTopR)" d="M1096.3 219.1C1028.2 216.8 1010.6 310.2 1005.6 410L1000 397.5L1000 223.5C1016.7 218.6 1038.5 198.5 1097 198.7Z"/>
      <path fill="url(#cbBottomL)" d="M903.7 828.5C966.1 831.1 986 752.9 992.9 663L1000 650.5L1000 824.5C983.3 829.4 961.5 849.5 903 849.3Z"/>
      <path fill="url(#cbSpot3)" d="M903.7 828.5C966.1 831.1 986 752.9 992.9 663L1000 650.5L1000 824.5C983.3 829.4 961.5 849.5 903 849.3Z"/>
      <path fill="url(#cbBottomR)" d="M1096.3 828.9C1028.2 831.2 1010.6 737.8 1005.6 638L1000 650.5L1000 824.5C1016.7 829.4 1038.5 849.5 1097 849.3Z"/>
      <path fill="url(#cbRightB)" d="M1741.7 624.1C1776.7 571.5 1679 544.2 1491.9 530.8L1492.5 524L1835 524C1835 580.4 1832 611.5 1785 659Z"/>
      <path fill="url(#cbSpot5)" d="M1005.6 638C1010.6 737.8 1028.2 831.2 1096.3 828.9C1433.1 817.2 1662.4 743.4 1741.7 624.1C1776.7 571.5 1679 544.2 1491.9 530.8L1492.5 524L1835 524C1835 580.4 1832 611.5 1785 659C1606.9 838.9 1132.7 849.2 1097 849.3C1038.5 849.5 1016.7 829.4 1000 824.5L1000 650.5Z"/>
      <path fill="url(#cbRightT)" d="M1741.7 423.9C1776.7 476.6 1679 503.8 1491.9 517.2L1492.5 524L1835 524C1835 467.6 1832 436.5 1785 389Z"/>
      <path fill="url(#cbSpot2)" d="M1005.6 410C1010.6 310.2 1028.2 216.8 1096.3 219.1C1433.1 230.8 1662.4 304.6 1741.7 423.9C1776.7 476.6 1679 503.8 1491.9 517.2L1492.5 524L1835 524C1835 467.6 1832 436.5 1785 389C1606.9 209.1 1132.7 198.8 1097 198.7C1038.5 198.5 1016.7 218.6 1000 223.5L1000 397.5Z"/>
      <path fill="url(#cbRingOuter)" d="M992.9 385A492.5 139 0 0 0 992.9 663L1000 650.5A446.5 126.5 0 0 1 1000 397.5Z"/>
      <path fill="url(#cbSpot6)" d="M992.9 385A492.5 139 0 0 0 992.9 663L1000 650.5A446.5 126.5 0 0 1 1000 397.5Z"/>
      <path fill="url(#cbRingOuter)" d="M1183.7 395A492.5 139 0 0 1 1183.7 653L1195 637.8A446.5 126.5 0 0 0 1195 410.2Z"/>
      <path fill="url(#cbRingInner)" d="M1005.6 410A400.5 114 0 1 0 1005.6 638L1000 650.5A446.5 126.5 0 0 1 1000 397.5Z"/>
      <path fill="url(#cbRingInner)" d="M1180.3 422.2A400.5 114 0 0 1 1180.3 625.8L1195 637.8A446.5 126.5 0 0 0 1195 410.2Z"/>
      <path fill="url(#cbSpot4)" d="M1180.3 422.2A400.5 114 0 0 1 1180.3 625.8L1195 637.8A446.5 126.5 0 0 0 1195 410.2Z"/>
      <path fill="#ffe07a" d="M1180.3 625.8L1183.7 653L1195 637.8Z"/>
      <path fill="none" stroke="#ffe89a" stroke-opacity=".4" stroke-width="2" stroke-linejoin="round" d="M1000 223.5C983.3 218.6 961.5 198.5 903 198.7C561.2 200.1 144 327.2 144 524C144 720.8 561.2 847.9 903 849.3C961.5 849.5 983.3 829.4 1000 824.5C1016.7 829.4 1038.5 849.5 1097 849.3C1132.7 849.2 1606.9 838.9 1785 659C1832 611.5 1835 580.4 1835 524C1835 467.6 1832 436.5 1785 389C1606.9 209.1 1132.7 198.8 1097 198.7C1038.5 198.5 1016.7 218.6 1000 223.5ZM1000 223.5L1000 397.5A446.5 126.5 0 0 0 1000 650.5L1000 824.5M1835 524L1492.5 524M1195 410.2A446.5 126.5 0 0 1 1195 637.8"/>
      <path fill="#fff" d="M1182 389C1195.6 389 1215.8 370.2 1279 311.5C1220.3 374.7 1201.5 394.9 1201.5 408.5C1201.5 422.1 1220.3 442.3 1279 505.5C1215.8 446.8 1195.6 428 1182 428C1168.4 428 1148.2 446.8 1085 505.5C1143.7 442.3 1162.5 422.1 1162.5 408.5C1162.5 394.9 1143.7 374.7 1085 311.5C1148.2 370.2 1168.4 389 1182 389Z"/>`;

  const emblem = (cls = '') => `
    <svg class="emblem ${cls}" viewBox="21 132.4 1958 783.2" aria-hidden="true"><use href="#cbEmblem"/></svg>`;

  // CLANBASE in the original's wide letters; L and A are joined and the B has no left stem.
  const wordmark = (cls = '') => `
    <svg class="wordmark ${cls}" viewBox="155 1024.75 1690 152.5" aria-label="ClanBase">
      <g fill="#fff">
        <path d="M170 0H15A15 10 0 0 0 0 10V100A15 10 0 0 0 15 110H170V90H30V20H170Z" transform="translate(155.95 1046)"/>
        <path d="M0 0H30V90H156.65L237.35 3.65A18 18 0 0 1 263.65 3.65L353.7 100L328.07 110L250.5 27L178.27 104.29A18 18 0 0 1 165.12 110H15A15 10 0 0 1 0 100Z" transform="translate(365.95 1046)"/>
        <path d="M0 110V18A27 18 0 0 1 27 0H48C63 0 74.5 8.69 88 24.48L144 90H164V0H194V92A27 18 0 0 1 167 110H146C131 110 119.5 101.31 106 85.52L50 20H30V110Z" transform="translate(744.65 1046)"/>
        <path d="M0 0H155A15 10 0 0 1 170 10V35C170 44 165 51 158 55C165 59 170 66 170 75V100A15 10 0 0 1 155 110H0V90H140V75A15 10 0 0 0 125 65H0V45H125A15 10 0 0 0 140 35V20H0Z" transform="translate(1021.65 1046)"/>
        <path d="M0 100L90.05 3.65A18 18 0 0 1 116.35 3.65L206.4 100L180.77 110L103.2 27L25.63 110Z" transform="translate(1231.65 1046)"/>
        <path d="M170 0H27A27 18 0 0 0 0 18V27C0 37 12 42.3 24 46.11L140 83V90H0V110H143A27 18 0 0 0 170 92V83C170 73 158 67.7 146 63.89L30 27V20H170Z" transform="translate(1460.05 1046)"/>
        <path d="M170 0H15A15 10 0 0 0 0 10V35C0 44 5 51 12 55C5 59 0 66 0 75V100A15 10 0 0 0 15 110H170V90H30V75A15 10 0 0 1 45 65H170V45H45A15 10 0 0 1 30 35V20H170Z" transform="translate(1674.05 1046)"/>
      </g>
    </svg>`;

  const defs = `
    <svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
      <linearGradient id="cbOuter" gradientUnits="userSpaceOnUse" x1="-0.39" y1="-0.92" x2="0.39" y2="0.92" gradientTransform="translate(1000 524) scale(939.5 347.5)"><stop offset="0" stop-color="#ffd961"/><stop offset="0.2" stop-color="#ffd961"/><stop offset="0.32" stop-color="#ffd658"/><stop offset="0.44" stop-color="#ffca2d"/><stop offset="0.57" stop-color="#f2ba1d"/><stop offset="0.7" stop-color="#e5aa11"/><stop offset="0.81" stop-color="#d79c0a"/><stop offset="0.9" stop-color="#d29709"/><stop offset="1" stop-color="#cb9208"/></linearGradient>
      <linearGradient id="cbInner" gradientUnits="userSpaceOnUse" x1="-0.5" y1="-0.87" x2="0.5" y2="0.87" gradientTransform="translate(1000 524) scale(822.5 318.5)"><stop offset="0" stop-color="#b37d04"/><stop offset="0.07" stop-color="#b88105"/><stop offset="0.15" stop-color="#c58d07"/><stop offset="0.25" stop-color="#db9f0b"/><stop offset="0.37" stop-color="#e8ad14"/><stop offset="0.5" stop-color="#f9c223"/><stop offset="0.63" stop-color="#ffd759"/><stop offset="0.75" stop-color="#ffdd71"/><stop offset="0.86" stop-color="#ffe180"/><stop offset="1" stop-color="#ffe385"/></linearGradient>
      <linearGradient id="cbRingOuter" gradientUnits="userSpaceOnUse" x1="-0.34" y1="-0.94" x2="0.34" y2="0.94" gradientTransform="translate(1000 524) scale(492.5 139)"><stop offset="0" stop-color="#ffdb69"/><stop offset="0.33" stop-color="#ffda65"/><stop offset="0.5" stop-color="#fac324"/><stop offset="0.67" stop-color="#e2a70f"/><stop offset="0.82" stop-color="#d09609"/><stop offset="1" stop-color="#dea20c"/></linearGradient>
      <linearGradient id="cbRingInner" gradientUnits="userSpaceOnUse" x1="-0.71" y1="-0.71" x2="0.71" y2="0.71" gradientTransform="translate(1000 524) scale(430.5 122)"><stop offset="0" stop-color="#be8606"/><stop offset="0.07" stop-color="#cb9208"/><stop offset="0.18" stop-color="#e1a50e"/><stop offset="0.33" stop-color="#f0b71b"/><stop offset="0.5" stop-color="#fec827"/><stop offset="0.67" stop-color="#ffd34c"/><stop offset="0.85" stop-color="#ffde71"/><stop offset="1" stop-color="#ffe17f"/></linearGradient>
      <linearGradient id="cbTopL" gradientUnits="userSpaceOnUse" x1="903" y1="524" x2="997" y2="524"><stop offset="0" stop-color="#b67f04"/><stop offset="0.35" stop-color="#da9e0b"/><stop offset="0.6" stop-color="#f2b91c"/><stop offset="0.85" stop-color="#fec827"/><stop offset="1" stop-color="#ffd144"/></linearGradient>
      <linearGradient id="cbTopR" gradientUnits="userSpaceOnUse" x1="1002" y1="524" x2="1097" y2="524"><stop offset="0" stop-color="#eab015"/><stop offset="0.09" stop-color="#c18806"/><stop offset="0.35" stop-color="#b57e04"/><stop offset="1" stop-color="#bd8506"/></linearGradient>
      <linearGradient id="cbBottomL" gradientUnits="userSpaceOnUse" x1="903" y1="524" x2="997" y2="524"><stop offset="0" stop-color="#ffe282"/><stop offset="0.5" stop-color="#ffe385"/><stop offset="1" stop-color="#ffe385"/></linearGradient>
      <linearGradient id="cbBottomR" gradientUnits="userSpaceOnUse" x1="1004" y1="524" x2="1097" y2="524"><stop offset="0" stop-color="#e8ae14"/><stop offset="0.25" stop-color="#f5bd1f"/><stop offset="0.5" stop-color="#ffce3a"/><stop offset="0.75" stop-color="#ffd85e"/><stop offset="1" stop-color="#ffe385"/></linearGradient>
      <linearGradient id="cbRightT" gradientUnits="userSpaceOnUse" x1="1736.52" y1="398.43" x2="1765.32" y2="539.55"><stop offset="0" stop-color="#ffcc33"/><stop offset="0.18" stop-color="#ffd144"/><stop offset="0.5" stop-color="#ffde72"/><stop offset="1" stop-color="#ffe283"/></linearGradient>
      <linearGradient id="cbRightB" gradientUnits="userSpaceOnUse" x1="1758.52" y1="669.21" x2="1680.12" y2="458.65"><stop offset="0" stop-color="#ffe385"/><stop offset="0.21" stop-color="#ffe180"/><stop offset="0.33" stop-color="#ffd553"/><stop offset="0.46" stop-color="#fec727"/><stop offset="0.62" stop-color="#e1a60e"/><stop offset="0.8" stop-color="#d2980a"/><stop offset="1" stop-color="#e4a911"/></linearGradient>
      <radialGradient id="cbWarm" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(1330 206) rotate(8) scale(760 130)"><stop offset="0" stop-color="#ffeca9" stop-opacity="0.41"/><stop offset=".35" stop-color="#ffeca9" stop-opacity="0.25"/><stop offset="1" stop-color="#ffeca9" stop-opacity="0.00"/></radialGradient>
      <radialGradient id="cbLemon" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(200 384) rotate(-28) scale(330 185)"><stop offset="0" stop-color="#fff6cf" stop-opacity="0.52"/><stop offset=".35" stop-color="#fff6cf" stop-opacity="0.32"/><stop offset="1" stop-color="#fff6cf" stop-opacity="0.00"/></radialGradient>
      <radialGradient id="cbSpot1" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(138 434) rotate(30) scale(44 74)"><stop offset="0" stop-color="#ffffff" stop-opacity="0.50"/><stop offset=".35" stop-color="#fff6cf" stop-opacity="0.31"/><stop offset="1" stop-color="#fff6cf" stop-opacity="0.00"/></radialGradient>
      <radialGradient id="cbSpot2" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(1800 492) rotate(-18) scale(75 52)"><stop offset="0" stop-color="#ffffff" stop-opacity="0.52"/><stop offset=".35" stop-color="#fff6cf" stop-opacity="0.32"/><stop offset="1" stop-color="#fff6cf" stop-opacity="0.00"/></radialGradient>
      <radialGradient id="cbSpot3" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(990 820) rotate(0) scale(46 34)"><stop offset="0" stop-color="#ffffff" stop-opacity="0.52"/><stop offset=".35" stop-color="#fff6cf" stop-opacity="0.32"/><stop offset="1" stop-color="#fff6cf" stop-opacity="0.00"/></radialGradient>
      <radialGradient id="cbSpot4" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(1420 564) rotate(-38) scale(70 30)"><stop offset="0" stop-color="#ffffff" stop-opacity="0.44"/><stop offset=".35" stop-color="#fff6cf" stop-opacity="0.28"/><stop offset="1" stop-color="#fff6cf" stop-opacity="0.00"/></radialGradient>
      <radialGradient id="cbSpot5" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(1735 696) rotate(-33) scale(170 30)"><stop offset="0" stop-color="#ffffff" stop-opacity="0.44"/><stop offset=".35" stop-color="#fff6cf" stop-opacity="0.28"/><stop offset="1" stop-color="#fff6cf" stop-opacity="0.00"/></radialGradient>
      <radialGradient id="cbSpot6" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(532 486) rotate(-38) scale(60 24)"><stop offset="0" stop-color="#ffffff" stop-opacity="0.33"/><stop offset=".35" stop-color="#fff6cf" stop-opacity="0.20"/><stop offset="1" stop-color="#fff6cf" stop-opacity="0.00"/></radialGradient>
      <g id="cbEmblem">${emblemShapes}
      </g>
      <linearGradient id="cbGoldBox" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff4b8"/><stop offset=".45" stop-color="#ffcc00"/><stop offset="1" stop-color="#a06c00"/>
      </linearGradient>
    </defs></svg>`;

  // Games: icons from fortemoh/moh-icons.
  // Each links to its page, with its main (Objective) ladders, all of them and its cups.
  const games = [
    { key: 'aa', icon: `${img}mohaa.svg`, name: 'Allied Assault', href: cbUrl.game('aa'),
      ladders: [[560, 'Default', 'Objective '], [595, 'Realism', 'Objective '], ['mix-default', 'Mix Default'], ['mix-realism', 'Mix Realism']] },
    { key: 'sh', icon: `${img}mohaa-spearhead.svg`, name: 'Spearhead', href: cbUrl.game('sh'),
      ladders: [[766, 'Default', 'Objective '], [902, 'Realism', 'Objective ']] },
  ];
  const goSearch = `onsubmit="location.href=cbUrl.search(this.q.value);return false"`;

  const top = `
    <a class="skip" href="#">Skip to the page</a>
    <header class="wrap masthead">
      <a class="logo" href="${at}" aria-label="ClanBase home">${emblem()}${wordmark()}</a>
      <form class="search" ${goSearch}>
        <input type="search" name="q" placeholder="Search clans and players…" aria-label="Search">
        <button class="btn" type="submit" style="border-radius:999px">Search</button>
      </form>
      <div class="mast-right">
        <a class="discord" href="https://mohaa.org" target="_blank" rel="noopener" title="MOHAA Discord" aria-label="MOHAA Discord"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/></svg></a>
        <div class="mast-actions"><a class="btn" href="${at}account">Log in</a></div>
      </div>
    </header>
    <div class="wrap"><div class="mast-line"></div></div>`;

  // On phones the menu is one box of short rows above the page (style.css): what only the full one has is marked lg.
  const left = `
    <aside class="col-left" id="site-menu">
      <section class="panel">
        <h3 class="panel-h">Menu</h3>
        <nav class="panel-b menu">
          <a href="${at}"${on(page === 'home')}>News</a><a href="${cbUrl.forum()}"${on(arch === 'forum' || arch === 'thread')}>Forums</a><a href="${cbUrl.search()}"${on(find)}>Clans<span class="who"> &amp; players</span></a>
        </nav>
      </section>

      <section class="panel">
        <h3 class="panel-h">Competitions</h3>
        <div class="panel-b comp">
          <div class="side-dare" id="side-comp">
            <a href="${cbUrl.mix()}" id="side-mix"${on(page === 'mix')}><svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 5h3.5l7 8H16M13.5 10.5L16 13l-2.5 2.5M2 13h3.5l2-2.3M10.5 7.3L12.5 5H16M13.5 2.5L16 5l-2.5 2.5"/></svg><span>Mix</span></a>
          </div>
          <div class="games">
            ${games.map((g) => `
              <a href="${g.href}" data-game="${g.key}"${on(gameActive && g.key === asked)}>
                <img class="gicon" src="${g.icon}" alt="">${g.name}
              </a>
              <div class="sub">${g.ladders.map(([id, l, pre = '']) =>
                `<a href="${cbUrl.ladder(id)}"${String(id) === curLadder ? ' class="on"' : ''}>${pre ? `<span class="lg">${pre}</span>` : ''}${l}</a>`).join('')}<a class="lg" data-list="${g.key} ladders" href="${g.href}#ladders">All ladders</a><a data-list="${g.key} cups" href="${g.href}#cups">Cups</a></div>`).join('')}
          </div>
        </div>
      </section>
    </aside>`;

  const footer = `
    <footer class="footer">
      <div class="wrap foot-in">
        <div class="foot-brand">${emblem()}<p>An unofficial fan archive of ClanBase's Medal of Honor ladders and cups.<br>Not affiliated with ClanBase or its owners.<br><span class="dim">Want something about you or your work removed? <a href="https://mohaa.org" target="_blank" rel="noopener">Ask on Discord</a></span></p></div>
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

  // The game of the page shown, marked in the menu; and which of its lists (ladders, cups)
  window.cbSetGame = (key) => {
    document.querySelectorAll('#site-menu [data-game]').forEach((a) => a.classList.toggle('active', gameActive && a.dataset.game === key));
  };
  window.cbMarkList = (key, list) => document.querySelectorAll('#site-menu [data-list]').forEach((a) => a.classList.toggle('on', a.dataset.list === `${key} ${list}`));
  window.cbSetGame(asked);

  // Tables list their low-priority columns (1-based) in data-hide-sm / data-hide-xs.
  document.querySelectorAll('table[data-hide-sm], table[data-hide-xs]').forEach((t) => {
    [['hideSm', 'hide-sm'], ['hideXs', 'hide-xs']].forEach(([key, cls]) => {
      const cols = (t.dataset[key] || '').split(',').filter(Boolean).map(Number);
      t.querySelectorAll('tr').forEach((row) => cols.forEach((c) => row.children[c - 1] && row.children[c - 1].classList.add(cls)));
    });
  });
})();
