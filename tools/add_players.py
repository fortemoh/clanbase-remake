#!/usr/bin/env python3
"""Give every clan member without a player page one, in the exported archive (mockups/data).

Some members are only known by their nick: added by hand (dimy in Forte), or from a member list that was
saved without links. They get an id of our own, pid:9000001 and up (ClanBase's own stay far below), and a
page with that clan, so they can be found, invited and taken back like anyone else.

tools/export_archive.py calls add() at the end of every export. added_players.json remembers who has which
id, by clan and nick: accounts on the live site refer to these ids, so never change or reuse one. If a
member's nick changes in the export, change it there too. Two people with the same nick are not assumed to
be one; join them with a line in merge_players.py.
"""
import json
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'mockups' / 'data'
IDS = Path(__file__).resolve().parent / 'added_players.json'
FIRST = 9000001


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def dump(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def day(d):  # 20050529 or 2005-05-29
    return f'{d[:4]}-{d[4:6]}-{d[6:8]}' if d and '-' not in d else d or ''


def add(out=DATA):
    ids = load(IDS) if IDS.exists() else {}  # "clan id/nick" -> number
    number = max(ids.values(), default=FIRST - 1) + 1
    pages, changed, rows, players = {}, set(), [], {}
    shards = {f: load(f) for f in (out / 'c').glob('*.json')}
    clans = [(int(cid), C, f) for f, shard in shards.items() for cid, C in shard.items()]
    for cid, C, f in sorted(clans, key=lambda x: -x[0]):
        for r in C.get('roster') or []:  # [player id, nick, country, squad, leader, status, first, last, ...]
            if r[0] or not r[1]:
                continue
            key = f'{cid}/{r[1]}'
            if key not in ids:
                ids[key], number = number, number + 1
            r[0] = f'pid:{ids[key]}'
            changed.add(f)
            file = out / 'p' / f'{ids[key] % 200}.json'
            if file not in pages:
                pages[file] = load(file) if file.exists() else {}
            games = C.get('games') or ['aa']
            pages[file][r[0]] = {'nick': r[1], 'country': r[2], 'nicks': [], 'games': games,
                                 'clans': [{'cid': cid, 'clan': C['name'], 'nick': r[1], 'squad': r[3], 'cup': C.get('cup'), 'first': day(r[6]), 'last': day(r[7])}],
                                 'src': C.get('src')}
            rows.append([r[0], r[1], r[2], 1])
            for g in games:
                players[g] = players.get(g, 0) + 1
    if not rows:
        return
    for f in changed:
        dump(f, shards[f])
    for f, page in pages.items():
        dump(f, page)
    search = load(out / 'search-players.json') + rows
    search.sort(key=lambda x: (-x[3], (x[1] or '').lower()))
    dump(out / 'search-players.json', search)
    for g, name in (('aa', 'index.json'), ('sh', 'index-sh.json'), ('bt', 'index-bt.json')):
        if g in players and (out / name).exists():
            idx = load(out / name)
            idx['totals']['players'] += players[g]
            dump(out / name, idx)
    IDS.write_text(json.dumps(ids, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'{len(rows)} members without a player page have one now')


if __name__ == '__main__':
    add(Path(sys.argv[1]) if len(sys.argv) > 1 else DATA)
