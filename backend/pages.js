// The site's addresses. /player/5 shows archive-player.html, which reads the 5 from the address
// (mockups/partials.js), and the older addresses (/archive-player.html?id=hid:5) lead to the short ones.
const PAGES = [
  [/^\/(allied-assault|spearhead)$/, 'archive'],
  [/^\/(clans|players)$/, 'archive-search'],
  [/^\/clan\/\d{1,12}(\/(matches|awards|log))?$/, 'archive-clan'],
  [/^\/player\/[pu]?\d{1,12}$/, 'archive-player'], // p: known from a clan's member list only; u: new here, by account
  [/^\/ladder\/\d{1,12}$/, 'archive-ladder'],
  [/^\/match\/\d{1,12}$/, 'archive-match'],
  [/^\/forum(\/spearhead)?$/, 'archive-forum'],
  [/^\/thread\/[\w-]{1,40}$/, 'archive-thread'],
  [/^\/team\/\d{1,12}$/, 'team'],
  [/^\/war\/\d{1,12}$/, 'war'],
  [/^\/account$/, 'account'],
];
export const pageFor = (path) => PAGES.find(([at]) => at.test(path))?.[1];

export function shortAddress(url) {
  const q = new URLSearchParams(url.search);
  const take = (key) => { const v = q.get(key) || ''; q.delete(key); return v; };
  const one = (path, none, id = take('id')) => (/^[\w-]{1,40}$/.test(id) ? `${path}/${id}` : none);
  const old = new Map([
    ['archive', () => (take('game') === 'sh' ? '/spearhead' : '/allied-assault')],
    ['archive-search', () => (take('type') === 'players' ? '/players' : '/clans')],
    ['archive-clan', () => { const view = take('view'), at = one('/clan', '/clans'); return at !== '/clans' && /^(matches|awards|log)$/.test(view) ? `${at}/${view}` : at; }],
    ['archive-player', () => one('/player', '/players', take('id').replace(/^hid:/, '').replace(/^pid:/, 'p'))],
    ['archive-ladder', () => one('/ladder', '/allied-assault')],
    ['archive-match', () => one('/match', '/allied-assault')],
    ['archive-forum', () => (take('game') === 'sh' ? '/forum/spearhead' : '/forum')],
    ['archive-thread', () => one('/thread', '/forum')],
    ['team', () => one('/team', '/account')],
    ['war', () => one('/war', '/account')],
  ]).get(url.pathname.slice(1).replace(/\.html$/, ''));
  const to = old ? old() : /^\/.+\/$/.test(url.pathname) && pageFor(url.pathname.slice(0, -1)) ? url.pathname.slice(0, -1) : null;
  return to && to + (q.size ? `?${q}` : '');
}
