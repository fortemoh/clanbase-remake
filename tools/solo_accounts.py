#!/usr/bin/env python3
"""One player's own account for the 1on1 ladders isn't a clan, though ClanBase kept it as one: hidden as a clan in the
exported archive (mockups/data), by request.

An account that only ever was on 1on1 ladders is marked ("solo": 1) and left out of the search, the overview's number of
clans and its player's clans, where it goes under "solo" instead: that page still has its awards. Its own page stays, for
the 1on1 rankings that link to it.

tools/export_archive.py calls hide() as the last step of every export. Running it again changes nothing.
"""
import json
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'mockups' / 'data'


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def save(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def hide(out=DATA):
    duels = {int(lid) for lid, x in load(out / 'ladders.json').items() if '1on1' in x[0]}
    solo, games = set(), []
    for f in sorted((out / 'c').glob('*.json')):
        shard, changed = load(f), False
        for cid, C in shard.items():
            if 'roster' not in C or C.get('solo'):
                continue
            was_on = {x[0] for x in C['ladders']} | {m[2] for m in C['matches']} | {a[3] for a in C['awards']}
            was_on.discard(None)
            if was_on and was_on <= duels:
                C['solo'] = 1
                solo.add(int(cid))
                games.append(C.get('games') or [])
                changed = True
        if changed:
            save(f, shard)
    if not solo:
        return 0
    fewer = {}
    for f in sorted((out / 'p').glob('*.json')):
        shard, changed = load(f), False
        for player, P in shard.items():
            own = [m for m in P.get('clans') or [] if m['cid'] in solo]
            if own:
                P['clans'] = [m for m in P['clans'] if m['cid'] not in solo]
                P['solo'] = own
                fewer[player] = len(own)
                changed = True
        if changed:
            save(f, shard)
    save(out / 'search-clans.json', [r for r in load(out / 'search-clans.json') if r[0] not in solo])
    rows = load(out / 'search-players.json')
    for r in rows:
        r[3] -= fewer.get(r[0], 0)
    save(out / 'search-players.json', rows)
    for name, game in (('index.json', 'aa'), ('index-sh.json', 'sh')):
        idx = load(out / name)
        idx['totals']['clans'] -= sum(1 for g in games if game in g)
        save(out / name, idx)
    print(f'{len(solo)} 1on1 accounts hidden as clans, {len(fewer)} of them on their player\'s page')
    return len(solo)


if __name__ == '__main__':
    hide()
