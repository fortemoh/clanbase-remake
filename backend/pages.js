// The site's addresses. /player/5 shows archive-player.html, which reads the 5 from the address
// (mockups/partials.js), and the older addresses (/archive-player.html?id=hid:5) lead to the short ones.
const PAGES = [
  [/^\/(allied-assault|spearhead)$/, 'archive'],
  [/^\/search$/, 'archive-search'],
  [/^\/clan\/\d{1,12}(\/(matches|awards|log))?$/, 'archive-clan'],
  [/^\/player\/[pu]?\d{1,12}$/, 'archive-player'], // p: known from a clan's member list only; u: new here, by account
  [/^\/ladder\/(\d{1,12}|mix-(?:default|realism))$/, 'archive-ladder'],
  [/^\/match\/\d{1,12}$/, 'archive-match'],
  [/^\/forum(\/spearhead)?$/, 'archive-forum'],
  [/^\/thread\/[\w-]{1,40}$/, 'archive-thread'],
  [/^\/war\/\d{1,12}$/, 'war'],
  [/^\/challenge$/, 'challenge'],
  [/^\/mix(\/[A-Za-z0-9]{4,12})?$/, 'mix'],
  [/^\/messages(\/\d{1,12})?$/, 'messages'],
  [/^\/account$/, 'account'],
  [/^\/admin$/, 'admin'],
];
export const pageFor = (path) => PAGES.find(([at]) => at.test(path))?.[1];

export function shortAddress(url) {
  const q = new URLSearchParams(url.search);
  const take = (key) => { const v = q.get(key) || ''; q.delete(key); return v; };
  const one = (path, none, id = take('id')) => (/^[\w-]{1,40}$/.test(id) ? `${path}/${id}` : none);
  const old = new Map([
    ['archive', () => (take('game') === 'sh' ? '/spearhead' : '/allied-assault')],
    ...['archive-search', 'clans', 'players'].map((k) => [k, () => { take('type'); return '/search'; }]), // clans and players had a search each
    ['archive-clan', () => { const view = take('view'), at = one('/clan', '/search'); return at !== '/search' && /^(matches|awards|log)$/.test(view) ? `${at}/${view}` : at; }],
    ['archive-player', () => one('/player', '/search', take('id').replace(/^hid:/, '').replace(/^pid:/, 'p'))],
    ['archive-ladder', () => one('/ladder', '/allied-assault')],
    ['archive-match', () => one('/match', '/allied-assault')],
    ['archive-forum', () => (take('game') === 'sh' ? '/forum/spearhead' : '/forum')],
    ['archive-thread', () => one('/thread', '/forum')],
    ['team', () => one('/clan', '/account')], // clans that are back had a page of their own next to the old one
    ['war', () => one('/war', '/account')],
  ]).get(url.pathname.slice(1).replace(/(\.html|\/)$/, ''));
  const team = url.pathname.match(/^\/team\/(\d{1,12})\/?$/);
  const to = team ? `/clan/${team[1]}` : old ? old() : /^\/.+\/$/.test(url.pathname) && pageFor(url.pathname.slice(0, -1)) ? url.pathname.slice(0, -1) : null;
  return to && to + (q.size ? `?${q}` : '');
}
