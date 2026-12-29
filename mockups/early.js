// The first script of every page: asks for what the page needs before the other scripts are in. backend/worker.js
// puts it into the page itself, after cbSite: { v: the version of the archive's data, open: the open ladders }.
(() => {
  const { v = '', open = [], lean } = window.cbSite || {}; // lean: nothing is asked for before you press a link
  const dataUrl = (path, dir = '/data/') => `${dir}${path}${v ? `?v=${v}` : ''}`; // with its version a file stays in the browser for good

  // What each page reads: files of the archive (sizes of the shards as in tools/export_archive.py), and what it asks the live league
  const PAGES = {
    clan: (id, n) => [[...(n < 1e7 ? [`c/${n % 500}.json`] : []), 'ladders.json'], [`clans/${n}`]], // from 10,000,000 up: new here
    player: (id, n) => [id[0] === 'u' ? [] : [`p/${n % 200}.json`], [`player?id=${{ p: 'pid', u: 'user' }[id[0]] || 'hid'}:${n}`]],
    ladder: (id, n) => (/^mix-(default|realism)$/.test(id) ? [[], [`mix-ladders/${id.slice(4)}`]] : [[`l/${n}.json`], open.includes(n) ? [`ladders/${n}`] : []]),
    match: (id, n) => [[`m/${n % 1000}.json`], []],
    thread: (id) => [/^[1-9]/.test(id) ? [] : [`forum/${id}.json`], [`thread?id=${id}`]], // started here, or ClanBase's own
    forum: (id) => [[id ? 'forum-index-sh.json' : 'forum-index.json'], [`forum?game=${id ? 'sh' : 'aa'}`]],
    'allied-assault': () => [['index.json'], []],
    spearhead: () => [['index-sh.json'], []],
    search: () => [['search-clans.json', 'search-players.json'], ['nicks']],
  };
  const needs = ({ pathname }) => {
    const [, kind, id = ''] = pathname.split('/');
    if (!Object.hasOwn(PAGES, kind)) return { files: [], league: kind === 'war' ? [`wars/${id}`] : kind === 'messages' ? [`messages${id && `/${id}`}`] : kind === 'mix' ? (id ? [`mixes/${id}`] : ['mixes', 'queue']) : kind ? [] : ['back'] };
    const [files, league] = PAGES[kind](id, Number(id.replace(/^[pu]/, '')));
    return { files: [...files.map((f) => dataUrl(f)), ...(kind === 'search' ? [dataUrl('old-nicks.json', '/')] : kind === 'player' ? [dataUrl('clan-facts.json', '/')] : [])], league: ['clans', ...league] };
  };

  const started = {}; // address -> its answer, on its way
  const start = (url) => { started[url] = fetch(url); started[url].catch(() => {}); };
  window.cbFetch = (url) => { const r = started[url] || fetch(url); delete started[url]; return r; };
  window.cbDataUrl = dataUrl;

  // The live league. A page is drawn at once with what the league said last time in this tab, and again if that has
  // changed (archive.js, league.js). Anything you change makes it all forgotten.
  const KEY = 'cb ';
  const kept = (path) => { try { return sessionStorage.getItem(KEY + path); } catch { return null; } };
  const keep = (path, text) => { try { sessionStorage.setItem(KEY + path, text); } catch { /* full, or not allowed */ } };
  const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
  // As text; 'null' for what doesn't exist, null when there was no answer
  const ask = (path) => window.cbFetch(`/api/${path}`).then(async (r) => {
    const text = r.ok ? await r.text() : r.status === 404 ? 'null' : null;
    if (text) {
      try { JSON.parse(text); keep(path, text); } catch { return null; }
    }
    return text;
  }).catch(() => null);
  const asked = new Map(); // path -> { was: what it's drawn with, now: the answer of today }
  // The answer, or null. `guess`: what it most likely is, when it wasn't asked before
  const live = window.cbLive = async (path, guess) => {
    if (!asked.has(path)) asked.set(path, { was: kept(path) ?? guess, now: ask(path) });
    const x = asked.get(path);
    if (x.was != null) {
      try { return JSON.parse(x.was); } catch { x.was = null; try { sessionStorage.removeItem(KEY + path); } catch { /* ignore */ } }
    }
    return parse(await x.now);
  };
  // Whether today's answers are other ones than the page was drawn with; from then on cbLive gives today's
  window.cbNews = async () => {
    let news = false;
    for (const [path, x] of [...asked]) {
      const now = await x.now;
      if (x.was == null || now == null || now === x.was || asked.get(path) !== x) continue;
      asked.set(path, { now: x.now });
      news = true;
    }
    return news;
  };
  // Draws with one answer, and once more if today's is another
  window.cbDraw = async (path, draw) => {
    const was = await live(path), { now } = asked.get(path) || {};
    await draw(was);
    const today = parse(await now);
    if (today && JSON.stringify(today) !== JSON.stringify(was)) await draw(today);
  };
  window.cbForget = () => {
    asked.clear();
    try { Object.keys(sessionStorage).filter((k) => k.startsWith(KEY)).forEach((k) => sessionStorage.removeItem(k)); } catch { /* not allowed */ }
  };

  const here = needs(location);
  [dataUrl('cups.json'), ...here.files, ...['me', ...here.league].map((p) => `/api/${p}`)].forEach(start);

  // A link you point at, press or touch: its page is asked for already, so it's there when you get to it
  const warmed = new Set([location.pathname]);
  const warm = (a) => {
    if (a.origin !== location.origin || warmed.has(a.pathname) || navigator.connection?.saveData) return;
    warmed.add(a.pathname);
    const { files, league } = needs(a);
    files.forEach((url) => fetch(url, { priority: 'low' }).catch(() => {}));
    league.filter((path) => !/^(wars|messages|mixes\/|queue$)/.test(path) && kept(path) == null).forEach(ask);
  };
  let pointing;
  const linkAt = (e) => e.target.closest?.('a[href]');
  document.addEventListener('pointerover', (e) => { clearTimeout(pointing); const a = linkAt(e); if (a && !lean && !a.pathname.startsWith('/search')) pointing = setTimeout(warm, 80, a); }, { passive: true });
  document.addEventListener('pointerdown', (e) => { const a = linkAt(e); if (a) warm(a); }, { passive: true });
  document.addEventListener('focusin', (e) => { if (!lean && e.target.matches?.('.masthead .search input')) warm(new URL('/search', location)); }); // its files are the big ones
  document.addEventListener('click', (e) => { if (linkAt(e)?.pathname.startsWith('/api/')) window.cbForget(); }); // to log in
})();
