#!/usr/bin/env python3
"""ScrimBase ran Medal of Honor ladders after ClanBase closed (2016-2021): its clans, players and matches in the exported
archive (mockups/data), by request.

tools/scrimbase.json has what goes on the site, by the ids it has here (clan 9000002 and up, player pid:9700001 and
up, match 50000001 and up; scrimbase_ids.json remembers which ScrimBase page has which, and accounts on the live site
refer to them, so never change or reuse one):
  clans    a clan ClanBase had too, whose page gets the matches, members and awards, or a new one with a page of its own
  players  a page ClanBase had too, or a new one
  matches  with both clans; one without a page here is only named
The ladders are shown as the ClanBase ladders of the same kind, as Forte's are (export_archive.py). A clan ClanBase had
keeps its rating there, unless ScrimBase's is higher; its record is both together. Clans left as they were by request
(Forte, inCredible Gaming, Team seQuence, The Knights) are only linked to.

tools/export_archive.py calls add() near the end of every export. It does nothing to an archive that has it already.
"""
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PINS = ROOT / 'data' / 'extra' / 'pins-2026-12-25.json'  # as in export_archive.py
DATA = ROOT / 'mockups' / 'data'
SOURCE = ROOT / 'tools' / 'scrimbase.json'
CLANS, MATCHES, PLAYERS, RECENT = 500, 1000, 200, 50  # as in export_archive.py
SIZED = (588, 898)  # ladders with 2on2 and 3on3 matches, whose lists give the size
AWARD_NAMES = {560: 'Objective (Europe) ladder', 595: 'Objective Realism (Europe) ladder', 588: 'Objective 2on2 (Europe) ladder', 898: 'Objective Realism 2on2 (Europe) ladder',
               902: 'MoH:SH Objective Realism (Europe) ladder', 1426: 'MoH:SH Objective Realism 2on2 (Europe) ladder'}


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def save(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


# Forte was number 1 on ScrimBase's two small ladders, which hid that one's rating: it gets what number 2 had there (Team seQuence,
# n0name), the least it can have been, and its record from the same pages (saved in 2025 and 2026), by request
FORTE_FIRST = {588: (1633, 131, 6, 8, 35), 898: (1535, 33, 4, 10, 9)}  # rating, W, L, D, streak


def forte_first(out=DATA, cid=9000001):
    """Puts Forte in the All clans list of both, and its rating and record there on its own page. Doing it twice changes nothing."""
    f = out / 'c' / f'{cid % CLANS}.json'
    shard = load(f)
    big = next(r for r in load(out / 'l' / '560.json')['all'] if r[1] == cid)  # its row on Objective Default, for the name and award
    for lid, (rating, w, l, d, streak) in FORTE_FIRST.items():
        page = out / 'l' / f'{lid}.json'
        L = load(page)
        L['all'] = [r for r in L['all'] if r[1] != cid]
        at = next((i for i, r in enumerate(L['all']) if r[5] is not None and r[5] < rating), len(L['all']))
        L['all'].insert(at, [*big[:5], rating, w, l, d, streak, *big[10:]])
        save(page, L)
        for row in shard[str(cid)]['ladders']:
            if row[0] == lid:
                row[4:8] = [rating, w, l, d]
    save(f, shard)
    print(f'Forte: its rating and record on {len(FORTE_FIRST)} ladders where it was number 1')


class Shards:
    """The files of one kind (clans, matches or players), read when needed and written once."""
    def __init__(self, folder, n):
        self.folder, self.n, self.files = folder, n, {}

    def of(self, key):
        k = int(str(key).split(':')[-1]) % self.n
        if k not in self.files:
            f = self.folder / f'{k}.json'
            self.files[k] = load(f) if f.exists() else {}
        return self.files[k]

    def get(self, key, link):
        """The record, or the one it was joined with since (`link`: the field that says so)."""
        rec = self.of(key).get(str(key))
        while rec and link in rec:
            key = rec[link]
            rec = self.of(key).get(str(key))
        return key, rec

    def write(self):
        for k, d in self.files.items():
            save(self.folder / f'{k}.json', d)


def side(m, i):
    a, b = m['s'][i], m['s'][1 - i]
    return 'w' if a > b else 'l' if a < b else 'd'


def rated(rows):
    """What each row of a ladder's All clans list counts as: ClanBase hid number 1's rating, which is just above the next one."""
    out, below = [], 0
    for r in reversed(rows):
        below = r[5] if r[5] is not None else below + .5
        out.append(below)
    return out[::-1]


def add(out=DATA, source=SOURCE):
    if not source.exists():
        return 0
    S = load(source)
    current = load(PINS).get('current', {}) if PINS.exists() else {}  # who was on these clans' lists on 25 Dec 2026
    clans, matches, players = Shards(out / 'c', CLANS), Shards(out / 'm', MATCHES), Shards(out / 'p', PLAYERS)
    first_new = next(cid for cid, k in S['clans'].items() if k['new'])
    if first_new in clans.of(first_new):
        return 0
    from export_archive import cup_badge, flags_from_pages  # (it calls this)
    names = {int(lid): v for lid, v in load(out / 'ladders.json').items()}  # [name, kind, game]
    played = defaultdict(set)  # clan -> games

    # --- clans: the new ones get a page first, so matches can name them
    where = {}
    for cid, k in S['clans'].items():
        cid = int(cid)
        if k['new']:
            clans.of(cid)[str(cid)] = {
                'name': k['name'], 'games': [], 'tag': None, 'country': k['country'], 'irc': None, 'home': None, 'founded': k['founded'], 'modified': None,
                'profile': True, 'source': 'ScrimBase', 'names': [], 'awards': [], 'ladders': [], 'roster': [], 'cup': None, 'matches': [], 'src': None, 'archived': None}
        now, C = clans.get(cid, 'merged_into')
        if not C:
            sys.exit(f'clan {cid} ({k["name"]}) is not in the archive')
        where[cid] = int(now), C
        C['names'] = list(dict.fromkeys(C['names'] + [n for n in k['names'] if n != C['name']]))

    # --- matches: on both clans' pages, with a page of their own when the ladder is known
    lists = defaultdict(list)  # ladder -> rows, as in its match lists
    for m in S['matches']:
        here = [clans.get(c, 'merged_into') if c else (None, None) for c in m['c']]
        ids = [int(cid) if C else None for cid, C in here]
        name = [C['name'] if C else n for (_, C), n in zip(here, m['n'])]
        maps, sized = ' / '.join(m['maps']).lower(), m['size'] if m['lid'] in SIZED else None
        for i in (0, 1):
            if not m['own'][i]:
                continue
            row = [m['id'] if m['lid'] else None, m['date'], m['lid'], ids[1 - i], name[1 - i], m['s'][i], m['s'][1 - i], side(m, i), maps, m['pts'][i]]
            here[i][1]['matches'].append(row + ([] if m['lid'] and not sized else [None, sized] if m['lid'] else [f"ScrimBase {m['ladder'] or '(ladder not saved)'}"]))
            played[ids[i]].add(m['game'])
        if not m['lid']:
            continue
        result = {'w': 'clan1', 'l': 'clan2', 'd': 'draw'}[side(m, 0)]
        lists[m['lid']].append([m['id'], m['date'], ids[0], name[0], ids[1], name[1], *m['s'], result, maps, m['page']] + ([sized] if sized else []))
        line = [{'cid': ids[i], 'clan': name[i], 'players': [[n, players.get(p, 'moved')[0] if p else None, land, 0] for n, p, land in m['line'][i]]} for i in (0, 1)]
        matches.of(m['id'])[str(m['id'])] = {
            'lid': m['lid'], 'lname': names[m['lid']][0], 'game': m['game'], 'date': m['date'], 'date_raw': None, 'c1': ids[0], 'n1': name[0], 'c2': ids[1], 'n2': name[1],
            's1': m['s'][0], 's2': m['s'][1], 'result': result, 'p1': m['pts'][0], 'p2': m['pts'][1], 'maps': maps, 'media': [],
            'detail': {'time': m['date'], 'size': m['size'] and m['size'].replace('on', ' x '), 'rules': {}, 'text': None} if m['page'] else None, 'src': None,
            **({'cup': {'lineups': line, 'report': None, 'comments': []}} if any(x['players'] for x in line) else {})}

    # --- each clan's members, ladders, awards and players
    fresh, more_clans, search = 0, {}, {r[0]: r for r in load(out / 'search-players.json')}
    standings = defaultdict(dict)  # ladder -> clan -> its ScrimBase standing
    was_in = {pl: set(P['games']) for pl in S['players'] for pl, P in [players.get(pl, 'moved')] if P}
    for cid0, k in S['clans'].items():
        cid, C = where[int(cid0)]
        C['matches'].sort(key=lambda r: r[1] or '', reverse=True)
        C['games'] = [g for g in ('aa', 'sh') if g in C['games'] or g in played[cid]]
        for lid, s in k['standings'].items():
            standings[int(lid)][cid] = s
            row = next((r for r in C['ladders'] if r[0] == int(lid)), None)
            if not row:
                C['ladders'].append([int(lid), names[int(lid)][0], s['rank'], s['rank'], s['rating'], *s['wld'], 1, s['day'], s['day'], None])
                continue
            if s['rating'] and (s['rating'] > row[4] if row[4] is not None else row[3] != 1):  # (ClanBase hid number 1's)
                row[4] = s['rating']
            if row[5] is not None:
                row[5:8] = [(a or 0) + b for a, b in zip(row[5:8], s['wld'])]
        C['awards'] += [[gif, league, name or AWARD_NAMES[lid], lid, day, place] for gif, league, name, lid, day, place in k['awards']]
        best = min((a for a in k['awards'] if a[0].startswith('ladder')), key=lambda a: a[0], default=None)
        C['cup'] = cup_badge(C['awards']) or C['cup'] or (best and {'icon': best[0], 'title': f"Nr {best[5][0]} {AWARD_NAMES[best[3]]}"})
        on = {r[0]: r for r in C['roster'] if r[0]}
        for pl, nick, land, start, end, role in sorted(k['members'], key=lambda x: (-x[5], x[3])):
            pl, P = players.get(pl, 'moved')
            if not P:
                q = S['players'][pl]
                P = players.of(pl)[pl] = {'nick': q['nick'], 'country': q['country'], 'nicks': q['nicks'], 'games': [], 'clans': [], 'src': None}
                fresh += 1
            if pl not in on:
                leads = int(k['new'] and role == 2 and not any(r[4] for r in C['roster']))
                on[pl] = [pl, nick, land or P['country'], None, leads, 'member', start, end, None, None, int(role == 1), 1]
                C['roster'].append(on[pl])
            elif not on[pl][11] and pl in current.get(str(cid), ()):  # on an older page of the clan too, which isn't its list
                on[pl][1:4], on[pl][6:9] = [nick, land or P['country'], None], [min(filter(None, (on[pl][6], start))), end, None]
                on[pl][10:12] = [int(role == 1), 1]
            m = next((x for x in P['clans'] if x['cid'] == cid), None)
            if m:
                m['first'], m['last'] = min(filter(None, (m['first'], start))), max(m['last'] or '', end)
            else:
                P['clans'].append({'cid': cid, 'clan': C['name'], 'nick': nick, 'squad': None, 'cup': C['cup'], 'first': start, 'last': end, **({'leader': 1} if on[pl][4] else {})})
            P['games'] = [g for g in ('aa', 'sh') if g in P['games'] or g in C['games']]
            search[pl] = [pl, P['nick'], P['country'], len(P['clans'])] + (search.get(pl) or [])[4:]
        saved_by_lad = Counter(str(m[2] if m[2] is not None else m[10]) for m in C['matches'])
        played_total = sum(max(saved_by_lad.pop(str(l[0]), 0), (l[5] or 0) + (l[6] or 0) + (l[7] or 0) if l[5] is not None else 0) for l in C['ladders']) + sum(saved_by_lad.values())
        more_clans[cid] = [cid, C['name'], C['tag'], C['country'], played_total] + ([' | '.join(C['names'])] if C['names'] else [])
    for pl, q in S['players'].items():  # nicks they only had there, to find them by
        pl, P = players.get(pl, 'moved')
        if P and not q.get('new'):
            known = {n.lower() for n in [P['nick'], *P['nicks'], *(c['nick'] or '' for c in P['clans'])]}
            P['nicks'] += [n for n in dict.fromkeys([q['nick'], *q['nicks']]) if n.lower() not in known]

    # --- the ladders: match lists by year, and the All clans ranking
    index = {g: load(out / f) for g, f in (('aa', 'index.json'), ('sh', 'index-sh.json'))}
    for lid, rows in lists.items():
        path = out / 'l' / f'{lid}.json'
        L = load(path)
        rows.sort(key=lambda r: r[1], reverse=True)
        for year in sorted({r[1][:4] for r in rows}):
            f = out / 'lm' / f'{lid}-{year}.json'
            save(f, sorted([r for r in rows if r[1][:4] == year] + (load(f) if f.exists() else []), key=lambda r: r[1], reverse=True))
        L['recent'] = sorted(rows + L['recent'], key=lambda r: r[1], reverse=True)[:RECENT]
        L['match_years'] = dict(sorted((Counter(L['match_years']) + Counter(r[1][:4] for r in rows)).items()))
        L['match_total'] += len(rows)
        listed = list(zip(rated(L['all']), L['all']))
        for cid, s in standings[lid].items():
            at = next((i for i, (_, r) in enumerate(listed) if r[1] == cid), None)
            C = clans.get(cid, 'merged_into')[1]
            if at is None:
                if s['rating']:
                    listed.append((s['rating'], [None, cid, C['name'], C['tag'], C['country'], s['rating'], *s['wld'], None, None, None, None, None, None, None, s['day']]))
                continue
            value, r = listed[at]
            if r[6] is not None:
                r[6:9] = [(a or 0) + b for a, b in zip(r[6:9], s['wld'])]
            r[9], r[16] = None, s['day']
            if s['rating'] and s['rating'] > value:
                r[5] = s['rating']
                listed[at] = s['rating'], r
        listed.sort(key=lambda x: -x[0])
        L['all'] = [r for _, r in listed]
        for r in L['all']:
            C = clans.get(r[1], 'merged_into')[1] if r[1] in standings[lid] else None
            if C and C['cup']:
                r[14], r[15] = C['cup']['icon'], C['cup']['title']
        save(path, L)
        for entry in index[L['game']]['ladders']:
            if entry['id'] == lid:
                entry['matches'] += len(rows)
                entry['to'] = max(entry['to'], rows[0][1][:4])

    # --- the overview, the search and the clans' icons
    for g, idx in index.items():
        ms = [m for m in S['matches'] if m['game'] == g]
        idx['totals']['matches'] += len(ms)
        idx['totals']['match_pages'] += sum(m['page'] for m in ms)
        idx['totals']['clans'] += sum(1 for cid, k in S['clans'].items() if k['new'] and g in where[int(cid)][1]['games'])
        idx['totals']['players'] += sum(1 for pl in S['players'] for pl, P in [players.get(pl, 'moved')] if P and g in P['games'] and g not in was_in.get(pl, ()))
        if ms:
            idx['totals']['last'] = max(m['date'] for m in ms)[:10]
            idx['years'] = dict(sorted((Counter(idx['years']) + Counter(m['date'][:4] for m in ms)).items()))
        for row in idx['top_clans']:
            if row[0] in more_clans:
                row[4] += sum(1 for m in S['matches'] if m['game'] == g and any(own and clans.get(c, 'merged_into')[0] == row[0] for c, own in zip(m['c'], m['own'])))
        idx['top_clans'].sort(key=lambda r: -r[4])
    rows = [more_clans.pop(r[0], r) for r in load(out / 'search-clans.json')] + list(more_clans.values())
    save(out / 'search-clans.json', sorted(rows, key=lambda r: -r[4]))
    save(out / 'search-players.json', sorted(search.values(), key=lambda r: (-r[3], (r[1] or '').lower())))
    cups = load(out / 'cups.json')
    for cid, C in where.values():
        if C['cup']:
            cups[str(cid)] = [C['cup']['icon'], C['cup']['title']]
    save(out / 'cups.json', dict(sorted(cups.items(), key=lambda x: int(x[0]))))
    save(out / 'index.json', index['aa'])
    save(out / 'index-sh.json', index['sh'])
    for x in (clans, matches, players):
        x.write()
    flags_from_pages(out)
    print(f"ScrimBase: {len(S['matches'])} matches, {sum(1 for k in S['clans'].values() if k['new'])} new clans and {len(S['clans']) - sum(1 for k in S['clans'].values() if k['new'])} that were here, {fresh} new players")
    return len(S['matches'])


if __name__ == '__main__':
    add(Path(sys.argv[1]) if len(sys.argv) > 1 else DATA, Path(sys.argv[2]) if len(sys.argv) > 2 else SOURCE)
