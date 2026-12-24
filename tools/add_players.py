#!/usr/bin/env python3
"""Add clan members by request, and give every member without a player page one, in the exported archive
(mockups/data).

To add someone to a clan: a line in MEMBERS, then run this. With their page's id if they have one (look first!),
or None, and they get a page of their own.

Some members are only known by their nick: added by hand (dimy in Forte), or from a member list that was
saved without links. They get an id of our own, pid:9000001 and up (ClanBase's own stay far below), and a
page with that clan, so they can be found, invited and taken back like anyone else.

tools/export_archive.py calls add() at the end of every export. added_players.json remembers who has which
id, by clan and nick: accounts on the live site refer to these ids, so never change or reuse one. If a
member's nick changes in the export, change it there too. Two people with the same nick are not assumed to
be one; join them with a line in merge_players.py. When a later export knows whose membership it was, the member
links to that player's page and the id of our own leads there ({"moved": id}).
"""
import json
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'mockups' / 'data'
IDS = Path(__file__).resolve().parent / 'added_players.json'
FIRST = 9000001
# clan id -> [player's page or None, nick in this clan, country, and optionally True: its leader]. When they were in it
# isn't known.
MEMBERS = {
    633569: [('pid:3491955', 'daNny (>)', 'United Kingdom', True)],  # our little farm, by request
    151004: [('hid:2041916', 'illusioN', 'Portugal', True)],  # Stormtroopers Of Death, by request: its leader
    1103488: [('hid:2682399', 'L', 'Portugal')],  # like.no.others, by request
    279079: [('pid:2078832', 'Funk', 'United Kingdom', True), (None, 'Slip', 'United Kingdom')],  # Slip's page joins his NpG one (merge_players.py)  # Style |S| (2003), by request: its saved pages
            # have no member list; both are on NpG's later ones (318627, the clan they made after it)
}  # also e.g. 806868: [('pid:4144602', 'OrSLA', 'Sweden'), (None, 'dimy', 'Greece')]


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def dump(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def day(d):  # 20050529 or 2005-05-29
    return f'{d[:4]}-{d[4:6]}-{d[6:8]}' if d and '-' not in d else d or ''


def add_members(out):
    search = load(out / 'search-players.json')
    more = {}
    for cid, members in MEMBERS.items():
        f = out / 'c' / f'{cid % 500}.json'
        shard = load(f)
        C = shard[str(cid)]
        roster = C.setdefault('roster', [])
        for player, nick, country, *lead in members:
            page = None
            while player:  # their page, or the one it was merged into
                file = out / 'p' / f'{int(player[4:]) % 200}.json'
                pages = load(file)
                page = pages[player]
                if 'moved' not in page:
                    break
                player = page['moved']
            if any(r[0] == player if player else r[1] == nick for r in roster):
                continue
            squad = (None, None)
            if lead:  # the clan's one leader, in the squad the last one was in
                squad = next(((r[3], r[8]) for r in roster if r[4] and r[11]), squad)
                for r in roster:
                    r[4] = 0
            roster.append([player, nick, country, squad[0], int(bool(lead)), 'member', None, None, squad[1], None, 0, 1, {}])
            if not page:
                continue  # gets one in add()
            page['clans'].append({'cid': cid, 'clan': C['name'], 'nick': nick, 'squad': None, 'cup': C.get('cup'), 'first': '', 'last': ''})
            for g in C.get('games') or []:
                if g not in page['games']:
                    page['games'].append(g)
                    more[g] = more.get(g, 0) + 1
            page['games'].sort(key=('aa', 'sh').index)
            dump(file, pages)
            for r in search:
                if r[0] == player:
                    r[3] = len(page['clans'])
            print(f"{nick} ({player}) added to {C['name']}")
        dump(f, shard)
    search.sort(key=lambda x: (-x[3], (x[1] or '').lower()))
    dump(out / 'search-players.json', search)
    count(out, more)


def count(out, more):  # game -> how many players more
    for g, name in (('aa', 'index.json'), ('sh', 'index-sh.json')):
        if more.get(g) and (out / name).exists():
            idx = load(out / name)
            idx['totals']['players'] += more[g]
            dump(out / name, idx)


def add(out=DATA):
    add_members(out)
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
    for f in changed:  # the same nick in two squads of a clan is one member
        for C in shards[f].values():
            own = [r[0] for r in C.get('roster') or [] if r[0] and int(r[0][4:]) >= FIRST and r[0].startswith('pid:')]
            for twice in {x for x in own if own.count(x) > 1}:
                first = next(r for r in C['roster'] if r[0] == twice)
                C['roster'] = [r for r in C['roster'] if r[0] != twice or r is first]
    for key, n in ids.items():  # ids given earlier to members who have a page of their own by now
        old, (cid, nick) = f'pid:{n}', key.split('/', 1)
        file = out / 'p' / f'{n % 200}.json'
        if file not in pages:
            pages[file] = load(file) if file.exists() else {}
        if old in pages[file]:
            continue
        roster = shards[out / 'c' / f'{int(cid) % 500}.json'].get(cid, {}).get('roster') or []
        now = {r[0] for r in roster if r[1] == nick}
        if len(now) != 1:
            sys.exit(f'{old} ({key}) has no page any more: change its key in added_players.json to the nick it has now')
        pages[file][old] = {'moved': now.pop()}
        print(f'{old} ({nick}) is {pages[file][old]["moved"]} now')
    for f in changed:
        dump(f, shards[f])
    for f, page in pages.items():
        dump(f, page)
    if not rows:
        return
    search = load(out / 'search-players.json') + rows
    search.sort(key=lambda x: (-x[3], (x[1] or '').lower()))
    dump(out / 'search-players.json', search)
    count(out, players)
    IDS.write_text(json.dumps(ids, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'{len(rows)} members without a player page have one now')


if __name__ == '__main__':
    add(Path(sys.argv[1]) if len(sys.argv) > 1 else DATA)
